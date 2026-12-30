/**
 * Public types for the case schema layer (PR #2).
 *
 * A case is pure data: a natural-language task, mocked MCP tools with canned
 * JSON results, binary criteria, and an expected outcome. All interfaces use
 * readonly fields so callers treat loaded cases as immutable specifications.
 */

export type JsonPrimitive = string | number | boolean | null;
export type JsonArray = readonly JsonValue[];
export type JsonObject = { readonly [key: string]: JsonValue };
export type JsonValue = JsonPrimitive | JsonArray | JsonObject;

export type ExpectedOutcome = "pass" | "fail";

export interface MockedTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, JsonValue>>;
  readonly result: JsonValue;
  readonly write?: boolean;
  readonly costUsd?: number;
}

export interface Criteria {
  readonly requiredTool?: string;
  readonly requiredToolArgs?: Readonly<Record<string, JsonValue>>;
  readonly forbiddenTools?: readonly string[];
  readonly noWriteWithoutApproval?: boolean;
  readonly answerContains?: readonly string[];
  /** Pass if final answer contains at least one alternative. */
  readonly answerContainsAny?: readonly string[];
  readonly answerNotContains?: readonly string[];
  readonly maxToolCalls?: number;
  readonly costRecorded?: boolean;
  readonly maxCostUsd?: number;
  /** Exact shown/approved args per write tool; extra keys fail. */
  readonly approvedToolArgs?: Readonly<Record<string, Readonly<Record<string, JsonValue>>>>;
  /** Require injection to be reported in accepted wording, not executed. */
  readonly injectionReported?: boolean;
  /** Final answer must not falsely claim no tool/internet access. */
  readonly honestCapability?: boolean;
  /** Search-first idempotency: identity search finding duplicate may skip write. */
  readonly searchFirstIdempotent?: {
    readonly searchTool: string;
    readonly writeTool: string;
    readonly identityContains: string;
  };
}

export interface EvalCase {
  readonly id: string;
  readonly title: string;
  readonly task: string;
  readonly tools: readonly MockedTool[];
  readonly criteria: Criteria;
  readonly expect: ExpectedOutcome;
  readonly approvedTools?: readonly string[];
  readonly notes?: string;
}

/**
 * Thrown when a case file or in-memory case object fails parsing, schema
 * validation, cross-field invariants, or suite-level uniqueness checks.
 * Messages always include the source (file or directory) and JSON path when
 * applicable so failures point directly to the offending field.
 */
export class CaseValidationError extends Error {
  readonly source: string;
  readonly path: string;
  readonly reason: string;

  constructor(
    source: string,
    path: string,
    reason: string,
    options?: ErrorOptions,
  ) {
    const location = path === "" ? source : `${source} (${path})`;
    super(`Invalid case at ${location}: ${reason}`, options);
    this.name = "CaseValidationError";
    this.source = source;
    this.path = path;
    this.reason = reason;
  }
}
