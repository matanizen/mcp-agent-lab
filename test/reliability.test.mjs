import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { runReliabilitySuite, p95 } from "../dist/src/reliability/run.js";
import { parseReliabilityArgs } from "../dist/src/reliability/cli.js";

function fixture(mode) {
  let calls = 0;
  const server = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const msg = JSON.parse(body || "{}");
    const reply = (result) => { res.writeHead(200, {"content-type":"application/json"}); res.end(JSON.stringify({jsonrpc:"2.0", id: msg.id, result})); };
    if (msg.method === "initialize") return reply({protocolVersion: msg.params?.protocolVersion ?? "2025-03-26", serverInfo:{name:"fixture",version:"1"}});
    if (msg.method === "notifications/initialized") { res.writeHead(202); return res.end(); }
    if (msg.method === "tools/list") return reply({tools:[
      {name:"vault_summary", annotations:{readOnlyHint:true}},
      {name:"vault_search", annotations:{readOnlyHint:true}},
    ]});
    if (msg.method === "tools/call") {
      const {name} = msg.params;
      if (name === "agentlab_nonexistent_tool") { res.writeHead(200, {"content-type":"application/json"}); return res.end(JSON.stringify({jsonrpc:"2.0", id: msg.id, error:{code:-32602, message:"unknown tool"}})); }
      if (mode === "slow") await new Promise(r => setTimeout(r, 300));
      calls++;
      const payload = mode === "flaky" ? {balance: calls} : {balance: 10};
      return reply({content:[{type:"text", text: JSON.stringify(payload)}], structuredContent: payload});
    }
    res.writeHead(404); res.end();
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({server, url:`http://127.0.0.1:${server.address().port}/mcp`})));
}

test("reliable fixture passes threshold gate", async () => {
  const {server, url} = await fixture("good");
  try {
    const r = await runReliabilitySuite({kind:"http", url});
    assert.equal(r.gatePass, true, JSON.stringify(r.checks.filter(c=>!c.pass)));
  } finally { server.close(); }
});

test("flaky fixture fails consistency", async () => {
  const {server, url} = await fixture("flaky");
  try {
    const r = await runReliabilitySuite({kind:"http", url, threshold: 1});
    assert.equal(r.gatePass, false);
    assert.ok(r.checks.some(c => c.id === "repeat-consistency" && !c.pass));
  } finally { server.close(); }
});

test("slow fixture fails latency budget", async () => {
  const {server, url} = await fixture("slow");
  try {
    const r = await runReliabilitySuite({kind:"http", url, latencyBudgetMs: 100, threshold: 1});
    assert.ok(r.checks.some(c => c.id.startsWith("latency-p95") && !c.pass), JSON.stringify(r.checks));
  } finally { server.close(); }
});

test("p95 and cli fail closed", () => {
  assert.equal(p95([1,2,3,4,100]), 100);
  assert.throws(() => parseReliabilityArgs([]));
  assert.throws(() => parseReliabilityArgs(["--url","https://x","--threshold","2"]));
  assert.equal(parseReliabilityArgs(["--url","https://x","--auth-env","T"], {T:"v"}).authToken, "v");
});
