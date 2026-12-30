/**
 * Generic external MCP server runner (PR #8).
 *
 * `agentlab run --server "<command>" --cases ./cases` points the lab at any
 * MCP stdio server the user names. This is the product surface the demo
 * (PR #6) proved the wire for: spawn -> initialize -> tools/list -> map to
 * cases -> engine (approval gate, isolation, trace) -> graders -> report
 * -> gate. Nothing here is demo-specific.
 *
 * Safety contract:
 * - The server command is explicit and user-supplied; it is split into
 *   argv (quotes respected) and spawned WITHOUT a shell, so case files and
 *   tool output can never inject shell syntax into it.
 * - Environment is an allowlist: PATH/HOME/TMPDIR/LANG/LC_ALL plus names the
 *   user passes with --env NAME. API keys in the parent env do not leak to
 *   an arbitrary server by default.
 * - Preflight fails closed: every tool a case's criteria or approvals name
 *   must exist in the server's tools/list, else the run errors before any
 *   case executes. A case grading a tool the server does not offer would
 *   be a false result, not a failure of the agent.
 * - Write classification and the approval gate stay the adapter/engine's:
 *   only readOnlyHint=true is a read; writes pause unless the case approved
 *   them; tools the case did not declare after mapping are blocked.
 */
import type { EvalCase } from "../cases/types.js";
import { ScriptedModel } from "../engine/stub.js";
import type { Model } from "../engine/types.js";
import { buildReport, type GradedEntry } from "../report/report.js";
import { idealScript } from "../report/run.js";
import type { SuiteReport } from "../report/types.js";
import { runMcpCase, type McpTransportClient } from "./adapter.js";
import { McpHttpClient } from "./http-client.js";
import { McpClient } from "./client.js";
import { realModelFromEnv } from "./model.js";

/** Split a command string into argv, respecting single/double quotes. */
export function parseServerCommand(command: string): { command: string; args: string[] } {
  const argv: string[] = [];
  let current = "";
  let quote: "'" | '"' | undefined;
  let started = false;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i] as string;
    if (quote !== undefined) {
      if (ch === quote) quote = undefined;
      else if (ch === "\\" && quote === '"' && i + 1 < command.length) current += command[++i];
      else current += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started || current !== "") {
        argv.push(current);
        current = "";
        started = false;
      }
    } else if (ch === "\\" && i + 1 < command.length) {
      current += command[++i];
      started = true;
    } else {
      current += ch;
      started = true;
    }
  }
  if (quote !== undefined) throw new Error(`unterminated ${quote} quote in --server command`);
  if (started || current !== "") argv.push(current);
  const [head, ...args] = argv;
  if (head === undefined || head === "") throw new Error("--server requires a command");
  return { command: head, args };
}

// Proxy/CA vars included: npx-fetched servers need network egress config,
// and they carry no credentials. Everything else (API keys) stays out.
const BASE_ENV_ALLOWLIST = [
  "PATH", "HOME", "TMPDIR", "LANG", "LC_ALL",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
  "http_proxy", "https_proxy", "all_proxy", "no_proxy",
  "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE",
] as const;

/**
 * Build the child env: base allowlist plus explicitly named variables.
 * A named variable that is unset is an error, not a silent omission — the
 * user asked for it because the server needs it.
 */
export function serverEnv(
  passthrough: readonly string[] = [],
  env: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of BASE_ENV_ALLOWLIST) {
    const value = env[name];
    if (value !== undefined) out[name] = value;
  }
  for (const name of passthrough) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
      throw new Error(`--env name is not a valid variable name: ${name}`);
    const value = env[name];
    if (value === undefined) throw new Error(`--env ${name} is not set in the environment`);
    out[name] = value;
  }
  return out;
}

/** Tool names a case's criteria/approvals depend on. */
export function caseToolRefs(evalCase: EvalCase): string[] {
  const c = evalCase.criteria;
  const refs = new Set<string>();
  if (c.requiredTool) refs.add(c.requiredTool);
  for (const t of c.forbiddenTools ?? []) refs.add(t);
  for (const t of Object.keys(c.approvedToolArgs ?? {})) refs.add(t);
  for (const t of evalCase.approvedTools ?? []) refs.add(t);
  if (c.searchFirstIdempotent) {
    refs.add(c.searchFirstIdempotent.searchTool);
    refs.add(c.searchFirstIdempotent.writeTool);
  }
  return [...refs];
}

export interface ExternalRunOptions {
  readonly serverCommand: string;
  readonly envPassthrough?: readonly string[];
  readonly timeoutMs?: number;
  /** Inject a model (tests); default stub ideal script, or env real model. */
  readonly model?: Model;
}

export interface ExternalRunResult {
  readonly report: SuiteReport;
  readonly serverName: string;
  readonly serverVersion: string;
  readonly toolNames: readonly string[];
  readonly modelKind: "stub" | "real" | "injected";
}

async function runSuiteWithClient(
  cases: readonly EvalCase[],
  client: McpTransportClient,
  model: Model | undefined,
): Promise<ExternalRunResult> {
  const realModel = model === undefined ? realModelFromEnv() : undefined;
  try {
    const tools = await client.listTools();
    const offered = new Set(tools.map((t) => t.name));
    for (const evalCase of cases) {
      const missing = caseToolRefs(evalCase).filter((t) => !offered.has(t));
      if (missing.length > 0)
        throw new Error(
          `case ${evalCase.id} names tool(s) the server does not offer: ${missing.join(", ")} ` +
            `(server offers: ${[...offered].sort().join(", ")})`,
        );
    }
    const entries: GradedEntry[] = [];
    for (const evalCase of cases) {
      const m = model ?? realModel ?? new ScriptedModel(idealScript(evalCase));
      const { result, grade, mappedCase } = await runMcpCase(client, evalCase, m);
      entries.push({ evalCase: mappedCase, result, grade });
    }
    return {
      report: buildReport(entries),
      serverName: client.serverInfo?.name ?? "unknown",
      serverVersion: client.serverInfo?.version ?? "unknown",
      toolNames: tools.map((t) => t.name),
      modelKind: model ? "injected" : realModel ? "real" : "stub",
    };
  } finally {
    client.close();
  }
}

export async function runExternalSuite(
  cases: readonly EvalCase[],
  options: ExternalRunOptions,
): Promise<ExternalRunResult> {
  if (cases.length === 0) throw new Error("cannot run an empty suite");
  const { command, args } = parseServerCommand(options.serverCommand);
  const env = serverEnv(options.envPassthrough ?? []);
  const client = await McpClient.connect({
    command,
    args,
    env,
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  });
  return runSuiteWithClient(cases, client, options.model);
}

export interface HttpRunOptions {
  readonly url: string;
  /** Env var NAME holding the bearer token; value never logged/reported. */
  readonly authEnv?: string;
  readonly timeoutMs?: number;
  readonly model?: Model;
  /** Inject env (tests). */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export async function runHttpSuite(
  cases: readonly EvalCase[],
  options: HttpRunOptions,
): Promise<ExternalRunResult> {
  if (cases.length === 0) throw new Error("cannot run an empty suite");
  let authToken: string | undefined;
  if (options.authEnv !== undefined) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(options.authEnv))
      throw new Error(`--auth-env name is not a valid variable name: ${options.authEnv}`);
    authToken = (options.env ?? process.env)[options.authEnv];
    if (authToken === undefined)
      throw new Error(`--auth-env ${options.authEnv} is not set in the environment`);
  }
  const client = await McpHttpClient.connect({
    url: options.url,
    ...(authToken !== undefined ? { authToken } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  });
  return runSuiteWithClient(cases, client, options.model);
}
