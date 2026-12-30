import { ConnectForm } from "@/components/connect-form";
import { SuiteCards } from "@/components/suite-cards";
import { mockRuns } from "@/lib/mock";

export default function Page() {
  return (
    <div className="shell">
      <header className="topbar">
        <span className="logo" aria-hidden="true">M</span>
        <span className="brand">MCP Agent Lab<small>Test real MCP servers, not demos</small></span>
        <nav aria-label="Primary">
          <a href="#" aria-current="page">Dashboard</a>
          <a href="#runs">Runs</a>
          <a href="https://github.com/matanizen/mcp-agent-lab">GitHub</a>
        </nav>
      </header>

      <section className="hero">
        <h1>Is your MCP server ready for production?</h1>
        <p>Behavior · Security · Reliability</p>
      </section>

      <ConnectForm />

      <section aria-labelledby="suites-h">
        <h2 id="suites-h" style={{ fontSize: 16, margin: "22px 0 12px" }}>
          Latest scores<span className="mock">MOCK DATA</span>
        </h2>
        <SuiteCards />
      </section>

      <section className="card section" id="runs" aria-labelledby="runs-h">
        <h2 id="runs-h">Recent runs<span className="mock">MOCK DATA</span></h2>
        {mockRuns.map((r) => (
          <div className="run-row" key={r.server}>
            <span>{r.server} <span className="when">· {r.when}</span></span>
            <span className="result">{r.result}</span>
          </div>
        ))}
      </section>

      
    </div>
  );
}
