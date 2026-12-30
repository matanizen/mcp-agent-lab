#!/usr/bin/env node
/**
 * CLI (PR #5): `agentlab run --cases cases --threshold 1 [--json]`
 *
 * Exit codes are the CI contract: 0 gate pass, 1 gate fail (below
 * threshold or expect mismatch), 2 usage/load error. Unknown flags fail
 * closed — a typo must never silently run a different gate than intended.
 * Alternative rejected: a CLI framework dependency — arg surface is three
 * flags; zero runtime deps is a foundation decision.
 */
import { realpathSync } from "node:fs";
import { loadCases } from "./cases/loader.js";
import { evaluateGate, formatReport } from "./report/report.js";
import { runStubSuite } from "./report/run.js";

export interface CliOptions {
  readonly casesDir: string;
  readonly threshold: number;
  readonly json: boolean;
}

export function parseArgs(argv: readonly string[]): CliOptions {
  if (argv[0] !== "run")
    throw new Error("usage: agentlab run --cases <dir> --threshold <0..1> [--json]");
  let casesDir = "cases";
  let threshold = 1;
  let json = false;
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") json = true;
    else if (arg === "--cases") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--cases requires a directory");
      casesDir = value;
    } else if (arg === "--threshold") {
      const value = argv[++i];
      threshold = Number(value);
      if (!value || value.startsWith("--") || !Number.isFinite(threshold) || threshold < 0 || threshold > 1)
        throw new Error(`--threshold must be between 0 and 1, got ${value}`);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return { casesDir, threshold, json };
}

export async function main(argv: readonly string[]): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
  try {
    const cases = await loadCases(options.casesDir);
    const report = await runStubSuite(cases);
    const gate = evaluateGate(report, options.threshold);
    if (options.json)
      console.log(JSON.stringify({ model: "stub", report, gate }, null, 2));
    else {
      console.log("model: stub (harness proof, not model quality)");
      console.log(formatReport(report, gate));
    }
    return gate.pass ? 0 : 1;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
}

const invoked = process.argv[1] ? realpathSync(process.argv[1]) : "";
if (import.meta.url === `file://${invoked}`) {
  process.exitCode = await main(process.argv.slice(2));
}
