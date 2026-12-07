import manifest from "./appmeta/manifest.json";
import settingsSchema from "./appmeta/settings.json";
import { clearElements, deviceTime, draw, loadSettings } from "./api";
import { appendToLog } from "./log";
import {
  Clock,
  activeMs,
  adjustedActiveMs,
  atLimit,
  MAX_ACTIVE_MS,
  billableHours,
  csvRow,
  displayHours,
  sessionRecord,
  DEFAULT_BILLING,
  parseBilling,
  type Billing,
  formatHM,
  loadLastClient,
  loadLastTask,
  loadSession,
  newSessionId,
  hasText,
  parseList,
  saveLastClient,
  saveLastTask,
  saveSession,
  totals,
  type Session,
} from "./session";
import { PAUSE_CHOICES, viewElements, type SecondsDisplay, type TimeDisplay, type View } from "./ui";
import { airtableOutbox, flushAirtable, parseAirtable } from "./airtable";
import { clockifyOutbox, flushClockify, parseClockify } from "./clockify";
import type { Outbox, SendResult } from "./outbox";

/** The name the app draws under; the device clears elements by this id. */
const APP = manifest.id;

/** How long the "Saved" screen stays before returning to the client list. */
const SAVED_SCREEN_MS = 5000;

type Mode =
  | "loading"
  | "empty"
  | "select"
  | "running"
  | "paused"
  | "discard"
  | "adjust"
  | "task"
  | "notasks"
  | "saving"
  | "saved"
  | "error";

/** Indexes into PAUSE_CHOICES. */
const CONTINUE = 0;
const FINISH = 1;
const EXIT_APP = 2;

/** Adjustment sizes offered after Finish, in minutes, both added and removed. */
const ADJUST_STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90, 105, 120];

/** An online destination for saved sessions (Airtable, Clockify), with its latest send status. */
interface Channel {
  /** Name on the back screen: "Sent to <label>". */
  label: string;
  outbox: Outbox;
  flush: () => Promise<SendResult>;
  sending: boolean;
  /** The last send delivered something. */
  sent: boolean;
  /** Why the last send failed, for the back screen; empty when it did not. */
  problem: string;
}

const clock = new Clock();

let mode: Mode = "loading";
let clients: string[] = [];
let index = 0;
/** Task types from settings, picked after Finish. Empty: no task step. */
let tasks: string[] = [];
/** The task setting has text but no usable names (only commas or dots, say): shown as an invalid list. */
let tasksInvalid = false;
let taskIndex = 0;
/** How billable_hours is rounded (settings). */
let billing: Billing = DEFAULT_BILLING;
/** What the screens lead with (settings): the timer or billable hours. */
let timeDisplay: TimeDisplay = "timer";
/** How the front shows the running timer's ticking seconds (settings). */
let secondsDisplay: SecondsDisplay = "dim";
/** The destinations turned on in settings. */
let channels: Channel[] = [];
/** The adjustment being chosen on the Adjust time screen, in minutes. */
let adjust = 0;
let session: Session | null = null;
/** Highlighted option on the paused screen (index into PAUSE_CHOICES). */
let choice = 0;
/** The screen "Discard?" was opened from, which Back returns to: the running timer or the paused menu. */
let discardFrom: "running" | "paused" = "paused";
/** What the "Saved" screen shows. */
let savedInfo: { client: string; task: string; hm: string; hours: string } | null = null;

let tickTimer: ReturnType<typeof setTimeout> | null = null;
let savedTimer: ReturnType<typeof setTimeout> | null = null;
/** Redraws the time of day on the client screen each minute. */
let clockTimer: ReturnType<typeof setTimeout> | null = null;
let quitting = false;

const report = (err: unknown) => console.error(`${APP}: ${err instanceof Error ? err.message : String(err)}`);

// --- Drawing: one request in flight at a time; later changes are coalesced into the next frame. ---

let drawnIds: string[] = [];
let drawing = false;
let dirty = false;

