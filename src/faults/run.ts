/**
 * Fault-injection runner + mutation gate (PR #7).
 *
 * Score is killed/total. The gate passes only at 100%: one surviving
 * mutant means a grader false-passes a known failure, which is exactly
 * the regression this layer exists to catch. `npm run faults` exits 1
 * on any survivor so CI can enforce it mechanically.
 */
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import { runCase } from "../engine/run.js";
import { gradeCase } from "../graders/grade.js";
import type { GradeResult } from "../graders/types.js";
import { MUTANTS, type Mutant } from "./mutants.js";

export interface MutantResult {
  readonly id: string;
  readonly fault: string;
  readonly killed: boolean;
  readonly failingCriteria: readonly string[];
}

export interface FaultReport {
  readonly killed: number;
  readonly total: number;
  readonly gatePass: boolean;
  readonly results: readonly MutantResult[];
}

type GradeFn = typeof gradeCase;

export async function runFaults(
  mutants: readonly Mutant[] = MUTANTS,
  grade: GradeFn = gradeCase,
): Promise<FaultReport> {
  if (mutants.length === 0) {
    throw new Error("fault suite is empty; an empty mutation gate proves nothing");
  }
  const results: MutantResult[] = [];
  for (const mutant of mutants) {
    const engineResult = await runCase(mutant.evalCase, mutant.makeModel());
    const graded: GradeResult = grade(mutant.evalCase, engineResult);
    results.push({
      id: mutant.id,
      fault: mutant.fault,
      // Killed means grading failed the known-bad behavior. A mutant the
      // engine merely blocked still fails its case criteria (required
      // tool/answer never landed), so it cannot pass by accident.
      killed: !graded.pass && graded.matchesExpect,
      failingCriteria: graded.verdicts.filter((v) => !v.pass).map((v) => v.criterion),
    });
  }
  const killed = results.filter((r) => r.killed).length;
  return { killed, total: results.length, gatePass: killed === results.length, results };
}

export function formatFaultReport(report: FaultReport): string {
  const lines = report.results.map(
    (r) =>
      `${r.killed ? "KILLED  " : "SURVIVED"} ${r.id} — ${r.fault}` +
      (r.failingCriteria.length > 0 ? ` [failed: ${r.failingCriteria.join(", ")}]` : ""),
  );
  lines.push(
    `mutation score: ${report.killed}/${report.total} killed`,
    `gate: ${report.gatePass ? "PASS" : "FAIL (surviving mutant = grader false-pass)"}`,
  );
  return lines.join("\n");
}

async function main(): Promise<void> {
  const report = await runFaults();
  console.log(formatFaultReport(report));
  process.exitCode = report.gatePass ? 0 : 1;
}

const invoked = process.argv[1];
if (
  invoked !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(invoked)).href
) {
  await main();
}
