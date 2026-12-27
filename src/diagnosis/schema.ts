import { z } from "zod";

const candidate = z.object({
  issueId: z.string().min(1).describe("Sentry short ID, for example NODE-1"),
  title: z.string().min(1),
  reason: z.string().describe("Why this issue may match the reported bug"),
});

const diagnosis = z.object({
  issueId: z.string().min(1).describe("Sentry short ID, for example NODE-1"),
  issueUrl: z.string().describe("Issue URL exactly as returned by a tool"),
  title: z.string().min(1).describe("Short title for the bug"),
  summary: z.string().min(1).describe("What happens, in one or two sentences"),
  evidence: z.array(z.string()).min(1).describe("Facts read from Sentry. No guesses."),
  likelyCause: z.string().min(1).describe("Hypothesis that explains the evidence"),
  suspectFiles: z.array(
    z.object({ path: z.string(), line: z.number().int().nullable(), function: z.string().nullable() }),
  ).describe("App files from the stack trace, most suspicious first. Empty if unknown."),
  confidence: z.enum(["low", "medium", "high"]),
});

// Structured outputs need an object at the root, so this is not a union.
export const reportSchema = z.object({
  status: z.enum(["found", "ambiguous", "not_found"]),
  message: z.string().describe("One sentence explaining the status"),
  candidates: z.array(candidate).describe("Filled only when the status is ambiguous"),
  diagnosis: diagnosis.nullable().describe("Filled only when the status is found"),
});

export type Candidate = z.infer<typeof candidate>;
export type Diagnosis = z.infer<typeof diagnosis>;
export type Report = z.infer<typeof reportSchema>;
