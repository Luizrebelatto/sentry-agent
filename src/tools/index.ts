import type { Client } from "@modelcontextprotocol/sdk/client/index.js";

// Sentry decides which tools exist. This list decides which ones the model may use.
export const ALLOWED_TOOLS = [
  "search_issues",
  "get_issue_details",
  "get_event_stacktrace",
  "get_issue_breadcrumbs",
  "find_related_issues",
  "get_release_details",
  "get_trace_details",
];

const TIMEOUT_MS = 30_000;

export type ToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type Toolbox = {
  definitions: ToolDefinition[];
  run: (name: string, rawArgs: string) => Promise<string>;
};

export async function loadTools(client: Client): Promise<Toolbox> {
  const { tools } = await client.listTools();
  const allowed = tools.filter(
    (tool) => ALLOWED_TOOLS.includes(tool.name) && tool.annotations?.readOnlyHint === true,
  );
  const names = new Set(allowed.map((tool) => tool.name));

  const missing = ALLOWED_TOOLS.filter((name) => !names.has(name));
  if (missing.length > 0) console.error(`Sentry MCP did not offer: ${missing.join(", ")}`);

  return {
    definitions: allowed.map((tool) => ({
      name: tool.name,
      description: tool.description ?? "",
      parameters: tool.inputSchema,
    })),

    // Failures go back to the model as text, so it can fix the call or tell the user.
    async run(name, rawArgs) {
      try {
        // Checked again here: the model can ask for a tool it was never offered.
        if (!names.has(name)) throw new Error(`Tool not allowed: ${name}`);
        const result = await client.callTool(
          { name, arguments: JSON.parse(rawArgs) },
          undefined,
          { timeout: TIMEOUT_MS },
        );
        const content = result.content as { type: string; text?: string }[];
        const text = content.map((part) => part.text ?? `[${part.type} omitted]`).join("\n");
        return result.isError ? JSON.stringify({ error: text }) : text;
      } catch (error) {
        return JSON.stringify({ error: error instanceof Error ? error.message : String(error) });
      }
    },
  };
}
