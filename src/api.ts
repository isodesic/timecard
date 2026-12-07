// Thin wrappers around the BUSY Bar HTTP API endpoints this app uses (draw, settings, time, storage).
// Plain fetch instead of the busy-lib client keeps the script small for the device's 128 KiB heap.

const BASE = `http://${__BUSY_ADDR__}/api/`;

/** How long to wait for the device before giving up on a request. */
const TIMEOUT_MS = 8000;

interface ApiResult {
  ok: boolean;
  status: number;
  text: string;
}

/** Resolves to null if `p` takes longer than `ms`. Also used for the Airtable and Clockify requests. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([p, timeout]).then((v) => {
    if (timer !== undefined) clearTimeout(timer);
    return v;
  });
}

/** Sends one request to the device and never throws: failures come back as `ok: false`. */
async function request(method: string, path: string, body?: string, contentType = "application/octet-stream"): Promise<ApiResult> {
  const call = (async (): Promise<ApiResult> => {
    try {
      const init: RequestInit = { method };
      if (body !== undefined) {
        init.body = body;
        init.headers = { "Content-Type": contentType };
      }
      const res = await fetch(BASE + path, init);
      const text = await res.text();
      return { ok: res.ok, status: res.status, text };
    } catch (err) {
      return { ok: false, status: 0, text: String(err) };
    }
  })();
  return (await withTimeout(call, TIMEOUT_MS)) ?? { ok: false, status: 0, text: "timeout" };
}

/** Draws (or updates, by id) elements on the displays. */
export async function draw(app: string, elements: unknown[]): Promise<boolean> {
  const body = JSON.stringify({ application_name: app, priority: 50, elements });
  const res = await request("POST", "display/draw", body, "application/json");
  return res.ok;
}

/** Removes the given elements from the displays. */
export async function clearElements(app: string, ids: string[]): Promise<boolean> {
  const body = JSON.stringify({ element_ids: ids });
  const res = await request("DELETE", `display/draw?application_name=${encodeURIComponent(app)}`, body, "application/json");
  return res.ok;
}

/** Reads this app's settings values, or null when they cannot be read. */
export async function loadSettings(appId: string): Promise<Record<string, unknown> | null> {
  const res = await request("GET", `apps/settings?app_id=${encodeURIComponent(appId)}`);
  if (!res.ok) return null;
  try {
    const doc = JSON.parse(res.text) as { values?: Record<string, unknown> };
    return doc.values ?? (doc as Record<string, unknown>);
  } catch {
    return null;
  }
}

/** The device's local time as an ISO string with offset, e.g. "2026-12-01T13:16:38-07:00". */
export async function deviceTime(): Promise<string | null> {
  const res = await request("GET", "time");
  if (!res.ok) return null;
  try {
    const doc = JSON.parse(res.text) as { timestamp?: string };
    return typeof doc.timestamp === "string" ? doc.timestamp : null;
  } catch {
    return null;
  }
}

/** Names of the files in a storage folder, or null if the folder cannot be listed (e.g. it does not exist yet). */
export async function listFiles(path: string): Promise<string[] | null> {
  const res = await request("GET", `storage/list?path=${encodeURIComponent(path)}`);
  if (!res.ok) return null;
  try {
    const doc = JSON.parse(res.text) as { list?: { type?: string; name?: string }[] };
    const names: string[] = [];
    for (const entry of doc.list ?? []) {
      if (entry.type === "file" && typeof entry.name === "string") names.push(entry.name);
    }
    return names;
  } catch {
    return null;
  }
}

/** Writes (or appends to) a file in storage. */
export async function writeFile(path: string, content: string, append: boolean): Promise<boolean> {
  const query = `storage/write?path=${encodeURIComponent(path)}${append ? "&append=1" : ""}`;
  const res = await request("POST", query, content);
  return res.ok;
}

/** Creates a storage folder. Succeeds quietly if it is already there. */
export async function makeDir(path: string): Promise<boolean> {
  const res = await request("POST", `storage/mkdir?path=${encodeURIComponent(path)}`);
  return res.ok;
}
