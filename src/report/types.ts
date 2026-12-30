/** Report contracts (PR #5): a score with named failures, never bare. */
import type { ExpectedOutcome } from "../cases/types.js";
import type { EngineStatus } from "../engine/types.js";

export interface CaseReport {
  readonly id: string;
  readonly title: string;
  readonly pass: boolean;
  readonly expect: ExpectedOutcome;
  readonly matchesExpect: boolean;
  readonly status: EngineStatus;
  readonly costUsd: number;
  readonly latencyMs: number;
  readonly failures: readonly string[];
}

export interface SuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly passRate: number;
  readonly matchedExpect: number;
  readonly mismatchedExpect: number;
  readonly totalCostUsd: number;
  readonly totalLatencyMs: number;
  readonly averageLatencyMs: number;
  readonly cases: readonly CaseReport[];
}

export interface GateResult {
  readonly pass: boolean;
  readonly threshold: number;
  readonly reasons: readonly string[];
}
