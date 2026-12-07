// Sending finished sessions to Airtable (https://airtable.com/developers/web/api).
//
// Settings: the base's URL (copied from the browser) and a personal access token. On the first send
// the app finds or creates a table named "Timecard Sessions" with the CSV's columns, adding any that are
// missing, and remembers it. A table id in the URL is ignored: a copied address names whichever table
// was open, usually the base's starter "Table 1". Records are then "upserted" on session_id: a session
// Airtable already has is updated instead of added again, so a retried send never doubles up.
//
// Sessions wait in an outbox (see outbox.ts) until Airtable confirms them.

import { withTimeout } from "./api";
import { Outbox, sessions, type SendResult } from "./outbox";
import type { SessionRecord } from "./session";
import { loadJson, saveJson } from "./storage";

const API = "https://api.airtable.com/v0/";
const TIMEOUT_MS = 20000;
/** Airtable takes at most 10 records per request. */
const BATCH = 10;
const TABLE_NAME = "Timecard Sessions";
/** The table found or created for this base, so the schema is only checked once. */
const TABLE_KEY = "airtable_table";

export const airtableOutbox = new Outbox("airtable_outbox");

interface AirtableConfig {
  enabled: boolean;
  /** "app" + 14 characters, from the base's URL. Empty if the URL has none. */
  baseId: string;
  token: string;
}

export function parseAirtable(values: Record<string, unknown> | null): AirtableConfig {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const url = values ? str(values.airtable_url) : "";
  const base = /\b(app[A-Za-z0-9]{14})\b/.exec(url);
  return {
    enabled: values !== null && values.airtable_enabled === true,
    baseId: base ? base[1] : "",
    token: values ? str(values.airtable_token) : "",
  };
}

/** The table's columns: the same as the CSV log. Text keeps dates and h:mm:ss exactly as in the CSV. */
const FIELDS: { name: string; type: string; options?: Record<string, unknown> }[] = [
  { name: "session_id", type: "singleLineText" },
  { name: "project", type: "singleLineText" },
  { name: "task", type: "singleLineText" },
  { name: "start", type: "singleLineText" },
  { name: "end", type: "singleLineText" },
  { name: "elapsed", type: "singleLineText" },
  { name: "time_adjustment", type: "number", options: { precision: 0 } },
  { name: "active_minutes", type: "number", options: { precision: 0 } },
  { name: "billable_hours", type: "number", options: { precision: 3 } },
];

class AirtableError {
  readonly status: number;
  readonly type: string;

  constructor(status: number, type: string) {
    this.status = status;
    this.type = type;
  }
}

/** One API call. Throws AirtableError for an error answer; resolves to null on timeout. */
async function call(config: AirtableConfig, method: string, path: string, body?: unknown): Promise<unknown | null> {
  const headers: Record<string, string> = { Authorization: `Bearer ${config.token}` };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await withTimeout(fetch(API + path, init), TIMEOUT_MS);
  if (res === null) return null;
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (res.ok) return json;
  // Errors look like { error: { type, message } } or { error: "NOT_FOUND" }.
  const err = json && typeof json === "object" ? (json as { error?: unknown }).error : undefined;
  if (err && typeof err === "object") {
    const e = err as { type?: string };
    throw new AirtableError(res.status, e.type || "");
  }
  throw new AirtableError(res.status, typeof err === "string" ? err : "");
}

interface TableInfo {
  id: string;
  name: string;
  fields: { name: string }[];
}

/** Finds (or creates) the table and adds missing columns. Returns its id, or null on timeout. */
async function ensureTable(config: AirtableConfig): Promise<string | null> {
  const cached = loadJson<{ base: string; table: string }>(TABLE_KEY);
  if (cached && cached.base === config.baseId && cached.table) return cached.table;

  const meta = (await call(config, "GET", `meta/bases/${config.baseId}/tables`)) as { tables?: TableInfo[] } | null;
  if (meta === null) return null;
  const tables = meta.tables || [];
  let table = tables.find((t) => t.name === TABLE_NAME);

  if (!table) {
    const created = (await call(config, "POST", `meta/bases/${config.baseId}/tables`, {
      name: TABLE_NAME,
      description: "Sessions from Timecard on the BUSY Bar.",
      fields: FIELDS,
    })) as TableInfo | null;
    if (created === null) return null;
    table = created;
  } else {
    const have: Record<string, true> = {};
    for (const f of table.fields || []) have[f.name] = true;
    for (const field of FIELDS) {
      if (have[field.name]) continue;
      const added = await call(config, "POST", `meta/bases/${config.baseId}/tables/${table.id}/fields`, field);
      if (added === null) return null;
    }
  }
  saveJson(TABLE_KEY, { base: config.baseId, table: table.id });
  return table.id;
}

/** A session as Airtable fields: numbers as numbers (so they can be summed), the rest as text. */
function toFields(r: SessionRecord): Record<string, string | number> {
  const fields: Record<string, string | number> = {};
  for (const f of FIELDS) {
    const v = r[f.name] ?? "";
    if (f.type === "number") {
      const n = Number(v);
      if (v !== "" && !isNaN(n)) fields[f.name] = n;
    } else {
      fields[f.name] = v;
    }
  }
  return fields;
}

/** Sends everything in the outbox, 10 sessions per request. */
export async function flushAirtable(config: AirtableConfig): Promise<SendResult> {
  const rows = airtableOutbox.read();
  if (rows.length === 0) return { ok: true, sent: 0 };
  const fail = (message: string): SendResult => ({ ok: false, message });
  if (!config.baseId) return fail("Airtable: paste the base's URL in settings");
  if (!config.token) return fail("Airtable: add the access token in settings");

  let sent = 0;
  try {
    const tableId = await ensureTable(config);
    if (tableId === null) return fail(`Airtable: no connection, ${sessions(rows.length)} waiting`);
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH);
      const reply = await call(config, "PATCH", `${config.baseId}/${tableId}`, {
        performUpsert: { fieldsToMergeOn: ["session_id"] },
        typecast: true,
        records: batch.map((r) => ({ fields: toFields(r) })),
      });
      if (reply === null) return fail(`Airtable: no connection, ${sessions(rows.length - sent)} waiting`);
      airtableOutbox.remove(batch);
      sent += batch.length;
    }
    return { ok: true, sent };
  } catch (err) {
    const left = sessions(rows.length - sent);
    if (!(err instanceof AirtableError)) return fail(`Airtable: no connection, ${left} waiting`);
    // The table may have been renamed, deleted or changed: look it up again next time.
    if (err.status !== 429) saveJson(TABLE_KEY, null);
    if (err.status === 401) return fail("Airtable: check the access token");
    if (err.status === 403) return fail("Airtable: token needs this base and all 4 scopes");
    if (err.status === 404) return fail("Airtable: check the base URL");
    if (err.status === 429) return fail(`Airtable: busy, ${left} waiting`);
    return fail(`Airtable failed (${err.type || `HTTP ${err.status}`}), ${left} waiting`);
  }
}
