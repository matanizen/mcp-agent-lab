"use client";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { mockSuites } from "@/lib/mock";

export function SuiteCards() {
  const [selected, setSelected] = useState<string>("behavior");
  const reduce = useReducedMotion();
  return (
    <div className="grid" role="group" aria-label="Test suites">
      {mockSuites.map((s, i) => (
        <motion.button
          key={s.id}
          type="button"
          className="card suite"
          aria-pressed={selected === s.id}
          onClick={() => setSelected(s.id)}
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="name">{s.name}<span className={`badge ${s.gate === "PASS" ? "pass" : "fail"}`}>{s.gate}</span></span>
          <span className="score" aria-label={`${s.score} of ${s.total}`}>
            <NumberFlow value={s.score} /><span> / {s.total}</span>
          </span>
          <p>{s.question}</p>
          <p>{s.detail}</p>
        </motion.button>
      ))}
    </div>
  );
}
