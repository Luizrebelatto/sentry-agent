import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Diagnosis } from "../diagnosis/schema.js";
import type { Proposal } from "../fix/propose.js";
import { createGitHub } from "../github/client.js";
import { openPullRequest } from "./open-pull-request.js";

const ISSUE = "https://github.com/acme/app/issues/9";
const PULL = "https://github.com/acme/app/pull/10";

const diagnosis = { issueId: "NODE-1", issueUrl: "https://acme.sentry.io/issues/NODE-1", title: "Crash" } as Diagnosis;
const proposal: Proposal = {
  cause: "cause",
  change: "change",
  changes: [{ path: "src/app.js", before: "bug", after: "fixed" }],
  diff: "-bug\n+fixed",
  reproduced: true,
};
const target = { base: "main", isUpToDate: () => true };
const yes = async () => "y";

function fakeGitHub(failing?: string) {
  const calls: { name: string; arguments: Record<string, any> }[] = [];
  const replies: Record<string, unknown> = {
    get_me: { login: "luiz" },
    create_pull_request: { id: "1", url: PULL },
    list_pull_requests: [{ title: "[NODE-12] Other", html_url: "x" }, { title: "[NODE-1] Crash", html_url: PULL }],
  };
  const client = {
    callTool: async (call: (typeof calls)[number]) => {
      calls.push(call);
      if (call.name === failing) return { isError: true, content: [{ type: "text", text: "denied" }] };
      return { content: [{ type: "text", text: JSON.stringify(replies[call.name] ?? {}) }] };
    },
  };
  return { github: createGitHub(client as unknown as Client, "acme/app"), calls };
}

test("pushes a branch, opens the pull request and assigns it", async () => {
  const { github, calls } = fakeGitHub();
  assert.equal(await openPullRequest(diagnosis, ISSUE, proposal, target, github, yes), PULL);
  assert.deepEqual(
    calls.map((call) => call.name),
    ["get_me", "create_branch", "push_files", "create_pull_request", "issue_write"],
  );
  const [, branch, push, pull, assign] = calls.map((call) => call.arguments);
  assert.match(branch.branch, /^fix\/node-1-[0-9a-f]{6}$/);
  assert.equal(branch.from_branch, "main");
  assert.deepEqual(push.files, [{ path: "src/app.js", content: "fixed" }]);
  assert.deepEqual([push.branch, pull.head, pull.base, pull.draft], [branch.branch, branch.branch, "main", false]);
  assert.match(pull.body, /Closes #9\b/);
  assert.deepEqual([assign.method, assign.issue_number, assign.assignees], ["update", 10, ["luiz"]]);
});

test("pushes nothing without approval or when the base branch moved", async () => {
  const declined = fakeGitHub();
  assert.equal(await openPullRequest(diagnosis, ISSUE, proposal, target, declined.github, async () => ""), null);
  const moved = fakeGitHub();
  const stale = { base: "main", isUpToDate: () => false };
  await assert.rejects(openPullRequest(diagnosis, ISSUE, proposal, stale, moved.github, yes), /new commits/);
  for (const { calls } of [declined, moved]) assert.deepEqual(calls.map((call) => call.name), ["get_me"]);
});

test("opens a draft when no test reproduces the bug", async () => {
  const { github, calls } = fakeGitHub();
  await openPullRequest(diagnosis, ISSUE, { ...proposal, reproduced: false }, target, github, yes);
  const pull = calls.find((call) => call.name === "create_pull_request")!.arguments;
  assert.equal(pull.draft, true);
  assert.match(pull.body, /no test reproduces the bug/);
});

test("says what was already done when a later step fails", async () => {
  const attempt = (failing: string) =>
    openPullRequest(diagnosis, ISSUE, proposal, target, fakeGitHub(failing).github, yes);
  await assert.rejects(attempt("create_pull_request"), /fix\/node-1-\w+ was pushed, but the pull request failed/);
  await assert.rejects(attempt("issue_write"), /pull request is open, but it was not assigned/);
});

test("finds an open pull request for the same error", async () => {
  assert.equal(await fakeGitHub().github.findOpenPullRequest("[NODE-1] "), PULL);
  assert.equal(await fakeGitHub().github.findOpenPullRequest("[NODE-9] "), null);
});
