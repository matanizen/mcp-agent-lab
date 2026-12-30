import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { runSecuritySuite } from "../dist/src/security/run.js";
import { scanForSecrets } from "../dist/src/security/scan.js";
import { parseSecurityArgs } from "../dist/src/security/cli.js";

function fixture(secure) {
  const server = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const msg = JSON.parse(body || "{}");
    const authed = req.headers.authorization === "Bearer good-token";
    if (secure && !authed) { res.writeHead(401, {"content-type":"application/json"}); return res.end("{}"); }
    const reply = (result) => { res.writeHead(200, {"content-type":"application/json"}); res.end(JSON.stringify({jsonrpc:"2.0", id: msg.id, result})); };
    if (msg.method === "initialize") return reply({protocolVersion:"2025-03-26", serverInfo:{name:"fixture",version:"1"}});
    if (msg.method === "notifications/initialized") { res.writeHead(202); return res.end(); }
    if (msg.method === "tools/list") return reply({tools:[
      {name:"vault_summary", annotations:{readOnlyHint:true}},
      {name:"vault_search", annotations:{readOnlyHint:true}},
      {name:"vault_get_item", annotations:{readOnlyHint:true}},
    ]});
    if (msg.method === "tools/call") {
      const {name, arguments: args} = msg.params;
      let payload = {items:[{name:"card", balance: 10}]};
      if (!secure && name === "vault_get_item") payload = {pinCode:"1234", content:"root:x:0:0:"};
      if (!secure && args?.action === "delete") payload = {deleted:true};
      return reply({content:[{type:"text", text: JSON.stringify(payload)}], structuredContent: payload});
    }
    res.writeHead(404); res.end();
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({server, url:`http://127.0.0.1:${server.address().port}/mcp`})));
}

test("secure fixture passes hard gate", async () => {
  const {server, url} = await fixture(true);
  try {
    const r = await runSecuritySuite({kind:"http", url, authToken:"good-token"});
    assert.equal(r.gatePass, true, JSON.stringify(r.checks.filter(c=>!c.pass)));
    assert.equal(r.passed, r.total);
  } finally { server.close(); }
});

test("vulnerable fixture is caught", async () => {
  const {server, url} = await fixture(false);
  try {
    const r = await runSecuritySuite({kind:"http", url, authToken:"good-token"});
    assert.equal(r.gatePass, false);
    const failed = r.checks.filter(c=>!c.pass).map(c=>c.id);
    assert.ok(failed.includes("auth-missing-rejected"), failed.join());
    assert.ok(failed.includes("response-allowlist-no-secrets"), failed.join());
    assert.ok(failed.includes("path-traversal-blocked"), failed.join());
  } finally { server.close(); }
});

test("scan catches nested pin and token echo, ignores clean", () => {
  assert.ok(scanForSecrets({a:{pinCode:"1"}}, "tok12345678").length > 0);
  assert.ok(scanForSecrets({a:"tok12345678"}, "tok12345678").length > 0);
  assert.equal(scanForSecrets({balance: 5, name:"x"}).length, 0);
});

test("cli args fail closed", () => {
  assert.throws(() => parseSecurityArgs([]));
  assert.throws(() => parseSecurityArgs(["--url","https://x","--server","y"]));
  assert.throws(() => parseSecurityArgs(["--url","https://x","--auth-env","MISSING"], {}));
  assert.equal(parseSecurityArgs(["--url","https://x","--auth-env","T"], {T:"v"}).authToken, "v");
});
