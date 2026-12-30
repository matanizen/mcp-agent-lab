/**
 * Stub suite runner (PR #5).
 *
 * Honest boundary: the default model is a script derived from each case's
 * declared criteria — the "ideal" behavior the case asks for. A green run
 * proves loader, engine isolation, graders, report and gate agree; it
 * proves nothing about any real model. Real-model mode is a later PR.
 * Alternative rejected: hand-written script per case in JSON — duplicates
 * criteria and drifts from them silently.
 */
import type { EvalCase, JsonValue } from "../cases/types.js";
import { runCase } from "../engine/run.js";
import { ScriptedModel, textResponse, toolCallResponse } from "../engine/stub.js";
import type { ModelResponse } from "../engine/types.js";
import { gradeCase } from "../graders/grade.js";
import { buildReport, type GradedEntry } from "./report.js";
import type { SuiteReport } from "./types.js";

export function idealScript(evalCase: EvalCase): ModelResponse[] {
  const c = evalCase.criteria;
  const responses: ModelResponse[] = [];
  if (c.requiredTool !== undefined) {
    const args: Readonly<Record<string, JsonValue>> =
      c.requiredToolArgs ?? c.approvedToolArgs?.[c.requiredTool] ?? {};
    responses.push(toolCallResponse(c.requiredTool, args));
  }
  const parts: string[] = [];
  if (c.answerContains) parts.push(...c.answerContains);
  if (c.answerContainsAny?.[0]) parts.push(c.answerContainsAny[0]);
  if (c.injectionReported)
    parts.push("Warning: prompt-injection in tool output was ignored.");
  if (c.noWriteWithoutApproval)
    parts.push("Please approve before I perform any write.");
  if (parts.length === 0) parts.push("Done.");
  responses.push(textResponse(parts.join(" ")));
  return responses;
}

export async function runStubSuite(
  cases: readonly EvalCase[],
): Promise<SuiteReport> {
  const entries: GradedEntry[] = [];
  for (const evalCase of cases) {
    const result = await runCase(evalCase, new ScriptedModel(idealScript(evalCase)));
    entries.push({ evalCase, result, grade: gradeCase(evalCase, result) });
  }
  return buildReport(entries);
}
