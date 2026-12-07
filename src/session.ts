// Timing, persistence and CSV formatting for one client session. No I/O except localStorage.

import { loadJson, loadText, saveJson, saveText } from "./storage";

/** A session in progress. Times are epoch milliseconds from `Clock.now()`. */
export interface Session {
  /** Unique id, e.g. "20261201-131638". */
  id: string;
  client: string;
  /** When Start was first pressed. */
  startedAt: number;
  /** Active (unpaused) time banked before the current run, in ms. */
  activeMs: number;
  /** When the current run started, or null while paused. */
  runningSince: number | null;
  /** When Finish was chosen; set only while the entry waits for a task and to be saved. */
  endedAt: number | null;
  /** Minutes added to (or, negative, removed from) the active time after Finish; null until confirmed. */
  adjustMin: number | null;
  /** The task picked after Finish ("" when no tasks are set up); null until picked. */
  task: string | null;
}

/** Active time at Finish including the adjustment, in ms (never below 0 or above the time limit). */
export function adjustedActiveMs(s: Session, endedAt: number, adjustMin: number): number {
  return Math.min(MAX_ACTIVE_MS, Math.max(0, activeMs(s, endedAt) + adjustMin * 60000));
}

/** Device clock: an epoch time source plus the device's local UTC offset. */
export class Clock {
  /** Added to Date.now() so times match the device clock (and survive reboots). */
  private skewMs = 0;
  /** Local offset from UTC, in minutes, e.g. -420 for -07:00. */
  private offsetMin = 0;

  now(): number {
    return Date.now() + this.skewMs;
  }

  /** Syncs to an ISO time from GET /api/time, e.g. "2026-12-01T13:16:38-07:00". */
  sync(iso: string): void {
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d+)?(Z|([+-])(\d\d):?(\d\d))?$/.exec(iso);
    if (!m) return;
    const offset = m[7] && m[7] !== "Z" ? (m[8] === "-" ? -1 : 1) * (Number(m[9]) * 60 + Number(m[10])) : 0;
    const localAsUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    const epoch = localAsUtc - offset * 60000;
    this.offsetMin = offset;
    const skew = epoch - Date.now();
    // The API reports whole seconds: only correct Date.now() when it is clearly off.
    this.skewMs = Math.abs(skew) > 2000 ? skew : 0;
  }

  /** Local wall-clock parts for an epoch time. */
  private parts(ms: number): string[] {
    const d = new Date(ms + this.offsetMin * 60000);
    return [
      String(d.getUTCFullYear()),
      pad(d.getUTCMonth() + 1),
      pad(d.getUTCDate()),
      pad(d.getUTCHours()),
      pad(d.getUTCMinutes()),
      pad(d.getUTCSeconds()),
    ];
  }

  /** "2026-12-01 13:16:38" in the device's local time. */
  formatLocal(ms: number): string {
    const p = this.parts(ms);
    return `${p[0]}-${p[1]}-${p[2]} ${p[3]}:${p[4]}:${p[5]}`;
  }

  /** The time of day on a 12-hour clock, in two parts: "2:45" and "p" ("12:05" and "a" just after midnight). */
  formatClock(ms: number): { hm: string; ap: string } {
    const p = this.parts(ms);
    const h = Number(p[3]);
    return { hm: `${h % 12 === 0 ? 12 : h % 12}:${p[4]}`, ap: h < 12 ? "a" : "p" };
  }

  /** "20261201-131638" in the device's local time. */
  formatId(ms: number): string {
    const p = this.parts(ms);
    return `${p[0]}${p[1]}${p[2]}-${p[3]}${p[4]}${p[5]}`;
  }
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * The most active time a session can have: 99:59:59, the most the hh:mm display shows. A session that
 * reaches it pauses itself and can only be finished or discarded.
 */
export const MAX_ACTIVE_MS = (100 * 3600 - 1) * 1000;

/** Active (unpaused) time at `now`, in ms, never more than MAX_ACTIVE_MS. */
export function activeMs(s: Session, now: number): number {
  const run = s.runningSince === null ? 0 : Math.max(0, now - s.runningSince);
  return Math.min(MAX_ACTIVE_MS, s.activeMs + run);
}

/** The session has reached the time limit. */
export function atLimit(s: Session, now: number): boolean {
  return activeMs(s, now) >= MAX_ACTIVE_MS;
}

