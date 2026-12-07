// Screens. Each view is drawn on both displays: the front (72x16 RGB) is the glanceable one,
// the back (160x80 grayscale) faces the owner and carries the client name and the control hints.

import { textWidth, type DisplayElements } from "@busy-app/busy-lib";

type Element = DisplayElements["elements"][number];

/** Which time the screens lead with (settings): the timer ("hh:mm") or billable hours ("00.00"). */
export type TimeDisplay = "timer" | "billable";

/** How the front shows the running timer's ticking seconds (settings): bright, dim, or not at all. */
export type SecondsDisplay = "bright" | "dim" | "off";

/** A time in both forms: `hm` "00:05" (or "1:05" on the Saved screen), `hours` billable "00.10" ("" when not logged). */
interface Times {
  display: TimeDisplay;
  hm: string;
  hours: string;
}

export type View =
  | { kind: "loading" }
  | { kind: "empty" }
  /** `time`: the time of day, "2:45" + "p". */
  | { kind: "select"; client: string; count: number; sync: string; time: { hm: string; ap: string } }
  /** `seconds`: how the front shows the ticking ":ss" (setting Seconds display); the back always shows it. */
  | ({ kind: "running"; client: string; secs: string; since: string; seconds: SecondsDisplay } & Times)
  /** `limit`: the session reached the time limit (99:59) and paused itself; Continue is not offered. */
  | ({ kind: "paused"; client: string; since: string; choice: number; limit: boolean } & Times)
  | ({ kind: "discard"; client: string } & Times)
  /** `offset` minutes added (negative: removed); `prev`/`next` its neighbours in the list; the times include it. */
  | ({ kind: "adjust"; client: string; offset: number; prev: number | null; next: number | null } & Times)
  | { kind: "saving"; client: string }
  | { kind: "task"; client: string; tasks: string[]; index: number }
  /** The task setting has text but no usable task names. */
  | { kind: "notasks" }
  | ({ kind: "saved"; client: string; task: string; sync: string } & Times)
  | { kind: "error"; client: string };

/** The time a screen leads with, per the Time display setting. */
function lead(t: Times): string {
  return t.display === "billable" ? t.hours : t.hm;
}

/** "+5", "+0", "-3" for the Adjust time list. */
function offsetLabel(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
}

/** Options on the paused screen, in encoder order. */
export const PAUSE_CHOICES = ["Continue", "Finish", "Exit app", "Discard"];

// Fonts written as `font:` literals so the build bundles their glyph maps for textWidth().
const TINY = { font: "tiny" } as const;
const BOLD = { font: "bold" } as const;
const SMALL = { font: "small" } as const;
const LARGE = { font: "large" } as const;
const XL = { font: "extra_large" } as const;

const WHITE = "#FFFFFFFF";
const DIM = "#FFFFFF80";
/** Unselected menu options on the front. */
const FAINT = "#FFFFFF50";
/** The running seconds on the front: visible, but quieter than the hh:mm. */
const SECONDS = "#FFFFFF38";
/** The running seconds with Seconds display set to Bright: close to the hh:mm, but a step down. */
const SECONDS_BRIGHT = "#FFFFFFB8";
/** Screen titles on the front, e.g. "Adjust time". */
const CYAN = "#40D8FFFF";
const GREEN = "#3CDC3CFF";
const YELLOW = "#FFC800FF";
const RED = "#FF4646FF";
/** "Exit app" on the paused screen. */
const PURPLE = "#B98CFFFF";
/**
 * The time of day on the client screen: digits in the logo clock rim's darker grey, and "a"/"p" in the
 * logo header's red, dimmed to about 70% so the letter does not outshine the digits.
 */
const CLOCK_GREY = "#56636FFF";
const CLOCK_AP_RED = "#B42A1CFF";
const DARK = "#555555FF";
const GRAY = "#888888FF";

const FRONT_W = 72;
// The back screen is 160 px wide, but the firmware keeps its status icons in the rightmost ~12 px.
const BACK_W = 148;
const BACK_CX = BACK_W / 2;

type Font = "small" | "bold" | "large" | "extra_large";
type Align = "center" | "mid_left" | "mid_right";

/**
 * Text positioned by `align` at `x`, `y`. With `maxWidth` (back screen only), text wider than that is
 * clipped to a centered box and scrolls slowly instead (the front uses `scrollAt`).
 */
