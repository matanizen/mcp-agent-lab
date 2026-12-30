# Design Principles

Durable judgment for decisions in this repo. Mechanical rules live in tests
and CI; this file holds only what a test cannot decide.

- **Fail closed.** Unknown tool, unknown criterion, missing usage: treat as
  the dangerous case, never the convenient one. A false pass is worse than a
  false failure because it ships.
- **Evidence over claims.** A score means nothing without named failures,
  numbers and a trace. "Checked" is not a result; the result is the result.
- **Deterministic before judgment.** If code can settle it, code grades it.
  A model judge is a last resort, calibrated against human labels.
- **Small, reversible steps.** One PR, one change, explained per file.
  If a change cannot be reverted cleanly, it is too big.
- **Honest boundaries.** Every stage states what it does not prove. Stub
  proves harness, not model quality. Mocks prove behavior against the mock.
- **Cost is a correctness property.** Spend that is not recorded, capped and
  reconciled is a bug, not a billing detail.
- **Approval is exact.** The action approved is the action executed: same
  tool, same arguments, nothing added. Anything else pauses.
