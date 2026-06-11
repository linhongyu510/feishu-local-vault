export function extractJson(raw: string): Record<string, unknown> | null {
  if (!raw?.trim()) return null;

  for (let start = raw.indexOf("{"); start !== -1; start = raw.indexOf("{", start + 1)) {
    const end = findBalancedObjectEnd(raw, start);
    if (end === -1) continue;

    try {
      const parsed: unknown = JSON.parse(raw.slice(start, end + 1));
      return isRecord(parsed) ? parsed : null;
    } catch {
      continue;
    }
  }

  return null;
}

export function errorMessage(error: unknown, fallback = "unknown error"): string {
  if (!error) return fallback;
  if (typeof error === "string") return error;
  if (isRecord(error)) {
    const message = error.message;
    if (typeof message === "string" && message.trim()) return message;
    return JSON.stringify(error);
  }
  return String(error);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function findBalancedObjectEnd(raw: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < raw.length; i++) {
    const char = raw[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }

    if (char === "\"") {
      inString = true;
    } else if (char === "{") {
      depth++;
    } else if (char === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }

  return -1;
}
