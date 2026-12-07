// Shared by the online destinations (Airtable, Clockify): a queue of finished sessions kept in
// localStorage until the destination confirms it has them.
//
// A session leaves the queue only after a confirmed send; anything else (no Wi-Fi, the service down,
// a wrong setting) leaves it for the next try. The CSV on the bar always has every session anyway.

import type { SessionRecord } from "./session";
import { loadJson, saveJson } from "./storage";

/** Outcome of one send. `message` is the back screen's status line when it failed. */
export type SendResult = { ok: true; sent: number } | { ok: false; message: string };

/** Keep at most this many unsent sessions (oldest dropped first). */
const OUTBOX_MAX = 300;

export class Outbox {
  private readonly key: string;

  constructor(key: string) {
    this.key = key;
  }

  read(): SessionRecord[] {
    const rows = loadJson<SessionRecord[]>(this.key);
    return Array.isArray(rows) ? rows : [];
  }

  private write(rows: SessionRecord[]): void {
    // If this fails the session stays only in the CSV on the bar, which always has every session.
    saveJson(this.key, rows.length ? rows.slice(-OUTBOX_MAX) : null);
  }

  size(): number {
    return this.read().length;
  }

  add(record: SessionRecord): void {
    const rows = this.read();
    rows.push(record);
    this.write(rows);
  }

  /** Removes sent sessions, keeping any added while the send was in flight. */
  remove(sent: SessionRecord[]): void {
    const ids: Record<string, true> = {};
    for (const r of sent) ids[r.session_id] = true;
    this.write(this.read().filter((r) => !ids[r.session_id]));
  }
}

/** "1 session" / "3 sessions". */
export function sessions(n: number): string {
  return n === 1 ? "1 session" : `${n} sessions`;
}
