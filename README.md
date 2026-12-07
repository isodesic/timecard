# Timecard

A BUSY Bar app for tracking time spent on a task for a client, project, or activity. Run a timer, make adjustments if necessary, specify the task, and log each session to a CSV file on the BUSY Bar (and, optionally, Airtable or Clockify) for billing or time management.

**Catalog summary:** Track time per client, project, or activity, logged to a CSV, Airtable, or Clockify, for billing or time management.

## Quick start

1. Add your clients (or projects, or activities) and your tasks in your BUSY Bar's [web page](http://10.0.4.20/), under **Apps → Timecard**.
2. Open Timecard, turn the wheel to a client, and press **Start**.
3. Press **Start** to pause, then choose **Finish**, adjust the time if needed, and pick a task. The session is saved.
4. Download `timecard_log.csv` whenever you want it (see [The session log](#the-session-log)), or turn on Airtable or Clockify to send each session there too.

## Using it

| Screen | Wheel | Start / OK | Back |
| --- | --- | --- | --- |
| Client/project list | choose client/project | start the timer | leave the app |
| Running (`hh:mm` with ticking seconds, or billable hours) | — | pause | ask to discard the session (the timer keeps counting) |
| Paused | choose **Continue**, **Finish**, **Exit app**, or **Discard** | Start: continue the timer; OK: do the highlighted option | continue the timer |
| Discard? | — | discard the session (nothing is logged), back to the client list | keep it, back to the running timer or the paused screen |
| Adjust time (after **Finish**) | choose an adjustment | keep it, go on to the task | not finished after all, back to paused |
| Task | choose task | save the session with that task | back to Adjust time |
| Saved | — | back to the client list | back to the client list |
| Not saved | — | try again | back to the paused session |

- Pausing and continuing works like a stopwatch: the time is kept to the millisecond, and the screen shows whole hours and minutes.
- On the paused screen, Start always continues the timer, so pressing Start twice pauses and resumes. The wheel stops at the ends of the list: **Discard** is last, so it is only reached by turning past **Finish** and **Exit app**, and asks once more before it throws the session away.
- **Exit app** leaves the app with the session paused; it stays paused until you open the app again.
- **Time limit:** a session stops at 99:59 of active time (the most `hh:mm` can show), even if that happens while the app is closed. It pauses itself with "Time limit" in red where the client name was, and only **Finish**, **Exit app**, and **Discard** are offered (choose with OK); Start and Back do nothing there. Adjust time then offers no additions, only removals (up to 120 minutes); for bigger corrections, edit the session in the CSV, Airtable, or Clockify.
- A session in progress is stored on the bar. Leaving the app any other way (holding Back, or moving the switch to another mode) keeps a running timer counting, even while the app is closed: the time is worked out from when it started when you reopen the app. Restarting the bar does not lose a session either.
- The client screen shows the Timecard logo on the left, with the client name and a green "Start" to its right. Client names up to 55 px (roughly 13 characters) fit; longer ones scroll sideways. The time of day sits at the bottom right, level with "Start", on a 12-hour clock with "a" or "p" (for example "2:45p"), in the dark grey of the logo's clock rim with a dimmed red "a"/"p"; it updates at the start of each minute. The list starts at the client used last.
- The front LED shows the client name exactly as typed in the settings, centered on the top row, with the small Timecard logo, the play icon, and the bold hh:mm timer below, followed by the seconds (":ss") in a small font so you can see it ticking (bright, dimmed, or hidden: see **Seconds display** below). The seconds disappear when paused. Names up to 70 px (about 16 characters) fit; longer ones are cut at the edge (they never scroll). When paused, the pause icon and the same bold timer move to the left, and the right side shows the selected option with the next one dimmed below it.
- After **Finish**, the timer has stopped at that moment. First, **Adjust time**: a list of minutes to add or remove (+0 in the middle; -1, -2 … -120 above in red; +1, +2 … +120 below in green; steps of 1 up to 15, then 20–60 in 5s, then 75, 90, 105, and 120) on the right next to "min", with the cyan "Adjust time" title and the adjusted total on the left. You cannot remove more than was recorded. Then pick the task from a list beside a clipboard icon: the selected task in the middle, the previous and next ones dimmed above and below. The list starts at the task chosen the last time a session for that client was saved (the first task for a client with none yet), so each client remembers its own. Task names up to 55 px (about 13 characters, e.g. "Zoom Meeting") fit; the selected one scrolls sideways if it is longer, and the dimmed ones above and below are cut at the edge. With no tasks set, Finish saves straight after the adjustment. The Saved screen then shows a green checkbox with "Saved" and the time, the client, and the task (dimmed).
- While running, the back screen shows the chosen time big with the ticking seconds (or "hrs") beside it, and the other form smaller below.
- The back screen shows the full client name, when the session started, and which button does what.

## Clients and tasks

What you track time for (clients, projects, or activities) is a comma-separated list in the **Clients / Projects / Activities** setting (up to 255 characters), for example `Star Consulting, Peak Architecture, BUSY Bar App, My Website, Quick Workout`. Edit them in the BUSY Bar web UI (http://10.0.4.20 over USB) under this app's settings, then reopen the app: apps read their settings only when they start. With the list empty, the front says "No project list" beside the Timecard logo, the back says "No projects to track yet", and both ask you to add clients, projects, or activities in settings. Entries with no letters or numbers (".", "-", "...") are ignored in both lists, so a list of only those counts as empty. Client names cannot contain commas. Accented letters show without accents on the bar but are saved as typed.

Tasks, the types of work performed, work the same way, in the **Tasks / Activities / Categories** setting, for example `Email, Call, Zoom Meeting, Blog Post, Illustration, CAD` (the default). Leave it empty to skip choosing a task. If it has text but no usable task (only commas or dots, for example), **Finish** shows "Invalid task list" beside the clipboard instead, asking you to add tasks, activities, or categories in settings; Start or OK there saves the session without a task, and Back returns to Adjust time.

### Time display

**Time display** chooses what the running, paused, discard, adjust, and saved screens show: the **Timer** (`hh:mm`, with ticking `:ss` while running) or **Billable hours** (`00.00 hrs`, rounded per the billing settings below, shown with two decimals; the log keeps three; only when **Log billable hours** is on). Default Timer. Restart the app after changing it.

### Seconds display

**Seconds display** sets how the ticking `:ss` to the right of the timer looks on the front while timing: **Bright**, **Dim** (the default), or **Off**. It applies when **Time display** is set to **Timer (hh:mm)**; the back screen always shows the seconds. Restart the app after changing it.

### Billing

Four settings control `billable_hours` in the log:

- **Log billable hours**: on by default. Turn it off if you don't bill by the hour: the `billable_hours` column stays in the CSV and Airtable but is left empty, the bar shows only the timer, and Clockify entries use the active time and are not marked billable.
- **Billable time rounding**: Nearest, Round down, or Round up. Default Nearest.
- **Billable time increment**: 1, 2, 3, 4, 5, 6, 10, 15, 30, or 60 minutes. Default 6 (0.1 hour).
- **Bill at least one increment**: on by default, so a short session never bills 0.

For example, with Nearest and 6 minutes, 8:59 of active time is `0.100` and 9:00 is `0.200`; with Round up and 15 minutes, 15:01 is `0.500`. Restart the app after changing these.

## The session log

Each time you choose **Finish** and a task, one line is added to the log in the app's own storage on the bar, `timecard_log.csv`. Every session goes in this one file, so the whole history opens at once; filter or sort on `start` for a month or a year. Lines are only ever added at the end, so earlier sessions are never rewritten. The columns:

| Column | Meaning |
| --- | --- |
| `session_id` | unique id from the start time, e.g. `20261201-131638` |
| `project` | what the time was for: the client, project, or activity chosen at the start |
| `task` | the task chosen after Finish (empty when no tasks are set) |
| `start`, `end` | local date and time, e.g. `2026-12-01 13:16:38` |
| `elapsed` | start to end including pauses, `h:mm:ss` (not changed by an adjustment) |
| `time_adjustment` | minutes added (or, negative, removed) on the Adjust time screen, e.g. `5`, `-3`, `0` |
| `active_minutes` | time actually running plus the adjustment, to the nearest minute |
| `billable_hours` | time actually running plus the adjustment, rounded per the billing settings (by default to the nearest 6 minutes), in hours with three decimals, e.g. `1.100`; empty when **Log billable hours** is off |

`active_minutes` and `billable_hours` are both rounded from the exact running time plus the adjustment. With **Bill at least one increment** on (the default), every logged session bills at least one increment; use **Discard** for one that should not count.

To get the file:

- **Browser:** open http://10.0.4.20/api/storage/read?path=/ext/apps_data/js_apps/com.isodesic.timecard/timecard_log.csv. The link is also in the app's settings page (the "Session log" row).
- **From this folder:** `npm run log` downloads it into `logs/` (`--out <folder>` for another folder; `--addr <ip>` over Wi-Fi, plus `--password <password>` if the bar has password protection on).

Over Wi-Fi, HTTP API access must be on in the web UI (**Network** → **HTTP API** → **Over Wi-Fi**). The file opens directly in Excel, Numbers, or Google Sheets.

Because the whole history is in one file, download a copy now and then (at the end of each month, say) as a backup. Airtable and Clockify, if turned on, also keep every session.

## Airtable (optional)

Turn on **Send to Airtable** to also send every saved session to an Airtable base, where you can view, edit, filter, and download it (CSV from any view). The CSV on the bar is always kept.

1. In Airtable, create an empty base (any name, e.g. **Timecard**). Copy its address from the browser, e.g. `https://airtable.com/appXXXXXXXXXXXXXX/...`.
2. Go to [airtable.com/create/tokens](https://airtable.com/create/tokens) and **Create token**. Add the four scopes `data.records:read`, `data.records:write`, `schema.bases:read`, and `schema.bases:write`, then under **Access** add that base. Create it and copy the token (it starts with `pat`).
3. In the BUSY Bar's web page (**Apps → Timecard**), turn on **Send to Airtable**, paste the base address and the token, and reopen the app.

The first send creates a **Timecard Sessions** table with the log's columns (the base's starting "Table 1" can be deleted). Sessions always go to the table named **Timecard Sessions**: you can add your own columns to it, but if you rename it, a new one is created. Sessions are matched on `session_id`, so a retried send never adds a session twice. Sessions that cannot be sent (no Wi-Fi, for example) wait on the bar and are retried after the next session or when the app opens. The back screen shows the status, e.g. "Sent to Airtable" or "Airtable: check the access token".

Airtable's free plan has a limit on records per base (1,000 at the time of writing): roughly a year of sessions. Start a new base, or archive old records, when it fills up.

## Clockify (optional)

Turn on **Send to Clockify** to also add every saved session to [Clockify](https://clockify.me) as a time entry. The CSV on the bar is always kept, and this works alongside Airtable.

1. In Clockify: **Profile settings** (click your avatar) → **API** → **Generate**, and copy the key.
2. In the BUSY Bar's web page (**Apps → Timecard**), turn on **Send to Clockify**, paste the key into **Clockify API key**, and reopen the app.

Each session becomes one time entry in your active workspace:

- **Project:** the project you most recently used for that client in Clockify (the Clockify client with the same name, any capitalization). So you can rename projects in Clockify, or give a client several and move an entry to another one; the next session follows the one you used last. If the client has no project yet, a project with the client's name is used, or created along with the client (public, because the free plan cannot make private projects).
- **Description:** the task.
- **Start:** when the session started. **Length:** set by **Clockify entry length**: the billable hours (default, so Clockify's totals match the log's billable_hours; the active time when **Log billable hours** is off), or the active time to the second, after any adjustment.
- **Billable:** yes, on paid Clockify plans (no when **Log billable hours** is off). The free plan does not allow it, so there entries are sent without it.

Clockify's free plan allows 30 API requests an hour. A session takes two requests when its client has one project, three when it has several, and up to five for a client that is new to Clockify. If the limit is reached, the back screen says so and the sessions are sent later. Sessions that cannot be sent (no Wi-Fi, for example) wait on the bar and are retried after the next session or when the app opens. If a send's answer is lost, the app checks Clockify for that entry before sending it again, so it is not added twice. If Clockify refuses a request, the back screen shows its message, and the request and Clockify's answer are kept in `clockify_last_error.txt` in the app's storage folder.

## Privacy

Everything you type into the settings (client names, tasks, the Airtable token, and the Clockify API key) is stored only on your BUSY Bar, never in the app itself. The session log stays on the bar too. Sessions go online only if you turn on Airtable or Clockify, and then only to that service, using your own token or key.

## Development

Requires Node 24.

```sh
npm install           # also patches a Windows path bug in @busy-app/cli 0.6.0 (tools/patch-font-maps.mjs)
npm run typecheck
npm run build         # dist/com.isodesic.timecard.tgz
npm run app:install   # install on the BUSY Bar over USB
npm run app:run       # launch it
npm run icons         # redraw the icons from the grids in tools/make-icons.mjs
```

On Windows, build from PowerShell, not Git Bash: Git's `tar` cannot pack `C:\` paths.

| File | Contents |
| --- | --- |
| `src/main.ts` | state machine, input, and timers |
| `src/session.ts` | timing, rounding, CSV lines, saved session |
| `src/log.ts` | appends to the log file |
| `src/outbox.ts` | the queue of sessions waiting to be sent online |
| `src/airtable.ts` | sending to Airtable (table setup and upserts) |
| `src/clockify.ts` | sending to Clockify (projects and time entries) |
| `src/ui.ts` | front and back screens |
| `src/storage.ts` | small values kept between runs (localStorage) |
| `src/api.ts` | the bar's HTTP API calls, and request timeouts |
| `src/appmeta/settings.json` | the settings page and its defaults |
| `tools/` | icon drawing, log download, a build fix for Windows |
| `DESCRIPTION.md` | the description shown in the BUSY Apps Catalog |
| `screenshots/` | the BUSY Apps Catalog screenshots (front 72x16, back 160x80) |

## License

MIT. See [LICENSE](LICENSE).
