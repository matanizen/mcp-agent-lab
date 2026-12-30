/** Run history, local only. No Supabase until accounts/shared history are
 * real requirements; a server DB for one user's runs is cost without value.
 * Tokens are never recorded — only target, suite, score, gate, time. */
export const HISTORY_KEY = "mcp-lab-runs-v1";
export const MAX_RUNS = 50;
export function addRun(runs, run) {
  return [run, ...runs].slice(0, MAX_RUNS);
}
export function parseRuns(raw) {
  try {
    const v = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    return v.filter((r) => r && typeof r.target === "string" && typeof r.suite === "string"
      && Number.isFinite(r.passed) && Number.isFinite(r.total) && Number.isFinite(r.at));
  } catch { return []; }
}
export function shortTarget(target) {
  try { return new URL(target).hostname; } catch { const parts = String(target).split(/\s+/); const last = parts[parts.length-1].split("/").pop() || parts[0]; return parts.length > 1 ? `${parts[0]} ${last}` : last; }
}
