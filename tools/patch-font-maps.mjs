// Works around a Windows bug in @busy-app/cli 0.6.0: the generated `#font-maps` module imports
// Windows paths with backslashes, so the build fails with "Rolldown failed to resolve import".
// Runs after every `npm install` (see "postinstall" in package.json). Safe to run more than once.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const file = new URL("../node_modules/@busy-app/cli/dist/lib/fontMapsPlugin.js", import.meta.url);
if (!existsSync(file)) process.exit(0);

const before = "resolve(maps, `${f}.json`)}';";
const after = "resolve(maps, `${f}.json`).replace(/\\\\/g, '/')}';";
const code = readFileSync(file, "utf8");
if (code.includes(after)) process.exit(0);
if (!code.includes(before)) {
  console.warn("patch-font-maps: pattern not found; @busy-app/cli may have changed, skipping.");
  process.exit(0);
}
writeFileSync(file, code.replace(before, after));
console.log("patch-font-maps: fixed Windows paths in @busy-app/cli fontMapsPlugin.js");