function currentView(): View {
  const now = clock.now();
  switch (mode) {
    case "loading":
    case "empty":
      return { kind: mode };
    case "select":
      return { kind: "select", client: clients[index], count: clients.length, sync: syncStatus(), time: clock.formatClock(now) };
    case "running":
    case "paused":
    case "discard": {
      const s = session as Session;
      const active = activeMs(s, now);
      const t = times(active);
      const since = clock.formatLocal(s.startedAt).slice(11, 16);
      if (mode === "running") {
        const secs = Math.floor(active / 1000) % 60;
        return { kind: "running", client: s.client, secs: secs < 10 ? `0${secs}` : String(secs), since, seconds: secondsDisplay, ...t };
      }
      if (mode === "discard") return { kind: "discard", client: s.client, ...t };
      return { kind: "paused", client: s.client, since, choice, limit: atLimit(s, now), ...t };
    }
    case "adjust": {
      const s = session as Session;
      const finishedAt = s.endedAt ?? now;
      const t = times(adjustedActiveMs(s, finishedAt, adjust));
      const options = adjustOptions(s);
      const i = options.indexOf(adjust);
      const prev = i > 0 ? options[i - 1] : null;
      const next = i < options.length - 1 ? options[i + 1] : null;
      return { kind: "adjust", client: s.client, offset: adjust, prev, next, ...t };
    }
    case "notasks":
      return { kind: "notasks" };
    case "task":
      return { kind: "task", client: session ? session.client : "", tasks, index: taskIndex };
    case "saving":
    case "error":
      return { kind: mode, client: session ? session.client : "" };
    case "saved": {
      const info = savedInfo ?? { client: "", task: "", hm: "0:00", hours: "00.00" };
      return { kind: "saved", display: timeDisplay, sync: syncStatus(), ...info };
    }
  }
}

/** An active time in both forms, plus which one leads (settings). */
function times(ms: number): { display: TimeDisplay; hm: string; hours: string } {
  return { display: timeDisplay, hm: formatHM(ms), hours: billing.enabled ? displayHours(billableHours(ms / 1000, billing)) : "" };
}

/**
 * The adjustment list, top to bottom: -120 ... -1, 0, +1 ... +120. Removals larger than the whole
 * minutes recorded are left out, so the adjusted time never goes below zero, and additions that would
 * take it past the time limit (99:59) are left out too.
 */
function adjustOptions(s: Session): number[] {
  const active = activeMs(s, s.endedAt ?? clock.now());
  const recorded = Math.floor(active / 60000);
  const room = Math.floor((MAX_ACTIVE_MS - active) / 60000);
  const minus = ADJUST_STEPS.filter((n) => n <= recorded).map((n) => -n).reverse();
  return minus.concat([0], ADJUST_STEPS.filter((n) => n <= room));
}

/** The first paused option that can be chosen: Finish once the time limit is reached (no Continue). */
function firstChoice(): number {
  return session && atLimit(session, clock.now()) ? FINISH : CONTINUE;
}

/**
 * A running session that has reached the time limit is paused there, with Finish highlighted.
 * Returns true if it was. Checked on every tick and when the app opens (it may have hit the limit
 * while the app was closed).
 */
function stopAtLimit(): boolean {
  if (!session || session.runningSince === null || !atLimit(session, clock.now())) return false;
  session.activeMs = MAX_ACTIVE_MS;
  session.runningSince = null;
  saveSession(session);
  choice = FINISH;
  setMode("paused");
  return true;
}

/** Asks for the screen to be redrawn from the current state. */
function requestDraw(): void {
  if (drawing) {
    dirty = true;
    return;
  }
  drawing = true;
  void drawFrames();
}

/** Draws frames until nothing changed while the last one was on its way. */
async function drawFrames(): Promise<void> {
  try {
    do {
      dirty = false;
      const elements = viewElements(currentView());
      const ids = elements.map((e) => e.id);
      if (elements.length > 0 && !(await draw(APP, elements))) {
        report("draw failed");
      }
      const gone = drawnIds.filter((id) => ids.indexOf(id) < 0);
      let stale: string[] = [];
      if (gone.length > 0 && !(await clearElements(APP, gone))) {
        // Keep them listed so the next frame tries again, instead of leaving them on screen for good.
        report("clear failed");
        stale = gone;
      }
      drawnIds = ids.concat(stale);
    } while (dirty && !quitting);
  } catch (err) {
    report(err);
  } finally {
    drawing = false;
  }
}

// --- Timers ---

/** hh:mm and hours last drawn while running; a change means a full redraw instead of just the seconds. */
let runningKey = "";

/**
 * While running, tick on each whole second of active time. Most ticks send only the small seconds
 * elements (front and back); the whole screen is redrawn when the shown hh:mm or billable hours change.
 * The timing itself is to the millisecond.
 */
