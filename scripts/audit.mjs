// Fails when a source file would break a deterministic render or leak something that does not belong in the repository:
// wall clocks, unseeded randomness, timers, media playback, network addresses, home folders, links, large or binary files.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), self = fileURLToPath(import.meta.url);
const SKIP = new Set([".git", "node_modules", "renders", "graphify-out", ".hyperframes", ".thumbnails", "vendor", "lib"]);
const CODE = [ // files that run while a frame is drawn
  [/\bMath\.random\b/, "Math.random"], [/\bDate\.now\b|\bnew Date\b/, "wall clock"], [/\bperformance\.now\b/, "performance.now"],
  [/\brequestAnimationFrame\b/, "requestAnimationFrame"], [/\bset(Timeout|Interval)\b/, "timer"], [/repeat\s*:\s*-1/, "endless repeat"],
  [/\.(play|pause)\s*\(\s*\)|\.currentTime\b/, "media playback"], [/\bfetch\s*\(|XMLHttpRequest|\bimport\s*\(/, "network request"], [/(https?:)?\/\/[\w-]+\.[a-z]{2,}/i, "external URL"],
];
const ANY = [[/\/(home|Users)\/[\w.-]+/, "home folder"], [/file:\/\//, "file URL"]];

const bad = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name), at = relative(root, path), st = lstatSync(path);
    if (st.isSymbolicLink()) { bad.push(`${at}: symlink`); continue; }
    if (st.isDirectory()) { walk(path); continue; }
    if (path === self) continue;
    if (st.size > 300 * 1024) bad.push(`${at}: ${Math.round(st.size / 1024)} KB`);
    const text = readFileSync(path, "utf8");
    if (text.includes("\u0000")) { bad.push(`${at}: binary file`); continue; }
    const rules = /^(src|demo[\w-]*)\/.*\.(js|html)$/.test(at) ? [...CODE, ...ANY] : ANY;
    text.split("\n").forEach((line, i) => { for (const [re, what] of rules) if (re.test(line)) bad.push(`${at}:${i + 1}: ${what}`); });
  }
})(root);

if (bad.length) { console.error(bad.join("\n")); process.exit(1); }
console.log("audit: clean");
