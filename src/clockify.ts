// Sending finished sessions to Clockify as time entries (https://docs.clockify.me).
//
// Setting: an API key (Clockify > Profile settings > API). Entries go to the key's active workspace.
// Each session becomes one time entry, description = the task, start = the session's start, and a
// duration of either the billable hours or the active time. Project: of the Clockify client with the
// session's client name, the project most recently used in a time entry (so projects can be renamed,
// and a client can have several); if that client has no projects yet, a project named after the client
// is used or created (with the client, if that is missing too).
//
// Clockify's free plan allows only 30 API requests per hour. The user, workspace and client ids are
// remembered in localStorage; a session takes 2 requests when its client has one project, 3 with more.
//
// Clockify has no "add unless it is already there", so a send whose answer was lost (a timeout) is
// checked before it is sent again: the session id goes on an "unsure" list, and before the retry the
// app looks for an entry starting at the same second.
//
// Sessions wait in an outbox (see outbox.ts) until Clockify confirms them.

import { withTimeout, writeFile } from "./api";
import { Outbox, sessions, type SendResult } from "./outbox";
import type { SessionRecord } from "./session";
import { loadJson, saveJson } from "./storage";

const API = "https://api.clockify.me/api/v1/";
/** The last request Clockify refused, and its answer, for troubleshooting. */
const LAST_ERROR_FILE = "/ext/data/clockify_last_error.txt";
const TIMEOUT_MS = 20000;
/** { key, userId, workspaceId }: who the API key belongs to. */
const ACCOUNT_KEY = "clockify_account";
/** { workspaceId, ids: { "client name (lowercase)": clientId } }. A client keeps its id when renamed. */
const CLIENTS_KEY = "clockify_clients";
/** The API key fingerprint for which Clockify refused the billable flag (free plan): send without it. */
const NO_BILLABLE_KEY = "clockify_no_billable";
/** Session ids whose send may have reached Clockify without an answer. */
const UNSURE_KEY = "clockify_unsure";

export const clockifyOutbox = new Outbox("clockify_outbox");

interface ClockifyConfig {
  enabled: boolean;
  apiKey: string;
  /** The entry's length: the billable hours (rounded per the billing settings) or the active time. */
  duration: "billable" | "active";
}

export function parseClockify(values: Record<string, unknown> | null): ClockifyConfig {
  const key = values && typeof values.clockify_api_key === "string" ? values.clockify_api_key.trim() : "";
  return {
    enabled: values !== null && values.clockify_enabled === true,
    apiKey: key,
    duration: values && values.clockify_duration === "active" ? "active" : "billable",
  };
}

class ClockifyError {
  readonly status: number;
  readonly message: string;

  constructor(status: number, message: string) {
    this.status = status;
    this.message = message;
  }
}

/** One API call. Throws ClockifyError for an error answer; resolves to undefined on timeout. */
async function call(apiKey: string, method: string, path: string, body?: unknown): Promise<unknown> {
  const headers: Record<string, string> = { "X-Api-Key": apiKey };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await withTimeout(fetch(API + path, init), TIMEOUT_MS);
  if (res === null) return undefined;
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (res.ok) return json;
  // Kept for troubleshooting: what was asked and what Clockify answered (never the API key).
  const ids = path.replace(/[0-9a-f]{24}/g, "<id>");
  void writeFile(LAST_ERROR_FILE, `${method} ${ids}\n${body !== undefined ? JSON.stringify(body) : ""}\nHTTP ${res.status}\n${text}\n`, false).catch(
    () => undefined,
  );
  const message = json && typeof json === "object" ? (json as { message?: unknown }).message : undefined;
  throw new ClockifyError(res.status, typeof message === "string" ? message : "");
}

class Timeout {}

/** call(), with a timeout thrown as Timeout so a send stops there. */
async function must(apiKey: string, method: string, path: string, body?: unknown): Promise<unknown> {
  const reply = await call(apiKey, method, path, body);
  if (reply === undefined) throw new Timeout();
  return reply;
}

/**
 * POST that creates something with a `billable` flag. Clockify's free plan refuses that flag ("This
 * feature (BILLABLE_HOURS) is not available"), so after the first refusal it is left out, and that is
 * remembered. Resolves to undefined on timeout, like call().
 */
