import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { Diagnosis } from "../diagnosis/schema.js";
import type { CallModel } from "../llm/openai.js";
import { proposeFix } from "./propose.js";
import type { Sandbox } from "./sandbox.js";
import { codeTools } from "./tools.js";
import { openWorkspace } from "./workspace.js";

type Reply = Awaited<ReturnType<CallModel>>;

function workspaceFor(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "sentry-agent-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/app.js"), "bug");
  writeFileSync(join(root, "package.json"), "{}");
  writeFileSync(join(root, ".env"), "SECRET=1");
  writeFileSync(join(root, "run.sh"), "bug", { mode: 0o755 });
  symlinkSync(tmpdir(), join(root, "link"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: root });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "init");
  return openWorkspace(root);
}

test("keeps edits inside the repository and away from sensitive files", (t) => {
  const workspace = workspaceFor(t);
  for (const path of [
    "../out.js", "/tmp/out.js", "src/../../out.js", "link/out.js", ".git/config", ".GIT/config",
    ".github/workflows/x.yml", ".env.local", "sub/package.json", "package-lock.json", "node_modules/a.js",
  ]) {
    assert.throws(() => workspace.create(path, "x"), /outside|not allowed|symbolic link/, path);
  }
  for (const path of [".env", ".git/config", "link/x", "../x"]) {
    assert.throws(() => workspace.read(path), /outside|not allowed|symbolic link/, path);
  }
  assert.throws(() => workspace.edit("run.sh", "bug", "ok"), /Executable/);
  assert.equal(workspace.search("SECRET"), "No matches.");
  assert.deepEqual(workspace.changes(), []);
});

test("edits need exactly one match and keep the text literal", (t) => {
  const workspace = workspaceFor(t);
  assert.throws(() => workspace.edit("src/app.js", "missing", "x"), /matches 0 times/);
  workspace.edit("src/app.js", "bug", "$& $1 ok ok");
  assert.throws(() => workspace.edit("src/app.js", "ok", "x"), /matches 2 times/);
  assert.equal(workspace.changes()[0].after, "$& $1 ok ok");
  assert.equal(workspace.changes()[0].before, "bug");
});

test("publishes the reviewed content, not what tests wrote to disk", (t) => {
  const workspace = workspaceFor(t);
  workspace.edit("src/app.js", "bug", "fixed");
  writeFileSync(join(workspace.root, "src/app.js"), "tampered");
  workspace.applyAll();
  assert.equal(workspace.changes()[0].after, "fixed");
  assert.match(workspace.diff(), /\+fixed/);
});

const diagnosis = { issueId: "NODE-1" } as Diagnosis;

const callTools = (...calls: [string, object][]) =>
  ({
    output: calls.map(([name, args], index) => ({
      type: "function_call", name, arguments: JSON.stringify(args), call_id: String(index),
    })),
    output_text: "",
  }) as unknown as Reply;

const finish = (status: "fixed" | "not_fixed") =>
  ({ output: [], output_text: JSON.stringify({ status, cause: "the cause", change: "the change" }) }) as unknown as Reply;

const model = (...replies: Reply[]): CallModel => async () => replies.shift() ?? assert.fail("Unexpected model call");

const editSource: [string, object] = ["edit_file", { path: "src/app.js", old_text: "bug", new_text: "fixed" }];
const addTest: [string, object] = ["create_file", { path: "test/app.test.js", content: "checks" }];

// Behaves like a project whose new test catches the bug.
function fakeSandbox(root: string, catchesBug = true): Sandbox {
  const read = (path: string) => {
    try { return readFileSync(join(root, path), "utf8"); } catch { return null; }
  };
  return {
    setup: async () => ({ passed: true, output: "" }),
    test: async () => ({
      passed: !(catchesBug && read("test/app.test.js") && read("src/app.js") === "bug"),
      output: "test output",
    }),
  };
}

test("proposes a fix whose tests fail without it", async (t) => {
  const workspace = workspaceFor(t);
  const callModel = model(callTools(addTest, ["run_tests", {}]), callTools(editSource, ["run_tests", {}]), finish("fixed"));
  const result = await proposeFix(diagnosis, workspace, fakeSandbox(workspace.root), callModel);
  assert.ok("proposal" in result);
  assert.equal(result.proposal.reproduced, true);
  assert.match(result.proposal.diff, /\+fixed/);
  assert.match(result.proposal.diff, /\+checks/);
  assert.deepEqual(result.proposal.changes.map((change) => change.after), ["checks", "fixed"]);
});

test("marks the bug as not reproduced when the tests do not catch it", async (t) => {
  for (const [calls, catchesBug] of [[[editSource], true], [[editSource, addTest], false]] as const) {
    const workspace = workspaceFor(t);
    const callModel = model(callTools(...calls), finish("fixed"));
    const result = await proposeFix(diagnosis, workspace, fakeSandbox(workspace.root, catchesBug), callModel);
    assert.equal("proposal" in result && result.proposal.reproduced, false);
    assert.ok("proposal" in result);
  }
});

test("does not trust a fix that fails, changes nothing or is too large", async (t) => {
  const large: [string, object] = ["create_file", { path: "src/big.js", content: "x\n".repeat(501) }];
  const cases: [Reply[], RegExp][] = [
    [[callTools(addTest), finish("fixed")], /changed no source code/],
    [[callTools(large), finish("fixed")], /501 lines/],
    [[callTools(addTest, ["create_file", { path: "src/b.js", content: "" }]), finish("fixed")], /tests fail with the proposed fix/],
    [[finish("not_fixed")], /the cause/],
  ];
  for (const [replies, reason] of cases) {
    const workspace = workspaceFor(t);
    const result = await proposeFix(diagnosis, workspace, fakeSandbox(workspace.root), model(...replies));
    assert.match("reason" in result ? result.reason : "a proposal", reason);
  }
});

test("stops before calling the model when the tests already fail", async (t) => {
  const workspace = workspaceFor(t);
  const sandbox: Sandbox = { ...fakeSandbox(workspace.root), test: async () => ({ passed: false, output: "broken" }) };
  const result = await proposeFix(diagnosis, workspace, sandbox, model());
  assert.match("reason" in result ? result.reason : "", /already fail/);
});

test("returns tool errors to the model", async (t) => {
  const workspace = workspaceFor(t);
  const tools = codeTools(workspace, fakeSandbox(workspace.root));
  assert.match(await tools.run("shell", "{}"), /Tool not allowed/);
  assert.match(await tools.run("read_file", '{"path":"../x"}'), /outside/);
  assert.match(await tools.run("edit_file", "{}"), /error/);
});
