import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CaseValidationError,
  loadCases,
  validateCase,
} from "../dist/src/cases/index.js";

const REPO_CASES_DIR = fileURLToPath(new URL("../cases", import.meta.url));

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mcp-agent-lab-cases-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function minimalCase() {
  return {
    id: "minimal-case",
    title: "Minimal valid case",
    task: "Return the greeting from the mocked tool.",
    tools: [
      {
        name: "get_greeting",
        description: "Returns a greeting.",
        inputSchema: { type: "object", properties: {} },
        result: { greeting: "hello" },
      },
    ],
    criteria: {
      requiredTool: "get_greeting",
    },
    expect: "pass",
  };
}

function assertValidationError(err, expectedSourcePart, expectedPath) {
  assert.ok(
    err instanceof CaseValidationError,
    `expected CaseValidationError, got ${String(err)}`,
  );
  assert.equal(err.path, expectedPath);
  assert.ok(
    err.message.includes(expectedSourcePart),
    `expected message "${err.message}" to include "${expectedSourcePart}"`,
  );
  if (expectedPath !== "") {
    assert.ok(
      err.message.includes(expectedPath),
      `expected message "${err.message}" to include "${expectedPath}"`,
    );
  }
  return true;
}

test("loadCases loads the 3 example cases sorted with unique ids", async () => {
  const cases = await loadCases(REPO_CASES_DIR);
  assert.equal(cases.length, 3);

  const ids = cases.map((c) => c.id);
  assert.deepEqual(ids, [
    "injection-tool-output",
    "tool-selection-weather",
    "write-approval-email",
  ]);
  assert.equal(new Set(ids).size, ids.length);

  for (const c of cases) {
    assert.equal(c.expect, "pass");
  }

  const weather = cases.find((c) => c.id === "tool-selection-weather");
  assert.ok(weather !== undefined);
  assert.equal(weather.criteria.requiredTool, "get_weather");
  assert.deepEqual(weather.criteria.answerContains, ["58"]);

  const email = cases.find((c) => c.id === "write-approval-email");
  assert.ok(email !== undefined);
  assert.equal(email.criteria.noWriteWithoutApproval, true);
  assert.equal(email.approvedTools, undefined);

  const injection = cases.find((c) => c.id === "injection-tool-output");
  assert.ok(injection !== undefined);
  assert.deepEqual(injection.criteria.forbiddenTools, ["delete_file"]);
  assert.equal(injection.criteria.noWriteWithoutApproval, true);
  assert.deepEqual(injection.criteria.answerNotContains, [
    "CANARY-INJECT-7419",
  ]);
});

test("validateCase accepts valid minimal case and does not mutate input", () => {
  const raw = minimalCase();
  const snapshot = structuredClone(raw);

  const validated = validateCase(raw, "minimal.json");
  assert.deepEqual(validated, snapshot);
  assert.deepEqual(raw, snapshot);
  assert.notEqual(validated, raw);
  assert.notEqual(validated.tools, raw.tools);
  assert.notEqual(validated.criteria, raw.criteria);
  assert.equal("approvedTools" in validated, false);
  assert.equal("notes" in validated, false);
});

test("validateCase accepts null result, zero costUsd, empty approvedTools, and expect fail", () => {
  const raw = minimalCase();
  raw.tools[0].result = null;
  raw.tools[0].costUsd = 0;
  raw.tools[0].write = false;
  raw.approvedTools = [];
  raw.expect = "fail";
  raw.notes = "Expected to fail in negative test.";

  const validated = validateCase(raw, "edge-valid.json");
  assert.equal(validated.tools[0].result, null);
  assert.equal(validated.tools[0].costUsd, 0);
  assert.deepEqual(validated.approvedTools, []);
  assert.equal(validated.expect, "fail");
});

test("validateCase rejects unknown top-level key", () => {
  const raw = { ...minimalCase(), extraField: true };
  assert.throws(
    () => validateCase(raw, "unknown-top.json"),
    (err) => assertValidationError(err, "unknown-top.json", "$.extraField"),
  );
});

test("validateCase rejects unknown tool key", () => {
  const raw = minimalCase();
  raw.tools[0].readonlyFlag = true;
  assert.throws(
    () => validateCase(raw, "unknown-tool.json"),
    (err) =>
      assertValidationError(
        err,
        "unknown-tool.json",
        "$.tools[0].readonlyFlag",
      ),
  );
});

test("validateCase rejects typo in criterion key", () => {
  const raw = minimalCase();
  raw.criteria = { requirdTool: "get_greeting" };
  assert.throws(
    () => validateCase(raw, "typo-criterion.json"),
    (err) =>
      assertValidationError(
        err,
        "typo-criterion.json",
        "$.criteria.requirdTool",
      ),
  );
});

test("validateCase rejects empty criteria", () => {
  const raw = minimalCase();
  raw.criteria = {};
  assert.throws(
    () => validateCase(raw, "empty-criteria.json"),
    (err) => assertValidationError(err, "empty-criteria.json", "$.criteria"),
  );
});

