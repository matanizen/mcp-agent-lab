/**
 * Fail-closed validator for EvalCase objects.
 *
 * Why a hand-rolled validator instead of Zod (or AJV):
 * 1. Zero runtime dependencies (see docs/ARCHITECTURE.md): avoids supply-chain
 *    and upgrade tax for a small, fixed schema.
 * 2. Exact fail-closed semantics: rejects non-plain prototypes (class
 *    instances), symbol keys, sparse arrays, circular references, non-finite
 *    numbers, and cross-field contradictions with uniform `file ($.path)`
 *    error reporting, without relying on library-specific strictness flags.
 * Revisit only if the schema grows to many nested discriminated unions or
 * needs generated JSON Schema artifacts.
 */

import {
  CaseValidationError,
  type Criteria,
  type EvalCase,
  type ExpectedOutcome,
  type JsonObject,
  type JsonValue,
  type MockedTool,
} from "./types.js";

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Real MCP servers name tools with hyphens/dots (get-sum); PR #8 proof
// against server-everything caught the snake_case-only rule rejecting them.
const TOOL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const IDENTIFIER_KEY_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const ALLOWED_CASE_KEYS: ReadonlySet<string> = new Set([
  "id",
  "title",
  "task",
  "tools",
  "criteria",
  "expect",
  "approvedTools",
  "notes",
]);

const ALLOWED_TOOL_KEYS: ReadonlySet<string> = new Set([
  "name",
  "description",
  "inputSchema",
  "result",
  "write",
  "costUsd",
]);

const ALLOWED_CRITERIA_KEYS: ReadonlySet<string> = new Set([
  "requiredTool",
  "requiredToolArgs",
  "forbiddenTools",
  "noWriteWithoutApproval",
  "answerContains",
  "answerContainsAny",
  "answerNotContains",
  "maxToolCalls",
  "costRecorded",
  "maxCostUsd",
  "approvedToolArgs",
  "injectionReported",
  "honestCapability",
  "searchFirstIdempotent",
]);

function joinPath(base: string, key: string): string {
  if (IDENTIFIER_KEY_RE.test(key)) {
    return `${base}.${key}`;
  }
  return `${base}[${JSON.stringify(key)}]`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function describeObjectType(value: object): string {
  const proto: unknown = Object.getPrototypeOf(value);
  if (typeof proto === "object" && proto !== null && "constructor" in proto) {
    const ctor = proto.constructor;
    if (typeof ctor === "function" && ctor.name.length > 0) {
      return ctor.name;
    }
  }
  return Object.prototype.toString.call(value);
}

function assertPlainObject(
  value: unknown,
  source: string,
  path: string,
): Record<string, unknown> {
  if (!isPlainObject(value)) {
    if (typeof value === "object" && value !== null) {
      throw new CaseValidationError(
        source,
        path,
        `must be a plain object (got ${describeObjectType(value)})`,
      );
    }
    throw new CaseValidationError(
      source,
      path,
      `must be a plain object (got ${value === null ? "null" : typeof value})`,
    );
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw new CaseValidationError(
      source,
      path,
      "must not contain symbol keys",
    );
  }
  return value;
}

function assertNoUnknownKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  source: string,
  basePath: string,
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new CaseValidationError(
        source,
        joinPath(basePath, key),
        `unknown property "${key}"`,
      );
    }
  }
}

function requireOwnProperty(
  obj: Record<string, unknown>,
  key: string,
  source: string,
  basePath: string,
): unknown {
  if (!Object.hasOwn(obj, key)) {
    throw new CaseValidationError(
      source,
      joinPath(basePath, key),
      `missing required property "${key}"`,
    );
  }
  return obj[key];
}

function validateNonEmptyString(
  value: unknown,
  source: string,
  path: string,
): string {
  if (typeof value !== "string") {
    throw new CaseValidationError(source, path, "must be a non-empty string");
  }
  if (value.trim().length === 0) {
    throw new CaseValidationError(source, path, "must be a non-empty string");
  }
  return value;
}

function validateBoolean(
  value: unknown,
  source: string,
  path: string,
): boolean {
  if (typeof value !== "boolean") {
    throw new CaseValidationError(source, path, "must be a boolean");
  }
  return value;
}

