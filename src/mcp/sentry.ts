import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { env } from "../config/env.js";

const MCP_URL = "https://mcp.sentry.dev/mcp";

export async function connectSentry(): Promise<Client> {
  // The path limits the session to one project; "inspect" leaves out the triage and admin tools.
  const url = new URL(
    `${MCP_URL}/${encodeURIComponent(env.SENTRY_ORG)}/${encodeURIComponent(env.SENTRY_PROJECT)}`,
  );
  url.searchParams.set("skills", "inspect");

  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: {
      // "Sentry-Bearer" sends our own token. Plain "Bearer" is reserved for the browser OAuth login.
      headers: { Authorization: `Sentry-Bearer ${env.SENTRY_AUTH_TOKEN}` },
    },
  });

  const client = new Client({ name: "sentry-agent", version: "0.1.0" });
  await client.connect(transport);
  return client;
}
