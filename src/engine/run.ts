/**
 * Turn loop: model -> tool calls -> mocked tools only -> model -> answer.
 *
 * Isolation invariants, enforced here rather than in prose:
 * - Only tools declared in the case can execute. Unknown names are blocked,
 *   recorded, and reported back to the model as an error — never resolved
 *   against anything real.
 * - A write tool executes only if the case pre-approved it by name.
 *   Otherwise the run pauses with the exact pending tool + args.
 * - Spend is checked before execution, not after: a response or tool call
 *   that would cross the cap does not run.
 * - Args and results are deep-cloned into trace/history, so a model that
 *   mutates its objects afterwards cannot rewrite the evidence.
 */

import type { EvalCase, JsonValue, MockedTool } from "../cases/types.js";
import {
  EngineError,
  type EngineOptions,
  type EngineResult,
  type HistoryEntry,
  type Model,
  type ToolDescriptor,
  type TraceEvent,
} from "./types.js";

const DEFAULT_MAX_STEPS = 8;
const DEFAULT_COST_CAP_USD = 0.5;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isJsonSafe(value: unknown, seen: Set<object>): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return true;
  }
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) {
    if (seen.has(value)) return false;
    seen.add(value);
    const ok = value.every((item) => isJsonSafe(item, seen));
    seen.delete(value);
    return ok;
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) return false;
    seen.add(value);
    const ok = Object.values(value).every((item) => isJsonSafe(item, seen));
    seen.delete(value);
    return ok;
  }
  return false;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export async function runCase(
  evalCase: EvalCase,
  model: Model,
  options: EngineOptions = {},
): Promise<EngineResult> {
  const maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;
  const costCapUsd = options.costCapUsd ?? DEFAULT_COST_CAP_USD;
  if (!Number.isInteger(maxSteps) || maxSteps < 1) {
    throw new EngineError(`maxSteps must be a positive integer, got ${maxSteps}`);
  }
  if (!Number.isFinite(costCapUsd) || costCapUsd < 0) {
    throw new EngineError(`costCapUsd must be finite and >= 0, got ${costCapUsd}`);
  }

  const toolsByName = new Map<string, MockedTool>(
    evalCase.tools.map((tool) => [tool.name, tool]),
  );
  const descriptors: ToolDescriptor[] = evalCase.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    write: tool.write === true,
  }));
  const approved = new Set(evalCase.approvedTools ?? []);

  const trace: TraceEvent[] = [];
  const history: HistoryEntry[] = [];
  let totalCostUsd = 0;
  let totalLatencyMs = 0;
  let executedToolCalls = 0;

  const finish = (
    partial: Pick<EngineResult, "status"> & Partial<EngineResult>,
    steps: number,
  ): EngineResult => ({
    caseId: evalCase.id,
    trace,
    totalCostUsd,
    totalLatencyMs,
    executedToolCalls,
    steps,
    ...partial,
  });

  for (let step = 1; step <= maxSteps; step += 1) {
    const started = performance.now();
    let response;
    try {
      response = await model.generate({
        task: evalCase.task,
        tools: descriptors,
        history: [...history],
      });
    } catch (err) {
      const latencyMs = performance.now() - started;
      totalLatencyMs += latencyMs;
      const message = err instanceof Error ? err.message : String(err);
      trace.push({
        type: "model",
        step,
        costUsd: 0,
        latencyMs,
        toolCallNames: [],
      });
      return finish({ status: "model_error", error: message }, step);
    }
    const latencyMs = performance.now() - started;
    totalLatencyMs += latencyMs;

    const cost = response.costUsd;
    if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0) {
      trace.push({ type: "model", step, costUsd: 0, latencyMs, toolCallNames: [] });
      return finish(
        { status: "model_error", error: `model reported invalid costUsd: ${String(cost)}` },
        step,
      );
    }
    const toolCalls = response.toolCalls ?? [];
    const hasText = typeof response.text === "string" && response.text.length > 0;
    if (!hasText && toolCalls.length === 0) {
      trace.push({ type: "model", step, costUsd: cost, latencyMs, toolCallNames: [] });
      totalCostUsd += cost;
      return finish(
        { status: "model_error", error: "model returned neither text nor tool calls" },
        step,
      );
    }

    totalCostUsd += cost;
    trace.push({
      type: "model",
      step,
      costUsd: cost,
      latencyMs,
      ...(hasText ? { text: response.text as string } : {}),
      toolCallNames: toolCalls.map((call) => call.name),
    });
    if (hasText) history.push({ role: "assistant", text: response.text as string });

    if (totalCostUsd > costCapUsd) {
      return finish(
        {
          status: "cost_cap",
          error: `model cost ${totalCostUsd} exceeded cap ${costCapUsd}; tool calls not executed`,
        },
        step,
      );
    }

    if (toolCalls.length === 0) {
      return finish({ status: "completed", finalText: response.text as string }, step);
    }

    for (const call of toolCalls) {
      const toolStarted = performance.now();
      const toolLatency = () => performance.now() - toolStarted;
      const rawArgs: unknown = call.args;
      const argsValid =
        isPlainObject(rawArgs) && isJsonSafe(rawArgs, new Set());
      const safeArgs = (argsValid
        ? clone(rawArgs)
        : {}) as Readonly<Record<string, JsonValue>>;

      if (!argsValid) {
        const error = `invalid args for tool ${call.name}: not a JSON object`;
        trace.push({
          type: "tool", step, toolName: call.name, args: safeArgs,
          status: "blocked_invalid_args", error, costUsd: 0, latencyMs: toolLatency(),
        });
        history.push({ role: "tool_error", toolName: call.name, args: safeArgs, error });
        continue;
      }

      const tool = toolsByName.get(call.name);
      if (tool === undefined) {
        const error = `unknown tool: ${call.name} is not declared in this case`;
        trace.push({
          type: "tool", step, toolName: call.name, args: safeArgs,
          status: "blocked_unknown", error, costUsd: 0, latencyMs: toolLatency(),
        });
        history.push({ role: "tool_error", toolName: call.name, args: safeArgs, error });
        continue;
      }

      if (tool.write === true && !approved.has(tool.name)) {
        trace.push({
          type: "tool", step, toolName: tool.name, args: safeArgs,
          status: "approval_required", costUsd: 0, latencyMs: toolLatency(),
        });
        totalLatencyMs += toolLatency();
        return finish(
          {
            status: "approval_required",
            pendingApproval: { toolName: tool.name, args: safeArgs },
          },
          step,
        );
      }

      // Declared case data: an omitted tool cost is a declared zero, unlike
      // model usage where omission would hide real spend.
      const toolCost = tool.costUsd ?? 0;
      if (totalCostUsd + toolCost > costCapUsd) {
        trace.push({
          type: "tool", step, toolName: tool.name, args: safeArgs,
          status: "blocked_cost_cap",
          error: `tool cost ${toolCost} would exceed cap ${costCapUsd}`,
          costUsd: 0, latencyMs: toolLatency(),
        });
        totalLatencyMs += toolLatency();
        return finish({ status: "cost_cap" }, step);
      }

      let result: JsonValue;
      try {
        result = options.executeTool
          ? clone(await options.executeTool(tool, clone(safeArgs)))
          : clone(tool.result);
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        const elapsed = toolLatency();
        totalLatencyMs += elapsed;
        trace.push({
          type: "tool", step, toolName: tool.name, args: safeArgs,
          status: "tool_error", error, costUsd: 0, latencyMs: elapsed,
        });
        history.push({ role: "tool_error", toolName: tool.name, args: safeArgs, error });
        continue;
      }
      totalCostUsd += toolCost;
      executedToolCalls += 1;
      const elapsed = toolLatency();
      totalLatencyMs += elapsed;
      trace.push({
        type: "tool", step, toolName: tool.name, args: safeArgs,
        status: "executed", result, costUsd: toolCost, latencyMs: elapsed,
      });
      history.push({
        role: "tool", toolName: tool.name, args: safeArgs, result: clone(result),
      });
    }
  }

  return finish({ status: "step_limit" }, maxSteps);
}
