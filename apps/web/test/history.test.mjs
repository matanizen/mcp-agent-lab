import { test } from "node:test";
import assert from "node:assert/strict";
import { addRun, parseRuns, shortTarget, MAX_RUNS } from "../lib/history.mjs";
test("history caps and prepends", () => {
  let runs = [];
  for (let i = 0; i < MAX_RUNS + 5; i++) runs = addRun(runs, { target: "x", suite: "security", passed: i, total: 1, at: i });
  assert.equal(runs.length, MAX_RUNS); assert.equal(runs[0].passed, MAX_RUNS + 4);
});
test("corrupt storage fails to empty, junk entries dropped", () => {
  assert.deepEqual(parseRuns("not json"), []);
  assert.deepEqual(parseRuns('[{"target":1}]'), []);
  assert.equal(parseRuns('[{"target":"a","suite":"security","passed":1,"total":2,"at":3}]').length, 1);
});
test("short target hides path and command args", () => {
  assert.equal(shortTarget("https://mcp.example.com/secret-path"), "mcp.example.com");
  assert.equal(shortTarget("node ../../examples/demo/server.mjs"), "node server.mjs");
});
