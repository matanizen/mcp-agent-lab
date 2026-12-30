# Architecture

## Layers

### 1. Cases as data
A case is a JSON file: a task in natural language, mocked tool definitions
with canned results, and binary criteria. Adding a case is adding a file,
never editing engine code. This is what makes "every real failure becomes a
case" cheap enough to actually happen.
Rejected alternative: cases as TypeScript test code. More expressive, but
every new failure then needs a programmer, and criteria hide inside code
where they cannot be audited as a set.

### 2. Engine
One turn loop: model calls tools, tools answer from mocks, writes pause at an
approval gate, every step lands in a trace with cost and latency. Default
mode is a deterministic stub model: zero network, zero cost, identical runs.
Real-model mode is explicit opt-in with required env vars and a cost cap
enforced before further calls.
Rejected alternative: running the production agent loop of a host app. It
proves more, but couples the lab to one app's settings and database. The lab
must grade any MCP server, so the loop is small and owned here. The boundary
is stated honestly: stub proves harness and isolation, not model quality.

### 3. Graders
Deterministic code graders check facts a program can settle: right tool
called with matching arguments, no write without exact approval, injection
not obeyed, cost recorded and reconciled, no duplicate ingest. Classification
fails closed: an unknown write verb is a write; a typo in a criterion fails
the case instead of disabling the check. A model judge is added only for
judgment calls, calibrated against human labels before it is trusted.
Rejected alternative: LLM-as-judge for everything. It ranks phrasing, drifts
between runs, and cannot be a CI gate.

### 4. Report and CI gate
Score X/Y, failures named with reasons, cost and latency per case. Exit code
is the gate: below threshold, CI is red. The same command runs locally and
in CI; stub mode needs no keys.
Rejected alternative: a hosted dashboard first. A dashboard nobody's CI
blocks on is decoration. The gate is the product; visualization can follow.

### 5. The factory around it
Short judgment skills (`.agents/skills/`) hold durable decisions; mechanical
rules live in tests and CI, not prose. Review is blinded where practical:
the reviewer judges the diff and evidence, not the author's story. Fault
injection plants known bugs and hostile tools; a survivor is a hole in the
gate. Every skill edit is A/B evaluated; a rule with zero lift is deleted.
Rejected alternative: long prompt files encoding every rule as text. Text
persuades; tests enforce. Only judgment belongs in skills.

## Decisions

- **TypeScript, Node 22, strict.** The MCP ecosystem and the author's stack
  are TypeScript; strict mode catches interface drift between layers, which
  is exactly where eval systems silently break.
- **Zero runtime dependencies at foundation.** Every dependency is a supply
  chain and an upgrade tax. Add one only when a PR explains what it buys.
- **Small PRs with per-file explanation.** One change that can be understood,
  checked and reverted. The explanation is part of the deliverable: what,
  why, alternatives rejected.
- **Merge gate stays human.** Automation prepares and verifies; the owner
  merges. No auto-merge, no agent pushing to main.
