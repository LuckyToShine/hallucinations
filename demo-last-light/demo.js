// Last Light, 15 seconds, 120 beats per minute: a beat is half a second and every cut and pose sits on one.
// The dance is in dance.js, the dancer in dancer.js, the picture in src/effects/last-light.js. This file is the camera and the clock.
(function () {
  const H = window.Hallucinations, { lerp, ramp, smooth } = H.math;
  const DURATION = H.LAST_LIGHT_DURATION;

  // Words lie on the floor, one half on each side of the light. turn 180: readable from behind the statue and from above.
  const beside = (y, x, size) => ({ at: [[x, y], [-x, y]], size, turn: 180 });
  const SHOTS = [
    { id: "ignite", start: 0, lit: [-19, 42], litFrom: [0.5, 5.25, 0.2], sun: 0.6, haze: 0.5, cam: { from: [1.5, 5.0, 2.6], to: [0.72, 5.2, 2.1], at: [0.22, 5.2, 0], atTo: [0.26, 5.3, 0], fov: [36, 33], roll: [-10, -4] } },
    { id: "pour", start: 1, cam: { from: [2.4, 1.6, 12.2], to: [1.6, 2.4, 13.2], at: [0.35, 2.75, 0], atTo: [0.45, 2.3, 1.6], fov: 33, roll: [3, 0] } },
    { id: "pair", start: 2, sun: 0, cam: { from: [-7.2, 8.6, 14.6], to: [-5.4, 9.6, 14.4], at: [0.4, 2.0, 2.7], atTo: [0.45, 1.7, 3.1], fov: 35, ease: "both" } },
    { id: "over", start: 3, words: [{ text: "HOLD STILL", in: 3, at: [[1.5, 9.5]], size: 1.8, turn: 140 }], cam: { from: [-6.6, 7.0, -4.8], to: [-6.9, 7.7, -5.0], at: [0.9, 1.5, 2.6], atTo: [0.9, 1.3, 2.8], fov: 42, ease: "both" } },
    { id: "above", start: 4, cam: { up: "floor", from: [1.8, 12.4, 3.7], to: [1.0, 11.6, 3.9], at: [1.8, 0, 3.9], atTo: [1.0, 0, 4.0], fov: 38, roll: [-7, 1], ease: "even" } },
    { id: "spin", start: 5, cam: { up: "floor", from: [0.9, 10.2, 4.4], to: [0.7, 11.2, 4.6], at: [0.9, 0, 4.7], atTo: [0.7, 0, 4.8], fov: 38, roll: [15, 5], ease: "even" } },
    { id: "toe", start: 6, sun: 0.4, cam: { from: [1.5, 1.25, 2.9], to: [1.1, 1.5, 2.6], at: [0.15, 0.5, 0.5], atTo: [0.2, 1.05, 0.3], fov: 36, roll: [7, 2], ease: "in" } },
    { id: "face", start: 6.5, sun: 0.4, cam: { from: [0.9, 4.9, 2.5], to: [0.55, 5.24, 1.5], at: [0.3, 4.95, 0], atTo: [0.28, 5.24, 0], fov: 36, roll: [-7, -2], ease: "in", shake: 2 } },
    { id: "break", start: 7, sun: 0.1, cam: { from: [-2.6, 2.8, 10.6], to: [-2.2, 5.6, 14.6], at: [0.3, 2.7, 0.8], atTo: [0.3, 2.15, 1.9], fov: [42, 40], roll: [4, 0] } },
    { id: "free", start: 8, thin: 0.85, words: [{ text: "LET|GO", in: 8.5, out: 9.95, ...beside(4.4, 3.8, 2.3) }], cam: { up: "floor", from: [0, 13.6, 3.3], to: [0, 11.8, 3.8], at: [0, 0, 3.6], atTo: [0, 0, 4.0], fov: 38, roll: [8, -5], ease: "even" } },
    { id: "rise", start: 10, sun: 0.2, cam: { from: [6.0, 10.4, -3.5], via: [11, 7.5, 6.0], to: [2.4, 2.4, 10.8], at: [0, 1.0, 2.9], atVia: [0, 3.9, 2.3], atTo: [-0.1, 2.97, 0], fov: [38, 37], ease: "both" } },
    { id: "real", start: 12, sun: 0.3, haze: 0, cam: { from: [0.8, 4.3, 4.6], to: [0.35, 4.7, 3.9], at: [-0.05, 4.45, 0], atTo: [-0.2, 4.68, 0], fov: 32 } },
    { id: "last", start: 13, sun: 0.5, haze: 0.5, words: [{ text: "LAST|LIGHT", in: 13, out: 15.5, at: [[-3.25, 4.2], [3.45, 4.2]], size: 1.55, turn: 0 }], cam: { from: [0.1, 5.7, 15.8], to: [0.1, 6.1, 17.0], at: [0.1, 2.3, 1.7], atTo: [0.1, 2.3, 1.8], fov: 33 } },
  ];

  // The lamp sinks at the start, so the colours run out over the floor towards the lens. Azimuth, elevation in degrees.
  const lamp = (t) => [lerp(-9, -5, smooth(ramp(t, 0, 2))), t < 1 ? 30 : lerp(74, 38, 1 - Math.pow(1 - ramp(t, 1, 2), 2.2))];

  let renderAt = () => {};
  async function build() {
    const canvas = document.getElementById("stage"), ratio = window.devicePixelRatio || 1, width = Math.round(1920 * ratio), height = Math.round(1080 * ratio);
    canvas.width = width; canvas.height = height;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(1); renderer.setSize(width, height, false);
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.05, 200), score = H.createScore({ duration: DURATION, bpm: 120, shots: SHOTS });
    const subject = H.createDancer({ keys: H.LAST_LIGHT_KEYS, duration: DURATION });
    const light = H.createLastLight({ THREE, renderer, width, height, subject, score, lamp, freeze: H.LAST_LIGHT_FREEZE, breakAt: 7, toward: [-2.1, 4.2, 11.4], crackFrom: 5.9, riseAt: [10.25, 11.8], realAt: 12 });
    let drawn = -1;
    renderAt = (time) => { const ctx = score.at(time); if (ctx.f === drawn) return; drawn = ctx.f; light.applyCamera(ctx, camera); light.render(ctx, camera); };
    renderAt(0);
  }

  const timeline = gsap.timeline({ paused: true }), clock = { at: 0, get t() { return this.at; }, set t(x) { this.at = x; renderAt(x); } };
  timeline.fromTo(clock, { t: 0 }, { t: DURATION, duration: DURATION, ease: "none" }, 0);
  window.addEventListener("hf-seek", (e) => renderAt(e.detail.time));

  window.__hf = window.__hf || {};
  window.__hf.buildReady = window.__hf.buildReady || {};
  window.__hf.buildReady.lastLight = build().then(() => { window.__timelines = window.__timelines || {}; window.__timelines.main = timeline; });
})();
