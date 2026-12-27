import type { Diagnosis } from "../diagnosis/schema.js";
import type { IssueDraft } from "./client.js";

// Identifies the Sentry error on GitHub, so the same bug is not reported twice.
export const issuePrefix = (sentryId: string) => `[${sentryId}] `;

export function draftIssue(diagnosis: Diagnosis): IssueDraft {
  const files = diagnosis.suspectFiles.map(
    (file) => `- \`${file.path}${file.line === null ? "" : `:${file.line}`}\``,
  );
  const body = [
    diagnosis.summary,
    "",
    "## Evidence from Sentry",
    ...diagnosis.evidence.map((fact) => `- ${fact}`),
    "",
    `## Likely cause (${diagnosis.confidence} confidence)`,
    diagnosis.likelyCause,
    "",
    "## Suspect files",
    ...(files.length > 0 ? files : ["None identified."]),
    "",
    `Sentry: ${diagnosis.issueUrl}`,
  ].join("\n");

  return {
    title: issuePrefix(diagnosis.issueId) + publicText(diagnosis.title).replace(/\s+/g, " ").slice(0, 200),
    body: publicText(body),
  };
}

// Best effort: catches common formats only. The user still reviews the text before it is published.
export function publicText(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, "[token]")
    .replace(/\b(?:sk|pk|rk|gh[pousr]|github_pat|sntry[su]|xox[abprs]|AKIA)[-_]?[\w-]{16,}/g, "[token]")
    .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, "$1 [token]")
    .replace(/\b(password|passwd|secret|token|api[_-]?key)(["']?\s*[:=]\s*)["']?[^\s"',;&]+/gi, "$1$2[secret]")
    // A zero-width space keeps "@name" from notifying someone.
    .replace(/@(?=\w)/g, "@\u200b");
}