async function create(apiKey: string, path: string, body: Record<string, unknown>): Promise<unknown> {
  // Kept per API key: a different key may be on a plan that allows it.
  const noBillable = loadJson<string>(NO_BILLABLE_KEY) === fingerprint(apiKey);
  if (noBillable) delete body.billable;
  try {
    return await call(apiKey, "POST", path, body);
  } catch (err) {
    if (noBillable || !(err instanceof ClockifyError) || !/BILLABLE/i.test(err.message)) throw err;
    saveJson(NO_BILLABLE_KEY, fingerprint(apiKey));
    delete body.billable;
    return await call(apiKey, "POST", path, body);
  }
}

/** A short fingerprint of the API key, so a changed key is noticed without storing the key twice. */
function fingerprint(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return String(h);
}

interface Account {
  key: string;
  userId: string;
  workspaceId: string;
}

async function account(apiKey: string): Promise<Account> {
  const saved = loadJson<Account>(ACCOUNT_KEY);
  if (saved && saved.key === fingerprint(apiKey)) return saved;
  const user = (await must(apiKey, "GET", "user")) as { id?: string; activeWorkspace?: string; defaultWorkspace?: string };
  const workspaceId = user.activeWorkspace || user.defaultWorkspace || "";
  if (!user.id || !workspaceId) throw new ClockifyError(0, "no workspace");
  const acct = { key: fingerprint(apiKey), userId: user.id, workspaceId };
  saveJson(ACCOUNT_KEY, acct);
  saveJson(CLIENTS_KEY, null);
  return acct;
}

interface IdCache {
  workspaceId: string;
  ids: Record<string, string>;
}

const norm = (name: string) => name.trim().toLowerCase();

/** The id of the Clockify client with this name; "" if there is none (and `make` is false). */
async function clientIdFor(apiKey: string, acct: Account, client: string, make: boolean): Promise<string> {
  let cache = loadJson<IdCache>(CLIENTS_KEY);
  if (!cache || cache.workspaceId !== acct.workspaceId) cache = { workspaceId: acct.workspaceId, ids: {} };
  const name = norm(client);
  if (cache.ids[name]) return cache.ids[name];
  const ws = `workspaces/${acct.workspaceId}`;
  let clientId = "";
  if (!make) {
    const found = (await must(apiKey, "GET", `${ws}/clients?name=${encodeURIComponent(client)}&page-size=50`)) as { id: string; name: string }[];
    for (const c of found || []) if (norm(c.name) === name) clientId = c.id;
    if (!clientId) return "";
  } else {
    clientId = ((await must(apiKey, "POST", `${ws}/clients`, { name: client })) as { id: string }).id;
  }
  cache.ids[name] = clientId;
  saveJson(CLIENTS_KEY, cache);
  return clientId;
}

/** Within one send: the user's recent time entries (newest first), fetched at most once. */
interface Recent {
  entries: { projectId?: string | null }[] | null;
}

/** The project for a session's client: the one last used for that client, else one named after it. */
async function projectFor(apiKey: string, acct: Account, client: string, recent: Recent): Promise<string> {
  const ws = `workspaces/${acct.workspaceId}`;
  const clientId = await clientIdFor(apiKey, acct, client, false);
  const projects = (
    clientId ? (await must(apiKey, "GET", `${ws}/projects?clients=${clientId}&archived=false&page-size=200`)) || [] : []
  ) as { id: string; name: string }[];
  if (projects.length === 1) return projects[0].id;
  if (projects.length > 1) {
    if (!recent.entries) {
      recent.entries = ((await must(apiKey, "GET", `${ws}/user/${acct.userId}/time-entries?page-size=50`)) || []) as Recent["entries"];
    }
    const mine: Record<string, true> = {};
    for (const p of projects) mine[p.id] = true;
    for (const e of recent.entries || []) if (e.projectId && mine[e.projectId]) return e.projectId;
    return projects[0].id;
  }

  // No client or no projects for it: use a project named after the client that has no client (made in
  // Clockify before), or create the client (if missing) and a project named after it. Public, because
  // the free plan cannot make private projects (in a one-person workspace that makes no difference),
  // and billable where the plan allows.
  const named = ((await must(apiKey, "GET", `${ws}/projects?name=${encodeURIComponent(client)}&archived=false&page-size=50`)) ||
    []) as { id: string; name: string; clientId?: string | null }[];
  for (const p of named) if (norm(p.name) === norm(client) && !p.clientId) return p.id;
  const ownerId = clientId || (await clientIdFor(apiKey, acct, client, true));
  // Clockify project names need at least 2 characters.
  const projectName = client.length >= 2 ? client : `${client} `;
  const project = (await create(apiKey, `${ws}/projects`, { name: projectName, clientId: ownerId, billable: true, isPublic: true })) as
    | { id: string }
    | undefined;
  if (project === undefined) throw new Timeout();
  return project.id;
}