function label(
  id: string,
  display: "front" | "back",
  text: string,
  x: number,
  y: number,
  font: Font,
  color: string,
  align: Align = "center",
  maxWidth = 0,
): Element {
  const value = toAscii(text);
  if (maxWidth > 0 && textWidth(value, font) > maxWidth) {
    return {
      type: "text",
      id,
      display,
      text: value,
      font,
      color,
      x: Math.round((BACK_W - maxWidth) / 2),
      y,
      align: "mid_left",
      width: maxWidth,
      scroll_rate: 600,
      scroll_start_delay: 2000,
      scroll_repeat_delay: 2000,
    };
  }
  return { type: "text", id, display, text: value, font, color, x, y, align };
}

function bitmap(id: string, x: number, y: number, data: string): Element {
  return { type: "xpmbitmap", id, display: "front", x, y, align: "top_left", data };
}

/** Text anchored by its top-left corner, so `capTop` is the first pixel row of capitals and digits. */
function textAt(id: string, text: string, x: number, capTop: number, font: Font | "tiny", color: string): Element {
  return { type: "text", id, display: "front", text: toAscii(text), font, color, x, y: capTop - CAP_TOP[font], align: "top_left" };
}

/** Rows between the top of a text box and the top of its capitals, per font (busy-lib capBox). */
const CAP_TOP = { tiny: 1, small: 2, bold: 2, large: 2, extra_large: 2 };

// 8x8 Timecard logo for the running screen: the same grid as the app's menu icon (tools/make-icons.mjs,
// src/appmeta/icon_front_8x8.png). Keep the two in step.
const SMALL_LOGO = [
  "! XPM2",
  "8 8 9 1",
  ". c none",
  "H c #FFF6DC",
  "W c #EEDDB0",
  "S c #8C7444",
  "L c #A8905C",
  "R c #FF3C28",
  "O c #7C8A98",
  "D c #FFFFFF",
  "K c #202020",
  "HHHHHHH.",
  "SRRRRRH.",
  "SWWWWWH.",
  "SWLLOOO.",
  "SWWODRDO",
  "SSSODRKO",
  "...ODDDO",
  "....OOO.",
].join("\n");
const SMALL_LOGO_W = 8;
/** Clear columns between the small logo and the play icon. */
const SMALL_LOGO_GAP = 3;

// 4x7 play triangle, lit from the top right.
const PLAY_ICON = [
  "! XPM2",
  "4 7 4 1",
  ". c none",
  "H c #A0FFA0",
  "B c #28C828",
  "S c #107010",
  "B...",
  "BH..",
  "BBH.",
  "BBBH",
  "BBS.",
  "BS..",
  "S...",
].join("\n");

// 5x7 pause bars.
const PAUSE_ICON = [
  "! XPM2",
  "5 7 4 1",
  ". c none",
  "H c #FFF080",
  "B c #F0BE00",
  "S c #8C6E00",
  "BH.BH",
  "BH.BH",
  "BH.BH",
  "BH.BH",
  "BH.BH",
  "BH.BH",
  "SS.SS",
].join("\n");

// 12x13 Timecard logo for the client screen: a manila timecard (red header band, two columns of rows)
// with a clock in front of its bottom-right corner, lit from the top right.
const LOGO = [
  "! XPM2",
  "12 13 11 1",
  ". c none",
  "H c #FFF6DC",
  "S c #8C7444",
  "R c #FF3C28",
  "W c #EEDDB0",
  "L c #A8905C",
  "O c #56636F",
  "o c #9AA8B6",
  "D c #F4F4F4",
  "K c #303030",
  "d c #C4C4C4",
  "HHHHHHHHHHH.",
  "SRRRRRRRRRH.",
  "SWWWWWWWWWH.",
  "SWLLLWLLLWH.",
  "SWWWWOOOooH.",
  "SWLLODDDDDo.",
  "SWWODDDRDDDo",
  "SWLODDDRDDDo",
  "SSSODDDRKKDo",
  "...OdDDDDDDo",
  "...OddDDDDDO",
  "....OddDDDO.",
  ".....OOOOO..",
].join("\n");
const LOGO_W = 12;