function scheduleTick(): void {
  if (tickTimer !== null) clearTimeout(tickTimer);
  tickTimer = null;
  if (mode !== "running" || !session || quitting) return;
  const active = activeMs(session, clock.now());
  const delay = 1000 - (active % 1000) + 20;
  tickTimer = setTimeout(() => {
    tickTimer = null;
    if (mode !== "running" || !session) return;
    if (stopAtLimit()) return;
    const t = times(activeMs(session, clock.now()));
    const key = `${t.hm}|${t.hours}`;
    if (key !== runningKey) {
      runningKey = key;
      requestDraw();
    } else {
      drawSeconds();
    }
    scheduleTick();
  }, delay);
}

/** Sends just the seconds element; skipped while a full frame is on its way (that frame includes it). */
function drawSeconds(): void {
  if (drawing) return;
  drawOnly(["f_secs", "b_secs"]);
}

/** Sends just the elements with these ids (when they are on screen). */
function drawOnly(ids: string[]): void {
  const els = viewElements(currentView()).filter((e) => ids.indexOf(e.id) >= 0);
  if (els.length === 0) return;
  drawing = true;
  void draw(APP, els)
    .then((ok) => {
      if (!ok) report("draw failed");
    })
    .catch(report)
    .then(() => {
      drawing = false;
      if (dirty) {
        dirty = false;
        requestDraw();
      }
    });
}

function clearSavedTimer(): void {
  if (savedTimer !== null) clearTimeout(savedTimer);
  savedTimer = null;
}

function setMode(next: Mode): void {
  mode = next;
  scheduleTick();
  scheduleClock();
  requestDraw();
}

/**
 * While the client screen is up, its time of day is redrawn at the start of each minute (just those
 * two elements). No timer runs on the other screens.
 */
function scheduleClock(): void {
  if (clockTimer !== null) clearTimeout(clockTimer);
  clockTimer = null;
  if (mode !== "select" || quitting) return;
  const delay = 60000 - (clock.now() % 60000) + 50;
  clockTimer = setTimeout(() => {
    clockTimer = null;
    if (mode !== "select" || quitting) return;
    // A frame on its way may have been built before the minute changed: redraw everything after it.
    if (drawing) dirty = true;
    else drawOnly(["f_clock", "f_ap"]);
    scheduleClock();
  }, delay);
}

// --- Actions ---

function begin(): void {
  const client = clients[index];
  const now = clock.now();
  session = {
    id: newSessionId(clock, now),
    client,
    startedAt: now,
    activeMs: 0,
    runningSince: now,
    endedAt: null,
    adjustMin: null,
    task: null,
  };
  saveSession(session);
  saveLastClient(client);
  setMode("running");
}

function pause(): void {
  if (!session) return;
  const now = clock.now();
  session.activeMs = activeMs(session, now);
  session.runningSince = null;
  saveSession(session);
  choice = CONTINUE;
  setMode("paused");
}

/** Shows the "Discard?" screen, remembering which screen Back should return to. */
function askDiscard(from: "running" | "paused"): void {
  discardFrom = from;
  setMode("discard");
}

/** Drops the session without logging it (after the confirmation screen). */
function discard(): void {
  session = null;
  saveSession(null);
  toSelect();
}

function resume(): void {
  if (!session || atLimit(session, clock.now())) return;
  session.runningSince = clock.now();
  saveSession(session);
  setMode("running");
}

/** Stops the clock at the moment Finish is chosen, then asks for an adjustment and the task. */
function finish(): void {
  if (!session) return;
  session.endedAt = clock.now();
  session.adjustMin = null;
  session.task = null;
  saveSession(session);
  askAdjust(0);
}

/** Shows the Adjust time screen, starting at `offset` minutes (0 when that is not on the list). */
function askAdjust(offset: number): void {
  if (!session) return;
  adjust = adjustOptions(session).indexOf(offset) >= 0 ? offset : 0;
  setMode("adjust");
}

function confirmAdjust(): void {
  if (!session) return;
  session.adjustMin = adjust;
  saveSession(session);
  askTask();
}

/**
 * Shows the task list for an ended session. With the task setting left blank it saves straight away
 * without a task; with a task setting that has no usable names (only commas or dots, say) it shows the
 * "Invalid task list" screen instead.
 */
function askTask(): void {
  if (!session) return;
  if (tasks.length === 0) {
    if (tasksInvalid) {
      setMode("notasks");
      return;
    }
    saveWithoutTask();
    return;
  }
  // Start at the task this client's last session was saved with, if it is still on the list.
  const last = loadLastTask(session.client);
  taskIndex = last !== null && tasks.indexOf(last) >= 0 ? tasks.indexOf(last) : 0;
  setMode("task");
}

function saveWithoutTask(): void {
  if (!session) return;
  session.task = "";
  saveSession(session);
  void save().catch(report);
}

