import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  buildReport, evaluateGate, formatReport, loadCases, runStubSuite,
} from "../dist/src/index.js";
import { parseArgs } from "../dist/src/cli.js";

const exec = promisify(execFile);
const cli = new URL("../dist/src/cli.js", import.meta.url).pathname;

test("stub suite aggregates X/Y, cost, latency, named failures", async () => {
  const report = await runStubSuite(await loadCases("cases"));
  assert.equal(report.total, 3);
  assert.equal(report.passed, 3);
  assert.equal(report.passRate, 1);
  assert.equal(report.mismatchedExpect, 0);
  assert.ok(report.totalCostUsd > 0);
  assert.ok(report.averageLatencyMs >= 0);
  assert.match(formatReport(report, evaluateGate(report, 1)), /3\/3 passed/);
});

test("gate fails below threshold and on expect mismatch", async () => {
  const report = await runStubSuite(await loadCases("cases"));
  const doctored = { ...report, passed: 2, failed: 1, passRate: 0.6667 };
  assert.equal(evaluateGate(doctored, 1).pass, false);
  assert.equal(evaluateGate(doctored, 0.5).pass, true);
  const mismatch = {
    ...report,
    cases: report.cases.map((c, i) =>
      i === 0 ? { ...c, expect: "fail", matchesExpect: false } : c),
  };
  const gate = evaluateGate(mismatch, 0);
  assert.equal(gate.pass, false);
  assert.match(gate.reasons.join(" "), /expected fail/);
  assert.throws(() => evaluateGate(report, 1.5), /between 0 and 1/);
  assert.throws(() => buildReport([]), /empty suite/);
});

test("CLI exit codes: 0 pass, 1 gate fail, 2 usage/load error", async () => {
  const ok = await exec("node", [cli, "run", "--cases", "cases", "--threshold", "1"]);
  assert.match(ok.stdout, /gate: PASS/);
  const json = await exec("node", [cli, "run", "--json"]);
  assert.equal(JSON.parse(json.stdout).report.passed, 3);

  const dir = await mkdtemp(path.join(tmpdir(), "agentlab-"));
  await writeFile(path.join(dir, "known-fail.json"), JSON.stringify({
    id: "known-fail", title: "t", task: "t",
    tools: [{ name: "read_x", description: "d", inputSchema: {}, result: {} }],
    criteria: { requiredTool: "read_x" }, expect: "fail",
  }));
  await assert.rejects(
    exec("node", [cli, "run", "--cases", dir]),
    (err) => err.code === 1 && /expect mismatch/.test(err.stdout),
  );
  await assert.rejects(
    exec("node", [cli, "run", "--bogus"]),
    (err) => err.code === 2,
  );
  await assert.rejects(
    exec("node", [cli, "run", "--cases", "/nonexistent-dir-xyz"]),
    (err) => err.code === 2,
  );
  assert.throws(() => parseArgs(["run", "--threshold", "2"]), /between 0 and 1/);
  assert.throws(() => parseArgs(["run", "--cases", "--json"]), /requires a directory/);
});