// 12x16 clipboard for the task screen: a brown board lit from the top right, a grey clip,
// and a white page with a dark title line over three square bullets and grey lines.
const CLIPBOARD = [
  "! XPM2",
  "12 16 10 1",
  ". c none",
  "M c #D0D0D0",
  "m c #6E6E6E",
  "o c #F0F0F0",
  "K c #B07A3C",
  "k c #5E3E18",
  "J c #D8A868",
  "P c #F4F4F4",
  "p c #9A9A9A",
  "g c #505050",
  "....mMMMo...",
  "kKKmMMMMMoKJ",
  "kPPPPPPPPPPJ",
  "kPggggggPPPJ",
  "kPPPPPPPPPPJ",
  "kPPPPPPPPPPJ",
  "kPggPpppppPJ",
  "kPggPPPPPPPJ",
  "kPPPPPPPPPPJ",
  "kPggPpppppPJ",
  "kPggPPPPPPPJ",
  "kPPPPPPPPPPJ",
  "kPggPpppPPPJ",
  "kPggPPPPPPPJ",
  "kPPPPPPPPPPJ",
  "kkkkkkkkkkkK",
].join("\n");
const CLIPBOARD_W = 12;

// 13x13 checked checkbox for the Saved screen: rounded green box lit from the top right,
// with a thick white check.
const CHECK = [
  "! XPM2",
  "13 13 5 1",
  ". c none",
  "L c #7CF07C",
  "G c #22B022",
  "D c #0E6A0E",
  "W c #FFFFFF",
  "..LLLLLLLLL..",
  ".GLLLLLLLLLL.",
  "DGGGGGGGGGGGL",
  "DGGGGGGGGGGGL",
  "DGGGGGGGWWWGL",
  "DGGGGGGWWWGGL",
  "DGWWGGWWWGGGL",
  "DGWWWWWWGGGGL",
  "DGGWWWWGGGGGL",
  "DGGGWWGGGGGGL",
  "DGGGGGGGGGGGG",
  ".DDDDDDDDDDG.",
  "..DDDDDDDDD..",
].join("\n");
const CHECK_W = 13;
/** Left edge of the text beside the checkbox on the Saved screen. */
const SAVED_X = 1 + CHECK_W + 3;

// Front timer screens, by pixel row:
//   0-4   client name, small, as typed, centered
//   8-14  running: bold digits with the play icon beside them, centered; the small logo on rows 8-15
//   8-14  paused: the same bold digits at the left edge; menu on the right (rows 6-10 and 12-15)
const NAME_TOP = 0;
/** Rows 8-14: bold digits (7 px), clear of letters that dip below the line on the top row (j, y, g, p). */
const DIGITS_TOP = 8;
/** Paused menu: selected option on rows 6-10, the next option (tiny) on rows 12-15. */
const MENU_TOP = 6;

/** Cuts text at the end until it fits `width`. */
function fit(text: string, font: "tiny" | "small", width: number): string {
  let value = toAscii(text);
  while (value.length > 1 && textWidth(value, font) > width) value = value.slice(0, -1);
  return value;
}

/** Sideways scrolling for a selected name that is too wide: pixels per minute, and pauses in ms. */
const SCROLL = { scroll_rate: 900, scroll_start_delay: 1500, scroll_repeat_delay: 2000 };

/**
 * Text at `x` that fits in `width`: drawn as is when it fits, otherwise clipped to `width` and
 * scrolled sideways by the device (after a pause, then repeating).
 */
function scrollAt(id: string, text: string, x: number, capTop: number, font: "tiny" | "small", color: string, width: number): Element {
  const value = toAscii(text);
  if (textWidth(value, font) <= width) return textAt(id, value, x, capTop, font, color);
  return { type: "text", id, display: "front", text: value, font, color, x, y: capTop - CAP_TOP[font], align: "top_left", width, ...SCROLL };
}

/** Text centered horizontally on the front screen, cut to fit. */
function centered(id: string, text: string, capTop: number, font: "tiny" | "small", color: string): Element {
  const value = fit(text, font, FRONT_W - 2);
  return textAt(id, value, Math.round((FRONT_W - textWidth(value, font)) / 2), capTop, font, color);
}

