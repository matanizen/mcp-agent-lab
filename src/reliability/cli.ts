#!/usr/bin/env node
/** `npm run reliability -- --url <https://...> --auth-env NAME [--threshold 0.9] [--latency-budget-ms 2000]` or `--server "<command>"`. Exit 0 pass, 1 gate fail, 2 usage. */
import { realpathSync } from "node:fs";
import { formatReliabilityReport, runReliabilitySuite } from "./run.js";
import type { ReliabilityTarget } from "./types.js";

export function parseReliabilityArgs(argv: readonly string[], env: Readonly<Record<string, string | undefined>> = process.env): ReliabilityTarget {
  let url: string | undefined; let server: string | undefined; let authEnv: string | undefined;
  let threshold: number | undefined; let latencyBudgetMs: number | undefined;
  const envPassthrough: string[] = [];
  const need = (i: number, flag: string): string => { const v = argv[i + 1]; if (!v || v.startsWith("--")) throw new Error(`${flag} requires a value`); return v; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "--url") url = need(i++, a);
    else if (a === "--server") server = need(i++, a);
    else if (a === "--auth-env") authEnv = need(i++, a);
    else if (a === "--env") envPassthrough.push(need(i++, a));
    else if (a === "--threshold") { threshold = Number(need(i++, a)); if (!(threshold > 0 && threshold <= 1)) throw new Error("--threshold must be in (0,1]"); }
    else if (a === "--latency-budget-ms") { latencyBudgetMs = Number(need(i++, a)); if (!(latencyBudgetMs > 0)) throw new Error("--latency-budget-ms must be positive"); }
    else throw new Error(`unknown argument: ${a}`);
  }
  if ((url === undefined) === (server === undefined)) throw new Error("exactly one of --url or --server is required");
  const common = { ...(threshold !== undefined ? { threshold } : {}), ...(latencyBudgetMs !== undefined ? { latencyBudgetMs } : {}) };
  if (server !== undefined) {
    if (authEnv !== undefined) throw new Error("--auth-env requires --url");
    return { kind: "stdio", serverCommand: server, envPassthrough, ...common };
  }
  let authToken: string | undefined;
  if (authEnv !== undefined) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(authEnv)) throw new Error(`--auth-env name is not valid: ${authEnv}`);
    authToken = env[authEnv];
    if (authToken === undefined) throw new Error(`--auth-env ${authEnv} is not set`);
  }
  return { kind: "http", url: url as string, ...(authToken !== undefined ? { authToken } : {}), ...common };
}

export async function main(argv: readonly string[]): Promise<number> {
  try {
    const report = await runReliabilitySuite(parseReliabilityArgs(argv));
    console.log(formatReliabilityReport(report));
    return report.gatePass ? 0 : 1;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
}
const invoked = process.argv[1] ? realpathSync(process.argv[1]) : "";
if (import.meta.url === `file://${invoked}`) process.exitCode = await main(process.argv.slice(2));
