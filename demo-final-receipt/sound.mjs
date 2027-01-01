// The sound of the Final Receipt film, worked out sample by sample: no recordings, no packages.
//   node demo-final-receipt/sound.mjs out.wav
// The printer really ticks once per printed row, the feet land when the run cycle says so, and the tear is as long as on screen.
import { writeFileSync } from "node:fs";

const SR = 48000, SEC = 12.5, N = SR * SEC, L = new Float32Array(N), R = new Float32Array(N), SEND = new Float32Array(N), TAU = Math.PI * 2;
let seed = 7; const noise = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return (((x ^ (x >>> 14)) >>> 0) / 4294967296) * 2 - 1; };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), ramp = (v, a, b) => clamp((v - a) / (b - a));
function band(f, q) { let a = 0, b = 0; return (x, F = f) => { const g = 2 * Math.sin(Math.PI * Math.min(F, 7000) / SR); a += g * b; const h = x - a - b / q; b += g * h; return b; }; } // state variable band-pass
const low = (f) => { let y = 0; const k = 1 - Math.exp((-TAU * f) / SR); return (x) => (y += k * (x - y)); };
// Runs fn(seconds since t0, sample) and mixes it in. pan -1..1, wet: share that goes to the room.
function play(t0, len, gain, pan, wet, fn) {
  const a = Math.round(t0 * SR), l = gain * Math.cos(((pan + 1) * Math.PI) / 4), r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < len * SR; i++) { const n = a + i; if (n >= N) break; const x = fn(i / SR, n / SR); L[n] += x * l; R[n] += x * r; SEND[n] += x * gain * wet; }
}

// ---- the printer: [seconds, row], the same feed as in demo.js
const FEED = [[0, 169], [1.25, 465], [2, 613], [2.48, 751], [2.5, 759], [3.02, 902], [3.5, 908], [4.05, 1067], [4.5, 1073], [5, 1232], [5.14, 1236], [5.5, 1362]], INK = [[9.56, 0], [9.8, 224], [9.92, 224], [10.2, 512]];
const at = (list, t) => { let i = 0; while (i < list.length - 2 && list[i + 1][0] <= t) i++; const [a, x] = list[i], [b, y] = list[i + 1]; return x + (y - x) * ramp(t, a, b); };
function printer(list, t0, t1, gain) {
  const b1 = band(2600, 2.2), b2 = band(900, 3), g = low(60);
  play(t0, t1 - t0, 1, 0, 0.12, (_, t) => {
    const row = at(list, t), v = (at(list, t + 0.002) - at(list, t - 0.002)) / 0.004, on = g(v > 8 ? 1 : 0), p = (row % 1) * TAU, gulp = 0.75 + 0.25 * Math.cos((row / 8) * TAU), tick = Math.exp(-(row % 1) * 9);
    return on * gulp * (typeof gain === "function" ? gain(t) : gain) * (0.34 * Math.sin(p) + 0.2 * Math.sin(2 * p) + 0.12 * Math.sin(5 * p) + 0.9 * b1(noise() * tick) + 0.5 * b2(noise() * tick));
  });
}
printer(FEED, 0, 5.5, (t) => (t < 2.5 ? 0.2 : 0.34)); printer(INK, 9.5, 10.5, 0.3);

// ---- fire
function fire(t0, t1, gain) {
  const b = band(1500, 0.8), c = band(4200, 1.2), slow = low(5); let pop = 0;
  play(t0, t1 - t0, gain, 0, 0.2, (s, t) => { const env = Math.min(ramp(s, 0, 0.05), 1 - ramp(t, t1 - 0.08, t1)); if (noise() > 0.99965) pop = 0.6 + 0.4 * noise(); pop *= 0.996; return env * ((0.5 + 3 * Math.abs(slow(noise()))) * b(noise()) * 0.5 + c(noise()) * (0.12 + pop * 2.2)); });
}
fire(0, 2.5, 0.34); fire(5.5, 9.5, 0.26);

// ---- till: the scanner, the bell, the weight on every cut
const beep = (t, f = 1870, gain = 0.1, len = 0.085) => { const s = low(5200); play(t, len + 0.02, gain, 0.1, 0.25, (x) => s(Math.sign(Math.sin(TAU * f * x)) * 0.7) * Math.min(ramp(x, 0, 0.002), 1 - ramp(x, len, len + 0.01))); };
beep(0.02); beep(3.02); beep(4.05); beep(5); beep(11.5, 1870, 0.05); beep(11.62, 2490, 0.05, 0.14);
const bell = (t, gain) => play(t, 1.8, gain, 0.15, 0.5, (x) => [[2093, 1, 3], [2093 * 1.504, 0.6, 4.2], [2093 * 2.02, 0.45, 6], [2093 * 2.76, 0.3, 9]].reduce((s, [f, a, k]) => s + a * Math.sin(TAU * f * x) * Math.exp(-k * x), 0) * ramp(x, 0, 0.001));
bell(9.82, 0.045); bell(10.2, 0.085);
const thump = (t, gain, f = 46) => { const click = low(1800); play(t, 0.5, gain, 0, 0.15, (x) => Math.sin(TAU * (f * x + (70 / 26) * (1 - Math.exp(-26 * x)))) * Math.exp(-7.5 * x) * ramp(x, 0, 0.002) + click(noise()) * 0.5 * Math.exp(-90 * x)); };
[[0, 0.5], [1.25, 0.42], [2, 0.3], [2.5, 0.5], [3.5, 0.42], [4.5, 0.42], [5.5, 0.6], [6.75, 0.5], [8.25, 0.5], [9.5, 0.5], [10.5, 0.75]].forEach(([t, g]) => thump(t, g));

