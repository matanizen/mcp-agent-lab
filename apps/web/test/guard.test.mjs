import { test } from "node:test";
import assert from "node:assert/strict";
import { guardRun, guardAccess, isPrivateHost } from "../lib/guard.mjs";

test("private and loopback hosts blocked by default", () => {
  for (const u of ["https://127.0.0.1/mcp","https://10.0.0.5/mcp","https://192.168.1.1/mcp","https://172.16.0.1/mcp","https://169.254.169.254/latest","https://localhost/mcp","https://[::1]/mcp"])
    assert.equal(guardRun({transport:"http",target:u},{}).ok,false,u);
  assert.equal(isPrivateHost("8.8.8.8"),false);
});
test("public https allowed, http and query tokens rejected", () => {
  assert.equal(guardRun({transport:"http",target:"https://mcp.example.com/mcp"},{}).ok,true);
  assert.equal(guardRun({transport:"http",target:"http://mcp.example.com/mcp"},{}).ok,false);
  assert.equal(guardRun({transport:"http",target:"https://mcp.example.com/mcp?token=x"},{}).ok,false);
});
test("stdio disabled unless explicitly enabled", () => {
  assert.equal(guardRun({transport:"stdio",target:"npx x"},{}).ok,false);
  assert.equal(guardRun({transport:"stdio",target:"npx x"},{LAB_ALLOW_STDIO:"1"}).ok,true);
});
test("access: token enforced, production fails closed", () => {
  const h=(v)=>({get:()=>v});
  assert.equal(guardAccess(h("k"),{LAB_ACCESS_TOKEN:"k"}).ok,true);
  assert.equal(guardAccess(h("no"),{LAB_ACCESS_TOKEN:"k"}).ok,false);
  assert.equal(guardAccess(h(null),{NODE_ENV:"production"}).ok,false);
  assert.equal(guardAccess(h(null),{NODE_ENV:"production",LAB_ALLOW_PUBLIC:"1"}).ok,true);
  assert.equal(guardAccess(h(null),{NODE_ENV:"development"}).ok,true);
});
