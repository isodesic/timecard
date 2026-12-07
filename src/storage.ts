// Small values kept in localStorage between app runs. Every write rewrites the app's whole store to
// flash, so callers keep values small and writes rare. Storage is a convenience here: a failed read
// comes back as "nothing saved" and a failed write is skipped, so the app keeps working without it.

/** The text saved under `key`, or null. */
export function loadText(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Saves `value` under `key`; null removes it. */
export function saveText(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Skipped; see the note at the top.
  }
}

/** The JSON value saved under `key`, or null if there is none or it cannot be read. */
export function loadJson<T>(key: string): T | null {
  const raw = loadText(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Saves `value` as JSON under `key`; null removes it. */
export function saveJson(key: string, value: unknown): void {
  saveText(key, value === null ? null : JSON.stringify(value));
}
