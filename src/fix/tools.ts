import { z } from "zod";
import type { Toolbox } from "../tools/index.js";
import type { Sandbox } from "./sandbox.js";
import type { Workspace } from "./workspace.js";

const MAX_OUTPUT = 30_000;
const MAX_TEST_RUNS = 8;

const cut = (text: string) =>
  text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n[cut: ask for a smaller part]` : text;

function tool<T extends z.ZodType>(description: string, schema: T, run: (args: z.infer<T>) => string | Promise<string>) {
  return {
    description,
    parameters: z.toJSONSchema(schema) as Record<string, unknown>,
    run: async (args: unknown) => run(schema.parse(args)),
  };
}

export function codeTools(workspace: Workspace, sandbox: Sandbox): Toolbox {
  let testRuns = 0;

  const tools = new Map(
    Object.entries({
      list_files: tool("List the files in the repository.", z.object({}), () => cut(workspace.list())),
      search_code: tool(
        "Find an exact text in the repository. Returns path:line:text.",
        z.object({ text: z.string().min(1) }),
        ({ text }) => cut(workspace.search(text)),
      ),
      read_file: tool(
        "Read a text file, or only the lines from start_line to end_line.",
        z.object({
          path: z.string(),
          start_line: z.number().int().min(1).optional(),
          end_line: z.number().int().min(1).optional(),
        }),
        ({ path, start_line, end_line }) =>
          cut(workspace.read(path).split("\n").slice((start_line ?? 1) - 1, end_line).join("\n")),
      ),
      edit_file: tool(
        "Replace old_text with new_text in a file. old_text must appear exactly once.",
        z.object({ path: z.string(), old_text: z.string(), new_text: z.string() }),
        ({ path, old_text, new_text }) => {
          workspace.edit(path, old_text, new_text);
          return "Saved.";
        },
      ),
      create_file: tool(
        "Create a new file.",
        z.object({ path: z.string(), content: z.string() }),
        ({ path, content }) => {
          workspace.create(path, content);
          return "Created.";
        },
      ),
      run_tests: tool("Run the project's tests.", z.object({}), async () => {
        if (++testRuns > MAX_TEST_RUNS) throw new Error(`The limit of ${MAX_TEST_RUNS} test runs was reached.`);
        workspace.applyAll();
        const { passed, output } = await sandbox.test();
        return `${passed ? "PASSED" : "FAILED"}\n${output}`;
      }),
    }),
  );

  // One at a time: the model may ask for an edit and a test run in the same step.
  let queue: Promise<unknown> = Promise.resolve();

  return {
    definitions: [...tools].map(([name, { description, parameters }]) => ({ name, description, parameters })),
    run(name, rawArgs) {
      const result = queue.then(async () => {
        try {
          const found = tools.get(name);
          if (!found) throw new Error(`Tool not allowed: ${name}`);
          return await found.run(JSON.parse(rawArgs));
        } catch (error) {
          return JSON.stringify({ error: error instanceof Error ? error.message : String(error) });
        }
      });
      queue = result;
      return result;
    },
  };
}
