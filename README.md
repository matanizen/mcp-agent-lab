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

## Status and roadmap

Foundation only: judgment skills, architecture, strict TypeScript toolchain,
one smoke test. Built in small PRs, each explaining every file and why:

2. Cases schema (fail-closed validation)
3. Engine stub (deterministic, zero network)
4. Graders (deterministic, fail closed)
5. Report + CI gate
6. Real MCP demo
7. Fault injection
8. Generic external-server CLI

## Develop

Requires Node >= 22.

```bash
npm install
npm run verify   # typecheck + build + tests
```