/** Client name exactly as typed, small font, centered on the top row. Never scrolls; cut at the edge if too wide. */
function frontName(client: string): Element {
  return centered("f_name", client, NAME_TOP, SMALL.font, WHITE);
}

/**
 * The bold font draws zero with a diagonal slash; its capital O is the same size and shape without one,
 * so timer digits on the front use O in place of 0.
 */
function boldDigits(time: string): string {
  return time.replace(/0/g, "O");
}

/**
 * The bold font leaves 2 empty columns on each side of "." but only 1 around ":". Bold times are drawn
 * in pieces with the "." pulled in 1 px on each side, so "00.40" sits as tight as "01:05".
 */
const DOT_TIGHTEN = 1;

/** Width of a bold time as drawn by `boldTime` (after the "." is pulled in). */
function boldWidth(time: string): number {
  const w = textWidth(boldDigits(time), BOLD.font);
  return time.indexOf(".") >= 0 ? w - 2 * DOT_TIGHTEN : w;
}

/** A bold time on the front at `x`: one element for "01:05", three ("00", ".", "40") for billable hours. */
function boldTime(id: string, time: string, x: number, capTop: number, color: string): Element[] {
  const text = boldDigits(time);
  const dot = text.indexOf(".");
  if (dot < 0) return [textAt(id, text, x, capTop, BOLD.font, color)];
  const whole = text.slice(0, dot);
  const dotX = x + textWidth(whole, BOLD.font) - DOT_TIGHTEN;
  const fracX = dotX + textWidth(".", BOLD.font) - DOT_TIGHTEN;
  return [
    textAt(id, whole, x, capTop, BOLD.font, color),
    textAt(`${id}_dot`, ".", dotX, capTop, BOLD.font, color),
    textAt(`${id}_frac`, text.slice(dot + 1), fracX, capTop, BOLD.font, color),
  ];
}

/** The time of day right-aligned on the front at `capTop`: "2:45" in grey, then "p" in red. */
function clockAt(time: { hm: string; ap: string }, capTop: number): Element[] {
  const apX = FRONT_W - textWidth(time.ap, SMALL.font);
  const hmX = apX - textWidth(time.hm, SMALL.font);
  return [textAt("f_clock", time.hm, hmX, capTop, SMALL.font, CLOCK_GREY), textAt("f_ap", time.ap, apX, capTop, SMALL.font, CLOCK_AP_RED)];
}

/** The Saved screen's time: "1:05" or "01.10 h". */
function savedTime(t: Times): string {
  return t.display === "billable" ? `${t.hours} h` : t.hm;
}

/** Text on the back screen anchored by its top-left corner, like `textAt` on the front. */
function backAt(id: string, text: string, x: number, capTop: number, font: Font, color: string): Element {
  return { type: "text", id, display: "back", text: toAscii(text), font, color, x, y: capTop - CAP_TOP[font], align: "top_left" };
}

export function viewElements(view: View): Element[] {
  return front(view).concat(back(view));
}

