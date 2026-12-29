# Agent Rules

- **Small PRs.** One change per PR, understandable, checkable, revertible.
  Sequence by dependency; state merge order when PRs interact.
- **Explain every file.** Each PR body lists every file: what it does, why
  it exists, and the alternative rejected. No unexplained files.
- **Mechanical enforcement.** Rules that can be tests or CI checks must be.
  Prose in skills is for judgment only (`.agents/skills/`).
- **Refuter pass.** Before publishing a PR or review, try to disprove each
  claim and finding. Drop what falls, narrow what partly survives, report
  how many were filtered.
- **Verify, do not relay.** Run typecheck, tests and evals yourself; report
  real numbers and what was not verified. Never present a parse check as a
  test run, or a stub score as model quality.
- **Fail closed.** Unknown tools are writes, criterion typos fail cases,
  missing usage is not zero cost, approval matches exact tool and arguments.
- **Merge gate is the owner's.** Agents open PRs and prepare evidence; only
  the owner merges. Red CI or error preview blocks merge, no exceptions.
- **Secrets stay out.** No keys in code, cases, fixtures or logs. Real-model
  mode reads env vars, never prints them, and runs under a cost cap.
