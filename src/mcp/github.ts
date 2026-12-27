import { existsSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const SERVER = join(__dirname, "../../.tools/github-mcp-server");

// Used by the harness only. The model is never offered these tools.
const TOOLS = [
  "get_me",
  "search_repositories",
  "list_issues",
  "issue_write",
  "list_pull_requests",
  "create_branch",
  "push_files",
  "create_pull_request",
];

export async function connectGitHub(): Promise<Client> {
  if (!existsSync(SERVER)) {
    throw new Error("The GitHub MCP server is not installed. Run: npm run github:install");
  }

  // No env here: the SDK passes only basics such as PATH and HOME, so the server never sees our
  // API keys. With no token to use, it logs in through the browser and keeps the token in memory.
  const transport = new StdioClientTransport({
    command: SERVER,
    args: ["stdio", "--oauth-scopes", "repo", "--tools", TOOLS.join(",")],
    stderr: "ignore",
  });

  const client = new Client(
    { name: "sentry-agent", version: "0.1.0" },
    { capabilities: { elicitation: { url: {} } } },
  );
  // Sent only when the server cannot open the browser itself.
  client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
    if (params.mode !== "url" || new URL(params.url).origin !== "https://github.com") {
      return { action: "decline" };
    }
    console.error(`${params.message}\nOpen this link to log in: ${params.url}`);
    return { action: "accept" };
  });

  await client.connect(transport);
  return client;
}
