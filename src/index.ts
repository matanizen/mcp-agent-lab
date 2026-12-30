/**
 * MCP Agent Lab — foundation entry point.
 *
 * PR #1 proves the toolchain only: strict TypeScript compiles and the test
 * runner executes. The case schema (PR #2), engine (PR #3), graders (PR #4)
 * and report/CI gate (PR #5) build on this without changing its contract:
 * a lab run produces a score with named failures, never a bare claim.
 */
export interface LabIdentity {
  readonly name: "mcp-agent-lab";
  readonly stage: "foundation";
}

export const lab: LabIdentity = { name: "mcp-agent-lab", stage: "foundation" };

export * from "./cases/index.js";
export * from "./engine/index.js";

export * from "./graders/index.js";
export * from "./report/index.js";
export * from "./mcp/index.js";
export * from "./faults/index.js";
export * from "./security/index.js";
export * from "./reliability/index.js";
