/**
 * Directory loader for JSON evaluation cases.
 *
 * Design choices:
 * - Async only (`loadCases`): matches upcoming async engine/CLI layers and
 *   avoids maintaining a duplicate sync implementation that could drift.
 * - Non-recursive, ignores non-`.json` files and subdirectories: allows
 *   documentation (e.g., README.md) or editor dotfiles to coexist in a cases
 *   directory without breaking runs, while still failing closed if zero
 *   `.json` files are present so an empty suite can never pass vacuously.
 * - Lexicographical code-unit filename sort: deterministic across OS/locales.
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { CaseValidationError, type EvalCase } from "./types.js";
import { validateCase } from "./validate.js";

function formatErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function readCaseDir(dir: string) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (err) {
    throw new CaseValidationError(
      dir,
      "",
      `failed to read cases directory: ${formatErrorMessage(err)}`,
      { cause: err },
    );
  }
}

export async function loadCases(dir: string): Promise<EvalCase[]> {
  const entries = await readCaseDir(dir);

  const jsonFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  if (jsonFiles.length === 0) {
    throw new CaseValidationError(
      dir,
      "",
      "directory contains no .json case files",
    );
  }

  const cases: EvalCase[] = [];
  const seenIds = new Map<string, string>();

  for (const filename of jsonFiles) {
    const filePath = path.join(dir, filename);

    let text: string;
    try {
      text = await readFile(filePath, "utf8");
    } catch (err) {
      throw new CaseValidationError(
        filePath,
        "$",
        `failed to read file: ${formatErrorMessage(err)}`,
        { cause: err },
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new CaseValidationError(
        filePath,
        "$",
        `malformed JSON: ${formatErrorMessage(err)}`,
        { cause: err },
      );
    }

    const evalCase = validateCase(parsed, filePath);

    const existingFile = seenIds.get(evalCase.id);
    if (existingFile !== undefined) {
      throw new CaseValidationError(
        filePath,
        "$.id",
        `duplicate case id "${evalCase.id}" (already defined in ${existingFile})`,
      );
    }
    seenIds.set(evalCase.id, filePath);

    cases.push(evalCase);
  }

  return cases;
}
