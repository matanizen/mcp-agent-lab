"use client";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { validateTarget } from "@/lib/validate.mjs";
import { addRun, parseRuns, shortTarget, HISTORY_KEY } from "@/lib/history.mjs";

type RunRecord = { target: string; suite: string; passed: number; total: number; gate: string; at: number };

type SuiteId = "behavior" | "security" | "reliability";
type Check = { id: string; pass: boolean; detail: string };
type SuiteState = { checks: Check[]; passed?: number; total?: number; gate?: "PASS" | "FAIL"; ms?: number; running: boolean; error?: string };
const empty = (): SuiteState => ({ checks: [], running: false });
const SUITES: { id: SuiteId; name: string; live: boolean }[] = [
  { id: "behavior", name: "Behavior", live: false },
  { id: "security", name: "Security", live: true },
  { id: "reliability", name: "Reliability", live: true },
];

export function Dashboard() {
  const [transport, setTransport] = useState<"http" | "stdio">("http");
  const [target, setTarget] = useState("https://mcp.deepwiki.com/mcp");
  const [token, setToken] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<Record<SuiteId, SuiteState>>({ behavior: empty(), security: empty(), reliability: empty() });
  const input = useRef<HTMLInputElement>(null);
  const reduce = useReducedMotion();
  const anyRunning = SUITES.some((s) => state[s.id].running);

  useEffect(() => {
    setRuns(parseRuns(localStorage.getItem(HISTORY_KEY)) as RunRecord[]);
    setAccessKey(sessionStorage.getItem("mcp-lab-key") ?? "");
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function runSuite(suite: SuiteId): Promise<boolean> {
    const v = validateTarget(transport, target) as { ok: boolean; error?: string; normalized?: string };
    if (!v.ok) { setError(v.error ?? "Invalid target."); return false; }
    setError(null);
    setState((s) => ({ ...s, [suite]: { checks: [], running: true } }));
    try {
      const res = await fetch("/api/run", {
        method: "POST", headers: { "Content-Type": "application/json", ...(accessKey ? { "x-lab-key": accessKey } : {}) },
        body: JSON.stringify({ transport, target: v.normalized, suite, ...(token ? { authToken: token } : {}) }),
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(res.status === 401
          ? "Access key missing or wrong. Paste LAB_ACCESS_TOKEN from Vercel env settings."
          : j.error ?? `HTTP ${res.status}`);
      }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n"); buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as { type: string; check?: Check; passed?: number; total?: number; gatePass?: boolean; ms?: number; error?: string };
          setState((s) => {
            const cur = s[suite];
            if (ev.type === "check" && ev.check) return { ...s, [suite]: { ...cur, checks: [...cur.checks, ev.check] } };
            if (ev.type === "done") {
              const rec: RunRecord = { target: shortTarget(v.normalized ?? target), suite, passed: ev.passed ?? 0, total: ev.total ?? 0, gate: ev.gatePass ? "PASS" : "FAIL", at: Date.now() };
              setRuns((r) => { const next = addRun(r, rec) as RunRecord[]; localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); return next; });
              return { ...s, [suite]: { ...cur, running: false, passed: ev.passed, total: ev.total, gate: ev.gatePass ? "PASS" : "FAIL", ms: ev.ms } };
            }
            if (ev.type === "error") return { ...s, [suite]: { ...cur, running: false, error: ev.error } };
            return s;
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Run failed.";
      setError(msg);
      setState((s) => ({ ...s, [suite]: { ...s[suite], running: false, error: msg } }));
    }
    return true;
  }

  async function runAll(e: React.FormEvent) {
    e.preventDefault();
    if (await runSuite("security")) await runSuite("reliability");
  }

  return (
    <>
      <form className="card command" onSubmit={runAll} aria-label="Connect a server">
        <span className="seg" role="group" aria-label="Transport">
          <button type="button" aria-pressed={transport === "http"} onClick={() => setTransport("http")}>URL</button>
          <button type="button" aria-pressed={transport === "stdio"} onClick={() => setTransport("stdio")}>Command</button>
        </span>
        <input ref={input} type="text" value={target} onChange={(e) => setTarget(e.target.value)}
          placeholder={transport === "http" ? "https://mcp.example.com/mcp" : "npx -y @modelcontextprotocol/server-everything"}
          aria-label={transport === "http" ? "MCP server URL" : "MCP server command"} autoComplete="off" spellCheck={false} />
        {transport === "http" && (
          <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Token (optional)"
            aria-label="Bearer token, sent to server only" autoComplete="off" style={{ flex: "0 1 170px", minWidth: 130 }} />
        )}
        <input type="password" value={accessKey} placeholder="Lab access key"
          aria-label="Lab access key" autoComplete="off" style={{ flex: "0 1 140px", minWidth: 110 }}
          onChange={(e) => { setAccessKey(e.target.value); sessionStorage.setItem("mcp-lab-key", e.target.value); }} />
        <span className="kbd" aria-hidden="true">⌘K</span>
        <button className="btn primary" type="submit" disabled={anyRunning}>{anyRunning ? "Running…" : "Run all"}</button>
      </form>
      {error ? <p className="error" role="alert">{error}</p> : <p className="notice">Demo server prefilled. Paste the lab access key, then Run all.</p>}

      <div className="grid" aria-label="Test suites">
        {SUITES.map((suite, i) => {
          const s = state[suite.id];
          const total = s.total ?? (s.checks.length || undefined);
          const passed = s.passed ?? (s.checks.length ? s.checks.filter((c) => c.pass).length : undefined);
          return (
            <motion.section key={suite.id} className="card suite" aria-label={suite.name}
              initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}>
              <span className="name">{suite.name}
                <span className={`badge ${s.gate === "PASS" ? "pass" : s.gate === "FAIL" ? "fail" : "idle"}`}>
                  {s.running ? "RUNNING" : s.gate ?? "NOT RUN"}
                </span></span>
              <div className="score">
                {passed !== undefined ? <><NumberFlow value={passed} /><span>/{total}</span></> : <span>—</span>}
              </div>
              <div className="bar" aria-hidden="true">
                <i style={{ width: total ? `${((passed ?? 0) / total) * 100}%` : "0%" }} />
              </div>
              <div className="meta">
                <span>{suite.live ? (s.error ?? (s.ms ? `${(s.ms / 1000).toFixed(1)}s` : "")) : "Model key required"}</span>
                <span>{suite.id === "security" ? "Hard gate" : suite.id === "reliability" ? "p95 ≤2,000ms" : ""}</span>
              </div>
              <button type="button" className="btn" disabled={!suite.live || anyRunning}
                onClick={() => runSuite(suite.id)}>Run</button>
              {s.checks.length > 0 && (
                <ul className="checks">
                  {s.checks.map((c) => (
                    <li key={c.id}>
                      <span className={`mark ${c.pass ? "ok" : "bad"}`} aria-hidden="true">{c.pass ? "✓" : "✕"}</span>
                      <span>{c.id}</span><span className="detail">{c.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
            </motion.section>
          );
        })}
      </div>

      <section className="card section" id="runs" aria-labelledby="runs-h">
        <h2 id="runs-h">Recent runs
          {runs.length > 0 && (
            <button type="button" className="btn" style={{ marginInlineStart: "auto" }}
              onClick={() => { setRuns([]); localStorage.removeItem(HISTORY_KEY); }}>Clear</button>
          )}
        </h2>
        {runs.length === 0 ? <p className="notice" style={{ margin: 0 }}>No runs yet. Add the access key, then Run all.</p> : (
          <table>
            <thead><tr><th>Server</th><th className="hide-m">Suite</th><th>Time</th><th className="score-cell">Score</th></tr></thead>
            <tbody>
              {runs.slice(0, 10).map((r, i) => (
                <tr key={i}><td className="server">{r.target}</td><td className="hide-m" style={{ textTransform: "capitalize" }}>{r.suite}</td>
                  <td>{new Date(r.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                  <td className="score-cell">{r.passed}/{r.total} <span className={`badge ${r.gate === "PASS" ? "pass" : "fail"}`}>{r.gate}</span></td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
