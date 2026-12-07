// Downloads the session log (timecard_log.csv) from the BUSY Bar.
//   npm run log                          into ./logs/
//   npm run log -- --out <folder>        another folder
//   npm run log -- --addr 192.168.1.42   BUSY Bar on Wi-Fi (HTTP API over Wi-Fi must be enabled)
//   add --password <password> over Wi-Fi if "Password protection" is on
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const addr = opt("--addr", "10.0.4.20");
const out = opt("--out", "logs");
const password = opt("--password", "");
const { id } = JSON.parse(readFileSync(new URL("../src/appmeta/manifest.json", import.meta.url), "utf8"));
const dir = `/ext/apps_data/js_apps/${id}`;
const name = "timecard_log.csv";
// Same header busy-cli sends for the web UI's "Password protection" password.
const headers = password ? { "X-API-Token": password } : {};

async function get(path) {
  const res = await fetch(`http://${addr}/api/${path}`, { headers }).catch((err) => {
    console.error(`Could not reach the BUSY Bar at ${addr}: ${err.message}`);
    process.exit(1);
  });
  if (!res.ok) {
    console.error(`The BUSY Bar refused ${path} (HTTP ${res.status}): ${await res.text()}`);
    process.exit(1);
  }
  return res;
}

const list = await (await get(`storage/list?path=${encodeURIComponent(dir)}`)).json();
if (!(list.list ?? []).some((e) => e.type === "file" && e.name === name)) {
  console.error("No log yet: finish a session first.");
  process.exit(1);
}

mkdirSync(out, { recursive: true });
const res = await get(`storage/read?path=${encodeURIComponent(`${dir}/${name}`)}`);
writeFileSync(join(out, name), Buffer.from(await res.arrayBuffer()));
console.log(`Saved ${join(out, name)}`);
