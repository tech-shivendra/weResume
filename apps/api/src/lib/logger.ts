const REDACT_KEYS = ["token", "secret", "password", "authorization", "apikey", "api_key", "ciphertext"];

function sanitize(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(sanitize);

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (REDACT_KEYS.some((rk) => k.toLowerCase().includes(rk))) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = sanitize(v);
    }
  }
  return out;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    console.log(JSON.stringify({ level: "info", ts: new Date().toISOString(), message, ...(meta ? { meta: sanitize(meta) } : {}) }));
  },
  warn(message: string, meta?: Record<string, unknown>) {
    console.warn(JSON.stringify({ level: "warn", ts: new Date().toISOString(), message, ...(meta ? { meta: sanitize(meta) } : {}) }));
  },
  error(message: string, meta?: Record<string, unknown>) {
    console.error(JSON.stringify({ level: "error", ts: new Date().toISOString(), message, ...(meta ? { meta: sanitize(meta) } : {}) }));
  },
};
