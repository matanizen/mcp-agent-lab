# Empirical Research

How new asks and ideas are evaluated before they become code.

- **Primary sources first.** Read the spec, the docs, the actual code. A
  post, a chart or a benchmark claim is a hypothesis, not evidence.
- **Falsifying prototype over debate.** When a design question matters,
  build the smallest thing that could prove it wrong, run it, and keep the
  numbers. One measured run beats three opinions.
- **Real failures seed the cases.** A case nobody can trace to a real risk
  is decoration. New failure in the wild becomes a case before the fix, so
  the fix is proven and the failure cannot silently return.
- **Calibrate in both directions.** Graders are audited for false passes
  (typos disabling checks, partial approval, unrecorded cost) and false
  failures (correct behavior in different words). Regression tests come
  from actual outputs.
- **A/B every rule.** A skill edit or prompt change ships only if it lifts
  the score on the case set. Zero lift means delete the rule; rules that
  cannot be measured become tests or disappear.
- **Report what held up.** State what was verified, what was not, and which
  claims remain the author's. Uncertainty named is uncertainty managed.