/** "2026-12-02T21:13:41Z" plus some seconds. */
function plusSeconds(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function durationSeconds(r: SessionRecord, config: ClockifyConfig): number {
  // With Log billable hours off, billable_hours is empty: use the active time.
  if (config.duration === "billable" && r.billable_hours) return Math.round(Number(r.billable_hours) * 3600) || 0;
  return Number(r.active_seconds) || 0;
}

/** Whether Clockify already has an entry for this session (one starting at the same second). */
async function alreadySent(apiKey: string, acct: Account, r: SessionRecord): Promise<boolean> {
  const from = plusSeconds(r.start_utc, -60);
  const to = plusSeconds(r.start_utc, 60);
  const entries = (await must(
    apiKey,
    "GET",
    `workspaces/${acct.workspaceId}/user/${acct.userId}/time-entries?start=${from}&end=${to}&page-size=20`,
  )) as { timeInterval?: { start?: string } }[];
  const want = Date.parse(r.start_utc);
  return (entries || []).some((e) => e.timeInterval && Math.abs(Date.parse(e.timeInterval.start || "") - want) < 1000);
}

function unsure(): string[] {
  return loadJson<string[]>(UNSURE_KEY) || [];
}

function setUnsure(id: string, on: boolean): void {
  const ids = unsure().filter((x) => x !== id);
  if (on) ids.push(id);
  saveJson(UNSURE_KEY, ids.length ? ids.slice(-50) : null);
}

/** Sends everything in the outbox, one time entry per session. */
export async function flushClockify(config: ClockifyConfig): Promise<SendResult> {
  const rows = clockifyOutbox.read();
  if (rows.length === 0) return { ok: true, sent: 0 };
  const fail = (message: string): SendResult => ({ ok: false, message });
  if (!config.apiKey) return fail("Clockify: add the API key in settings");

  let sent = 0;
  let posting = "";
  const recent: Recent = { entries: null };
  try {
    const acct = await account(config.apiKey);
    for (const r of rows) {
      if (isNaN(Date.parse(r.start_utc ?? ""))) {
        // Cannot be placed in time, so it could never be sent: drop it rather than block the queue.
        clockifyOutbox.remove([r]);
        continue;
      }
      if (unsure().indexOf(r.session_id) >= 0 && (await alreadySent(config.apiKey, acct, r))) {
        setUnsure(r.session_id, false);
        clockifyOutbox.remove([r]);
        sent++;
        continue;
      }
      const projectId = await projectFor(config.apiKey, acct, r.project, recent);
      posting = r.session_id;
      const entry = await create(config.apiKey, `workspaces/${acct.workspaceId}/time-entries`, {
        start: r.start_utc,
        end: plusSeconds(r.start_utc, Math.max(1, durationSeconds(r, config))),
        billable: r.billable_hours !== "",
        description: r.task || "",
        projectId,
        type: "REGULAR",
      });
      if (entry === undefined) {
        // It may have arrived: check before sending it again.
        setUnsure(r.session_id, true);
        throw new Timeout();
      }
      posting = "";
      // Later sessions in this send see this entry as the client's most recent one.
      if (recent.entries) recent.entries.unshift({ projectId });
      setUnsure(r.session_id, false);
      clockifyOutbox.remove([r]);
      sent++;
    }
    return { ok: true, sent };
  } catch (err) {
    const left = sessions(rows.length - sent);
    if (!(err instanceof ClockifyError)) {
      if (posting) setUnsure(posting, true);
      return fail(`Clockify: no connection, ${left} waiting`);
    }
    // Ids may be stale (project deleted, key changed): look them up again next time.
    if (err.status !== 429) {
      saveJson(ACCOUNT_KEY, null);
      saveJson(CLIENTS_KEY, null);
    }
    if (err.status === 401) return fail("Clockify: check the API key");
    if (err.status === 403) return fail(err.message ? `Clockify: ${err.message.slice(0, 60)}` : "Clockify: no access to the workspace");
    if (err.status === 429) return fail(`Clockify: hourly limit reached, ${left} waiting`);
    if (err.status === 0) return fail("Clockify: no workspace for this API key");
    return fail(`Clockify failed (${err.message.slice(0, 24) || `HTTP ${err.status}`}), ${left} waiting`);
  }
}