function front(view: View): Element[] {
  switch (view.kind) {
    case "loading":
      return [];
    case "empty": {
      // Laid out like the client screen: [logo] "No project list" where the name goes, and below it,
      // where "Start" goes, the hint (too long for the front, so it scrolls).
      const x = 1 + LOGO_W + 3;
      return [
        bitmap("f_logo", 1, 1, LOGO),
        textAt("f1", "No project list", x, 2, SMALL.font, WHITE),
        scrollAt("f2", "Add clients, projects, or activities in settings to get started.", x, 9, SMALL.font, DIM, FRONT_W - 1 - x),
      ];
    }
    case "select": {
      // [logo] [client name over "Start"]; the text column starts 3 px right of the logo.
      const x = 1 + LOGO_W + 3;
      return [
        bitmap("f_logo", 1, 1, LOGO),
        // Name on rows 1-5, so letters that dip below the line (j, g, y) stay clear of "Start" (rows 9-13).
        scrollAt("f1", view.client, x, 1, SMALL.font, WHITE, FRONT_W - 1 - x),
        textAt("f3", "Start", x, 9, SMALL.font, GREEN),
        // Time of day at the bottom right, level with "Start": grey digits like the rim of the logo's
        // clock, a dimmed red "a"/"p" like its header.
        ...clockAt(view.time, 9),
      ];
    }
    case "running": {
      // The bold main time is centered on the screen (sized for its widest form so it does not shift);
      // the play icon sits 3 px to its left, and the small Timecard logo 3 px left of that, on rows 8-15
      // (its top level with the digits'). To the right of the time, small and bottom-aligned: the ticking
      // ":ss" for the timer (bright, dim, or left out, per the Seconds display setting), or "hrs" for
      // billable hours.
      const billable = view.display === "billable";
      const digitsW = boldWidth(billable ? "00.00" : "00:00");
      const x = Math.round((FRONT_W - digitsW) / 2);
      const playX = x - 3 - 4;
      const els = [
        frontName(view.client),
        bitmap("f_logo", playX - SMALL_LOGO_GAP - SMALL_LOGO_W, DIGITS_TOP, SMALL_LOGO),
        bitmap("f_icon", playX, DIGITS_TOP, PLAY_ICON),
        ...boldTime("f_time", lead(view), x, DIGITS_TOP, WHITE),
      ];
      if (billable) {
        els.push(textAt("f_unit", "hrs", x + boldWidth(lead(view)) + 2, DIGITS_TOP + 2, SMALL.font, SECONDS));
      } else if (view.seconds !== "off") {
        els.push(textAt("f_secs", `:${view.secs}`, x + digitsW + 1, DIGITS_TOP + 2, SMALL.font, view.seconds === "bright" ? SECONDS_BRIGHT : SECONDS));
      }
      return els;
    }
    case "paused": {
      // [pause icon + bold time, moved to the left edge] [menu: selected option, the next one dimmed below]
      // 3 clear columns between the pause icon and the digits, 3 between the digits and the menu (the
      // digits' width includes 1 px of spacing after the last one), and 2 after "Continue", the widest option.
      const digitsW = boldWidth(view.display === "billable" ? "00.00" : "00:00");
      const timeX = 1 + 5 + 3;
      const menuX = timeX + digitsW + 2;
      // At the time limit, "Time limit" in red takes the client name's place on the top row.
      const els = [
        view.limit ? centered("f_name", "Time limit", NAME_TOP, SMALL.font, RED) : frontName(view.client),
        bitmap("f_icon", 1, DIGITS_TOP, PAUSE_ICON),
        ...boldTime("f_time", lead(view), timeX, DIGITS_TOP, YELLOW),
        textAt("f_opt", PAUSE_CHOICES[view.choice], menuX, MENU_TOP, SMALL.font, CHOICE_COLORS[view.choice]),
      ];
      if (view.choice < PAUSE_CHOICES.length - 1) {
        els.push(textAt("f_next", PAUSE_CHOICES[view.choice + 1], menuX, MENU_TOP + 6, TINY.font, FAINT));
      }
      return els;
    }
    case "discard":
      return [
        centered("f1", `Discard ${view.display === "billable" ? `${view.hours} h` : view.hm}?`, 2, SMALL.font, RED),
        centered("f2", "OK: yes Back: no", 9, SMALL.font, DIM),
      ];
    case "adjust": {
      // Left: "Adjust time" in cyan on the top row (where the client name sits on the timer screen), and the
      // adjusted total in bold below it, at the main timer's height. Right: the vertical list of minute
      // offsets, right-aligned just before "min" at the far right edge (previous dimmed on top, the
      // selected one in the middle in red / white / green, the next dimmed below).
      const minX = FRONT_W - 1 - textWidth("min", SMALL.font);
      // Text widths include 1 px of spacing after the last glyph, so this leaves a 2 px gap before "min".
      const numRight = minX - 1;
      const right = (text: string, font: "tiny" | "small") => numRight - textWidth(text, font);
      const selected = offsetLabel(view.offset);
      const els = [
        textAt("f_title", "Adjust time", 1, NAME_TOP, SMALL.font, CYAN),
        textAt("f_opt", selected, right(selected, SMALL.font), MENU_TOP, SMALL.font, view.offset < 0 ? RED : view.offset > 0 ? GREEN : WHITE),
        textAt("f_min", "min", minX, MENU_TOP, SMALL.font, DIM),
      ];
      if (view.prev !== null) {
        // Shares the top row with the title; even "-120" stays 2 px clear of it.
        const t = offsetLabel(view.prev);
        els.push(textAt("f_prev", t, right(t, TINY.font), 0, TINY.font, FAINT));
      }
      if (view.next !== null) {
        const t = offsetLabel(view.next);
        els.push(textAt("f_next", t, right(t, TINY.font), 12, TINY.font, FAINT));
      }
      els.push(...boldTime("f_time", lead(view), 1, DIGITS_TOP, WHITE));
      if (view.display === "billable") {
        // "h" rather than "hrs" here: "hrs" would nearly touch a 3-digit dimmed value below the list (e.g. "-105").
        els.push(textAt("f_unit", "h", 1 + boldWidth(lead(view)) + 2, DIGITS_TOP + 2, SMALL.font, SECONDS));
      }
      return els;
    }
    case "saving":
      return [label("f1", "front", "Saving...", 36, 8, SMALL.font, WHITE)];
    case "notasks": {
      // Like the empty client list: [clipboard] "Invalid task list", and below it the hint, scrolling.
      const x = 1 + CLIPBOARD_W + 3;
      return [
        bitmap("f_icon", 1, 0, CLIPBOARD),
        textAt("f1", "Invalid task list", x, 2, SMALL.font, WHITE),
        scrollAt("f2", "Add tasks, activities, or categories in settings to get started.", x, 9, SMALL.font, DIM, FRONT_W - 1 - x),
      ];
    }
    case "task": {
      // [clipboard] then a left-aligned vertical list: previous task dimmed on top,
      // the selected one in the middle, the next dimmed below.
      const x = 1 + CLIPBOARD_W + 3;
      const width = FRONT_W - 1 - x;
      const els = [
        bitmap("f_icon", 1, 0, CLIPBOARD),
        scrollAt("f_opt", view.tasks[view.index], x, 6, SMALL.font, WHITE, width),
      ];
      if (view.index > 0) {
        els.push(textAt("f_prev", fit(view.tasks[view.index - 1], TINY.font, width), x, 0, TINY.font, FAINT));
      }
      if (view.index < view.tasks.length - 1) {
        els.push(textAt("f_next", fit(view.tasks[view.index + 1], TINY.font, width), x, 12, TINY.font, FAINT));
      }
      return els;
    }
    case "saved":
      return [
        // [checkbox] three lines beside it: "Saved" (green) with the active h:mm at the right,
        // then the client, then the task (dimmed), both in the tiny font so all three fit.
        bitmap("f_icon", 1, 1, CHECK),
        textAt("f1", "Saved", SAVED_X, 0, SMALL.font, GREEN),
        textAt("f2", savedTime(view), FRONT_W - 1 - textWidth(savedTime(view), SMALL.font), 0, SMALL.font, WHITE),
        textAt("f3", fit(view.client, TINY.font, FRONT_W - 1 - SAVED_X), SAVED_X, 6, TINY.font, WHITE),
        textAt("f4", fit(view.task, TINY.font, FRONT_W - 1 - SAVED_X), SAVED_X, 11, TINY.font, DIM),
      ];
    case "error":
      return [
        label("f1", "front", "Not saved", 36, 4, SMALL.font, RED),
        label("f2", "front", "OK: try again", 36, 12, SMALL.font, DIM),
      ];
  }
}

