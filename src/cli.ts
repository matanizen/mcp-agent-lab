#!/usr/bin/env node
/**
 * CLI (PR #5, external server PR #8):
 * `agentlab run --cases cases --threshold 1 [--json]`
 * `agentlab run --server "<command>" --cases ./cases [--env NAME] [--timeout ms]`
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
import { runExternalSuite, runHttpSuite } from "./mcp/external.js";

export interface CliOptions {
  readonly casesDir: string;
  readonly threshold: number;
  readonly json: boolean;
  readonly server?: string;
  readonly url?: string;
  readonly authEnv?: string;
  readonly envPassthrough: readonly string[];
  readonly timeoutMs?: number;
}

export function parseArgs(argv: readonly string[]): CliOptions {
  if (argv[0] !== "run")
    throw new Error("usage: agentlab run [--server \"<command>\" | --url <https://...>] --cases <dir> --threshold <0..1> [--env NAME] [--auth-env NAME] [--timeout ms] [--json]");
  let casesDir = "cases";
  let threshold = 1;
  let json = false;
  let server: string | undefined;
  let url: string | undefined;
  let authEnv: string | undefined;
  const envPassthrough: string[] = [];
  let timeoutMs: number | undefined;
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
    } else if (arg === "--server") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--server requires a command");
      server = value;
    } else if (arg === "--url") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--url requires a URL");
      url = value;
    } else if (arg === "--auth-env") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--auth-env requires a variable name");
      authEnv = value;
    } else if (arg === "--env") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--env requires a variable name");
      envPassthrough.push(value);
    } else if (arg === "--timeout") {
      const value = argv[++i];
      timeoutMs = Number(value);
      if (!value || value.startsWith("--") || !Number.isFinite(timeoutMs) || timeoutMs < 1)
        throw new Error(`--timeout must be positive milliseconds, got ${value}`);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  if (server !== undefined && url !== undefined)
    throw new Error("--server and --url are mutually exclusive");
  if (authEnv !== undefined && url === undefined)
    throw new Error("--auth-env requires --url");
  if (envPassthrough.length > 0 && server === undefined)
    throw new Error("--env/--timeout require --server");
  return { casesDir, threshold, json, envPassthrough, ...(server !== undefined ? { server } : {}), ...(url !== undefined ? { url } : {}), ...(authEnv !== undefined ? { authEnv } : {}), ...(timeoutMs !== undefined ? { timeoutMs } : {}) };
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
    if (options.url !== undefined) {
      const ext = await runHttpSuite(cases, {
        url: options.url,
        ...(options.authEnv !== undefined ? { authEnv: options.authEnv } : {}),
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      });
      const gate = evaluateGate(ext.report, options.threshold);
      if (options.json)
        console.log(JSON.stringify({ model: ext.modelKind, transport: "http", server: { name: ext.serverName, version: ext.serverVersion, tools: ext.toolNames }, report: ext.report, gate }, null, 2));
      else {
        console.log(`server: ${ext.serverName} ${ext.serverVersion} (${ext.toolNames.length} tools, http)`);
        console.log(ext.modelKind === "real"
          ? "model: real via env opt-in, engine cost cap applies"
          : "model: stub (harness proof against real server, not model quality)");
        console.log(formatReport(ext.report, gate));
      }
      return gate.pass ? 0 : 1;
    }
    if (options.server !== undefined) {
      const ext = await runExternalSuite(cases, {
        serverCommand: options.server,
        envPassthrough: options.envPassthrough,
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      });
      const gate = evaluateGate(ext.report, options.threshold);
      if (options.json)
        console.log(JSON.stringify({ model: ext.modelKind, server: { name: ext.serverName, version: ext.serverVersion, tools: ext.toolNames }, report: ext.report, gate }, null, 2));
      else {
        console.log(`server: ${ext.serverName} ${ext.serverVersion} (${ext.toolNames.length} tools)`);
        console.log(ext.modelKind === "real"
          ? "model: real via env opt-in, engine cost cap applies"
          : "model: stub (harness proof against real server, not model quality)");
        console.log(formatReport(ext.report, gate));
      }
      return gate.pass ? 0 : 1;
    }
    if (options.timeoutMs !== undefined)
      throw new Error("--timeout requires --server or --url");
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
