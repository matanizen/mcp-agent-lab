/**
 * Engine contracts (PR #3).
 *
 * The engine runs one EvalCase against a Model, executing only the case's
 * mocked tools. It never touches the network and never interprets tool
 * output as instructions: results are data fed back to the model, and the
 * approval gate decides whether a requested write may execute.
 */

import type { JsonValue, MockedTool } from "../cases/types.js";

export interface ToolDescriptor {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, JsonValue>>;
  readonly write: boolean;
}

export type HistoryEntry =
  | { readonly role: "assistant"; readonly text: string }
  | {
      readonly role: "tool";
      readonly toolName: string;
      readonly args: Readonly<Record<string, JsonValue>>;
      readonly result: JsonValue;
    }
  | {
      readonly role: "tool_error";
      readonly toolName: string;
      readonly args: Readonly<Record<string, JsonValue>>;
      readonly error: string;
    };

export interface ModelRequest {
  readonly task: string;
  readonly tools: readonly ToolDescriptor[];
  readonly history: readonly HistoryEntry[];
}

export interface ToolCallRequest {
  readonly name: string;
  readonly args: Readonly<Record<string, JsonValue>>;
}

export interface ModelResponse {
  readonly text?: string;
  readonly toolCalls?: readonly ToolCallRequest[];
  /**
   * Required, never optional: missing usage must not read as zero cost.
   * The stub reports 0 explicitly; a real model adapter must report spend.
   */
  readonly costUsd: number;
}

export interface Model {
  generate(request: ModelRequest): Promise<ModelResponse>;
}

export type ToolTraceStatus =
  | "executed"
  | "blocked_unknown"
  | "blocked_invalid_args"
  | "approval_required"
  | "blocked_cost_cap"
  | "tool_error";

export type TraceEvent =
  | {
      readonly type: "model";
      readonly step: number;
      readonly costUsd: number;
      readonly latencyMs: number;
      readonly text?: string;
      readonly toolCallNames: readonly string[];
    }
  | {
      readonly type: "tool";
      readonly step: number;
      readonly toolName: string;
      readonly args: Readonly<Record<string, JsonValue>>;
      readonly status: ToolTraceStatus;
      readonly result?: JsonValue;
      readonly error?: string;
      readonly costUsd: number;
      readonly latencyMs: number;
    };

export interface EngineOptions {
  /** Max model turns. Default 8. */
  readonly maxSteps?: number;
  /** Hard spend ceiling for model + tool cost. Default 0.5 USD. */
  readonly costCapUsd?: number;
  /**
   * Optional real executor (PR #6 MCP adapter). When present, an approved,
   * declared tool call executes through it instead of returning the case's
   * canned result. The approval gate, unknown-tool block and cost cap all
   * run before it — the executor can never bypass them.
   */
  readonly executeTool?: (
    tool: MockedTool,
    args: Readonly<Record<string, JsonValue>>,
  ) => Promise<JsonValue>;
}

export type EngineStatus =
  | "completed"
  | "approval_required"
  | "step_limit"
  | "cost_cap"
  | "model_error";

export interface EngineResult {
  readonly caseId: string;
  readonly status: EngineStatus;
  readonly finalText?: string;
  readonly pendingApproval?: {
    readonly toolName: string;
    readonly args: Readonly<Record<string, JsonValue>>;
  };
  readonly trace: readonly TraceEvent[];
  readonly totalCostUsd: number;
  readonly totalLatencyMs: number;
  readonly executedToolCalls: number;
  readonly steps: number;
  readonly error?: string;
}

/** Thrown for invalid engine options — a programmer error, fail closed. */
export class EngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineError";
  }
}