function back(view: View): Element[] {
  const name = (client: string, y: number) => label("b_name", "back", client, BACK_CX, y, LARGE.font, WHITE, "center", 140);
  const top = (text: string, right = "") => {
    const els = [label("b_top", "back", text, 4, 7, SMALL.font, WHITE, "mid_left")];
    if (right) els.push(label("b_right", "back", right, BACK_W - 2, 7, SMALL.font, GRAY, "mid_right"));
    return els;
  };
  const hint = (text: string, y = 72) => label("b_hint", "back", text, BACK_CX, y, SMALL.font, GRAY);

  switch (view.kind) {
    case "loading":
      return [];
    case "empty":
      return [
        ...top("CLIENT / PROJECT / ACTIVITY"),
        // One sentence over three lines: it is too wide for the back screen on two.
        label("b_msg", "back", "No projects to track yet", BACK_CX, 30, LARGE.font, WHITE),
        label("b_hint2", "back", "Add clients, projects, or activities", BACK_CX, 50, SMALL.font, GRAY),
        label("b_hint3", "back", "in settings (web UI: Apps > Timecard),", BACK_CX, 61, SMALL.font, GRAY),
        hint("then reopen"),
      ];
    case "select":
      return [
        ...top("CLIENT / PROJECT / ACTIVITY"),
        name(view.client, 34),
        hint(view.count > 1 ? "Turn: choose   Start: begin" : "Start: begin"),
        ...syncLine(view.sync),
      ];
    case "running": {
      // The chosen time big and centered, with the ticking ":ss" (timer) or "hrs" (billable) beside it;
      // the other form small below it. The ":ss" always follows whichever hh:mm is on screen.
      const els: Element[] = [
        label("b_top", "back", "RUNNING", 4, 7, SMALL.font, WHITE, "mid_left"),
        label("b_since", "back", `since ${view.since}`, 4 + textWidth("RUNNING", SMALL.font) + 5, 7, SMALL.font, GRAY, "mid_left"),
        name(view.client, 24),
        hint("Start: pause   Back: discard", 74),
      ];
      const secs = `:${view.secs}`;
      if (view.display === "billable") {
        const w = textWidth("00.00", XL.font);
        const x = Math.round(BACK_CX - w / 2);
        els.push(backAt("b_time", view.hours, x, 39, XL.font, WHITE));
        els.push(backAt("b_unit", "hrs", x + textWidth(view.hours, XL.font) + 3, 44, SMALL.font, GRAY));
        // Small timer below: "00:05" then the ticking ":ss", centered as a pair.
        const x2 = Math.round(BACK_CX - (textWidth("00:00", SMALL.font) + textWidth(":00", SMALL.font)) / 2);
        els.push(backAt("b_other", view.hm, x2, 57, SMALL.font, GRAY));
        els.push(backAt("b_secs", secs, x2 + textWidth(view.hm, SMALL.font), 57, SMALL.font, GRAY));
      } else {
        const w = textWidth("00:00", XL.font);
        const x = Math.round(BACK_CX - w / 2);
        els.push(backAt("b_time", view.hm, x, 39, XL.font, WHITE));
        els.push(backAt("b_secs", secs, x + w + 1, 44, SMALL.font, GRAY));
        if (view.hours) els.push(label("b_other", "back", `${view.hours} hrs`, BACK_CX, 59, SMALL.font, GRAY));
      }
      return els;
    }
    case "paused":
      // At the time limit the session can only be finished, left (Exit app), or discarded: Continue is dimmed.
      return [
        ...(view.limit ? top("TIME LIMIT REACHED", "max 99:59") : top("PAUSED", `since ${view.since}`)),
        name(view.client, 24),
        label("b_time", "back", lead(view), BACK_CX, 45, XL.font, GRAY),
        ...choiceButton(0, view.choice === 0, view.limit),
        ...choiceButton(1, view.choice === 1),
        ...choiceButton(2, view.choice === 2),
        ...choiceButton(3, view.choice === 3),
      ];
    case "discard":
      return [
        ...top("DISCARD?"),
        name(view.client, 24),
        label("b_time", "back", lead(view), BACK_CX, 47, XL.font, GRAY),
        hint("OK: discard (not logged)   Back: keep"),
      ];
    case "adjust": {
      const unit = view.display === "billable" ? " h" : "";
      const els: Element[] = [
        ...top("ADJUST TIME", `Total ${lead(view)}${unit}`),
        LIST_BOX,
        label("b_sel", "back", `${offsetLabel(view.offset)} min`, BACK_CX, 42, LARGE.font, WHITE),
        hint("Turn: adjust   OK: next   Back: return", 74),
      ];
      if (view.prev !== null) els.push(label("b_prev", "back", `${offsetLabel(view.prev)} min`, BACK_CX, 23, SMALL.font, GRAY));
      if (view.next !== null) els.push(label("b_next", "back", `${offsetLabel(view.next)} min`, BACK_CX, 60, SMALL.font, GRAY));
      return els;
    }
    case "saving":
      return [...top("SAVING"), name(view.client, 24), label("b_msg", "back", "Saving...", BACK_CX, 50, LARGE.font, WHITE)];
    case "notasks":
      return [
        ...top("TASK / ACTIVITY / CATEGORY"),
        label("b_msg", "back", "Invalid task list", BACK_CX, 28, LARGE.font, WHITE),
        label("b_hint2", "back", "Add tasks, activities, or categories", BACK_CX, 46, SMALL.font, GRAY),
        label("b_hint3", "back", "in settings, then reopen the app", BACK_CX, 57, SMALL.font, GRAY),
        hint("OK: save without a task   Back: return"),
      ];
    case "task": {
      const { tasks, index } = view;
      const els = [
        ...top("TASK / ACTIVITY / CATEGORY"),
        LIST_BOX,
        label("b_sel", "back", tasks[index], BACK_CX, 42, LARGE.font, WHITE),
        hint("Turn: choose   OK: save   Back: return", 74),
      ];
      if (index > 0) els.push(label("b_prev", "back", tasks[index - 1], BACK_CX, 23, SMALL.font, GRAY));
      if (index < tasks.length - 1) els.push(label("b_next", "back", tasks[index + 1], BACK_CX, 60, SMALL.font, GRAY));
      return els;
    }
    case "saved":
      return [
        ...top("SAVED", view.task),
        name(view.client, 24),
        // Not extra_large: it is caps only and would show "0.5 H".
        label("b_time", "back", savedTime(view), BACK_CX, 47, LARGE.font, WHITE),
        hint(`${view.display === "billable" ? `Active ${view.hm}   ` : view.hours ? `${view.hours} h   ` : ""}Logged to CSV`),
        ...syncLine(view.sync),
      ];
    case "error":
      return [
        ...top("NOT SAVED"),
        name(view.client, 24),
        label("b_msg", "back", "Could not save", BACK_CX, 47, LARGE.font, WHITE),
        hint("OK: try again   Back: return"),
      ];
  }
}

