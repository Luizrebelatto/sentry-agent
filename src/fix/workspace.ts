import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve, sep } from "node:path";

// Inside the project, because Docker VMs such as Colima only share folders under the home directory.
const ROOT = join(__dirname, "../../.workspaces");

const MAX_FILES = 10;
export const MAX_CHANGED_LINES = 500;

const LOCKED_FILES = new Set([
  // package.json defines what the test command runs.
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  ".npmrc",
  ".gitattributes",
  ".gitmodules",
]);
const LOCKED_FOLDERS = new Set([".git", ".github", ".husky", "node_modules"]);

export type Change = { path: string; before: string | null; after: string };
export type Workspace = ReturnType<typeof openWorkspace>;

export const isTestFile = (path: string) =>
  /(^|\/)(tests?|__tests__|specs?)\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]+$/i.test(path);

export function cloneWorkspace(url: string): Workspace {
  mkdirSync(ROOT, { recursive: true });
  const root = mkdtempSync(join(ROOT, "fix-"));
  try {
    execFileSync("git", ["clone", "--quiet", "--depth", "1", url, root], {
      stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return openWorkspace(root);
  } catch {
    rmSync(root, { recursive: true, force: true });
    throw new Error(`Could not clone ${url}`);
  }
}

export function openWorkspace(folder: string) {
  const root = realpathSync(folder);
  // What gets published comes from here, not from the disk, which test code can change.
  const changes = new Map<string, Change>();

  function git(...args: string[]): string {
    return execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", ...args], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  }

  const base = git("branch", "--show-current").trim();
  const baseCommit = git("rev-parse", "HEAD").trim();

  function locate(input: string, writing: boolean): { path: string; full: string } {
    const path = posix.normalize(input);
    const full = resolve(root, path);
    if (posix.isAbsolute(path) || path.includes("\\") || !full.startsWith(root + sep)) {
      throw new Error(`Path is outside the repository: ${input}`);
    }

    // Lower case, because macOS treats ".GIT" and ".git" as the same folder.
    const parts = path.toLowerCase().split("/");
    const name = parts[parts.length - 1];
    const secret = parts.some((part) => part.startsWith(".env") && part !== ".env.example");
    const locked = parts.some((part) => LOCKED_FOLDERS.has(part)) || LOCKED_FILES.has(name);
    if (secret || parts[0] === ".git" || (writing && locked)) throw new Error(`Path is not allowed: ${input}`);

    // Links could point anywhere, so no part of the path may be one.
    let current = root;
    for (const part of path.split("/")) {
      current = join(current, part);
      if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw new Error(`Path goes through a symbolic link: ${input}`);
      }
    }
    return { path, full };
  }

  function readText(full: string, path: string): string {
    if (!lstatSync(full, { throwIfNoEntry: false })?.isFile()) throw new Error(`File not found: ${path}`);
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(full));
    } catch {
      throw new Error(`Not a UTF-8 text file: ${path}`);
    }
  }

  function save(path: string, full: string, before: string | null, after: string): void {
    const known = changes.get(path);
    if (!known && changes.size >= MAX_FILES) throw new Error(`A fix may change at most ${MAX_FILES} files.`);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, after);
    changes.set(path, { path, before: known ? known.before : before, after });
  }

  function put({ path }: Change, content: string | null): void {
    const { full } = locate(path, true);
    if (content === null) rmSync(full, { force: true });
    else writeFileSync(full, content);
  }

  return {
    root,
    base,

    changes: () => [...changes.values()].filter((change) => change.before !== change.after),

    list: () => git("ls-files").trim(),

    search(text: string): string {
      try {
        return git("grep", "-n", "-I", "-F", "--untracked", "-e", text, "--", ".", ":(exclude,glob)**/.env*");
      } catch (error) {
        // git grep exits with 1 when nothing matches.
        if ((error as { status?: number }).status === 1) return "No matches.";
        throw error;
      }
    },

    read(input: string): string {
      const { path, full } = locate(input, false);
      return readText(full, path);
    },

    edit(input: string, oldText: string, newText: string): void {
      const { path, full } = locate(input, true);
      const content = readText(full, path);
      if (!oldText) throw new Error("old_text is empty.");
      const count = content.split(oldText).length - 1;
      if (count !== 1) throw new Error(`old_text must match exactly once in ${path}, but it matches ${count} times.`);
      // GitHub's push tool writes every file as non-executable.
      if (lstatSync(full).mode & 0o111) throw new Error(`Executable files cannot be changed: ${path}`);
      save(path, full, content, content.replace(oldText, () => newText));
    },

    create(input: string, content: string): void {
      const { path, full } = locate(input, true);
      if (existsSync(full)) throw new Error(`File already exists: ${path}`);
      save(path, full, null, content);
    },

    // Undoes whatever tests did to the changed files.
    applyAll(): void {
      for (const change of changes.values()) put(change, change.after);
    },

    // Leaves only the new tests in place, to see whether they catch the bug.
    revertSource(): void {
      for (const change of changes.values()) {
        if (!isTestFile(change.path)) put(change, change.before);
      }
    },

    diff(): string {
      const paths = [...changes.keys()];
      if (paths.length === 0) return "";
      git("add", "--intent-to-add", "--", ...paths);
      return git("diff", "--no-ext-diff", "--no-textconv", "HEAD", "--", ...paths);
    },

    // The push sends whole files, so publishing over a newer commit could undo someone's work.
    isUpToDate: () => git("ls-remote", "origin", `refs/heads/${base}`).startsWith(baseCommit),

    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
