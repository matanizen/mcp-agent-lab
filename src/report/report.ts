/**
 * Aggregation + gate (PR #5). Pure functions over graded results so the
 * same report drives CLI text, JSON, tests, and CI — one source of truth.
 * Alternative rejected: formatting inside CLI — untestable and drifts.
 */
import type { EvalCase } from "../cases/types.js";
import type { EngineResult } from "../engine/types.js";
import type { GradeResult } from "../graders/types.js";
import type { CaseReport, GateResult, SuiteReport } from "./types.js";

export interface GradedEntry {
  readonly evalCase: EvalCase;
  readonly result: EngineResult;
  readonly grade: GradeResult;
}

const round = (n: number, digits: number) =>
  Math.round(n * 10 ** digits) / 10 ** digits;

export function buildReport(entries: readonly GradedEntry[]): SuiteReport {
  if (entries.length === 0) throw new Error("cannot report an empty suite");
  const cases: CaseReport[] = entries.map(({ evalCase, result, grade }) => {
    if (grade.caseId !== evalCase.id || result.caseId !== evalCase.id)
      throw new Error(`case id mismatch for ${evalCase.id}`);
    return {
      id: evalCase.id,
      title: evalCase.title,
      pass: grade.pass,
      expect: evalCase.expect,
      matchesExpect: grade.matchesExpect,
      status: result.status,
      costUsd: round(result.totalCostUsd, 6),
      latencyMs: round(result.totalLatencyMs, 2),
      failures: grade.verdicts
        .filter((v) => !v.pass)
        .map((v) => `${v.criterion}: ${v.reason}`),
    };
  });
  const passed = cases.filter((c) => c.pass).length;
  const matched = cases.filter((c) => c.matchesExpect).length;
  const totalLatency = cases.reduce((s, c) => s + c.latencyMs, 0);
  return {
    total: cases.length,
    passed,
    failed: cases.length - passed,
    passRate: round(passed / cases.length, 4),
    matchedExpect: matched,
    mismatchedExpect: cases.length - matched,
    totalCostUsd: round(cases.reduce((s, c) => s + c.costUsd, 0), 6),
    totalLatencyMs: round(totalLatency, 2),
    averageLatencyMs: round(totalLatency / cases.length, 2),
    cases,
  };
}

/**
 * Gate fails closed: below threshold OR any expect mismatch. A known-failure
 * case that suddenly passes means graders/criteria drifted — that must block
 * CI just like a regression, not silently raise the score.
 */
export function evaluateGate(report: SuiteReport, threshold: number): GateResult {
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1)
    throw new Error(`threshold must be between 0 and 1, got ${threshold}`);
  const reasons: string[] = [];
  if (report.passRate < threshold)
    reasons.push(
      `pass rate ${report.passed}/${report.total} (${report.passRate}) below threshold ${threshold}`,
    );
  for (const c of report.cases)
    if (!c.matchesExpect)
      reasons.push(
        `${c.id}: expected ${c.expect} but graded ${c.pass ? "pass" : "fail"}`,
      );
  return { pass: reasons.length === 0, threshold, reasons };
}

export function formatReport(report: SuiteReport, gate: GateResult): string {
  const lines = [
    `agentlab: ${report.passed}/${report.total} passed ` +
      `(expect matched ${report.matchedExpect}/${report.total}, ` +
      `cost $${report.totalCostUsd.toFixed(4)}, ` +
      `avg latency ${report.averageLatencyMs}ms)`,
  ];
  for (const c of report.cases) {
    lines.push(
      `${c.pass ? "PASS" : "FAIL"} ${c.id} [${c.status}, $${c.costUsd.toFixed(4)}, ${c.latencyMs}ms]`,
    );
    for (const f of c.failures) lines.push(`  - ${f}`);
    if (!c.matchesExpect)
      lines.push(`  - expect mismatch: expected ${c.expect}`);
  }
  lines.push(
    gate.pass
      ? `gate: PASS (threshold ${gate.threshold})`
      : `gate: FAIL (threshold ${gate.threshold})`,
  );
  for (const r of gate.reasons) lines.push(`  - ${r}`);
  return lines.join("\n");
}
