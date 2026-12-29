// Reads .env.local for the database scripts. Values already set win.
import { existsSync, readFileSync } from "node:fs";
if (existsSync(".env.local"))
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
export function need(name) {
  if (!process.env[name]) { console.error(`Set ${name} first. See .env.example.`); process.exit(1); }
  return process.env[name];
}
