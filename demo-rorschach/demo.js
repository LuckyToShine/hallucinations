// The Rorschach film: 120 beats per minute, so a beat is half a second. The sheet is shut on every cut.
(function () {
  const H = window.Hallucinations, DURATION = 10.5;
  const SHOTS = [
    { id: "ink", start: 0, open: 0, shut: 18, blank: "left", drop: { at: [0.45, 0.16], size: 0.1, frame: 11, run: 40 }, hinge: [1, 1, 1],
      cam: [[0, { look: [0.42, 0.16, 0.24], dist: 1.1, tilt: 66, az: 24, roll: -7, fov: 36 }], [12, { look: [0.45, 0.16, 0.06], dist: 0.98, tilt: 58, az: 20, roll: -5, fov: 36 }], [58, { look: [0, 0, 0], dist: 2.66, tilt: 10, az: 4, fov: 30 }], [90, { look: [0.34, 0, 0.1], dist: 2.5, tilt: 28, az: -10, roll: 2, fov: 30 }]],
      words: [{ text: "WHAT DO", at: [-0.86, 0.1], px: 0.13, in: 0.5, type: 30 }, { text: "YOU SEE?", at: [-0.86, -0.1], px: 0.13, in: 0.75, type: 30 }] },
    { id: "moth", start: 1.5, open: 32, shut: 14, hinge: [1, 0.5, 0.5], flaps: [[44, 40, 18], [66, 118, 32]],
      cam: [[0, { look: [0.34, 0, 0.1], dist: 2.5, tilt: 28, az: -10, roll: 2 }], [15, { look: [0.02, 0, 0.1], dist: 2.2, tilt: 30, az: -12, roll: 2 }], [44, { look: [0, 0.02, 0], dist: 2.42, tilt: 12, az: 3, roll: -2 }], [52, { look: [0, 0.02, 0], dist: 2.4, tilt: 13, az: 2, roll: -2 }], [86, { look: [0, 0.05, 0.2], dist: 2.5, tilt: 60, az: 6, roll: -4 }], [120, { look: [0, 0.02, 0.1], dist: 2.4, tilt: 32, az: -10, roll: 3 }]],
      words: [{ text: "A MOTH.", at: [0.5, -0.55], px: 0.06, in: 2.1, type: 24 }] },
    { id: "skull", start: 3.5, open: 32, shut: 14, hinge: [0.5, 0, 0], flaps: [[66, 26, 12]],
      cam: [[0, { look: [0, 0.02, 0.1], dist: 2.4, tilt: 32, az: -10, roll: 3 }], [16, { look: [0, 0, 0.1], dist: 2.1, tilt: 36, az: 8, roll: 0 }], [44, { look: [0, 0, 0], dist: 2.5, tilt: 5, az: 0 }], [92, { look: [0.05, 0, 0], dist: 2.34, tilt: 20, az: 9, roll: -4 }], [120, { look: [-0.34, 0.02, 0.1], dist: 2.5, tilt: 28, az: 10, roll: -2 }]],
      words: [{ text: "NOBODY.", at: [0.56, -0.4], px: 0.06, in: 4.25, type: 24 }] },
    { id: "dancers", start: 5.5, open: 32, shut: 0, hinge: [0, 0.5, 0.5], flaps: [[60, 52, 28], [96, 52, 28]], soak: [[125, 1], [186, 2.3]],
      eyes: { at: [0.4, -0.12], size: 0.2, slant: 12, open: [[140, 0], [162, 0.16], [176, 0.16], [188, 1], [224, 1], [227, 0], [229, 0], [234, 1.06], [300, 1.06]], look: [[188, -0.9, 0.05], [214, -0.9, 0.05], [218, 0, 0]], pupil: [[214, 0.13], [224, 0.13], [236, 0.2]] },
      cam: [[0, { look: [-0.34, 0.02, 0.1], dist: 2.5, tilt: 28, az: 10, roll: -2 }], [18, { look: [0, 0.02, 0.1], dist: 2.1, tilt: 34, az: -8, roll: 0 }], [46, { look: [0, 0, 0], dist: 2.5, tilt: 10, az: -6, roll: 0 }], [130, { look: [0, 0, 0], dist: 2.45, tilt: 14, az: 6 }], [300, { look: [0, -0.06, 0], dist: 1.72, tilt: 4, az: 0 }]],
      words: [{ text: "US, DANCING.", at: [0.36, -0.55], px: 0.06, in: 6.25, out: 7.5, type: 24 }, { text: "I SEE YOU", at: [-0.335, -0.49], px: 0.1, in: 9.5, ink: "stamp" }] },
  ];
  const TRACK = [[0, "stand", 0], [1.28, "moth", 0.2], [3.3, "skull", 0.2], [5.3, "dancers", 0.2], [6.25, "sway", 0.35], [6.85, "dancers", 0.35], [7.35, "sway", 0.35]];
  let renderAt = () => {};
  async function build() {
    const canvas = document.getElementById("stage"), ratio = window.devicePixelRatio || 1, width = Math.round(1920 * ratio), height = Math.round(1080 * ratio);
    canvas.width = width; canvas.height = height;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(1); renderer.setSize(width, height, false);
    const score = H.createScore({ duration: DURATION, bpm: 120, shots: SHOTS }), blot = H.createRorschach({ THREE, renderer, width, height, subject: H.createInkDancer({ track: TRACK }) });
    let drawn = -1;
    renderAt = (time) => { const ctx = score.at(time); if (ctx.f === drawn) return; drawn = ctx.f; blot.render(ctx); };
    renderAt(0);
  }
  const timeline = gsap.timeline({ paused: true }), clock = { at: 0, get t() { return this.at; }, set t(x) { this.at = x; renderAt(x); } };
  timeline.fromTo(clock, { t: 0 }, { t: DURATION, duration: DURATION, ease: "none" }, 0);
  window.addEventListener("hf-seek", (e) => renderAt(e.detail.time));
  window.__hf = window.__hf || {}; window.__hf.buildReady = window.__hf.buildReady || {};
  window.__hf.buildReady.rorschach = build().then(() => { window.__timelines = window.__timelines || {}; window.__timelines.main = timeline; });
})();
