import { env } from "../config/env.js";

async function get(path: string, params: Record<string, string> = {}): Promise<any> {
  const base = env.SENTRY_BASE_URL.replace(/\/$/, "");
  const query = new URLSearchParams(params).toString();
  const url = `${base}/organizations/${encodeURIComponent(env.SENTRY_ORG)}${path}${query && `?${query}`}`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${env.SENTRY_AUTH_TOKEN}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    const body = (await response.text()).slice(0, 300);
    throw new Error(`Sentry responded with ${response.status}: ${body}`);
  }
  return response.json();
}

function summarizeIssue(issue: any) {
  return {
    id: issue.id,
    shortId: issue.shortId,
    title: issue.title,
    culprit: issue.culprit,
    level: issue.level,
    status: issue.status,
    events: issue.count,
    users: issue.userCount,
    firstSeen: issue.firstSeen,
    lastSeen: issue.lastSeen,
    url: issue.permalink,
  };
}

async function resolveIssueId(issue: string): Promise<string> {
  if (/^\d+$/.test(issue)) return issue;
  const found = await get(`/shortids/${encodeURIComponent(issue)}/`);
  return found.groupId;
}

export async function listIssues(query: string, period: string, limit: number) {
  const issues = await get("/issues/", {
    project: env.SENTRY_PROJECT,
    query,
    statsPeriod: period,
    limit: String(limit),
  });
  return issues.map(summarizeIssue);
}

export async function getIssue(issue: string) {
  return summarizeIssue(await get(`/issues/${await resolveIssueId(issue)}/`));
}

export async function getLatestEvent(issue: string) {
  const id = await resolveIssueId(issue);
  const event = await get(`/issues/${id}/events/latest/`);
  const entry = (type: string) =>
    event.entries?.find((item: any) => item.type === type)?.data;

  return {
    eventId: event.eventID,
    date: event.dateCreated,
    message: event.message,
    tags: event.tags,
    exceptions: entry("exception")?.values?.map((exception: any) => ({
      type: exception.type,
      value: exception.value,
      frames: [...(exception.stacktrace?.frames ?? [])]
        .reverse()
        .slice(0, 15)
        .map((frame: any) => ({
          file: frame.filename,
          function: frame.function,
          line: frame.lineNo,
          inApp: frame.inApp,
          code: frame.inApp ? frame.context : undefined,
        })),
    })),
    breadcrumbs: entry("breadcrumbs")?.values?.slice(-15).map((crumb: any) => ({
      time: crumb.timestamp,
      category: crumb.category,
      level: crumb.level,
      message: crumb.message,
    })),
  };
}