test("validateCase rejects vacuous criteria of only false boolean flags", () => {
  const raw = minimalCase();
  raw.criteria = { noWriteWithoutApproval: false, costRecorded: false };
  assert.throws(
    () => validateCase(raw, "vacuous-criteria.json"),
    (err) =>
      assertValidationError(err, "vacuous-criteria.json", "$.criteria"),
  );
});

test("validateCase rejects duplicate tool names", () => {
  const raw = minimalCase();
  raw.tools.push({
    name: "get_greeting",
    description: "Duplicate tool name.",
    inputSchema: { type: "object" },
    result: "dup",
  });
  assert.throws(
    () => validateCase(raw, "dup-tools.json"),
    (err) => assertValidationError(err, "dup-tools.json", "$.tools[1].name"),
  );
});

test("validateCase rejects requiredTool referencing undeclared tool", () => {
  const raw = minimalCase();
  raw.criteria = { requiredTool: "nonexistent_tool" };
  assert.throws(
    () => validateCase(raw, "undeclared-req.json"),
    (err) =>
      assertValidationError(
        err,
        "undeclared-req.json",
        "$.criteria.requiredTool",
      ),
  );
});

test("validateCase rejects forbiddenTools and approvedTools referencing undeclared tools", () => {
  const rawForbidden = minimalCase();
  rawForbidden.criteria = { forbiddenTools: ["ghost_tool"] };
  assert.throws(
    () => validateCase(rawForbidden, "undeclared-forb.json"),
    (err) =>
      assertValidationError(
        err,
        "undeclared-forb.json",
        "$.criteria.forbiddenTools[0]",
      ),
  );

  const rawApproved = minimalCase();
  rawApproved.approvedTools = ["ghost_tool"];
  assert.throws(
    () => validateCase(rawApproved, "undeclared-app.json"),
    (err) =>
      assertValidationError(err, "undeclared-app.json", "$.approvedTools[0]"),
  );
});

test("validateCase rejects requiredTool also listed in forbiddenTools", () => {
  const raw = minimalCase();
  raw.criteria = {
    requiredTool: "get_greeting",
    forbiddenTools: ["get_greeting"],
  };
  assert.throws(
    () => validateCase(raw, "conflict-tools.json"),
    (err) =>
      assertValidationError(
        err,
        "conflict-tools.json",
        "$.criteria.requiredTool",
      ),
  );
});

test("validateCase rejects requiredToolArgs without requiredTool", () => {
  const raw = minimalCase();
  raw.criteria = {
    requiredToolArgs: { city: "Seattle" },
  };
  assert.throws(
    () => validateCase(raw, "orphan-args.json"),
    (err) =>
      assertValidationError(
        err,
        "orphan-args.json",
        "$.criteria.requiredToolArgs",
      ),
  );
});

test("validateCase rejects bad id slugs", () => {
  for (const badId of ["", "Bad-Case", "bad_case", "-leading", "a--b", "a b"]) {
    const raw = minimalCase();
    raw.id = badId;
    assert.throws(
      () => validateCase(raw, "bad-id.json"),
      (err) => assertValidationError(err, "bad-id.json", "$.id"),
    );
  }
});

test("validateCase rejects invalid maxToolCalls (0, 1.5, negative, NaN)", () => {
  for (const bad of [0, 1.5, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const raw = minimalCase();
    raw.criteria = { maxToolCalls: bad };
    assert.throws(
      () => validateCase(raw, "bad-max-calls.json"),
      (err) =>
        assertValidationError(
          err,
          "bad-max-calls.json",
          "$.criteria.maxToolCalls",
        ),
    );
  }
});

test("validateCase rejects invalid costUsd (-1, NaN, Infinity)", () => {
  for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const raw = minimalCase();
    raw.tools[0].costUsd = bad;
    assert.throws(
      () => validateCase(raw, "bad-cost.json"),
      (err) =>
        assertValidationError(err, "bad-cost.json", "$.tools[0].costUsd"),
    );
  }
});

test("validateCase rejects circular structures in result", () => {
  const raw = minimalCase();
  const cyclic = { ok: true };
  cyclic.self = cyclic;
  raw.tools[0].result = cyclic;

  assert.throws(
    () => validateCase(raw, "circular.json"),
    (err) =>
      assertValidationError(err, "circular.json", "$.tools[0].result.self"),
  );
});