// ---- the run: metres, as in demo.js
const RUNS = [[5.5, 6.75, -18, 14, 16], [6.75, 8.25, 6, 17, 18], [8.25, 9.5, 72, 13, 7], [9.5, 10.02, 92.2, 6.6, 6.1]];
RUNS.forEach(([a, b, s, v, w]) => { let last = Math.floor(s / 3.8); for (let t = a; t < b; t += 1 / 960) { const x = t - a, d = s + v * x + ((w - v) * x * x) / (2 * (b - a)), n = Math.floor(d / 3.8); if (n > last) { last = n; const m = low(420), c = band(3100, 1.4); play(t, 0.16, 0.5, n % 2 ? 0.25 : -0.25, 0.15, (y) => m(noise()) * 2.4 * Math.exp(-38 * y) + c(noise()) * 0.5 * Math.exp(-60 * y) * ramp(y, 0, 0.004)); } } });
// a low pulse under it, two to a beat, and the paper rushing by
for (let k = 0; k < 19; k++) { const t = 5.5 + k * 0.25, f = k < 11 ? 55 : k < 16 ? 49 : 41.2, s = low(k % 2 ? 260 : 420); play(t, 0.24, 0.34, 0, 0.05, (x) => s(((f * x) % 1) * 2 - 1) * Math.exp(-7 * x) * ramp(x, 0, 0.004) * (1 - ramp(x, 0.2, 0.24))); }
{ const w = band(700, 1.1); play(6.6, 1.75, 0.5, 0, 0.3, (x) => { const u = x / 1.75; return w(noise(), 380 + 2300 * Math.sin(Math.PI * u) ** 2) * Math.sin(Math.PI * u) ** 1.4; }); }
{ const w = band(2400, 0.9); play(5.5, 4, 0.1, 0, 0.1, (x) => w(noise()) * (0.6 + 0.4 * Math.sin(x * 23)) * (1 - ramp(x, 2.7, 4))); }

// ---- the tear: one burst per tooth, about three hundred a second, then the two halves slide and the copy settles
{ const a = band(2300, 0.9), b = band(5200, 1), c = band(620, 1.2); play(10.5, 0.42, 1.25, 0, 0.35, (x) => { const u = clamp(x / 0.15), tooth = (1400 * Math.pow(u, 1.25)) / 30, k = x < 0.15 ? Math.exp(-(tooth % 1) * 2.2) : Math.exp(-(x - 0.15) * 20) * 0.7, n = noise(); return (a(n * k) + 0.8 * b(n * k) + 0.8 * c(n * k)) * ramp(x, 0, 0.004); }); }
{ const w = band(900, 0.8); play(10.62, 0.75, 0.3, 0, 0.3, (x) => w(noise(), 1500 - 900 * x) * Math.exp(-5 * x) * ramp(x, 0, 0.04)); }
[[11.05, 0.2], [11.42, 0.12], [11.85, 0.06]].forEach(([t, g], i) => { const w = band(1700 - i * 300, 0.9); play(t - 0.08, 0.34, g, i % 2 ? -0.3 : 0.3, 0.4, (x) => w(noise()) * Math.sin(Math.PI * clamp(x / 0.34)) ** 2 * (0.6 + 0.4 * Math.sin(x * 150))); });
play(10.5, 2, 0.16, 0, 0.1, (x) => Math.sin(TAU * 41.2 * x) * Math.exp(-1.6 * x) * ramp(x, 0, 0.02));

// ---- a small hard room, then a soft ceiling
[[L, [1557, 1617, 1491, 1422]], [R, [1580, 1640, 1514, 1445]]].forEach(([out, sizes]) => {
  const combs = sizes.map((n) => ({ b: new Float32Array(n), i: 0, f: low(3800) })), ap = [225, 556].map((n) => ({ b: new Float32Array(n), i: 0 }));
  for (let n = 0; n < N; n++) { let y = 0; combs.forEach((c) => { const o = c.b[c.i]; c.b[c.i] = SEND[n] + c.f(o) * 0.74; c.i = (c.i + 1) % c.b.length; y += o; }); ap.forEach((c) => { const o = c.b[c.i], x = y * 0.5; c.b[c.i] = x + o * 0.5; c.i = (c.i + 1) % c.b.length; y = (o - x) * 1.2; }); out[n] += y * 0.22; }
});
let peak = 0; const shape = (x) => Math.tanh(x * 1.5) / 1.35, end = (n) => 1 - ramp(n / SR, SEC - 0.25, SEC - 0.01);
const pcm = Buffer.alloc(44 + N * 4); pcm.write("RIFF", 0); pcm.writeUInt32LE(36 + N * 4, 4); pcm.write("WAVEfmt ", 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22); pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 4, 28); pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34); pcm.write("data", 36); pcm.writeUInt32LE(N * 4, 40);
for (let n = 0; n < N; n++) [L, R].forEach((c, k) => { const y = shape(c[n]) * end(n); peak = Math.max(peak, Math.abs(y)); pcm.writeInt16LE(Math.round(clamp(y, -0.999, 0.999) * 32767), 44 + n * 4 + k * 2); });
writeFileSync(process.argv[2] || "final-receipt.wav", pcm); console.log("peak", peak.toFixed(2));
