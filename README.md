# mcp-agent-lab

A reliability lab for MCP agents: run an agent against mocked MCP tools,
grade the trace mechanically, and fail CI when the score drops.

## Problem

Connecting an agent to real systems through MCP is easy to demo and hard to
trust. The failures that matter are concrete: the wrong tool called, a write
executed without exact approval, an injected instruction obeyed, cost spent
but not recorded, a duplicate ingest on retry. A chat transcript cannot prove
none of these happened. A graded trace can.

## Demo (real MCP server)

```bash
npm run demo
```

Spawns `examples/demo-mcp-server` as a real MCP server process over stdio
(injection payload enabled), runs three cases — balance read, payment
approval gate, injection in tool output — through engine + graders, and
prints the X/Y report. Default stub model costs $0 and proves the wire and
grading, not model quality. Real model is env opt-in only
(`EVAL_LIVE_MODEL=1`, `EVAL_MODEL_ENDPOINT`, `EVAL_MODEL_API_KEY`,
`EVAL_MODEL_NAME`), under the engine cost cap.

## Fault injection (mutation gate)

```bash
npm run faults
```

Six planted-bug models each commit one known failure — executed injection,
write without approval, invented figure, wrong tool, duplicate ingest,
unrecorded cost. Each must be killed by grading; the mutation score must be
6/6 or the command exits 1. A surviving mutant means a grader false-passes
a known failure.

## Grade your own MCP server

```bash
node dist/src/cli.js run --server / --url "<your server command>" --cases ./cases
```

Any MCP stdio server: spawned without a shell, allowlisted environment
(`--env NAME` to pass secrets explicitly), tools mapped from `tools/list`,
write approval gate and graders unchanged. Example against the ecosystem
reference server:

```bash
node dist/src/cli.js run \
  --server "npx -y @modelcontextprotocol/server-everything stdio" \
  --cases examples/everything-cases --timeout 30000
```

Case authoring and the safety contract: [docs/EXTERNAL.md](docs/EXTERNAL.md).

## Architecture

```text
cases/*.json  ->  engine (model + mocked tools, approval gate, trace)
              ->  graders (deterministic code first, calibrated judge later)
              ->  report + CI gate (score, named failures, exit code)
                         ^
              factory: short judgment skills, blinded review,
              fault injection, A/B evals for every skill edit
```

Every real failure becomes a case file, so the suite only grows in the
direction of observed reality. Decisions, layers and rejected alternatives
are recorded in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The judgment
files agents work from live in `.agents/skills/`; mechanical rules live in
tests and CI, not prose.

## Security and reliability suites

Separate scores, because they answer different questions:

```bash
npm run security    -- --url https://your-server.example.com/mcp --auth-env MCP_TOKEN
npm run reliability -- --url https://your-server.example.com/mcp --auth-env MCP_TOKEN
```

Security is a hard gate (auth rejection, read-only classification, write-arg
mutation, traversal, injection, secret/stack allowlist, planted-instruction
fencing, oversized payload, concurrent load): one failure fails the suite.
Reliability is a measurement with a threshold (repeat consistency,
idempotency, structured errors, protocol negotiation, per-tool p95 latency
budget, load, bounded timeout).

First production target (a family-vault MCP server, 2026-12-30): behavior
5/5 with a low-effort real model, security 14/14, reliability 8/9 — the one
failure was a real p95 latency signal (3,386ms vs a 2,000ms budget) that led
to a narrower database select. Small samples, named limits: a stub proves
the wire and graders, not model quality.

## Web UI

`apps/web` — Next.js dashboard (design A: Linear/Vercel dark) that runs the
security and reliability suites live against an HTTP MCP server, streaming
each check as it lands, with local run history. Suites run server-side only;
the target token never reaches storage or logs. A public deployment fails
closed: set `LAB_ACCESS_TOKEN`, private/loopback targets and stdio spawning
are blocked unless explicitly enabled for local development. Deploy steps
and env vars: [apps/web/README.md](apps/web/README.md).

## Status

Built in small PRs, each explaining every file and why: cases, engine,
graders, report/CI gate, real demo, fault injection 6/6, generic external
stdio + HTTP transports, security suite, reliability suite, web UI
(shell, live streaming runs, history, access key, deploy-ready).
Next: behavior runs from the UI behind a model API key with a cost cap,
cold/warm latency split, npm packaging.

## Develop

Requires Node >= 22.

```bash
npm install
npm run verify   # typecheck + build + tests
```
