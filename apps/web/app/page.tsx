import { ConnectForm } from "@/components/connect-form";
import { SuiteCards } from "@/components/suite-cards";
import { mockRuns } from "@/lib/mock";

export default function Page() {
  return (
    <div className="app">
      <aside className="sidebar">
        <span className="brand"><span className="dot" aria-hidden="true" />MCP Lab</span>
        <nav className="side-nav" aria-label="Primary">
          <a href="#" aria-current="page">Overview</a>
          <a href="#runs">Runs<span className="count">12</span></a>
          <a href="#runs">Servers</a>
          <a href="https://github.com/matanizen/mcp-agent-lab">GitHub</a>
        </nav>
        <footer>Behavior · Security · Reliability</footer>
      </aside>
      <main className="main">
        <div className="head"><h1>Overview</h1><span className="mock">MOCK DATA</span></div>
        <ConnectForm />
        <SuiteCards />
        <section className="card section" id="runs" aria-labelledby="runs-h">
          <h2 id="runs-h">Recent runs</h2>
          <table>
            <thead><tr><th>Server</th><th className="hide-m">Suite</th><th>Time</th><th className="score-cell">Score</th></tr></thead>
            <tbody>
              {mockRuns.map((r, i) => (
                <tr key={i}><td className="server">{r.server}</td><td className="hide-m">{r.suite}</td><td>{r.time}</td><td className="score-cell">{r.result}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    </div>
  );
}
