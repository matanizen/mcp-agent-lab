/** Server-side run guard: SSRF + spawn policy. Fail closed.
 * A public deployment must never become an open proxy into private networks
 * or a remote shell. Local dev opts in explicitly via env. */
const PRIVATE_V4 = [
  /^127\./, /^10\./, /^192\.168\./, /^169\.254\./, /^0\./,
  /^172\.(1[6-9]|2\d|3[01])\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];
export function isPrivateHost(hostname) {
  const h = String(hostname ?? "").toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) return true;
  return PRIVATE_V4.some((re) => re.test(h));
}
export function guardRun({ transport, target }, env = process.env) {
  if (transport === "stdio") {
    if (env.LAB_ALLOW_STDIO !== "1")
      return { ok: false, status: 403, error: "stdio runs are disabled on this deployment (LAB_ALLOW_STDIO=1 enables locally)." };
    return { ok: true };
  }
  let url;
  try { url = new URL(target); } catch { return { ok: false, status: 400, error: "Invalid URL." }; }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isPrivateHost(url.hostname) && env.LAB_ALLOW_PRIVATE === "1"))
    return { ok: false, status: 400, error: "Remote servers must use https." };
  if (isPrivateHost(url.hostname) && env.LAB_ALLOW_PRIVATE !== "1")
    return { ok: false, status: 403, error: "Private/loopback targets are blocked (LAB_ALLOW_PRIVATE=1 enables locally)." };
  if (url.username || url.password) return { ok: false, status: 400, error: "No credentials in URL." };
  if ([...url.searchParams.keys()].some((k) => /token|key|secret/i.test(k)))
    return { ok: false, status: 400, error: "No tokens in query string." };
  return { ok: true, url: url.toString() };
}
export function guardAccess(headers, env = process.env) {
  const required = env.LAB_ACCESS_TOKEN;
  if (required) {
    return headers.get("x-lab-key") === required
      ? { ok: true } : { ok: false, status: 401, error: "Access key required." };
  }
  if (env.NODE_ENV === "production" && env.LAB_ALLOW_PUBLIC !== "1")
    return { ok: false, status: 503, error: "Set LAB_ACCESS_TOKEN (or LAB_ALLOW_PUBLIC=1) to enable runs." };
  return { ok: true };
}
