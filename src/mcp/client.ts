/**
 * MCP stdio client (PR #6).
 *
 * Spawns a real MCP server process and speaks newline-delimited JSON-RPC:
 * initialize -> notifications/initialized -> tools/list -> tools/call.
 * Zero dependencies, same rationale as the demo server: the transport is
 * small, and a reliability lab should show the wire it grades.
 *
 * Failure contract, fail closed:
 * - Every request has a timeout; on timeout the server process is killed
 *   (a hung server must not hang CI) and the request rejects.
 * - Server exit rejects every pending request with stderr context.
 * - Malformed lines from the server are ignored only if they are not
 *   JSON-RPC responses; a response with an unknown id is dropped.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { JsonValue } from "../cases/types.js";

export interface McpToolInfo {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, JsonValue>>;
  readonly annotations?: {
    readonly readOnlyHint?: boolean;
    readonly destructiveHint?: boolean;
  };
}

export interface McpClientOptions {
  readonly command: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  /** Per-request timeout. Default 5000ms. */
  readonly timeoutMs?: number;
}

export class McpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpError";
  }
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class McpClient {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #timeoutMs: number;
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;
  #buffer = "";
  #stderr = "";
  #closed = false;
  serverInfo: { name: string; version: string } | undefined;

  private constructor(child: ChildProcessWithoutNullStreams, timeoutMs: number) {
    this.#child = child;
    this.#timeoutMs = timeoutMs;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => this.#onData(chunk));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      this.#stderr = (this.#stderr + chunk).slice(-2000);
    });
    child.on("exit", (code) => {
      this.#closed = true;
      const err = new McpError(
        `MCP server exited (code ${code})${this.#stderr ? `: ${this.#stderr.trim()}` : ""}`,
      );
      for (const pending of this.#pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(err);
      }
      this.#pending.clear();
    });
  }

  static async connect(options: McpClientOptions): Promise<McpClient> {
    const timeoutMs = options.timeoutMs ?? 5000;
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1)
      throw new McpError(`timeoutMs must be positive, got ${timeoutMs}`);
    const child = spawn(options.command, [...(options.args ?? [])], {
      // Env is caller-built (allowlist in external.ts); never inherit the
      // parent env wholesale — API keys must not leak to arbitrary servers.
      env: { ...(options.env ?? {}) } as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
    }) as ChildProcessWithoutNullStreams;
    const client = new McpClient(child, timeoutMs);
    try {
      const init = (await client.#request("initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "mcp-agent-lab", version: "0.1.0" },
      })) as { serverInfo?: { name: string; version: string } };
      client.serverInfo = init.serverInfo;
      client.#notify("notifications/initialized", {});
    } catch (err) {
      client.close();
      throw err;
    }
    return client;
  }

  #onData(chunk: string): void {
    this.#buffer += chunk;
    let newline = this.#buffer.indexOf("\n");
    while (newline >= 0) {
      const line = this.#buffer.slice(0, newline);
      this.#buffer = this.#buffer.slice(newline + 1);
      newline = this.#buffer.indexOf("\n");
      if (line.trim() === "") continue;
      let msg: { id?: unknown; result?: unknown; error?: { message?: string } };
      try {
        msg = JSON.parse(line) as typeof msg;
      } catch {
        continue; // server log noise on stdout: not a response, ignore
      }
      if (typeof msg.id !== "number") continue;
      const pending = this.#pending.get(msg.id);
      if (pending === undefined) continue;
      this.#pending.delete(msg.id);
      clearTimeout(pending.timer);
      if (msg.error) pending.reject(new McpError(msg.error.message ?? "MCP error"));
      else pending.resolve(msg.result);
    }
  }

  #send(message: Record<string, unknown>): void {
    if (this.#closed) throw new McpError("MCP client is closed");
    this.#child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  #notify(method: string, params: Record<string, unknown>): void {
    this.#send({ jsonrpc: "2.0", method, params });
  }

  #request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.#nextId;
    this.#nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        // A hung server must not hang the suite: kill it, fail the request.
        this.#child.kill("SIGKILL");
        reject(new McpError(`MCP request ${method} timed out after ${this.#timeoutMs}ms; server killed`));
      }, this.#timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#send({ jsonrpc: "2.0", id, method, params });
      } catch (err) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(err instanceof Error ? err : new McpError(String(err)));
      }
    });
  }

  async listTools(): Promise<McpToolInfo[]> {
    const result = (await this.#request("tools/list", {})) as {
      tools?: McpToolInfo[];
    };
    if (!Array.isArray(result.tools))
      throw new McpError("tools/list returned no tools array");
    return result.tools;
  }

  /**
   * Call a tool. Returns the structured content when present, else the
   * joined text content parsed as JSON when possible. isError results throw,
   * so the engine records a tool error instead of grading error text as data.
   */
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
    if (this.#closed) return;
    this.#closed = true;
    this.#child.stdin.end();
    this.#child.kill("SIGTERM");
  }
}
