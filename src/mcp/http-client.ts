/**
 * MCP Streamable HTTP client (PR #9).
 *
 * Same lab surface as the stdio client, over the transport remote and
 * organizational MCP servers actually use: POST JSON-RPC to one URL,
 * initialize -> notifications/initialized -> tools/list -> tools/call.
 * Responses may be application/json or text/event-stream (SSE); the
 * Mcp-Session-Id response header, when issued, is echoed on later
 * requests. Zero dependencies, same rationale as stdio: show the wire.
 *
 * Failure contract, fail closed:
 * - Auth is a bearer token value supplied by the caller (CLI reads it
 *   from an env var named with --auth-env). The token is sent only in
 *   the Authorization header and never appears in errors or reports.
 * - Every request has a timeout via AbortController with a ref'd timer
 *   cleared in finally. AbortSignal.timeout is banned here: its timer
 *   is unref'd and a hung endpoint can drain the event loop (PR #32
 *   lesson in chief-of-staff-agent).
 * - Non-2xx, malformed bodies, and response-id mismatches throw.
 */
import type { JsonValue } from "../cases/types.js";
import { McpError, type McpToolInfo } from "./client.js";

export interface McpHttpClientOptions {
  readonly url: string;
  /** Bearer token value. Never logged. */
  readonly authToken?: string;
  readonly timeoutMs?: number;
  /** Inject fetch (tests). Default global fetch. */
  readonly fetchImpl?: typeof fetch;
}

const PROTOCOL_VERSION = "2025-03-26";

export class McpHttpClient {
  readonly #url: string;
  readonly #authToken: string | undefined;
  readonly #timeoutMs: number;
  readonly #fetch: typeof fetch;
  #nextId = 1;
  #sessionId: string | undefined;
  #closed = false;
  serverInfo: { name: string; version: string } | undefined;

  private constructor(options: McpHttpClientOptions) {
    let parsed: URL;
    try {
      parsed = new URL(options.url);
    } catch {
      throw new McpError("--url is not a valid URL");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
      throw new McpError(`--url must be http(s), got ${parsed.protocol}`);
    this.#url = options.url;
    this.#authToken = options.authToken;
    this.#timeoutMs = options.timeoutMs ?? 5000;
    if (!Number.isFinite(this.#timeoutMs) || this.#timeoutMs < 1)
      throw new McpError(`timeoutMs must be positive, got ${this.#timeoutMs}`);
    this.#fetch = options.fetchImpl ?? fetch;
  }

  static async connect(options: McpHttpClientOptions): Promise<McpHttpClient> {
    const client = new McpHttpClient(options);
    const init = (await client.#request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "mcp-agent-lab", version: "0.1.0" },
    })) as { serverInfo?: { name: string; version: string } };
    client.serverInfo = init.serverInfo;
    await client.#notify("notifications/initialized", {});
    return client;
  }

  #headers(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PROTOCOL_VERSION,
    };
    if (this.#sessionId !== undefined) headers["Mcp-Session-Id"] = this.#sessionId;
    if (this.#authToken !== undefined)
      headers["Authorization"] = `Bearer ${this.#authToken}`;
    return headers;
  }

  async #post(body: Record<string, unknown>): Promise<Response> {
    if (this.#closed) throw new McpError("MCP HTTP client is closed");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      const response = await this.#fetch(this.#url, {
        method: "POST",
        headers: this.#headers(),
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const session = response.headers.get("mcp-session-id");
      if (session) this.#sessionId = session;
      return response;
    } catch (err) {
      if (controller.signal.aborted)
        throw new McpError(
          `MCP HTTP request ${String(body["method"])} timed out after ${this.#timeoutMs}ms`,
        );
      // Never echo headers/token; message only.
      throw new McpError(
        `MCP HTTP request ${String(body["method"])} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async #notify(method: string, params: Record<string, unknown>): Promise<void> {
    const response = await this.#post({ jsonrpc: "2.0", method, params });
    // Notifications are accepted with 202 and no body; drain and check.
    await response.text().catch(() => "");
    if (!response.ok)
      throw new McpError(`MCP HTTP ${method} rejected with status ${response.status}`);
  }

  async #request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.#nextId;
    this.#nextId += 1;
    const response = await this.#post({ jsonrpc: "2.0", id, method, params });
    const text = await response.text();
    if (!response.ok)
      throw new McpError(`MCP HTTP ${method} failed with status ${response.status}`);
    const contentType = response.headers.get("content-type") ?? "";
    let msg: { id?: unknown; result?: unknown; error?: { message?: string } } | undefined;
    if (contentType.includes("text/event-stream")) {
      for (const line of text.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        try {
          const parsed = JSON.parse(data) as typeof msg;
          if (parsed && parsed.id === id) msg = parsed;
        } catch {
          throw new McpError(`MCP HTTP ${method} returned malformed SSE data`);
        }
      }
      if (msg === undefined)
        throw new McpError(`MCP HTTP ${method} SSE stream had no response for id ${id}`);
    } else {
      try {
        msg = JSON.parse(text) as typeof msg;
      } catch {
        throw new McpError(`MCP HTTP ${method} returned malformed JSON`);
      }
      if (!msg || msg.id !== id)
        throw new McpError(`MCP HTTP ${method} response id mismatch`);
    }
    if (msg.error) throw new McpError(msg.error.message ?? "MCP error");
    return msg.result;
  }

  async listTools(): Promise<McpToolInfo[]> {
    const result = (await this.#request("tools/list", {})) as {
      tools?: McpToolInfo[];
    };
    if (!Array.isArray(result.tools))
      throw new McpError("tools/list returned no tools array");
    return result.tools;
  }

  async callTool(
    name: string,
    args: Readonly<Record<string, JsonValue>>,
  ): Promise<JsonValue> {
    const result = (await this.#request("tools/call", {
      name,
      arguments: args,
    })) as {
      content?: { type: string; text?: string }[];
      structuredContent?: JsonValue;
      isError?: boolean;
    };
    const text = (result.content ?? [])
      .filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text as string)
      .join("\n");
    if (result.isError === true)
      throw new McpError(text || `tool ${name} returned isError`);
    if (result.structuredContent !== undefined) return result.structuredContent;
    try {
      return JSON.parse(text) as JsonValue;
    } catch {
      return text;
    }
  }

  close(): void {
    this.#closed = true;
  }
}
