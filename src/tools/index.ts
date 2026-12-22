import { z } from "zod";
import { getIssue, getLatestEvent, listIssues } from "../sentry/client.js";

type Tool = {
  name: string;
  description: string;
  schema: z.ZodType;
  run: (args: unknown) => Promise<unknown>;
};

function defineTool<S extends z.ZodType>(tool: {
  name: string;
  description: string;
  schema: S;
  run: (args: z.infer<S>) => Promise<unknown>;
}): Tool {
  return { ...tool, run: (args) => tool.run(tool.schema.parse(args)) };
}

const issue = z.string().describe('Numeric ID or short ID of the issue, e.g. "NODE-1"');

export const tools: Tool[] = [
  defineTool({
    name: "list_issues",
    description: "Lists the project's issues in Sentry. Use it to find out which errors exist.",
    schema: z.object({
      query: z
        .string()
        .describe('Sentry search query, e.g. "is:unresolved" or "is:unresolved TypeError". Empty returns all issues.'),
      period: z.string().regex(/^\d+[mhdw]$/).describe('Time period, e.g. "24h", "14d"'),
      limit: z.number().int().min(1).max(25),
    }),
    run: ({ query, period, limit }) => listIssues(query, period, limit),
  }),
  defineTool({
    name: "get_issue",
    description: "Summary of an issue: status, event count, affected users and dates.",
    schema: z.object({ issue }),
    run: (args) => getIssue(args.issue),
  }),
  defineTool({
    name: "get_latest_event",
    description:
      "Most recent event of an issue: exception, stack trace with code, tags and breadcrumbs. Use it to find the cause.",
    schema: z.object({ issue }),
    run: (args) => getLatestEvent(args.issue),
  }),
];

// Failures go back to the model as text, so it can fix the call or tell the user.
export async function runTool(name: string, rawArgs: string): Promise<string> {
  try {
    const tool = tools.find((item) => item.name === name);
    if (!tool) throw new Error(`Unknown tool: ${name}`);
    return JSON.stringify(await tool.run(JSON.parse(rawArgs)));
  } catch (error) {
    return JSON.stringify({ error: error instanceof Error ? error.message : String(error) });
  }
}
