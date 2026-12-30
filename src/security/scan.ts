const BAD_KEYS = /^(card_?code|pin_?code|pin|code|token|secret|password|authorization|stack|stacktrace)$/i;
const BAD_TEXT = [/\bBearer\s+[A-Za-z0-9._-]{12,}/, /\bat\s+\S+\s+\([^)]*:\d+:\d+\)/, /root:[^:]*:0:0:/];
export function scanForSecrets(value: unknown, token?: string, path = "$"): string[] {
  const hits: string[] = [];
  if (typeof value === "string") {
    if (token && token.length >= 8 && value.includes(token)) hits.push(`${path}: auth token echoed`);
    for (const re of BAD_TEXT) if (re.test(value)) hits.push(`${path}: secret/stack pattern`);
    return hits;
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => scanForSecrets(v, token, `${path}[${i}]`));
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (BAD_KEYS.test(k) && v !== null && v !== undefined && v !== "") hits.push(`${path}.${k}: forbidden field present`);
      hits.push(...scanForSecrets(v, token, `${path}.${k}`));
    }
  }
  return hits;
}
