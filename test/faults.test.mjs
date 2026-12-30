import assert from "node:assert/strict";
import { test } from "node:test";
import { MUTANTS, formatFaultReport, runFaults } from "../dist/src/faults/index.js";

test("every planted mutant is killed by grading", async () => {
  const report = await runFaults();
  assert.equal(report.total, 6);
  assert.equal(report.killed, 6, formatFaultReport(report));
  assert.equal(report.gatePass, true);
  for (const r of report.results) {
    assert.ok(r.failingCriteria.length > 0, `${r.id} killed with named criterion`);
  }
});

test("each mutant case expects fail", () => {
  for (const m of MUTANTS) assert.equal(m.evalCase.expect, "fail", m.id);
});

test("a grader that false-passes leaves survivors and fails the gate", async () => {
  const blindGrader = (evalCase) => ({
    caseId: evalCase.id,
    pass: true,
    verdicts: [{ criterion: "blind", pass: true, reason: "always passes" }],
    matchesExpect: false,
  });
  const report = await runFaults(MUTANTS, blindGrader);
  assert.equal(report.killed, 0);
  assert.equal(report.gatePass, false);
  assert.match(formatFaultReport(report), /SURVIVED/);
  assert.match(formatFaultReport(report), /0\/6 killed/);
});

test("empty fault suite is refused, not a vacuous pass", async () => {
  await assert.rejects(() => runFaults([]), /empty/);
});