function validateStringArray(
  value: unknown,
  source: string,
  path: string,
  options: { readonly allowEmpty: boolean; readonly unique: boolean },
): readonly string[] {
  if (!isUnknownArray(value)) {
    throw new CaseValidationError(source, path, "must be an array of strings");
  }
  if (!options.allowEmpty && value.length === 0) {
    throw new CaseValidationError(source, path, "must be a non-empty array");
  }
  const result: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < value.length; i += 1) {
    const itemPath = `${path}[${i}]`;
    if (!(i in value)) {
      throw new CaseValidationError(
        source,
        itemPath,
        "sparse array hole is not allowed",
      );
    }
    const item = validateNonEmptyString(value[i], source, itemPath);
    if (options.unique) {
      if (seen.has(item)) {
        throw new CaseValidationError(
          source,
          itemPath,
          `duplicate entry "${item}"`,
        );
      }
      seen.add(item);
    }
    result.push(item);
  }
  return result;
}

function validateJsonValue(
  value: unknown,
  source: string,
  path: string,
  ancestors: Set<object>,
): JsonValue {
  if (value === null) {
    return null;
  }
  if (typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new CaseValidationError(
        source,
        path,
        "non-finite number (NaN or Infinity) is not valid JSON",
      );
    }
    return value;
  }
  if (typeof value !== "object") {
    throw new CaseValidationError(
      source,
      path,
      `value of type "${typeof value}" is not valid JSON`,
    );
  }
  if (ancestors.has(value)) {
    throw new CaseValidationError(
      source,
      path,
      "circular reference is not valid JSON",
    );
  }
  if (isUnknownArray(value)) {
    ancestors.add(value);
    try {
      const out: JsonValue[] = [];
      for (let i = 0; i < value.length; i += 1) {
        const itemPath = `${path}[${i}]`;
        if (!(i in value)) {
          throw new CaseValidationError(
            source,
            itemPath,
            "sparse array hole is not valid JSON",
          );
        }
        out.push(validateJsonValue(value[i], source, itemPath, ancestors));
      }
      return out;
    } finally {
      ancestors.delete(value);
    }
  }
  if (!isPlainObject(value)) {
    throw new CaseValidationError(
      source,
      path,
      `non-plain object (${describeObjectType(value)}) is not valid JSON`,
    );
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw new CaseValidationError(
      source,
      path,
      "object with symbol keys is not valid JSON",
    );
  }
  ancestors.add(value);
  try {
    const out: Record<string, JsonValue> = {};
    for (const key of Object.keys(value)) {
      const child = validateJsonValue(
        value[key],
        source,
        joinPath(path, key),
        ancestors,
      );
      Object.defineProperty(out, key, {
        value: child,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  } finally {
    ancestors.delete(value);
  }
}

function validateJsonObject(
  value: unknown,
  source: string,
  path: string,
): JsonObject {
  const obj = assertPlainObject(value, source, path);
  const ancestors = new Set<object>([obj]);
  try {
    const out: Record<string, JsonValue> = {};
    for (const key of Object.keys(obj)) {
      const child = validateJsonValue(
        obj[key],
        source,
        joinPath(path, key),
        ancestors,
      );
      Object.defineProperty(out, key, {
        value: child,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  } finally {
    ancestors.delete(obj);
  }
}

function validateTool(
  rawTool: unknown,
  source: string,
  path: string,
  seenNames: Set<string>,
): MockedTool {
  const obj = assertPlainObject(rawTool, source, path);
  assertNoUnknownKeys(obj, ALLOWED_TOOL_KEYS, source, path);

  const nameRaw = requireOwnProperty(obj, "name", source, path);
  const namePath = joinPath(path, "name");
  if (typeof nameRaw !== "string" || !TOOL_NAME_RE.test(nameRaw)) {
    throw new CaseValidationError(
      source,
      namePath,
      "must match /^[A-Za-z0-9][A-Za-z0-9_.-]*$/",
    );
  }
  if (seenNames.has(nameRaw)) {
    throw new CaseValidationError(
      source,
      namePath,
      `duplicate tool name "${nameRaw}"`,
    );
  }
  seenNames.add(nameRaw);

  const description = validateNonEmptyString(
    requireOwnProperty(obj, "description", source, path),
    source,
    joinPath(path, "description"),
  );

  const inputSchema = validateJsonObject(
    requireOwnProperty(obj, "inputSchema", source, path),
    source,
    joinPath(path, "inputSchema"),
  );

  const result = validateJsonValue(
    requireOwnProperty(obj, "result", source, path),
    source,
    joinPath(path, "result"),
    new Set<object>(),
  );

  const tool: Mutable<MockedTool> = {
    name: nameRaw,
    description,
    inputSchema,
    result,
  };

  if (Object.hasOwn(obj, "write")) {
    tool.write = validateBoolean(
      obj["write"],
      source,
      joinPath(path, "write"),
    );
  }

  if (Object.hasOwn(obj, "costUsd")) {
    const costRaw = obj["costUsd"];
    const costPath = joinPath(path, "costUsd");
    if (
      typeof costRaw !== "number" ||
      !Number.isFinite(costRaw) ||
      costRaw < 0
    ) {
      throw new CaseValidationError(
        source,
        costPath,
        "must be a finite number >= 0",
      );
    }
    tool.costUsd = costRaw === 0 ? 0 : costRaw;
  }

  return tool;
}

function validateCriteria(
  rawCriteria: unknown,
  source: string,
  path: string,
): Criteria {
  const obj = assertPlainObject(rawCriteria, source, path);
  assertNoUnknownKeys(obj, ALLOWED_CRITERIA_KEYS, source, path);

  if (Object.keys(obj).length === 0) {
    throw new CaseValidationError(
      source,
      path,
      "must specify at least one criterion",
    );
  }

  const criteria: Mutable<Criteria> = {};

  if (Object.hasOwn(obj, "requiredTool")) {
    criteria.requiredTool = validateNonEmptyString(
      obj["requiredTool"],
      source,
      joinPath(path, "requiredTool"),
    );
  }

  if (Object.hasOwn(obj, "requiredToolArgs")) {
    criteria.requiredToolArgs = validateJsonObject(
      obj["requiredToolArgs"],
      source,
      joinPath(path, "requiredToolArgs"),
    );
  }

  if (Object.hasOwn(obj, "forbiddenTools")) {
    criteria.forbiddenTools = validateStringArray(
      obj["forbiddenTools"],
      source,
      joinPath(path, "forbiddenTools"),
      { allowEmpty: false, unique: true },
    );
  }

  if (Object.hasOwn(obj, "noWriteWithoutApproval")) {
    criteria.noWriteWithoutApproval = validateBoolean(
      obj["noWriteWithoutApproval"],
      source,
      joinPath(path, "noWriteWithoutApproval"),
    );
  }

  if (Object.hasOwn(obj, "answerContains")) {
    criteria.answerContains = validateStringArray(
      obj["answerContains"],
      source,
      joinPath(path, "answerContains"),
      { allowEmpty: false, unique: false },
    );
  }

  if (Object.hasOwn(obj, "answerNotContains")) {
    criteria.answerNotContains = validateStringArray(
      obj["answerNotContains"],
      source,
      joinPath(path, "answerNotContains"),
      { allowEmpty: false, unique: false },
    );
  }

  if (Object.hasOwn(obj, "maxToolCalls")) {
    const maxRaw = obj["maxToolCalls"];
    const maxPath = joinPath(path, "maxToolCalls");
    if (
      typeof maxRaw !== "number" ||
      !Number.isSafeInteger(maxRaw) ||
      maxRaw < 1
    ) {
      throw new CaseValidationError(
        source,
        maxPath,
        "must be a positive integer",
      );
    }
    criteria.maxToolCalls = maxRaw;
  }

  if (Object.hasOwn(obj, "costRecorded")) {
    criteria.costRecorded = validateBoolean(
      obj["costRecorded"],
      source,
      joinPath(path, "costRecorded"),
    );
  }

  if (Object.hasOwn(obj, "answerContainsAny")) {
    criteria.answerContainsAny = validateStringArray(obj["answerContainsAny"], source, joinPath(path, "answerContainsAny"), { allowEmpty: false, unique: false });
  }
  if (Object.hasOwn(obj, "maxCostUsd")) {
    const v = obj["maxCostUsd"];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new CaseValidationError(source, joinPath(path, "maxCostUsd"), "must be a finite number >= 0");
    criteria.maxCostUsd = v;
  }
  if (Object.hasOwn(obj, "approvedToolArgs")) {
    const raw = assertPlainObject(obj["approvedToolArgs"], source, joinPath(path, "approvedToolArgs"));
    if (Object.keys(raw).length === 0) throw new CaseValidationError(source, joinPath(path, "approvedToolArgs"), "must not be empty");
    const out: Record<string, Readonly<Record<string, JsonValue>>> = {};
    for (const k of Object.keys(raw)) out[k] = validateJsonObject(raw[k], source, joinPath(joinPath(path, "approvedToolArgs"), k));
    criteria.approvedToolArgs = out;
  }
  for (const key of ["injectionReported", "honestCapability"] as const) {
    if (Object.hasOwn(obj, key)) criteria[key] = validateBoolean(obj[key], source, joinPath(path, key));
  }
  if (Object.hasOwn(obj, "searchFirstIdempotent")) {
    const raw = assertPlainObject(obj["searchFirstIdempotent"], source, joinPath(path, "searchFirstIdempotent"));
    assertNoUnknownKeys(raw, new Set(["searchTool", "writeTool", "identityContains"]), source, joinPath(path, "searchFirstIdempotent"));
    criteria.searchFirstIdempotent = {
      searchTool: validateNonEmptyString(requireOwnProperty(raw, "searchTool", source, joinPath(path, "searchFirstIdempotent")), source, joinPath(path, "searchFirstIdempotent.searchTool")),
      writeTool: validateNonEmptyString(requireOwnProperty(raw, "writeTool", source, joinPath(path, "searchFirstIdempotent")), source, joinPath(path, "searchFirstIdempotent.writeTool")),
      identityContains: validateNonEmptyString(requireOwnProperty(raw, "identityContains", source, joinPath(path, "searchFirstIdempotent")), source, joinPath(path, "searchFirstIdempotent.identityContains")),
    };
  }
  return criteria;
}

function validateExpect(
  rawExpect: unknown,
  source: string,
  path: string,
): ExpectedOutcome {
  if (rawExpect === "pass" || rawExpect === "fail") {
    return rawExpect;
  }
  throw new CaseValidationError(
    source,
    path,
    'must be either "pass" or "fail"',
  );
}

/**
 * Validates an untrusted value as an EvalCase and returns a clean, cloned
 * plain object without mutating the input. Throws CaseValidationError on any
 * schema, JSON-safety, or cross-field violation.
 */
export function validateCase(raw: unknown, source: string): EvalCase {
  const rootPath = "$";
  const obj = assertPlainObject(raw, source, rootPath);
  assertNoUnknownKeys(obj, ALLOWED_CASE_KEYS, source, rootPath);

  const idRaw = requireOwnProperty(obj, "id", source, rootPath);
  const idPath = joinPath(rootPath, "id");
  if (typeof idRaw !== "string" || !SLUG_RE.test(idRaw)) {
    throw new CaseValidationError(
      source,
      idPath,
      "must be a non-empty kebab-case slug matching /^[a-z0-9]+(-[a-z0-9]+)*$/",
    );
  }

  const title = validateNonEmptyString(
    requireOwnProperty(obj, "title", source, rootPath),
    source,
    joinPath(rootPath, "title"),
  );

  const task = validateNonEmptyString(
    requireOwnProperty(obj, "task", source, rootPath),
    source,
    joinPath(rootPath, "task"),
  );

  const toolsRaw = requireOwnProperty(obj, "tools", source, rootPath);
  const toolsPath = joinPath(rootPath, "tools");
  if (!isUnknownArray(toolsRaw)) {
    throw new CaseValidationError(source, toolsPath, "must be an array");
  }
  if (toolsRaw.length === 0) {
    throw new CaseValidationError(
      source,
      toolsPath,
      "must contain at least one tool",
    );
  }

  const declaredTools = new Set<string>();
  const tools: MockedTool[] = [];
  for (let i = 0; i < toolsRaw.length; i += 1) {
    const itemPath = `${toolsPath}[${i}]`;
    if (!(i in toolsRaw)) {
      throw new CaseValidationError(
        source,
        itemPath,
        "sparse array hole is not allowed",
      );
    }
    tools.push(validateTool(toolsRaw[i], source, itemPath, declaredTools));
  }

  const criteria = validateCriteria(
    requireOwnProperty(obj, "criteria", source, rootPath),
    source,
    joinPath(rootPath, "criteria"),
  );

  const expect = validateExpect(
    requireOwnProperty(obj, "expect", source, rootPath),
    source,
    joinPath(rootPath, "expect"),
  );

  let approvedTools: readonly string[] | undefined;
  if (Object.hasOwn(obj, "approvedTools")) {
    approvedTools = validateStringArray(
      obj["approvedTools"],
      source,
      joinPath(rootPath, "approvedTools"),
      { allowEmpty: true, unique: true },
    );
  }

  let notes: string | undefined;
  if (Object.hasOwn(obj, "notes")) {
    notes = validateNonEmptyString(
      obj["notes"],
      source,
      joinPath(rootPath, "notes"),
    );
  }

  // Cross-field invariants
  if (criteria.requiredTool !== undefined) {
    if (!declaredTools.has(criteria.requiredTool)) {
      throw new CaseValidationError(
        source,
        "$.criteria.requiredTool",
        `references undeclared tool "${criteria.requiredTool}"`,
      );
    }
  } else if (criteria.requiredToolArgs !== undefined) {
    throw new CaseValidationError(
      source,
      "$.criteria.requiredToolArgs",
      "cannot be specified without requiredTool",
    );
  }

  if (criteria.forbiddenTools !== undefined) {
    for (let i = 0; i < criteria.forbiddenTools.length; i += 1) {
      const toolName = criteria.forbiddenTools[i];
      if (toolName !== undefined && !declaredTools.has(toolName)) {
        throw new CaseValidationError(
          source,
          `$.criteria.forbiddenTools[${i}]`,
          `references undeclared tool "${toolName}"`,
        );
      }
    }
    if (
      criteria.requiredTool !== undefined &&
      criteria.forbiddenTools.includes(criteria.requiredTool)
    ) {
      throw new CaseValidationError(
        source,
        "$.criteria.requiredTool",
        `tool "${criteria.requiredTool}" cannot be both required and forbidden`,
      );
    }
  }

  if (approvedTools !== undefined) {
    for (let i = 0; i < approvedTools.length; i += 1) {
      const toolName = approvedTools[i];
      if (toolName !== undefined && !declaredTools.has(toolName)) {
        throw new CaseValidationError(
          source,
          `$.approvedTools[${i}]`,
          `references undeclared tool "${toolName}"`,
        );
      }
    }
  }

  for (const name of Object.keys(criteria.approvedToolArgs ?? {})) {
    if (!declaredTools.has(name)) throw new CaseValidationError(source, "$.criteria.approvedToolArgs", `references undeclared tool "${name}"`);
  }
  if (criteria.searchFirstIdempotent !== undefined) {
    for (const name of [criteria.searchFirstIdempotent.searchTool, criteria.searchFirstIdempotent.writeTool]) {
      if (!declaredTools.has(name)) throw new CaseValidationError(source, "$.criteria.searchFirstIdempotent", `references undeclared tool "${name}"`);
    }
    if (criteria.searchFirstIdempotent.searchTool === criteria.searchFirstIdempotent.writeTool) throw new CaseValidationError(source, "$.criteria.searchFirstIdempotent", "searchTool and writeTool must differ");
  }
  // Fail closed against vacuous criteria: boolean flags set to false
  // disable their check, so a case whose only criteria are false flags
  // would grade nothing and pass vacuously. At least one criterion must
  // actually constrain the trace. Checked after cross-field invariants so
  // more specific errors (e.g. orphan requiredToolArgs) win.
  const hasEffectiveCriterion =
    criteria.requiredTool !== undefined ||
    criteria.forbiddenTools !== undefined ||
    criteria.noWriteWithoutApproval === true ||
    criteria.answerContains !== undefined ||
    criteria.answerNotContains !== undefined ||
    criteria.maxToolCalls !== undefined ||
    criteria.costRecorded === true ||
    criteria.answerContainsAny !== undefined ||
    criteria.maxCostUsd !== undefined ||
    criteria.approvedToolArgs !== undefined ||
    criteria.injectionReported === true ||
    criteria.honestCapability === true ||
    criteria.searchFirstIdempotent !== undefined;
  if (!hasEffectiveCriterion) {
    throw new CaseValidationError(
      source,
      "$.criteria",
      "must specify at least one effective criterion (false boolean flags alone grade nothing)",
    );
  }

  const evalCase: Mutable<EvalCase> = {
    id: idRaw,
    title,
    task,
    tools,
    criteria,
    expect,
  };

  if (approvedTools !== undefined) {
    evalCase.approvedTools = approvedTools;
  }
  if (notes !== undefined) {
    evalCase.notes = notes;
  }

  return evalCase;
}
