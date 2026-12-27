import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { z } from "zod";

// The server waits up to 5 minutes for the browser login.
const LOGIN_TIMEOUT_MS = 5.5 * 60_000;
const TIMEOUT_MS = 30_000;

const userSchema = z.object({ login: z.string().min(1) });
const createdSchema = z.object({ url: z.url() });
const issuesSchema = z.object({
  issues: z.array(z.object({ number: z.number(), title: z.string() })).nullable(),
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().optional() }),
});

export type IssueDraft = { title: string; body: string };

export type GitHub = {
  repo: string;
  login: () => Promise<string>;
  findOpenIssue: (titlePrefix: string) => Promise<string | null>;
  createIssue: (draft: IssueDraft) => Promise<string>;
};

export function createGitHub(client: Client, fullName: string): GitHub {
  const [owner, repo] = fullName.split("/");

  async function call<T>(
    name: string,
    args: Record<string, unknown>,
    schema: z.ZodType<T>,
    timeout = TIMEOUT_MS,
  ): Promise<T> {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout });
    const content = result.content as { type: string; text?: string }[];
    const text = content.map((part) => part.text ?? "").join("\n");
    if (result.isError) throw new Error(`GitHub ${name} failed: ${text}`);
    try {
      return schema.parse(JSON.parse(text));
    } catch {
      throw new Error(`GitHub ${name} returned an unexpected response: ${text.slice(0, 300)}`);
    }
  }

  return {
    repo: fullName,

    async login() {
      return (await call("get_me", {}, userSchema, LOGIN_TIMEOUT_MS)).login;
    },

    // Lists instead of searching: the search index lags, which would allow duplicates.
    async findOpenIssue(titlePrefix) {
      let after: string | undefined;
      do {
        const page = await call(
          "list_issues",
          { owner, repo, state: "OPEN", perPage: 100, fields: ["number", "title"], ...(after && { after }) },
          issuesSchema,
        );
        const match = page.issues?.find((issue) => issue.title.startsWith(titlePrefix));
        if (match) return `https://github.com/${fullName}/issues/${match.number}`;
        after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : undefined;
      } while (after);
      return null;
    },

    async createIssue({ title, body }) {
      return (await call("issue_write", { method: "create", owner, repo, title, body }, createdSchema)).url;
    },
  };
}
