import type { Repo } from "../github/client.js";
import type { Candidate, Diagnosis } from "../diagnosis/schema.js";
import { stripVTControlCharacters, styleText } from "node:util";

type Style = Parameters<typeof styleText>[0];

const MAX_WIDTH = 90;
const MAX_ARGS = 200;

function paint(style: Style, text: string, stream: NodeJS.WriteStream = process.stdout): string {
  return styleText(style, text, { stream });
}

function clean(text: string): string {
  return stripVTControlCharacters(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
}

function inline(text: string): string {
  const pattern = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:[^\s)]+)\)|(https?:\/\/[^\s)]+)/g;

  return text.replace(pattern, (_, code, bold, label, target, url) => {
    if (code) return paint("yellow", code);
    if (bold) return paint("bold", inline(bold));
    const link = paint(["cyan", "underline"], target ?? url);
    return label && label !== target ? `${inline(label)}: ${link}` : link;
  });
}

function wrap(text: string, first: string, rest: string): string {
  const width = Math.min(process.stdout.columns || MAX_WIDTH, MAX_WIDTH);
  const size = (value: string) => stripVTControlCharacters(value).length;
  const lines: string[] = [];
  let line = first;
  let empty = true;

  for (const word of text.split(/\s+/)) {
    if (!empty && size(line) + 1 + size(word) > width) {
      lines.push(line);
      line = rest;
      empty = true;
    }
    line += empty ? word : ` ${word}`;
    empty = false;
  }
  return [...lines, line].join("\n");
}

export function renderAnswer(markdown: string): string {
  let inCode = false;

  const lines = clean(markdown).trim().split("\n").map((line) => {
    if (/^\s*```/.test(line)) {
      inCode = !inCode;
      return null;
    }
    if (inCode) return `  ${paint("dim", "│")} ${paint("green", line)}`;
    if (!line.trim()) return "";

    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) return paint(["bold", "magenta"], heading[1].replace(/\*\*|`/g, ""));

    const item = line.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
    if (item) {
      const marker = /\d/.test(item[2]) ? item[2] : "•";
      const start = `  ${item[1]}`;
      return wrap(inline(item[3]), `${start}${paint("cyan", marker)} `, `${start}${" ".repeat(marker.length + 1)}`);
    }
    return wrap(inline(line.trim()), "  ", "  ");
  });

  return `\n${lines.filter((line) => line !== null).join("\n")}\n`;
}

export function renderDiagnosis(diagnosis: Diagnosis): string {
  const files = diagnosis.suspectFiles.map((file) => {
    const line = file.line === null ? "" : `:${file.line}`;
    return `- \`${file.path}${line}\`${file.function ? ` in \`${file.function}\`` : ""}`;
  });
  return renderAnswer(
    [
      `## ${diagnosis.issueId}: ${diagnosis.title}`,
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
      "## Link",
      diagnosis.issueUrl,
    ].join("\n"),
  );
}

export function renderCandidates(message: string, candidates: Candidate[]): string {
  const items = candidates.map(
    ({ issueId, title, reason }, index) => `${index + 1}. **${issueId}** ${title}: ${reason}`,
  );
  return renderAnswer(["## Several errors could match", message, "", ...items].join("\n"));
}

export function renderRepos(repos: Repo[], hidden: number): string {
  const items = repos.map((repo, index) => `${index + 1}. ${repo.name}${repo.private ? " (private)" : ""}`);
  if (items.length === 0) items.push("None found in your account.");
  if (hidden > 0) items.push(`...and ${hidden} more. Type part of the name to filter.`);
  return renderAnswer(["## Your repositories", ...items].join("\n"));
}

export function renderDiff(diff: string): string {
  const colors: Record<string, Style> = { "+": "green", "-": "red", "@": "cyan" };
  const lines = clean(diff).trimEnd().split("\n").map((line) => {
    const color = colors[line[0]];
    return `  ${color ? paint(color, line) : line}`;
  });
  return `\n${lines.join("\n")}\n`;
}

export function renderStep(name: string, args: string): string {
  const line = clean(args);
  const short = line.length > MAX_ARGS ? `${line.slice(0, MAX_ARGS)}…` : line;
  return paint("dim", `  → ${name} ${short}`, process.stderr);
}

export function renderError(error: unknown): string {
  const message = clean(error instanceof Error ? error.message : String(error));
  return `${paint(["bold", "red"], "✖ Error:", process.stderr)} ${message}`;
}
