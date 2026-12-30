/** Fail-closed validation for the connect form. No network, no execution. */
export function validateTarget(transport, value) {
  const v = String(value ?? "").trim();
  if (!v) return { ok: false, error: "Enter a server target first." };
  if (transport === "http") {
    let url;
    try { url = new URL(v); } catch { return { ok: false, error: "That is not a valid URL." }; }
    if (url.protocol !== "https:" && url.hostname !== "localhost")
      return { ok: false, error: "Remote servers must use https (localhost may use http)." };
    if (url.username || url.password)
      return { ok: false, error: "Do not put credentials in the URL. Use the auth env field later." };
    if ([...url.searchParams.keys()].some((k) => /token|key|secret/i.test(k)))
      return { ok: false, error: "Do not put tokens in the query string." };
    return { ok: true, normalized: url.toString() };
  }
  if (transport === "stdio") {
    if (/[;&|`$<>\n]/.test(v))
      return { ok: false, error: "Shell operators are not allowed. One command with plain arguments only." };
    if (v.length > 300) return { ok: false, error: "Command is too long." };
    return { ok: true, normalized: v };
  }
  return { ok: false, error: "Unknown transport." };
}
