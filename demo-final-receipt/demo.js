// The Final Receipt film: 12.5 seconds at 120 beats per minute, every cut on a beat. GSAP only says what time it is,
// renderAt() draws that moment from scratch.
(function () {
  const H = window.Hallucinations, DURATION = 12.5;

  const SHOTS = [
    // A hot line comes down through a figure with wings and leaves its receipt.
    { id: "burn", start: 0, receipt: "burn", view: { az: [-15, 4], el: [-5, 1], h: [4.35, 3.7], y: [7.7, 6.5], roll: [-4, 0], fov: 40 } },
    { id: "chest", start: 1.25, receipt: "burn", view: { on: "line", az: [44, 34], el: [14, 8], h: [1.9, 1.6], y: 0.1, x: 0.2, fov: 34, roll: [5, 2] } },
    { id: "feet", start: 2, receipt: "burn", view: { az: [-20, -12], el: [-16, -10], h: [4.5, 4.9], y: [3.6, 4], x: 0.3, fov: 50, roll: 3 } },
    // It itemizes the scene.
    { id: "one", start: 2.5, receipt: "items", kicks: [0], view: { on: "line", az: [-40, -20], el: [15, 8], h: [2.05, 1.95], y: 0.8, x: [-0.7, -0.4], fov: 36, roll: [-9, -4], even: 0.25 } },
    { id: "two", start: 3.5, receipt: "items", kicks: [0], view: { on: "line", az: [34, 12], el: [3, 8], h: [1.75, 1.95], y: [0.7, 0.9], x: [0.5, 0.25], fov: 36, roll: [8, 2], even: 0.25 } },
    { id: "three", start: 4.5, receipt: "items", kicks: [0], view: { on: "line", az: [-16, 5], el: [-30, -20], h: [2, 2.7], y: [0.95, 1.5], x: 0, fov: 62, roll: [-5, 1], even: 0.25 } },
    // The paper loops into the road it runs on.
    { id: "road", start: 5.5, receipt: "road", run: [-18, 14, 16], burn: [4.4, 7], view: { az: [62, 40], el: [13, 9], h: [4.6, 3.9], y: 3, z: [1.4, 0.4], fov: 42, roll: [-3, 1] } },
    { id: "loop", start: 6.75, receipt: "loop", run: [6, 17, 18], burn: [9, 8], view: { x: [11.5, 7.5], z: [3, -1], rise: [-3, 0], y: 2.6, fov: 52, even: 1 } },
    { id: "front", start: 8.25, receipt: "road", run: [72, 13, 7], burn: [6.5, 3.4], view: { az: [-34, -14], el: [9, 13], h: [3.7, 3.4], y: [2.7, 2.6], z: 1, x: 0.4, fov: 50, roll: [3, -2] } },
    { id: "total", start: 9.5, receipt: "total", run: [92.2, 6.6, 5.6], print: [[0, 97.4], [0.06, 97.4], [0.3, 100.9], [0.42, 100.9], [0.7, 105.4]], kicks: [4, 25], view: { az: [26, -6], el: [17, 24], h: [3.9, 4.95], y: [2, 2.05], z: [2.6, 2.5], fov: 64, roll: [-7, 3] } },
    // The total tears the shot in half.
    { id: "stub", start: 10.5, receipt: "stub", tear: 9, view: { az: 0, el: 0, h: [5.5, 4.95], y: [-5, -4.85], fov: 30 } },
  ];
  // [seconds, line of the bill]: the head prints in bursts and rests on the beat.
  const FEED = [[0, "figure", 26], [1.25, "figure", 322], [2, "figure", 470], [2.48, "feet"], [2.5, "feet", 8], [3.02, "one"], [3.5, "one", 6], [4.05, "two"], [4.5, "two", 6], [5.0, "three"], [5.14, "three", 4], [5.5, "three", 130]];

  let renderAt = () => {};
  async function build() {
    const canvas = document.getElementById("stage"), ratio = window.devicePixelRatio || 1, width = Math.round(1920 * ratio), height = Math.round(1080 * ratio);
    canvas.width = width; canvas.height = height;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(1); renderer.setSize(width, height, false); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), score = H.createScore({ duration: DURATION, bpm: 120, shots: SHOTS });
    const subject = H.createReceiptHero({ THREE, distance: (t) => H.receiptDistance(score.at(t)), glance: [8.5, 9.1], leap: [9.98, 10.98, 0.9] });
    const passes = H.createPasses({ THREE, renderer, size: height }), receipt = H.createFinalReceipt({ THREE, renderer, scene, width, height, passes, subject, score, feed: FEED });
    await receipt.ready;

    let drawn = -1;
    renderAt = (time) => {
      const ctx = score.at(time); if (ctx.f === drawn) return; drawn = ctx.f;
      const state = subject.pose(ctx.t);
      receipt.applyCamera(ctx, state, camera); receipt.render(ctx, state, camera, null);
    };
    renderAt(0);
  }

  const timeline = gsap.timeline({ paused: true }), clock = { at: 0, get t() { return this.at; }, set t(x) { this.at = x; renderAt(x); } };
  timeline.fromTo(clock, { t: 0 }, { t: DURATION, duration: DURATION, ease: "none" }, 0);
  window.addEventListener("hf-seek", (e) => renderAt(e.detail.time));
  window.__hf = window.__hf || {}; window.__hf.buildReady = window.__hf.buildReady || {};
  window.__hf.buildReady.receipt = build().then(() => { window.__timelines = window.__timelines || {}; window.__timelines.main = timeline; });
})();
