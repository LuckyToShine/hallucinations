// Puts everything the demos load inside their own folders, because HyperFrames only serves files below the project folder.
// For demo/ and every demo-*/ folder:
//   src/                       -> lib/
//   demo/mannequin.js          -> lib/mannequin.js (demo-*/ only, for the demos that dress up the same figure)
//   three r128 and GSAP (npm)  -> vendor/
// Both folders are ignored by git. Run it again after a change in src/ (npm run setup, check, preview and render:demo do).
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const demos = readdirSync(root).filter((name) => /^demo(-|$)/.test(name) && existsSync(join(root, name, "index.html")));
// Installed as a dependency, the package has no demos and this does nothing.

for (const name of demos) {
  const demo = join(root, name);
  rmSync(join(demo, "lib"), { recursive: true, force: true });
  cpSync(join(root, "src"), join(demo, "lib"), { recursive: true });
  if (name !== "demo") cpSync(join(root, "demo/mannequin.js"), join(demo, "lib/mannequin.js"));

  mkdirSync(join(demo, "vendor"), { recursive: true });
  for (const [from, to] of [["three/build/three.min.js", "three.min.js"], ["gsap/dist/gsap.min.js", "gsap.min.js"]]) {
    const file = join(root, "node_modules", from);
    if (!existsSync(file)) { console.error(`Missing ${from}. Run npm install first.`); process.exit(1); }
    cpSync(file, join(demo, "vendor", to));
  }
}
if (demos.length) console.log(`lib and vendor are up to date in ${demos.join(", ")}`);
