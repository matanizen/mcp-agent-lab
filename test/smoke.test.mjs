import { test } from "node:test";
import assert from "node:assert/strict";
import { lab } from "../dist/src/index.js";

test("toolchain smoke: compiled strict TS module loads under node test runner", () => {
  assert.equal(lab.name, "mcp-agent-lab");
  assert.equal(lab.stage, "foundation");
});
