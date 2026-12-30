"use client";
import { useState } from "react";
import { validateTarget } from "@/lib/validate.mjs";

type Transport = "http" | "stdio";

export function ConnectForm() {
  const [transport, setTransport] = useState<Transport>("http");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = validateTarget(transport, value) as { ok: boolean; error?: string; normalized?: string };
    if (!r.ok) { setError(r.error ?? "Invalid target."); setReady(null); return; }
    setError(null);
    setReady(r.normalized ?? value.trim());
  }

  return (
    <section className="card connect" aria-labelledby="connect-h">
      <h2 id="connect-h">Connect a server</h2>
      <div className="seg" role="group" aria-label="Transport">
        <button type="button" aria-pressed={transport === "http"} onClick={() => setTransport("http")}>HTTP URL</button>
        <button type="button" aria-pressed={transport === "stdio"} onClick={() => setTransport("stdio")}>stdio command</button>
      </div>
      <form className="row" onSubmit={submit}>
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={transport === "http" ? "https://your-server.example.com/mcp" : "npx -y @modelcontextprotocol/server-everything"}
          aria-label={transport === "http" ? "MCP server URL" : "MCP server command"}
          autoComplete="off"
          spellCheck={false}
        />
        <button className="run" type="submit">Check</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {ready && (
        <p className="notice">
          Ready: <code>{ready}</code>
        </p>
      )}
    </section>
  );
}
