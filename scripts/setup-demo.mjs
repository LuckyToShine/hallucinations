// Puts everything the demo loads inside demo/, because HyperFrames only serves files below the project folder:
//   src/                       -> demo/lib/
//   three r128 and GSAP (npm)  -> demo/vendor/
// Both folders are ignored by git. Run it again after a change in src/ (npm run check, preview and render:demo do).
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(join(root, "demo"))) process.exit(0); // installed as a dependency: the package has no demo

rmSync(join(root, "demo/lib"), { recursive: true, force: true });
cpSync(join(root, "src"), join(root, "demo/lib"), { recursive: true });

mkdirSync(join(root, "demo/vendor"), { recursive: true });
for (const [from, to] of [["three/build/three.min.js", "three.min.js"], ["gsap/dist/gsap.min.js", "gsap.min.js"]]) {
  const file = join(root, "node_modules", from);
  if (!existsSync(file)) { console.error(`Missing ${from}. Run npm install first.`); process.exit(1); }
  cpSync(file, join(root, "demo/vendor", to));
}
console.log("demo/lib and demo/vendor are up to date");
