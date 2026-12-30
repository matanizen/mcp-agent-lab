import { test } from "node:test";
import assert from "node:assert/strict";
import { validateTarget } from "../lib/validate.mjs";

test("accepts https URL and localhost http", () => {
  assert.equal(validateTarget("http", "https://example.com/mcp").ok, true);
  assert.equal(validateTarget("http", "http://localhost:3000/mcp").ok, true);
});
test("rejects remote http, credentials and query tokens", () => {
  assert.equal(validateTarget("http", "http://example.com/mcp").ok, false);
  assert.equal(validateTarget("http", "https://user:pass@example.com/mcp").ok, false);
  assert.equal(validateTarget("http", "https://example.com/mcp?token=abc").ok, false);
});
test("stdio: plain command ok, shell operators rejected", () => {
  assert.equal(validateTarget("stdio", "npx -y @modelcontextprotocol/server-everything").ok, true);
  assert.equal(validateTarget("stdio", "npx x; rm -rf /").ok, false);
  assert.equal(validateTarget("stdio", "node s.js | tee log").ok, false);
});
test("empty and unknown transport fail closed", () => {
  assert.equal(validateTarget("http", "  ").ok, false);
  assert.equal(validateTarget("ftp", "x").ok, false);
});