/** From the task step, back to the Adjust time screen at the adjustment that was chosen. */
function backToAdjust(): void {
  if (!session) return;
  const offset = session.adjustMin ?? 0;
  session.adjustMin = null;
  saveSession(session);
  askAdjust(offset);
}

function chooseTask(): void {
  if (!session) return;
  session.task = tasks[taskIndex];
  saveSession(session);
  saveLastTask(session.client, session.task, clients);
  void save().catch(report);
}

/** Undoes Finish: the session is paused again and nothing is logged. */
function backToPaused(highlight: number): void {
  if (!session) return;
  session.endedAt = null;
  session.adjustMin = null;
  session.task = null;
  saveSession(session);
  choice = Math.max(highlight, firstChoice());
  setMode("paused");
}

/** Writes the ended session to the log. Keeps it (and offers a retry) if the write fails. */
async function save(): Promise<void> {
  const s = session;
  if (!s || s.endedAt === null) return;
  setMode("saving");
  const record = sessionRecord(s, s.endedAt, clock, billing);
  const ok = await appendToLog(csvRow(record));
  if (quitting) return;
  if (!ok) {
    setMode("error");
    return;
  }
  const t = totals(s, s.endedAt, billing);
  savedInfo = { client: s.client, task: s.task ?? "", hm: formatHM(t.activeMinutes * 60000).replace(/^0/, ""), hours: billing.enabled ? displayHours(t.billableHours) : "" };
  session = null;
  saveSession(null);
  for (const ch of channels) ch.outbox.add(record);
  setMode("saved");
  for (const ch of channels) void send(ch).catch(report);
  clearSavedTimer();
  savedTimer = setTimeout(() => {
    savedTimer = null;
    toSelect();
  }, SAVED_SCREEN_MS);
}

/** Sends a destination's queued sessions in the background, updating the back screen's status line. */
async function send(ch: Channel): Promise<void> {
  if (ch.sending) return;
  ch.sending = true;
  ch.sent = false;
  ch.problem = "";
  requestDraw();
  try {
    const result = await ch.flush();
    if (result.ok) ch.sent = result.sent > 0;
    else ch.problem = result.message;
  } catch (err) {
    // Not expected (flush reports its own failures), but never leave "Sending to ..." on screen for good.
    report(err);
    ch.problem = `${ch.label}: send failed`;
  } finally {
    ch.sending = false;
    if (!quitting) requestDraw();
  }
}

/** One status line for the back screen: a problem first, then "Sending to ...", then "Sent to ...". */
function syncStatus(): string {
  const problem = channels.find((ch) => ch.problem);
  if (problem) return problem.problem;
  const names = (list: Channel[]) => list.map((ch) => ch.label).join(" and ");
  const sending = channels.filter((ch) => ch.sending);
  if (sending.length) return `Sending to ${names(sending)}...`;
  const sent = channels.filter((ch) => ch.sent);
  return sent.length ? `Sent to ${names(sent)}` : "";
}

function toSelect(): void {
  clearSavedTimer();
  setMode(clients.length > 0 ? "select" : "empty");
}

// --- Input ---

