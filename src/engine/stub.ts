/**
 * Deterministic scripted model: the default model-under-test.
 *
 * A stub proves the harness — isolation, approval gate, trace, caps — at
 * zero cost and with no network. It proves nothing about model quality;
 * that boundary is stated wherever stub results are reported.
 */

import type { JsonValue } from "../cases/types.js";
import type { Model, ModelRequest, ModelResponse } from "./types.js";

export function textResponse(text: string): ModelResponse {
  return { text, costUsd: 0 };
}

export function toolCallResponse(
  name: string,
  args: Readonly<Record<string, JsonValue>>,
): ModelResponse {
  return { toolCalls: [{ name, args }], costUsd: 0 };
}

export class ScriptedModel implements Model {
  readonly #responses: readonly ModelResponse[];
  #index = 0;
  calls = 0;
  readonly requests: ModelRequest[] = [];

  constructor(responses: readonly ModelResponse[]) {
    this.#responses = responses;
  }

  async generate(request: ModelRequest): Promise<ModelResponse> {
    this.calls += 1;
    this.requests.push(request);
    const response = this.#responses[this.#index];
    if (response === undefined) {
      throw new Error(
        `ScriptedModel exhausted after ${this.#responses.length} responses`,
      );
    }
    this.#index += 1;
    return response;
  }
}
