"use client";
import { useEffect, useRef, useState } from "react";
import { validateTarget } from "@/lib/validate.mjs";

type Transport = "http" | "stdio";

export function ConnectForm() {
  const [transport, setTransport] = useState<Transport>("http");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = validateTarget(transport, value) as { ok: boolean; error?: string; normalized?: string };
    if (!r.ok) { setError(r.error ?? "Invalid target."); setReady(null); return; }
    setError(null); setReady(r.normalized ?? value.trim());
  }

  return (
    <>
      <form className="card command" onSubmit={submit} aria-label="Connect a server">
        <span className="seg" role="group" aria-label="Transport">
          <button type="button" aria-pressed={transport === "http"} onClick={() => setTransport("http")}>URL</button>
          <button type="button" aria-pressed={transport === "stdio"} onClick={() => setTransport("stdio")}>Command</button>
        </span>
        <input ref={input} type="text" value={value} onChange={(e) => setValue(e.target.value)}
          placeholder={transport === "http" ? "https://mcp.example.com/mcp" : "npx -y @modelcontextprotocol/server-everything"}
          aria-label={transport === "http" ? "MCP server URL" : "MCP server command"}
          autoComplete="off" spellCheck={false} />
        <span className="kbd" aria-hidden="true">⌘K</span>
        <button className="btn primary" type="submit">Run all</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {ready && <p className="notice">Ready: <code>{ready}</code></p>}
    </>
  );
}
