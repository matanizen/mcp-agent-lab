# mcp-agent-lab

A reliability lab for MCP agents: run an agent against mocked MCP tools,
grade the trace mechanically, and fail CI when the score drops.

## Problem

Connecting an agent to real systems through MCP is easy to demo and hard to
trust. The failures that matter are concrete: the wrong tool called, a write
executed without exact approval, an injected instruction obeyed, cost spent
but not recorded, a duplicate ingest on retry. A chat transcript cannot prove
none of these happened. A graded trace can.

## Vision (not shipped yet)

```text
npx mcp-agent-lab run --server ./my-mcp-server --cases ./cases
```

One command, one report: score X/Y, failures named with reasons, cost and
latency per case. The same command runs in CI with a threshold; below it, the
build is red. Stub mode needs no keys and no network. A real MCP demo lands
in PR #6; until then this section is a vision, not a claim.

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

## Develop

Requires Node >= 22.

```bash
npm install
npm run verify   # typecheck + build + tests
```
