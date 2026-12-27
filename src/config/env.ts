import { config } from "dotenv";
import { z } from "zod";

config({ quiet: true });

const optional = z.string().optional().transform((value) => value?.trim() || undefined);

const schema = z.object({
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_MODEL: z.string().min(1),
  SENTRY_AUTH_TOKEN: z.string().min(1),
  SENTRY_ORG: z.string().min(1),
  SENTRY_PROJECT: z.string().min(1),
  // Optional: the repository suggested first. The user can choose another one.
  GITHUB_REPO: z.union([z.literal("").transform(() => undefined), z.string().regex(/^[\w.-]+\/[\w.-]+$/)]).optional(),
  // Optional: without it, the agent stops after the issue.
  TEST_COMMAND: optional,
  SETUP_COMMAND: optional,
  SANDBOX_IMAGE: optional.transform((value) => value ?? "node:22-slim"),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const names = parsed.error.issues.map((issue) => issue.path.join("."));
  console.error(`Missing or invalid in .env: ${names.join(", ")}`);
  process.exit(1);
}

export const env = parsed.data;
