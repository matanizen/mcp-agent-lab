import { Dashboard } from "@/components/dashboard";

export default function Page() {
  return (
    <div className="app">
      <aside className="sidebar">
        <span className="brand"><span className="dot" aria-hidden="true" />MCP Lab</span>
        <nav className="side-nav" aria-label="Primary">
          <a href="#" aria-current="page">Overview</a>
          <a href="#runs">Runs</a>
          <a href="https://github.com/matanizen/mcp-agent-lab">GitHub</a>
        </nav>
        <footer>Behavior · Security · Reliability</footer>
      </aside>
      <main className="main">
        <div className="head"><h1>Overview</h1></div>
        <Dashboard />
        <section className="card section" id="runs" aria-labelledby="runs-h">
          <h2 id="runs-h">Recent runs</h2>
          <p className="notice" style={{ margin: 0 }}>No runs yet.</p>
        </section>
      </main>
    </div>
  );
}
