// The session log: one CSV file, timecard_log.csv, in the app's own storage folder.
// Inside the app the folder is /ext/data; from a computer it is /ext/apps_data/js_apps/<app id>/.

import { listFiles, makeDir, writeFile } from "./api";
import { CSV_HEADER } from "./session";

const DIR = "/ext/data";

/** The log's file name. */
export const LOG_FILE = "timecard_log.csv";

/**
 * Appends one line to the log, with the header first when the file is new.
 * Always appends (the device creates a missing file) and never rewrites what is already there, so neither a
 * failed check nor a failed write can wipe earlier entries.
 */
export async function appendToLog(row: string): Promise<boolean> {
  let files = await listFiles(DIR);
  if (files === null) {
    await makeDir(DIR);
    files = await listFiles(DIR);
  }
  const isNew = files !== null && files.indexOf(LOG_FILE) < 0;
  return writeFile(`${DIR}/${LOG_FILE}`, isNew ? CSV_HEADER + row : row, true);
}
