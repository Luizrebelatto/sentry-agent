import { diagnose } from "../diagnosis/diagnose.js";
import type { Candidate, Diagnosis } from "../diagnosis/schema.js";
import type { CallModel } from "../llm/openai.js";
import type { Toolbox } from "../tools/index.js";
import { ask } from "../ui/ask.js";
import { renderAnswer, renderCandidates, renderDiagnosis } from "../ui/render.js";

// Returns null when the bug could not be matched to a Sentry error.
export async function fix(
  bug: string,
  toolbox: Toolbox,
  callModel: CallModel,
  choose: (candidates: Candidate[]) => Promise<Candidate | null> = askUser,
): Promise<Diagnosis | null> {
  let { outcome, history } = await diagnose(bug, toolbox, callModel);

  if (outcome.status === "ambiguous") {
    console.log(renderCandidates(outcome.message, outcome.candidates));
    const chosen = await choose(outcome.candidates);
    if (!chosen) {
      console.log(renderAnswer("No issue chosen. Run it again with the issue ID in the description."));
      return null;
    }
    const request = `The user chose ${chosen.issueId}. Diagnose that issue.`;
    ({ outcome } = await diagnose(request, toolbox, callModel, history));
    if (outcome.status === "found" && outcome.diagnosis.issueId !== chosen.issueId) {
      throw new Error(`Expected a diagnosis of ${chosen.issueId}, got ${outcome.diagnosis.issueId}.`);
    }
  }

  if (outcome.status !== "found") {
    console.log(renderAnswer(`## No diagnosis\n${outcome.message}`));
    return null;
  }
  console.log(renderDiagnosis(outcome.diagnosis));
  return outcome.diagnosis;
}

async function askUser(candidates: Candidate[]): Promise<Candidate | null> {
  const answer = await ask(`Which one? (1-${candidates.length}, empty to quit) `);
  return candidates[Number(answer) - 1] ?? null;
}