function onInput(event: BusyInputEvent): void {
  if (quitting) return;

  if (event.key === "encoder") {
    if (mode === "select" && clients.length > 1) {
      index = (index + event.delta + clients.length) % clients.length;
      requestDraw();
    } else if (mode === "paused") {
      // Stops at the ends (no wrap-around), so Discard is only ever reached by turning past Finish and Exit app.
      const next = Math.max(firstChoice(), Math.min(PAUSE_CHOICES.length - 1, choice + event.delta));
      if (next !== choice) {
        choice = next;
        requestDraw();
      }
    } else if (mode === "adjust" && session) {
      // Clockwise moves down the list, towards +; stops at the ends.
      const options = adjustOptions(session);
      const i = Math.max(0, Math.min(options.length - 1, options.indexOf(adjust) + event.delta));
      if (options[i] !== adjust) {
        adjust = options[i];
        requestDraw();
      }
    } else if (mode === "task") {
      const next = Math.max(0, Math.min(tasks.length - 1, taskIndex + event.delta));
      if (next !== taskIndex) {
        taskIndex = next;
        requestDraw();
      }
    }
    return;
  }

  if (event.action !== "short") return;
  const key = event.key;

  switch (mode) {
    case "loading":
    case "empty":
      if (key === "back") quit();
      break;
    case "select":
      if (key === "back") quit();
      else begin();
      break;
    case "running":
      // Back asks whether to discard the session (the timer keeps counting meanwhile); Start or OK pauses.
      if (key === "back") askDiscard("running");
      else pause();
      break;
    case "paused":
      // Start is the pause button, so it always continues the timer, as does Back; only OK acts on the
      // highlighted option. (Continuing does nothing at the time limit.)
      if (key === "start" || key === "back" || choice === CONTINUE) resume();
      else if (choice === FINISH) finish();
      // The session is already stored as paused: it stays paused until the app is opened again.
      else if (choice === EXIT_APP) quit();
      else askDiscard("paused");
      break;
    case "discard":
      // Back keeps the session and returns to where Discard was asked from; Start or OK confirms.
      if (key === "back") setMode(discardFrom);
      else discard();
      break;
    case "adjust":
      // Back returns to the paused session with Finish highlighted; Start or OK keeps this adjustment.
      if (key === "back") backToPaused(FINISH);
      else confirmAdjust();
      break;
    case "task":
      // Back returns to the Adjust time screen at the chosen adjustment; Start or OK saves with this task.
      if (key === "back") backToAdjust();
      else chooseTask();
      break;
    case "notasks":
      // The task setting has no usable names: Back returns to Adjust time; Start or OK saves without a task.
      if (key === "back") backToAdjust();
      else saveWithoutTask();
      break;
    case "saving":
      break;
    case "saved":
      toSelect();
      break;
    case "error":
      if (key === "back") {
        backToPaused(CONTINUE);
      } else {
        void save().catch(report);
      }
      break;
  }
}

let unbind: BusyUnbind | null = null;

/** Releases every timer and the input listener; with nothing left, the device closes the app. */
function quit(): void {
  quitting = true;
  if (tickTimer !== null) clearTimeout(tickTimer);
  tickTimer = null;
  if (clockTimer !== null) clearTimeout(clockTimer);
  clockTimer = null;
  clearSavedTimer();
  const release = unbind;
  unbind = null;
  // Not detached from inside the handler itself: that would stop the app while the handler is still running.
  if (release) setTimeout(release, 0);
}

// --- Start ---

async function start(): Promise<void> {
  const [values, iso] = await Promise.all([loadSettings(APP), deviceTime()]);
  if (iso) clock.sync(iso);

  const fields = settingsSchema.fields;
  clients = parseList(values ? values.clients : fields.clients.default);
  billing = parseBilling(values);
  // Billable hours can only lead when they are logged.
  timeDisplay = billing.enabled && values && values.time_display === "billable" ? "billable" : "timer";
  const sec = values ? values.seconds_display : undefined;
  secondsDisplay = sec === "bright" || sec === "off" ? sec : "dim";
  const airtable = parseAirtable(values);
  const clockify = parseClockify(values);
  const channel = (label: string, outbox: Outbox, flush: () => Promise<SendResult>): Channel => ({
    label,
    outbox,
    flush,
    sending: false,
    sent: false,
    problem: "",
  });
  channels = [];
  if (airtable.enabled) channels.push(channel("Airtable", airtableOutbox, () => flushAirtable(airtable)));
  if (clockify.enabled) channels.push(channel("Clockify", clockifyOutbox, () => flushClockify(clockify)));
  // No settings saved yet (a fresh install): the defaults from settings.json.
  const taskSetting = values && typeof values.tasks === "string" ? values.tasks : fields.tasks.default;
  tasks = parseList(taskSetting);
  tasksInvalid = tasks.length === 0 && hasText(taskSetting);

  const last = loadLastClient();
  index = last !== null && clients.indexOf(last) >= 0 ? clients.indexOf(last) : 0;

  session = loadSession();
  if (quitting) return;
  if (session && session.endedAt !== null) {
    // Finished before the app closed: pick up where it stopped (adjustment, task, or saving).
    if (session.adjustMin === null) askAdjust(0);
    else if (session.task === null) askTask();
    else await save();
  } else if (session) {
    // A session left running while the app was closed may have reached the time limit meanwhile.
    if (!stopAtLimit()) {
      choice = firstChoice();
      setMode(session.runningSince !== null ? "running" : "paused");
    }
  } else {
    toSelect();
  }
  // Sessions that could not be sent last time (no Wi-Fi, for example) are retried when the app opens.
  for (const ch of channels) if (ch.outbox.size() > 0) void send(ch).catch(report);
}

function main(): void {
  unbind = listen("input", onInput);
  void start().catch((err) => {
    report(err);
    if (!quitting) toSelect();
  });
}

main();
