// Shadow First: eleven seconds at 120 beats per minute. The floor is a sundial and the figure is its pointer, but the shadow is
// early. On every beat it answers a question the body has not been asked yet. Half a second early at first, then, after a whole
// day has gone round in a second, a full second. So when the body jumps, its shadow has long landed and gets up.
// Nothing is animated by GSAP: its paused timeline only says what time it is, and renderAt() draws that moment from scratch.
(function () {
  const H = window.Hallucinations;
  const DURATION = 11;

  // ================================================================ the score
  const SHOTS = [
    // A playing card: the body above, the shadow below, joined at the feet. At noon both are equally tall.
    { id: "card", start: 0, lead: 0.5, sun: [11.78, 12.03], kicks: [0.08, 0.58, 1.08, 1.58],
      view: { at: [0, 0.35, 0.25], az: [6, -3], el: [45, 43], roll: [-8, -1], h: [5.9, 5.3], fov: 26, run: 0.5 }, clock: { on: [0, 0.2, 19.5, 7.4], gap: 0.08 } },
    // The boot is still down when its shadow has left it.
    { id: "boot", start: 2, lead: 0.5, sun: [12.5, 12.8], kicks: [2.36, 2.86], marks: [{ at: 2.36, on: [-0.95, 0.15], r: 2.4 }, { at: 2.86, on: [-0.95, 0.15], r: 3 }],
      view: { at: [[-0.55, 0.3, 0.95], [-0.5, 0.45, 0.8]], az: [14, 2], el: [40, 30], roll: [-8, -2], h: [2, 1.75], fov: 44, run: 0.6 } },
    { id: "lunge", start: 3, lead: 0.5, sun: [15, 15.11], kicks: [3.06, 3.56],
      view: { at: [[-1.5, 1.5, 1.9], [-1.3, 1.6, 1.8]], az: [-22, -13], el: [35, 32], roll: [-6, -2], h: [4.7, 4.3], fov: 40, run: 0.6 }, clock: { on: [1.1, -3.6, 21, 6], turn: -14, gap: 0.08 } },
    // From three in the afternoon, past midnight, to six in the morning after next: more than a day in a second and a half.
    { id: "day", start: 4, lead: [0.5, 1], sun: [15.12, 54], sunEase: "swing", kicks: [4.02],
      view: { at: [[0, 1, 0], [0, 1.4, 0]], az: [-8, 30], el: [60, 44], roll: [0, -7], h: [8.2, 7.2], fov: 46, run: 0.8 }, clock: { on: [0, 0, 27, 9], gap: 0.08 } },
    // The shadow leaves without the body.
    { id: "leap", start: 5.5, lead: 1, sun: [54, 54.25], kicks: [6.46], marks: [{ at: 6.46, on: [0.6, 0], r: 4 }],
      view: { at: [[4.1, 1.7, 0], [4, 2.1, 0]], az: [54, 38], el: [36, 22], roll: [-7, 4], h: [5.9, 5.5], fov: 38, run: 0.6 } },
    // The body comes down, its shadow gets up.
    { id: "trade", start: 7, lead: 1, sun: [54.25, 54.45], part: "peel", peel: { from: 2, frames: 82 }, flip: 42, kicks: [7, 7.46, 8.3],
      view: { at: [[3.2, 2.9, 0], [1.9, 2.5, 0]], az: [14, 66], el: [10, 14], roll: [6, 0], h: [4.8, 4.1], fov: 44, run: 0.6 } },
    { id: "after", start: 8.5, lead: 1, sun: [54.45, 54.6], part: "after", dial: "marks", disc: 21, kicks: [8.75, 9.75],
      view: { at: [0, 1.75, 0], az: [82, 90], el: [9, 7.5], h: [8.7, 7.3], fov: 54, run: 0.3 },
      words: [{ text: "AFTER", in: 8.75, on: [4.1, 5.5, 4.9, 5], turn: 90 }, { text: "YOU", in: 9.75, on: [4.1, -5.3, 4.9, 5], turn: 90 }] },
  ];

  // ================================================================ the moves, in seconds of the body. The shadow makes them `lead` earlier.
  const POSES = {
    wait: { spine: [-3, 0, 0], head: [2, 0, 0], armL: [3, 11, 10], armR: [3, 11, 10], legL: [0, 5, 0], legR: [0, 5, 0] },
    star: { spine: [-8, 0, 0], head: [-10, 0, 0], armL: [4, 128, 4], armR: [4, 128, 4], legL: [0, 27, 0], legR: [0, 27, 0] },
    kick: { spine: [-4, 0, -24], head: [0, 0, 14], armL: [6, 66, 6], armR: [4, 62, 12], legL: [4, 96, 4], legR: [0, -2, 0] },
    step: { spine: [-4, 0, 9], head: [6, 0, -6], armL: [10, 30, 24], armR: [-10, 44, 24], legL: [0, 2, 0], legR: [26, 50, 66] },
    stamp: { spine: [6, 0, -4], head: [8, 0, 0], armL: [-16, 46, 20], armR: [-16, 46, 20], legL: [0, 7, 0], legR: [0, 24, 0] },
    coil: { spine: [16, -40, 0], head: [-6, 34, 0], armL: [64, 10, 60], armR: [-58, 26, 110], legL: [34, 6, 52], legR: [-16, 8, 30], turn: 45 },
    lunge: { spine: [20, 26, 0], head: [-14, -24, 0], armL: [-60, 18, 6], armR: [94, 2, 0], legL: [74, 2, 78], legR: [-46, 6, 4], turn: 45 },
    needle: { spine: [-4, 0, 0], head: [-10, 0, 0], armL: [0, 171, 6], armR: [0, 171, 6], legL: [0, 2, 0], legR: [0, 2, 0], turn: 90 },
    ready: { spine: [-2, 0, 0], head: [6, 0, 0], armL: [4, 12, 12], armR: [4, 12, 12], legL: [0, 6, 0], legR: [0, 6, 0], turn: 90 },
    crouch: { spine: [38, 0, 0], head: [-16, 0, 0], armL: [-46, 20, 8], armR: [-46, 20, 8], legL: [66, 12, 104], legR: [66, 12, 104], turn: 90 },
    fly: { spine: [-16, 0, 0], head: [-10, 0, 0], armL: [6, 138, 8], armR: [6, 138, 8], legL: [18, 38, 40], legR: [-8, 42, 62], turn: 90, move: [0, 1.9, 0] },
    land: { spine: [34, 0, 0], head: [-6, 0, 0], armL: [-20, 62, 14], armR: [-20, 62, 14], legL: [62, 22, 100], legR: [62, 22, 100], turn: 90 },
    rise: { spine: [-8, 0, 0], head: [-6, 0, 0], armL: [-8, 30, 16], armR: [-8, 30, 16], legL: [0, 12, 0], legR: [0, 12, 0], turn: 90 },
    sweep: { spine: [-10, 0, 0], head: [-8, 0, 6], armL: [10, 30, 20], armR: [30, 120, 60], legL: [0, 12, 0], legR: [0, 10, 0], turn: 90, hat: 0.35 },
    bow: { spine: [50, 6, -14], head: [22, 0, -8], armL: [-34, 112, 4], armR: [6, 84, 8], legL: [0, 14, 0], legR: [-14, -12, 16], turn: 90, hat: 1 },
  };
  const TRACK = [
    [0, "wait", 0], [0.58, "star", 0.2], [1.36, "wait", 0.16, "smooth"], [1.58, "kick", 0.16],
    [1.9, "wait", 0.14, "smooth"], [2.5, "step", 0.2], [2.86, "stamp", 0.1, "in"],
    [3.2, "coil", 0.24, "smooth"], [3.56, "lunge", 0.16],
    [4.5, "needle", 0.26],
    [6.5, "crouch", 0.24, "smooth"], [6.78, "fly", 0.3, "out"], [7.16, "land", 0.3, "in"],
    [8.3, "rise", 0.42], [9.53, "sweep", 0.22, "smooth"], [9.75, "bow", 0.34],
  ];

  // ================================================================ the picture
  let renderAt = () => {};

  function build() {
    const canvas = document.getElementById("stage"), ratio = window.devicePixelRatio || 1, width = Math.round(1280 * ratio), height = Math.round(720 * ratio);
    canvas.width = width; canvas.height = height;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(1); renderer.setSize(width, height, false);

    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 300);
    const score = H.createScore({ duration: DURATION, bpm: 120, shots: SHOTS }), subject = H.createGnomon({ THREE, poses: POSES, track: TRACK });
    scene.add(subject.object);
    const dial = H.createShadowFirst({ THREE, renderer, scene, width, height, subject, ss: window.SHADOW_SS || 2 });

    let drawn = -1;
    renderAt = (time) => {
      const ctx = score.at(time); if (ctx.f === drawn) return;
      drawn = ctx.f; dial.applyCamera(ctx, camera); dial.render(ctx, camera);
    };
    renderAt(0);
  }

  const timeline = gsap.timeline({ paused: true }), clock = { at: 0, get t() { return this.at; }, set t(x) { this.at = x; renderAt(x); } };
  timeline.fromTo(clock, { t: 0 }, { t: DURATION, duration: DURATION, ease: "none" }, 0);
  window.addEventListener("hf-seek", (e) => renderAt(e.detail.time));
  build();
  window.__timelines = window.__timelines || {};
  window.__timelines.main = timeline;
})();