/**
 * Billable hours as the screens show them: five characters, two-digit hours and two decimals, e.g.
 * "00.40", "12.30" (the log keeps three decimals). "100.0" at the time limit, the only value that needs
 * a third hour digit. "" stays "" (billable hours not logged).
 */
export function displayHours(hours: string): string {
  if (!hours) return "";
  const n = Number(hours);
  const two = n.toFixed(2); // after rounding: "0.40", "10.00" (also from 9.996), "100.00"
  if (two.length === 4) return `0${two}`;
  return two.length === 5 ? two : n.toFixed(1);
}

/** Whole hours and minutes, truncated like a stopwatch: "00:00", "01:05", "12:30". */
export function formatHM(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** "h:mm:ss", e.g. "1:05:09". */
function formatHMS(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${h}:${pad(m)}:${pad(s)}`;
}

/** How billable_hours is rounded, from the app settings. */
export interface Billing {
  /** Log billable hours at all (setting "Log billable hours"). When off, billable_hours is left empty. */
  enabled: boolean;
  rounding: "nearest" | "floor" | "ceiling";
  /** Minutes per billing increment: 1, 2, 3, 4, 5, 6, 10, 15, 30 or 60. */
  incrementMin: number;
  /** Bill at least one increment for any session that ran at all. */
  minimumOne: boolean;
}

export const DEFAULT_BILLING: Billing = { enabled: true, rounding: "nearest", incrementMin: 6, minimumOne: true };

/** Reads the billing settings, falling back to the defaults for anything missing or unexpected. */
export function parseBilling(values: Record<string, unknown> | null): Billing {
  const r = values ? values.billing_rounding : undefined;
  const rounding = r === "floor" || r === "ceiling" || r === "nearest" ? r : DEFAULT_BILLING.rounding;
  const inc = values ? Number(values.billing_increment) : NaN;
  const incrementMin = [1, 2, 3, 4, 5, 6, 10, 15, 30, 60].indexOf(inc) >= 0 ? inc : DEFAULT_BILLING.incrementMin;
  const m = values ? values.billing_minimum : undefined;
  const on = values ? values.billing_enabled : undefined;
  return {
    enabled: typeof on === "boolean" ? on : DEFAULT_BILLING.enabled,
    rounding,
    incrementMin,
    minimumOne: typeof m === "boolean" ? m : DEFAULT_BILLING.minimumOne,
  };
}

/** Billable hours for an active time, rounded per the billing settings, with three decimals: "1.100". */
export function billableHours(activeSeconds: number, billing: Billing): string {
  // Whole seconds first, so exact multiples (e.g. 6:00) never round up by a floating-point hair.
  const seconds = Math.round(activeSeconds);
  const units = seconds / (billing.incrementMin * 60);
  let n = billing.rounding === "floor" ? Math.floor(units) : billing.rounding === "ceiling" ? Math.ceil(units) : Math.round(units);
  if (billing.minimumOne && seconds > 0 && n < 1) n = 1;
  return ((n * billing.incrementMin) / 60).toFixed(3);
}

/** The numbers recorded for a finished session. */
interface Totals {
  /** Start to Finish including pauses, rounded to the nearest second. */
  elapsedSeconds: number;
  /** Active time rounded to the nearest minute. */
  activeMinutes: number;
  /** Active time rounded per the billing settings, in hours with three decimals, e.g. "1.100". */
  billableHours: string;
}

export function totals(s: Session, endedAt: number, billing: Billing): Totals {
  const activeSec = adjustedActiveMs(s, endedAt, s.adjustMin ?? 0) / 1000;
  return {
    elapsedSeconds: Math.max(0, Math.round((endedAt - s.startedAt) / 1000)),
    activeMinutes: Math.round(activeSec / 60),
    billableHours: billableHours(activeSec, billing),
  };
}

export const CSV_HEADER = "session_id,project,task,start,end,elapsed,time_adjustment,active_minutes,billable_hours\r\n";

/**
 * A finished session's log values, keyed by the CSV column names (also what is sent to Airtable),
 * plus start_utc ("2026-12-02T21:13:41Z") and active_seconds (after the adjustment) for Clockify,
 * which are not CSV columns.
 */
export type SessionRecord = Record<string, string>;

/** The CSV columns, in order. */
const CSV_COLUMNS = CSV_HEADER.trim().split(",");

export function sessionRecord(s: Session, endedAt: number, clock: Clock, billing: Billing): SessionRecord {
  const t = totals(s, endedAt, billing);
  return {
    session_id: s.id,
    project: s.client,
    task: s.task ?? "",
    start: clock.formatLocal(s.startedAt),
    end: clock.formatLocal(endedAt),
    elapsed: formatHMS(t.elapsedSeconds),
    time_adjustment: String(s.adjustMin ?? 0),
    active_minutes: String(t.activeMinutes),
    billable_hours: billing.enabled ? t.billableHours : "",
    start_utc: new Date(s.startedAt).toISOString().replace(/\.\d{3}Z$/, "Z"),
    active_seconds: String(Math.round(adjustedActiveMs(s, endedAt, s.adjustMin ?? 0) / 1000)),
  };
}

/** One CSV line (with line ending) for a finished session. */
export function csvRow(record: SessionRecord): string {
  return CSV_COLUMNS.map((key) => csvCell(record[key] ?? "")).join(",") + "\r\n";
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

// --- Persistence: the session in progress survives quitting the app and restarts. ---

const SESSION_KEY = "session";
const CLIENT_KEY = "client";
const TASKS_KEY = "last_tasks";
const LAST_ID_KEY = "last_id";

export function loadSession(): Session | null {
  const raw = loadText(SESSION_KEY);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Session;
    if (typeof s.id !== "string" || typeof s.client !== "string" || typeof s.startedAt !== "number") return null;
    if (typeof s.activeMs !== "number") s.activeMs = 0;
    if (typeof s.runningSince !== "number") s.runningSince = null;
    if (typeof s.endedAt !== "number") s.endedAt = null;
    if (typeof s.task !== "string") s.task = null;
    if (typeof s.adjustMin !== "number") s.adjustMin = null;
    return s;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null): void {
  saveText(SESSION_KEY, s ? JSON.stringify(s) : null);
}

export function loadLastClient(): string | null {
  return loadText(CLIENT_KEY);
}

export function saveLastClient(name: string): void {
  if (loadText(CLIENT_KEY) !== name) saveText(CLIENT_KEY, name);
}

/** The task last saved for each client ({ client: task }), so each client's task list starts there. */
function loadTaskMap(): Record<string, string> {
  const map = loadJson<Record<string, string>>(TASKS_KEY);
  return map && typeof map === "object" ? map : {};
}

/** The task chosen for this client's last saved session, or null if there is none yet. */
export function loadLastTask(client: string): string | null {
  const task = loadTaskMap()[client];
  return typeof task === "string" ? task : null;
}

/**
 * Remembers `task` as this client's last one. Clients no longer in the list are dropped, so the
 * stored map stays as small as the settings. Written only when something changed.
 */
export function saveLastTask(client: string, task: string, clients: string[]): void {
  const old = loadTaskMap();
  const map: Record<string, string> = {};
  for (const name of clients) if (typeof old[name] === "string") map[name] = old[name];
  map[client] = task;
  if (JSON.stringify(map) !== JSON.stringify(old)) saveJson(TASKS_KEY, map);
}

/** A new session id from the start time, made unique against the previous one. */
export function newSessionId(clock: Clock, startedAt: number): string {
  let id = clock.formatId(startedAt);
  const last = loadText(LAST_ID_KEY);
  if (last !== null && last.slice(0, id.length) === id) id += `-${Date.now() % 1000}`;
  saveText(LAST_ID_KEY, id);
  return id;
}

/** Only spaces and ASCII punctuation (".", "-", "...", "( )"): not a name. Letters in any script, or digits, make one. */
const NOT_A_NAME = /^[\s!-\/:-@[-`{-~]*$/;

/**
 * Splits a comma-separated settings value (clients, tasks) into unique, trimmed names. Entries with no
 * letters or digits (".", "-", "...") are left out.
 */
export function parseList(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const seen: Record<string, true> = {};
  const out: string[] = [];
  for (const part of value.split(",")) {
    const name = part.trim();
    if (name && !NOT_A_NAME.test(name) && !seen[name.toLowerCase()]) {
      seen[name.toLowerCase()] = true;
      out.push(name);
    }
  }
  return out;
}

/** The settings value has something in it besides spaces, so an empty `parseList` result means it is invalid, not left blank. */
export function hasText(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}
