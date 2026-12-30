# Project Goals

How success is measured, in priority order. When goals conflict, the higher
one wins and the trade-off is written in the PR.

1. **Trustworthy score.** The X/Y number must be defensible in an interview:
   deterministic graders, calibrated criteria, named failures, reproducible
   stub runs. A score that can false-pass is worse than no score.
2. **Real demo.** End state runs against real MCP servers with a real model
   under a cost cap, demonstrable in five minutes. Mocks are scaffolding,
   not the destination.
3. **CI gate people keep.** Fast, zero-key stub mode, clear failure reasons.
   A gate that is slow or flaky gets disabled, and then it protects nothing.
4. **Portfolio clarity.** A stranger understands the problem, architecture
   and evidence from the README alone. Every PR explains itself per file.
5. **Low carrying cost.** Few dependencies, strict types, tests on dangerous
   paths. The project must stay maintainable by one person with agents.

Verification bars: typecheck clean, tests green, evals green in stub mode,
no merge on red CI or error-state preview, refuter pass before publishing
any review or PR.
