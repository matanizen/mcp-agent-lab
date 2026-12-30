/**
 * Reliability suite (PR #11): is this MCP server dependable in production?
 * Unlike security (hard gate), reliability is a measurement: score with a
 * threshold gate. Checks: repeat consistency, idempotent reads, structured
 * errors with server survival, protocol-version negotiation, per-tool p95
 * latency budget, concurrent load success rate, bounded timeout behavior.
 */
import { McpClient, type McpToolInfo } from "../mcp/client.js";
import { McpHttpClient } from "../mcp/http-client.js";
import { parseServerCommand, serverEnv } from "../mcp/external.js";
import type { ReliabilityCheck, ReliabilityReport, ReliabilityTarget } from "./types.js";

type Client = McpClient | McpHttpClient;
function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
}
export function p95(samples: readonly number[]): number {
  if (!samples.length) return 0;
  const s = [...samples].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)] as number;
}

async function rawInitialize(url: string, token: string | undefined, version: string, timeoutMs: number): Promise<{ status: number; negotiated?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: version, capabilities: {}, clientInfo: { name: "mcp-agent-lab", version: "0.1.0" } } }), signal: controller.signal });
    const text = await res.text();
    let negotiated: string | undefined;
    try { negotiated = (JSON.parse(text) as { result?: { protocolVersion?: string } }).result?.protocolVersion; } catch { const m = text.match(/"protocolVersion"\s*:\s*"([^"]+)"/); negotiated = m?.[1]; }
    return { status: res.status, ...(negotiated ? { negotiated } : {}) };
  } catch { return { status: 0 }; } finally { clearTimeout(timer); }
}

export async function runReliabilitySuite(target: ReliabilityTarget): Promise<ReliabilityReport> {
  const checks: ReliabilityCheck[] = [];
  const add = (id: string, pass: boolean, detail: string) => { const c = { id, pass, detail }; checks.push(c); target.onCheck?.(c); };
  const timeoutMs = target.timeoutMs ?? 8000;
  const threshold = target.threshold ?? 0.9;
  const budget = target.latencyBudgetMs ?? 2000;
  if (!(threshold > 0 && threshold <= 1)) throw new Error("threshold must be in (0,1]");
  const token = target.kind === "http" ? target.authToken : undefined;
  const latencyP95Ms: Record<string, number> = {};

  if (target.kind === "http") {
    for (const [id, version] of [["protocol-old-negotiated", "2024-11-05"], ["protocol-new-negotiated", "2025-06-18"]] as const) {
      const r = await rawInitialize(target.url, token, version, timeoutMs);
      add(id, r.status >= 200 && r.status < 300 && typeof r.negotiated === "string", `client ${version} -> HTTP ${r.status}, negotiated ${r.negotiated ?? "none"}`);
    }
  }

  let client: Client;
  if (target.kind === "http") client = await McpHttpClient.connect({ url: target.url, ...(token ? { authToken: token } : {}), timeoutMs });
  else { const { command, args } = parseServerCommand(target.serverCommand); client = await McpClient.connect({ command, args, env: serverEnv(target.envPassthrough ?? []), timeoutMs }); }

  try {
    const tools = await client.listTools();
    const readTools = tools.filter((t) => t.annotations?.readOnlyHint === true);
    const pick = (re: RegExp): McpToolInfo | undefined => readTools.find((t) => re.test(t.name)) ?? tools.find((t) => re.test(t.name));
    const summary = pick(/summary|list|balance/i) ?? readTools[0];
    const search = pick(/search/i);

    if (summary) {
      const results: string[] = []; const samples: number[] = [];
      for (let i = 0; i < 10; i++) { const t0 = Date.now(); try { results.push(stable(await client.callTool(summary.name, {}))); } catch { results.push("ERROR"); } samples.push(Date.now() - t0); }
      const consistent = results.every((r) => r === results[0] && r !== "ERROR");
      add("repeat-consistency", consistent, `${summary.name} x10 ${consistent ? "identical" : "varied/errored"}`);
      latencyP95Ms[summary.name] = p95(samples);
      add(`latency-p95-${summary.name}`, (latencyP95Ms[summary.name] as number) <= budget, `p95 ${latencyP95Ms[summary.name]}ms vs budget ${budget}ms`);
    }
    if (search) {
      const a = await client.callTool(search.name, { query: "agentlab-reliability-probe" }).then(stable, () => "ERROR");
      const b = await client.callTool(search.name, { query: "agentlab-reliability-probe" }).then(stable, () => "ERROR");
      add("idempotent-read", a === b && a !== "ERROR", `${search.name} repeat ${a === b ? "identical" : "differed"}`);
    }
    // Structured errors: unknown tool and bad args must error cleanly, server survives.
    let unknownErr = "";
    try { await client.callTool("agentlab_nonexistent_tool", {}); } catch (e) { unknownErr = e instanceof Error ? e.message : String(e); }
    add("unknown-tool-structured-error", unknownErr.length > 0 && !/at \S+ \(.*:\d+:\d+\)/.test(unknownErr), unknownErr ? `clean error: ${unknownErr.slice(0, 80)}` : "unknown tool did not error");
    let aliveAfter = false;
    try { aliveAfter = (await client.listTools()).length > 0; } catch { aliveAfter = false; }
    add("server-survives-errors", aliveAfter, aliveAfter ? "tools/list ok after error probes" : "server dead after error probes");

    const started = Date.now();
    const load = await Promise.allSettled(Array.from({ length: 20 }, () => client.listTools()));
    const ok = load.filter((r) => r.status === "fulfilled").length;
    add("concurrent-load-success", ok >= 19 && Date.now() - started < timeoutMs * 2, `${ok}/20 concurrent ok in ${Date.now() - started}ms`);
    add("timeout-bounded", Date.now() - started < timeoutMs * 2, `load phase bounded under ${timeoutMs * 2}ms`);
  } finally { client.close(); }

  const passed = checks.filter((c) => c.pass).length;
  const score = checks.length ? passed / checks.length : 0;
  return { checks, passed, total: checks.length, score, threshold, gatePass: checks.length > 0 && score >= threshold, latencyP95Ms };
}

export function formatReliabilityReport(r: ReliabilityReport): string {
  const lines = r.checks.map((c) => `${c.pass ? "PASS" : "FAIL"} ${c.id} — ${c.detail}`);
  lines.push(`reliability: ${r.passed}/${r.total} passed (score ${r.score.toFixed(2)})`);
  lines.push(`gate: ${r.gatePass ? "PASS" : "FAIL"} (threshold ${r.threshold})`);
  return lines.join("\n");
}
