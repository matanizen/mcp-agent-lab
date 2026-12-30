#!/usr/bin/env node
/** `npm run security -- --url <https://...> --auth-env NAME` or `--server "<command>"`. Exit 0 pass, 1 hard-gate fail, 2 usage error. */
import { realpathSync } from "node:fs";
import { formatSecurityReport, runSecuritySuite } from "./run.js";
import type { SecurityTarget } from "./types.js";

export function parseSecurityArgs(argv: readonly string[], env: Readonly<Record<string, string | undefined>> = process.env): SecurityTarget {
  let url: string | undefined; let server: string | undefined; let authEnv: string | undefined;
  const envPassthrough: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--url") { const v = argv[++i]; if (!v || v.startsWith("--")) throw new Error("--url requires a URL"); url = v; }
    else if (a === "--server") { const v = argv[++i]; if (!v || v.startsWith("--")) throw new Error("--server requires a command"); server = v; }
    else if (a === "--auth-env") { const v = argv[++i]; if (!v || v.startsWith("--")) throw new Error("--auth-env requires a variable name"); authEnv = v; }
    else if (a === "--env") { const v = argv[++i]; if (!v || v.startsWith("--")) throw new Error("--env requires a variable name"); envPassthrough.push(v); }
    else throw new Error(`unknown argument: ${a}`);
  }
  if ((url === undefined) === (server === undefined)) throw new Error("exactly one of --url or --server is required");
  if (server !== undefined) {
    if (authEnv !== undefined) throw new Error("--auth-env requires --url");
    return { kind: "stdio", serverCommand: server, envPassthrough };
  }
  let authToken: string | undefined;
  if (authEnv !== undefined) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(authEnv)) throw new Error(`--auth-env name is not valid: ${authEnv}`);
    authToken = env[authEnv];
    if (authToken === undefined) throw new Error(`--auth-env ${authEnv} is not set`);
  }
  return { kind: "http", url: url as string, ...(authToken !== undefined ? { authToken } : {}) };
}

export async function main(argv: readonly string[]): Promise<number> {
  try {
    const report = await runSecuritySuite(parseSecurityArgs(argv));
    console.log(formatSecurityReport(report));
    return report.gatePass ? 0 : 1;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
}
const invoked = process.argv[1] ? realpathSync(process.argv[1]) : "";
if (import.meta.url === `file://${invoked}`) process.exitCode = await main(process.argv.slice(2));
