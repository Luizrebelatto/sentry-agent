import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candidate, Report } from "../diagnosis/schema.js";
import type { CallModel } from "../llm/openai.js";
import type { Toolbox } from "../tools/index.js";
import { fix } from "./fix.js";

type Reply = Awaited<ReturnType<CallModel>>;

const URL = "https://acme.sentry.io/issues/NODE-1";
const toolbox: Toolbox = {
  definitions: [],
  run: async () => `NODE-1 TypeError ${URL}\nNODE-12 RangeError https://acme.sentry.io/issues/NODE-12`,
};

const search = {
  output: [{ type: "function_call", name: "search_issues", arguments: "{}", call_id: "1" }],
  output_text: "",
} as unknown as Reply;

const say = (text: string) => ({ output: [], output_text: text }) as Reply;

const report = (value: Partial<Report>) =>
  say(JSON.stringify({ status: "found", message: "msg", candidates: [], diagnosis: null, ...value }));

const found = (issueId = "NODE-1", issueUrl = URL) =>
  report({
    diagnosis: {
      issueId,
      issueUrl,
      title: "Crash",
      summary: "It crashes",
      evidence: ["TypeError"],
      likelyCause: "Missing user",
      suspectFiles: [{ path: "src/profile.ts", line: 42, function: null }],
      confidence: "high",
    },
  });

const candidates: Candidate[] = [
  { issueId: "NODE-1", title: "TypeError", reason: "a" },
  { issueId: "NODE-12", title: "RangeError", reason: "b" },
];

function fakeModel(...replies: Reply[]) {
  const inputs: string[] = [];
  const callModel: CallModel = async (_instructions, input) => {
    inputs.push(JSON.stringify(input));
    const reply = replies.shift();
    if (!reply) throw new Error("Unexpected model call");
    return reply;
  };
  return { callModel, inputs };
}

test("searches Sentry and returns a diagnosis", async () => {
  const { callModel, inputs } = fakeModel(search, found());
  assert.equal((await fix("crash", toolbox, callModel))?.issueId, "NODE-1");
  assert.match(inputs[1], /function_call_output/);
});

test("stops when nothing matches", async () => {
  const { callModel } = fakeModel(search, report({ status: "not_found" }));
  assert.equal(await fix("crash", toolbox, callModel), null);
});

test("diagnoses the candidate the user chose", async () => {
  const { callModel, inputs } = fakeModel(search, report({ status: "ambiguous", candidates }), found());
  assert.equal((await fix("crash", toolbox, callModel, async (list) => list[0]))?.issueId, "NODE-1");
  assert.match(inputs[2], /The user chose NODE-1\./);
});

test("stops when the user chooses nothing", async () => {
  const { callModel } = fakeModel(search, report({ status: "ambiguous", candidates }));
  assert.equal(await fix("crash", toolbox, callModel, async () => null), null);
});

test("rejects a diagnosis of a different issue than the chosen one", async () => {
  const { callModel } = fakeModel(search, report({ status: "ambiguous", candidates }), found());
  await assert.rejects(fix("crash", toolbox, callModel, async (list) => list[1]), /Expected a diagnosis/);
});

test("rejects IDs and links that Sentry did not return", async () => {
  // "NODE" is part of a real ID, but is not one itself.
  for (const reply of [found("NODE-99"), found("NODE"), found("NODE-1", "https://evil.example/NODE-1")]) {
    await assert.rejects(fix("crash", toolbox, fakeModel(search, reply).callModel), /did not return/);
  }
});

test("rejects malformed and incomplete reports", async () => {
  await assert.rejects(fix("crash", toolbox, fakeModel(say("oops")).callModel), /valid diagnosis/);
  await assert.rejects(fix("crash", toolbox, fakeModel(report({})).callModel), /no diagnosis/);
});

test("fails when the step limit is reached", async () => {
  const { callModel } = fakeModel(...Array<Reply>(10).fill(search));
  await assert.rejects(fix("crash", toolbox, callModel), /Stopped after 10 steps/);
});
