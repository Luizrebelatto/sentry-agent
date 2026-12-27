import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { loadTools } from "./index.js";

function fakeClient() {
  const called: string[] = [];
  const tool = (name: string, readOnlyHint: boolean) => ({
    name,
    inputSchema: { type: "object" },
    annotations: { readOnlyHint },
  });
  const client = {
    listTools: async () => ({
      tools: [
        tool("search_issues", true),
        tool("get_issue_details", false),
        tool("execute_sentry_tool", true),
        tool("update_issue", false),
      ],
    }),
    callTool: async ({ name }: { name: string }) => {
      called.push(name);
      return { content: [{ type: "text", text: "ok" }] };
    },
  };
  return { client: client as unknown as Client, called };
}

test("offers only tools that are allowed and read-only", async () => {
  const { definitions } = await loadTools(fakeClient().client);
  assert.deepEqual(definitions.map((tool) => tool.name), ["search_issues"]);
});

test("runs an allowed tool", async () => {
  const { client, called } = fakeClient();
  assert.equal(await (await loadTools(client)).run("search_issues", "{}"), "ok");
  assert.deepEqual(called, ["search_issues"]);
});

test("refuses other tools without calling Sentry", async () => {
  const { client, called } = fakeClient();
  const toolbox = await loadTools(client);
  for (const name of ["execute_sentry_tool", "update_issue", "get_issue_details", "invented"]) {
    assert.match(await toolbox.run(name, "{}"), /Tool not allowed/);
  }
  assert.deepEqual(called, []);
});
