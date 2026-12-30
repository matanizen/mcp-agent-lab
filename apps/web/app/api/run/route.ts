import { runSecuritySuite } from "../../../../../dist/src/security/run.js";
import { runReliabilitySuite } from "../../../../../dist/src/reliability/run.js";
import { guardRun, guardAccess } from "@/lib/guard.mjs";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Live suite run, streamed as NDJSON: start -> check* -> done | error.
 * The target auth token is used server-side only, never stored or logged. */
export async function POST(req: Request) {
  const access = guardAccess(req.headers) as { ok: boolean; status?: number; error?: string };
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status ?? 401 });

  let body: { transport?: string; target?: string; suite?: string; authToken?: string };
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  const transport = body.transport === "stdio" ? "stdio" : "http";
  const suite = body.suite === "reliability" ? "reliability" : "security";
  const target = String(body.target ?? "").trim();
  const guard = guardRun({ transport, target }) as { ok: boolean; status?: number; error?: string; url?: string };
  if (!guard.ok) return Response.json({ error: guard.error }, { status: guard.status ?? 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      const started = Date.now();
      send({ type: "start", suite });
      try {
        const onCheck = (c: { id: string; pass: boolean; detail: string }) =>
          send({ type: "check", suite, check: c });
        const t = transport === "http"
          ? { kind: "http" as const, url: guard.url as string, ...(body.authToken ? { authToken: body.authToken } : {}), onCheck }
          : { kind: "stdio" as const, serverCommand: target, onCheck };
        const report = suite === "security" ? await runSecuritySuite(t) : await runReliabilitySuite(t);
        send({ type: "done", suite, passed: report.passed, total: report.total, gatePass: report.gatePass, ms: Date.now() - started });
      } catch (err) {
        send({ type: "error", suite, error: err instanceof Error ? err.message : "Run failed." });
      } finally { controller.close(); }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
}