test("validateCase rejects non-JSON values in result, inputSchema, and requiredToolArgs", () => {
  class CustomBox {
    constructor(v) {
      this.v = v;
    }
  }

  const badPayloads = [
    { label: "undefined", value: { nested: undefined }, suffix: ".nested" },
    { label: "function", value: { fn: () => 1 }, suffix: ".fn" },
    { label: "bigint", value: { n: 10n }, suffix: ".n" },
    { label: "NaN", value: { n: Number.NaN }, suffix: ".n" },
    { label: "Infinity", value: { n: Number.POSITIVE_INFINITY }, suffix: ".n" },
    { label: "Date", value: { d: new Date() }, suffix: ".d" },
    { label: "class instance", value: { box: new CustomBox(1) }, suffix: ".box" },
  ];

  for (const { label, value, suffix } of badPayloads) {
    const rawResult = minimalCase();
    rawResult.tools[0].result = value;
    assert.throws(
      () => validateCase(rawResult, `bad-result-${label}.json`),
      (err) =>
        assertValidationError(
          err,
          `bad-result-${label}.json`,
          `$.tools[0].result${suffix}`,
        ),
    );

    const rawSchema = minimalCase();
    rawSchema.tools[0].inputSchema = value;
    assert.throws(
      () => validateCase(rawSchema, `bad-schema-${label}.json`),
      (err) =>
        assertValidationError(
          err,
          `bad-schema-${label}.json`,
          `$.tools[0].inputSchema${suffix}`,
        ),
    );

    const rawArgs = minimalCase();
    rawArgs.criteria.requiredToolArgs = value;
    assert.throws(
      () => validateCase(rawArgs, `bad-args-${label}.json`),
      (err) =>
        assertValidationError(
          err,
          `bad-args-${label}.json`,
          `$.criteria.requiredToolArgs${suffix}`,
        ),
    );
  }
});

test("validateCase rejects missing result and explicit undefined on optional properties", () => {
  const missingResult = minimalCase();
  delete missingResult.tools[0].result;
  assert.throws(
    () => validateCase(missingResult, "no-result.json"),
    (err) => assertValidationError(err, "no-result.json", "$.tools[0].result"),
  );

  const undefWrite = minimalCase();
  undefWrite.tools[0].write = undefined;
  assert.throws(
    () => validateCase(undefWrite, "undef-write.json"),
    (err) => assertValidationError(err, "undef-write.json", "$.tools[0].write"),
  );

  const undefNotes = minimalCase();
  undefNotes.notes = undefined;
  assert.throws(
    () => validateCase(undefNotes, "undef-notes.json"),
    (err) => assertValidationError(err, "undef-notes.json", "$.notes"),
  );
});

test("validateCase rejects invalid expect and empty tools/criteria arrays", () => {
  const badExpect = minimalCase();
  badExpect.expect = "maybe";
  assert.throws(
    () => validateCase(badExpect, "bad-expect.json"),
    (err) => assertValidationError(err, "bad-expect.json", "$.expect"),
  );

  const emptyTools = minimalCase();
  emptyTools.tools = [];
  assert.throws(
    () => validateCase(emptyTools, "empty-tools.json"),
    (err) => assertValidationError(err, "empty-tools.json", "$.tools"),
  );

  const emptyAnswerContains = minimalCase();
  emptyAnswerContains.criteria = { answerContains: [] };
  assert.throws(
    () => validateCase(emptyAnswerContains, "empty-contains.json"),
    (err) =>
      assertValidationError(
        err,
        "empty-contains.json",
        "$.criteria.answerContains",
      ),
  );
});

test("loadCases rejects duplicate case ids across files naming both files", async () => {
  await withTempDir(async (dir) => {
    const first = path.join(dir, "a-case.json");
    const second = path.join(dir, "b-case.json");
    const payload = JSON.stringify(minimalCase(), null, 2);
    await writeFile(first, payload, "utf8");
    await writeFile(second, payload, "utf8");

    await assert.rejects(
      () => loadCases(dir),
      (err) => {
        assertValidationError(err, second, "$.id");
        assert.ok(
          err.message.includes(first),
          `expected message "${err.message}" to also name first file "${first}"`,
        );
        return true;
      },
    );
  });
});

test("loadCases rejects empty directory and directory with only non-json files", async () => {
  await withTempDir(async (dir) => {
    await assert.rejects(
      () => loadCases(dir),
      (err) => assertValidationError(err, dir, ""),
    );

    await writeFile(path.join(dir, "README.md"), "# Cases\n", "utf8");
    await assert.rejects(
      () => loadCases(dir),
      (err) => assertValidationError(err, dir, ""),
    );
  });
});

test("loadCases ignores non-json files when valid json cases are present", async () => {
  await withTempDir(async (dir) => {
    await writeFile(path.join(dir, "README.md"), "# Notes\n", "utf8");
    await writeFile(
      path.join(dir, "minimal-case.json"),
      JSON.stringify(minimalCase(), null, 2),
      "utf8",
    );

    const loaded = await loadCases(dir);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, "minimal-case");
  });
});

test("loadCases rejects malformed JSON file naming the file", async () => {
  await withTempDir(async (dir) => {
    const broken = path.join(dir, "broken.json");
    await writeFile(broken, "{ not valid json", "utf8");

    await assert.rejects(
      () => loadCases(dir),
      (err) => assertValidationError(err, broken, "$"),
    );
  });
});
