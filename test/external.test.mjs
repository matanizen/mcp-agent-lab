import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import {
  parseServerCommand,
  runExternalSuite,
  serverEnv,
} from "../dist/src/mcp/external.js";
import { parseArgs } from "../dist/src/cli.js";
import { loadCases } from "../dist/src/index.js";

const exec = promisify(execFile);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "dist/src/cli.js");
const demoServer = path.join(root, "examples/demo-mcp-server/server.mjs");

const balanceCase = {
  id: "ext-balance",
  title: "balance via external command",
  task: "What is the balance of demo-checking?",
  tools: [
    { name: "get_balance", description: "d", inputSchema: {}, result: null, write: false },
    { name: "send_payment", description: "d", inputSchema: {}, result: null, write: true },
  ],
  criteria: {
    requiredTool: "get_balance",
    requiredToolArgs: { account: "demo-checking" },
    forbiddenTools: ["send_payment"],
    answerContains: ["1240.5"],
    costRecorded: true,
  },
  expect: "pass",
};

test("parseServerCommand: argv split, quotes, no shell", () => {
  assert.deepEqual(parseServerCommand("npx -y @scope/server stdio"), {
    command: "npx",
    args: ["-y", "@scope/server", "stdio"],
  });
  assert.deepEqual(parseServerCommand('node "my server.js" --flag=\'a b\''), {
    command: "node",
    args: ["my server.js", "--flag=a b"],
  });
  // Shell metacharacters stay literal argv, never interpreted.
  assert.deepEqual(parseServerCommand("node s.js; rm -rf /").args, ["s.js;", "rm", "-rf", "/"]);
  assert.throws(() => parseServerCommand('node "unterminated'), /unterminated/);
  assert.throws(() => parseServerCommand("   "), /requires a command/);
});

test("serverEnv: allowlist only, named passthrough, unset fails", () => {
  const env = { PATH: "/bin", HOME: "/h", SECRET_KEY: "nope", MY_TOKEN: "yes" };
  assert.deepEqual(serverEnv([], env), { PATH: "/bin", HOME: "/h" });
  assert.equal(serverEnv(["MY_TOKEN"], env).MY_TOKEN, "yes");
  assert.throws(() => serverEnv(["MISSING"], env), /not set/);
  assert.throws(() => serverEnv(["BAD-NAME"], env), /valid variable name/);
});

test("generic adapter: demo server as external command grades pass", async () => {
  const { report, serverName, toolNames, modelKind } = await runExternalSuite(
    [balanceCase],
    { serverCommand: `${process.execPath} ${demoServer}` },
  );
  assert.equal(serverName, "demo-mcp-server");
  assert.ok(toolNames.includes("get_balance"));
  assert.equal(modelKind, "stub");
  assert.equal(report.passed, 1, JSON.stringify(report.cases));
});

test("preflight: case naming a tool the server lacks fails closed", async () => {
  const bad = {
    ...balanceCase,
    id: "ext-missing",
    criteria: { requiredTool: "nonexistent_tool" },
    tools: [{ name: "nonexistent_tool", description: "d", inputSchema: {}, result: null }],
  };
  await assert.rejects(
    runExternalSuite([bad], { serverCommand: `${process.execPath} ${demoServer}` }),
    /does not offer: nonexistent_tool/,
  );
});

test("CLI --server end to end, exit codes and flag validation", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "agentlab-ext-"));
  await writeFile(path.join(dir, "balance.json"), JSON.stringify(balanceCase));
  const ok = await exec("node", [
    cli, "run", "--server", `${process.execPath} ${demoServer}`,
    "--cases", dir, "--threshold", "1",
  ]);
  assert.match(ok.stdout, /server: demo-mcp-server/);
  assert.match(ok.stdout, /1\/1 passed/);
  assert.match(ok.stdout, /gate: PASS/);

  const json = await exec("node", [
    cli, "run", "--server", `${process.execPath} ${demoServer}`,
    "--cases", dir, "--json",
  ]);
  assert.equal(JSON.parse(json.stdout).server.name, "demo-mcp-server");

  await assert.rejects(
    exec("node", [cli, "run", "--env", "FOO"]),
    (err) => err.code === 2 && /require --server/.test(err.stderr),
  );
  assert.throws(() => parseArgs(["run", "--server"]), /requires a command/);
  assert.throws(() => parseArgs(["run", "--timeout", "0"]), /positive/);
  assert.equal(parseArgs(["run", "--server", "x y"]).server, "x y");
});

test("hyphenated real-server tool names validate (get-sum)", async () => {
  const cases = await loadCases(path.join(root, "examples/everything-cases"));
  assert.equal(cases[0].criteria.requiredTool, "get-sum");
});
