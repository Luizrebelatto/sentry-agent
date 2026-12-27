import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Diagnosis } from "../diagnosis/schema.js";
import { createGitHub } from "../github/client.js";
import { publicText } from "../github/issue.js";
import { openIssue } from "./open-issue.js";

const diagnosis: Diagnosis = {
  issueId: "NODE-1",
  issueUrl: "https://acme.sentry.io/issues/NODE-1",
  title: "Crash for ana@acme.com",
  summary: "It crashes",
  evidence: ["TypeError"],
  likelyCause: "Missing user",
  suspectFiles: [],
  confidence: "high",
};

type Call = { name: string; arguments: Record<string, unknown> };

function fakeGitHub(titles: string[], failing?: string) {
  const calls: Call[] = [];
  const client = {
    callTool: async (call: Call) => {
      calls.push(call);
      if (call.name === failing) return { isError: true, content: [{ type: "text", text: "denied" }] };
      // One issue per page, to exercise pagination.
      const page = Number(call.arguments.after ?? 0);
      const replies: Record<string, unknown> = {
        get_me: { login: "luiz" },
        list_issues: {
          issues: titles.slice(page, page + 1).map((title) => ({ number: page + 1, title })),
          pageInfo: { hasNextPage: page + 1 < titles.length, endCursor: String(page + 1) },
        },
        issue_write: { id: "9", url: "https://github.com/acme/app/issues/9" },
      };
      return { content: [{ type: "text", text: JSON.stringify(replies[call.name]) }] };
    },
  };
  const written = () => calls.filter((call) => call.name === "issue_write");
  return { github: createGitHub(client as unknown as Client, "acme/app"), written };
}

test("creates the issue after approval, without personal data", async () => {
  // NODE-12 must not count as NODE-1.
  const { github, written } = fakeGitHub(["[NODE-12] Other"]);
  assert.equal(await openIssue(diagnosis, github, async () => "y"), "https://github.com/acme/app/issues/9");
  const { title, owner, repo, method } = written()[0].arguments;
  assert.deepEqual([method, owner, repo, title], ["create", "acme", "app", "[NODE-1] Crash for [email]"]);
});

test("creates nothing without approval", async () => {
  for (const answer of ["", "n", "maybe"]) {
    const { github, written } = fakeGitHub([]);
    assert.equal(await openIssue(diagnosis, github, async () => answer), null);
    assert.equal(written().length, 0);
  }
});

test("reuses an open issue found on a later page", async () => {
  const { github, written } = fakeGitHub(["Unrelated", "[NODE-1] Crash"]);
  const url = await openIssue(diagnosis, github, async () => assert.fail("should not ask"));
  assert.equal(url, "https://github.com/acme/app/issues/2");
  assert.equal(written().length, 0);
});

test("reports GitHub failures, and does not create when the lookup fails", async () => {
  const lookup = fakeGitHub([], "list_issues");
  await assert.rejects(openIssue(diagnosis, lookup.github, async () => "y"), /list_issues failed: denied/);
  assert.equal(lookup.written().length, 0);
  const create = fakeGitHub([], "issue_write");
  await assert.rejects(openIssue(diagnosis, create.github, async () => "y"), /issue_write failed: denied/);
});

test("removes common secrets and mentions", () => {
  const text = publicText(
    "ana@acme.com 10.0.0.1 Bearer abcdefgh12345 password=hunter2 ghp_abcdefghijklmnop1234 @someone",
  );
  for (const leak of ["ana@", "10.0.0.1", "abcdefgh12345", "hunter2", "ghp_", "@someone"]) {
    assert.ok(!text.includes(leak), leak);
  }
});
