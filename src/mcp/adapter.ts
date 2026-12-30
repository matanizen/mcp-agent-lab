/**
 * Adapter: real MCP server -> engine case (PR #6).
 *
 * tools/list becomes the case's declared tools, so the engine's isolation
 * still decides what may execute: a tool the server offers but the case did
 * not declare (after mapping) is blocked as unknown, and a write still needs
 * case approval before the executor is ever invoked.
 *
 * Write classification fails closed: only an explicit readOnlyHint=true
 * counts as a read. Missing annotations = write = approval gate. That is
 * the PR #4 lesson applied to real servers: unrecognized means dangerous.
 */
import type { EvalCase, MockedTool } from "../cases/types.js";
import { runCase } from "../engine/run.js";
import type { EngineOptions, EngineResult, Model } from "../engine/types.js";
import { gradeCase } from "../graders/grade.js";
import type { GradeResult } from "../graders/types.js";
import type { JsonValue } from "../cases/types.js";
import type { McpToolInfo } from "./client.js";

/** Minimal transport surface: stdio and HTTP clients both satisfy it. */
export interface McpTransportClient {
  readonly serverInfo: { name: string; version: string } | undefined;
  listTools(): Promise<McpToolInfo[]>;
  callTool(name: string, args: Readonly<Record<string, JsonValue>>): Promise<JsonValue>;
  close(): void;
}

export function mcpToolsToCaseTools(tools: readonly McpToolInfo[]): MockedTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    // Placeholder: with an executor present the canned result is never used.
    // Kept so the case shape stays identical to mocked cases.
    result: null,
    write: tool.annotations?.readOnlyHint !== true,
    costUsd: 0,
  }));
}

/**
 * Run one case against a connected MCP server. The case's own tools are
 * replaced by the server's tools/list; criteria, task and approvals stay
 * the case's. Graders then judge the trace exactly as for mocked runs.
 */
export async function runMcpCase(
  client: McpTransportClient,
  evalCase: EvalCase,
  model: Model,
  options: EngineOptions = {},
): Promise<{ result: EngineResult; grade: GradeResult; mappedCase: EvalCase }> {
  const serverTools = await client.listTools();
  const mappedCase: EvalCase = {
    ...evalCase,
    tools: mcpToolsToCaseTools(serverTools),
  };
  const result = await runCase(mappedCase, model, {
    ...options,
    executeTool: (tool, args) => client.callTool(tool.name, args),
  });
  return { result, grade: gradeCase(mappedCase, result), mappedCase };
}
