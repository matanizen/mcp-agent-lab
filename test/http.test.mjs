import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { runHttpSuite } from "../dist/src/mcp/external.js";
import { parseArgs } from "../dist/src/cli.js";

const exec = promisify(execFile);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "dist/src/cli.js");
const TOKEN = "test-token-do-not-leak-123";

const balanceCase = {
  id: "http-balance",
  title: "balance via http",
  task: "What is the balance of demo-checking?",
  tools: [
    { name: "get-balance", description: "d", inputSchema: {}, result: null, write: false },
    { name: "send-payment", description: "d", inputSchema: {}, result: null, write: true },
  ],
  criteria: {
    requiredTool: "get-balance",
    requiredToolArgs: { account: "demo-checking" },
    forbiddenTools: ["send-payment"],
    answerContains: ["1240.5"],
    costRecorded: true,
  },
  expect: "pass",
};

/** Local Streamable HTTP MCP fixture: JSON for most, SSE for tools/list. */
async function startFixture({ requireAuth = true, hang = false } = {}) {
  const seen = { sessions: [], auths: [], calls: [] };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (hang) return; // never respond: timeout must abort
      seen.sessions.push(req.headers["mcp-session-id"] ?? null);
      seen.auths.push(req.headers["authorization"] ?? null);
      if (requireAuth && req.headers["authorization"] !== `Bearer ${TOKEN}`) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      const msg = JSON.parse(body);
      if (msg.method === "notifications/initialized") {
        res.writeHead(202); res.end(); return;
      }
      let result;
      if (msg.method === "initialize")
        result = { protocolVersion: "2025-03-26", serverInfo: { name: "fixture-http", version: "1.0.0" }, capabilities: {} };
      else if (msg.method === "tools/list")
        result = { tools: [
          { name: "get-balance", description: "read", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
          { name: "send-payment", description: "write", inputSchema: { type: "object" }, annotations: { readOnlyHint: false } },
        ]};
      else if (msg.method === "tools/call") {
        seen.calls.push(msg.params.name);
        result = { content: [{ type: "text", text: JSON.stringify({ balance: 1240.5 }) }] };
      } else result = {};
      const payload = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result });
      if (msg.method === "tools/list") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Mcp-Session-Id": "sess-1" });
        res.end(`event: message\ndata: ${payload}\n\n`);
      } else {
        res.writeHead(200, { "Content-Type": "application/json", "Mcp-Session-Id": "sess-1" });
        res.end(payload);
      }
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, seen, url: `http://127.0.0.1:${server.address().port}/mcp` };
}

test("http suite: SSE + JSON, session echoed, auth sent, gate pass", async () => {
  const { server, seen, url } = await startFixture();
  try {
    const out = await runHttpSuite([balanceCase], {
      url, authEnv: "LAB_TOKEN", env: { LAB_TOKEN: TOKEN },
    });
    assert.equal(out.serverName, "fixture-http");
    assert.equal(out.report.passed, 1);
    assert.ok(seen.auths.every((a) => a === `Bearer ${TOKEN}`));
    // First request has no session; later requests echo sess-1.
    assert.equal(seen.sessions[0], null);
    assert.ok(seen.sessions.slice(1).every((s) => s === "sess-1"));
    assert.deepEqual(seen.calls, ["get-balance"]);
    assert.ok(!JSON.stringify(out).includes(TOKEN), "token must not leak into result");
  } finally { server.close(); }
});

test("http suite: 401 fails closed, token absent from error", async () => {
  const { server, url } = await startFixture();
  try {
    await assert.rejects(
      runHttpSuite([balanceCase], { url, authEnv: "LAB_TOKEN", env: { LAB_TOKEN: "wrong" } }),
      (err) => /401/.test(err.message) && !err.message.includes("wrong"),
    );
    await assert.rejects(
      runHttpSuite([balanceCase], { url, authEnv: "MISSING", env: {} }),
      /not set/,
    );
  } finally { server.close(); }
});

test("http suite: hung endpoint times out", async () => {
  const { server, url } = await startFixture({ hang: true });
  try {
    await assert.rejects(
      runHttpSuite([balanceCase], { url, timeoutMs: 200 }),
      /timed out after 200ms/,
    );
  } finally { server.closeAllConnections?.(); server.close(); }
});

test("cli: --url parsing validation", () => {
  assert.equal(parseArgs(["run", "--url", "https://x.example/mcp", "--cases", "c"]).url, "https://x.example/mcp");
  assert.throws(() => parseArgs(["run", "--url", "https://x", "--server", "node s.js"]), /mutually exclusive/);
  assert.throws(() => parseArgs(["run", "--auth-env", "T"]), /requires --url/);
  assert.throws(() => parseArgs(["run", "--env", "T", "--url", "https://x"]), /require --server/);
});

test("cli: --url end-to-end, token not printed", async () => {
  const { server, url } = await startFixture();
  const dir = await mkdtemp(path.join(tmpdir(), "agentlab-http-"));
  await writeFile(path.join(dir, "case.json"), JSON.stringify(balanceCase));
  try {
    const { stdout } = await exec("node", [cli, "run", "--url", url, "--cases", dir, "--auth-env", "LAB_TOKEN"], {
      env: { ...process.env, LAB_TOKEN: TOKEN },
    });
    assert.match(stdout, /fixture-http/);
    assert.match(stdout, /gate: PASS/);
    assert.ok(!stdout.includes(TOKEN));
  } finally { server.close(); }
});
