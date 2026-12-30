"use client";
import { motion, useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { mockSuites } from "@/lib/mock";

export function SuiteCards() {
  const reduce = useReducedMotion();
  return (
    <div className="grid" aria-label="Test suites">
      {mockSuites.map((s, i) => (
        <motion.section key={s.id} className="card suite" aria-label={`${s.name}: ${s.score} of ${s.total}, gate ${s.gate}`}
          initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}>
          <span className="name">{s.name}<span className={`badge ${s.gate === "PASS" ? "pass" : "fail"}`}>{s.gate}</span></span>
          <div className="score"><NumberFlow value={s.score} /><span>/{s.total}</span></div>
          <div className="bar" aria-hidden="true"><i style={{ width: `${(s.score / s.total) * 100}%` }} /></div>
          <div className="meta"><span>{s.detail}</span><span>{s.aside}</span></div>
          <button type="button" className="btn">Run</button>
        </motion.section>
      ))}
    </div>
  );
}
