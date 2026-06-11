const MAX_FILENAME_LENGTH = 160;
const MAX_PREFIX_LENGTH = 120;

export function safeFilename(title: string | undefined, token: string): string {
  const fallback = `untitled_${token || "document"}`;
  const trimmed = (title ?? "").normalize("NFC").trim();
  const cleaned = trimmed
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/[. ]+$/g, "")
    .replace(/^\.+$/g, "_");

  const base = cleaned || fallback;
  if (base.length <= MAX_FILENAME_LENGTH) return base;

  const suffix = token ? `_${token.slice(0, 32)}` : "";
  return `${base.slice(0, MAX_PREFIX_LENGTH)}${suffix}`;
}
