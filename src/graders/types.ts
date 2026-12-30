/** Grader contracts (PR #4): binary verdict per criterion, with reason. */
export interface CriterionVerdict {
  readonly criterion: string;
  readonly pass: boolean;
  readonly reason: string;
}
export interface GradeResult {
  readonly caseId: string;
  readonly pass: boolean;
  readonly verdicts: readonly CriterionVerdict[];
  /** Whether pass/fail matches case.expect (known-failure cases). */
  readonly matchesExpect: boolean;
}
