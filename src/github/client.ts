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

const pullsSchema = z.array(z.object({ title: z.string(), html_url: z.string() })).nullable();

const reposSchema = z.object({
  items: z.array(z.object({ full_name: z.string(), private: z.boolean() })).nullable(),
});

export type Repo = { name: string; private: boolean };
export type GitHubAccount = {
  login: () => Promise<string>;
  // The user's own repositories, most recently updated first. Up to 100.
  listRepos: () => Promise<Repo[]>;
};

export type IssueDraft = { title: string; body: string };

export type GitHub = {
  repo: string;
  login: () => Promise<string>;
  findOpenIssue: (titlePrefix: string) => Promise<string | null>;
  createIssue: (draft: IssueDraft) => Promise<string>;
  findOpenPullRequest: (titlePrefix: string) => Promise<string | null>;
  pushBranch: (
    branch: string,
    base: string,
    message: string,
    files: { path: string; after: string }[],
  ) => Promise<void>;
  createPullRequest: (draft: IssueDraft & { head: string; base: string; draft: boolean }) => Promise<string>;
  assign: (url: string, user: string) => Promise<void>;
};

async function callTool<T>(
  client: Client,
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

export function createAccount(client: Client): GitHubAccount {
  let user: string | undefined;

  const login = async () =>
    (user ??= (await callTool(client, "get_me", {}, userSchema, LOGIN_TIMEOUT_MS)).login);

  return {
    login,
    async listRepos() {
      const query = `user:${await login()} fork:true archived:false`;
      const args = { query, sort: "updated", order: "desc", perPage: 100 };
      const { items } = await callTool(client, "search_repositories", args, reposSchema);
      return (items ?? []).map((repo) => ({ name: repo.full_name, private: repo.private }));
    },
  };
}

export function createGitHub(client: Client, fullName: string, account = createAccount(client)): GitHub {
  const [owner, repo] = fullName.split("/");
  const call = <T>(name: string, args: Record<string, unknown>, schema: z.ZodType<T>) =>
    callTool(client, name, args, schema);

  return {
    repo: fullName,

    login: account.login,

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

    async findOpenPullRequest(titlePrefix) {
      const perPage = 100;
      for (let page = 1; ; page++) {
        const pulls = await call(
          "list_pull_requests",
          { owner, repo, state: "open", perPage, page, fields: ["title", "html_url"] },
          pullsSchema,
        );
        const match = pulls?.find((pull) => pull.title.startsWith(titlePrefix));
        if (match) return match.html_url;
        if (!pulls || pulls.length < perPage) return null;
      }
    },

    async pushBranch(branch, base, message, files) {
      await call("create_branch", { owner, repo, branch, from_branch: base }, z.unknown());
      await call(
        "push_files",
        { owner, repo, branch, message, files: files.map(({ path, after }) => ({ path, content: after })) },
        z.unknown(),
      );
    },

    async createPullRequest(draft) {
      return (await call("create_pull_request", { owner, repo, ...draft }, createdSchema)).url;
    },

    // GitHub treats a pull request as an issue when it comes to assignees.
    async assign(url, login) {
      const issue_number = Number(url.split("/").pop());
      await call("issue_write", { method: "update", owner, repo, issue_number, assignees: [login] }, z.unknown());
    },
  };
}