/** Outline around the selected item of a list on the back screen (Adjust time, Task). */
const LIST_BOX: Element = {
  type: "rectangle",
  id: "b_box",
  display: "back",
  x: BACK_CX,
  y: 42,
  align: "center",
  width: 140,
  height: 17,
  radius: 3,
  fill: "none",
  border_width: 2,
  border_color: WHITE,
};

/** Online send status (e.g. "Sent to Airtable") on the back screen, above the hint line. */
function syncLine(text: string): Element[] {
  return text ? [label("b_sync", "back", text, BACK_CX, 60, SMALL.font, GRAY, "center", 140)] : [];
}

/** Front-screen colour of each paused option: Continue, Finish, Exit app, Discard. */
const CHOICE_COLORS = [GREEN, CYAN, PURPLE, RED];

/** Widths of the Continue / Finish / Exit app / Discard boxes, sized to their words, 2 px apart (144 px in all). */
const CHOICE_W = [38, 30, 35, 35];

/**
 * One of the Continue / Finish / Exit app / Discard buttons on the paused back screen, clear of the status
 * icons on the right.
 * The selected one gets a thick white outline and white text (black text on a filled box does not draw);
 * a disabled one (Continue at the time limit) has dark text.
 */
function choiceButton(index: number, selected: boolean, disabled = false): Element[] {
  let left = 1;
  for (let i = 0; i < index; i++) left += CHOICE_W[i] + 2;
  const width = CHOICE_W[index];
  const cx = left + Math.floor(width / 2);
  return [
    {
      type: "rectangle",
      id: `b_opt${index}_box`,
      display: "back",
      x: cx,
      y: 69,
      align: "center",
      width,
      height: 15,
      radius: 3,
      fill: "none",
      border_width: selected ? 2 : 1,
      border_color: selected ? WHITE : DARK,
    },
    label(`b_opt${index}_txt`, "back", PAUSE_CHOICES[index], cx, 69, SMALL.font, selected ? WHITE : disabled ? DARK : GRAY),
  ];
}

/** The display fonts are ASCII only: fold common accented letters and replace the rest. */
function toAscii(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    const code = text.charCodeAt(i);
    if (code >= 32 && code < 127) {
      out += ch;
      continue;
    }
    const at = FOLD_FROM.indexOf(ch);
    out += at >= 0 ? FOLD_TO.charAt(at) : "?";
  }
  return out;
}

const FOLD_FROM = "ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖØòóôõöøÙÚÛÜùúûüÝýÿ’‘“”–—";
const FOLD_TO = "AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOOooooooUUUUuuuuYyy''\"\"--";
