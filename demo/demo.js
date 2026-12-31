// The demo film: every effect of the library in one score. 120 beats per minute, so a beat is half a second and every
// cut, pose and word sits on a quarter of a second. Nothing is animated by GSAP itself: its paused timeline only says
// what time it is, and renderAt() draws that moment from scratch.
(function () {
  const H = window.Hallucinations;
  const DURATION = 25.5;

  // ================================================================ the score
  // fx: which effect draws the shot. The other fields belong to that effect; see the comment on top of its file.
  const wall = (text, x0, x1, y0, y1) => ({ text, x0, x1, y0, y1 }); // a rectangle of the wall behind the subject, -1..1
  const SHOTS = [
    // Flat poster plates: SWISS. CUTOUT IN FOUR FLAT INKS. Then the paper tears.
    { id: "plot", start: 0, fx: "swiss", plate: "plot", hits: [0, 15, 30, 45], words: [{ text: "SWISS", look: "press", box: 0 }] },
    { id: "copies", start: 1, fx: "swiss", plate: "copies", hits: [0, 15], words: [{ text: "CUTOUT" }] },
    { id: "room", start: 1.5, fx: "swiss", plate: "room", hits: [0, 15], words: [{ text: "IN", fit: [600, 1030, 760, 1000] }] },
    { id: "disc", start: 2, fx: "swiss", plate: "disc", hits: [0, 15], words: [{ text: "FOUR" }] },
    { id: "burst", start: 2.5, fx: "swiss", plate: "burst", hits: [0, 15], words: [{ text: "FLAT", look: "press", fit: [240, 1040, 790, 1000] }] },
    { id: "tree", start: 3, fx: "swiss", plate: "tree", hits: [0, 15], cuts: [{ z: 1 }, { z: 1.14, x: 440, y: 470 }], words: [{ text: "INKS", fit: [40, 420, 700, 860] }] },
    { id: "tear", start: 3.5, fx: "swiss", plate: "tear", hits: [15, 30, 45], under: true, words: [{ text: "TEAR" }], move: { az: 20, h: 1.6, y: 1.1, fov: 34, shake: 0 } },

    // The machine looks at it.
    { id: "targets", start: 4.5, fx: "hud", hud: "targets", words: [{ text: "TARGET", look: "press", zone: [50, 1030, 780, 1000], yaw: 20, pitch: -3 }],
      targets: [{ anchor: "footL", label: "BOOT", sub: "PLATE / TREAD" }, { anchor: "handR", label: "HAND", sub: "JOINT / GRIP" }, { anchor: "crown", label: "VISOR", sub: "GLASS / BLANK" }] },
    { id: "sweep", start: 6, fx: "hud", hud: "sweep", sweep: [8, 40], letters: "GO", lettersAt: 60, words: [{ text: "SWEEP", out: 7, look: "hot", zone: [50, 1030, 780, 1000], yaw: -20, pitch: -3 }] },

    // Five covers, one per beat.
    { id: "sunburst", start: 7.5, fx: "cover", cover: "sunburst", track: { title: "Sunburst" }, words: [{ text: "COVER" }] },
    { id: "contour", start: 8, fx: "cover", cover: "contour", track: { title: "Contour" }, words: [{ text: "TRACK" }] },
    { id: "blocks", start: 8.5, fx: "cover", cover: "blocks", track: { title: "Blocks" }, view: { tall: 7.4, y: -0.2 }, words: [{ text: "SIDE", look: { gap: [0.2, 0.2, 0.24] } }] },
    { id: "moon", start: 9, fx: "cover", cover: "moon", track: { title: "Moon" }, words: [{ text: "NIGHT" }] },
    { id: "tunnel", start: 9.5, fx: "cover", cover: "tunnel", track: { title: "Tunnel" }, words: [{ text: "LOOP" }] },

    // Paper, cobalt, blueprint. The strike and the kick go left, like every cut of the film.
    { id: "echo", start: 10, fx: "stage", ground: "paper", snapAt: 10.75, flat: [37, 45], backdrop: "polyhedron", bridge: true, move: { az: [48, 60], h: 3.5, y: 2.8, x: 0.62, follow: 0.35 }, words: [{ text: "ECHO", fit: [40, 420, 60, 300] }] },
    { id: "vitruvian", start: 11.25, fx: "stage", ground: "cobalt", snapAt: 11.75, backdrop: "vitruvian", fan: { from: 11.25, to: 12 }, bridge: true, move: { az: 0, h: [4.1, 4], y: 3.2 }, words: [{ text: "BLUE", fit: [40, 1040, 36, 206] }] },
    { id: "ledges", start: 12.25, fx: "stage", ground: "paper", snapAt: 12.5, backdrop: "ledges", rings: { at: 12.5, upright: true }, bridge: true, move: { az: [60, 50], h: 3.4, y: 2.8, x: 0.3 }, words: [{ text: "PRINT", fit: [40, 520, 60, 260] }] },
    { id: "hands", start: 13, fx: "stage", ground: "blueprint", backdrop: "hands", sparkAt: 13.25, move: { az: [30, 24], h: 3.4, y: 3, x: 0.52 }, words: [{ text: "SPARK", fit: [40, 600, 800, 1000] }] },

    // The spark hits: falling through a crash, out of the first outfit and into the second. Every word here is part of its scene.
    { id: "corridor", start: 13.75, fx: "nova", nova: "corridor", words: [{ text: "DO NOT LOOK|AT THE LIGHT" }] },
    { id: "fault", start: 14.75, fx: "nova", nova: "fault", words: [{ text: "FAULT" }] },
    { id: "limbs", start: 15.25, fx: "nova", nova: "limbs", targets: [{ anchor: "footL", note: "COUNT|THE|SPARKS" }, { anchor: "handL", label: "SPARK", sub: "CHARGED" }], words: [{ text: "holdstill", in: 16.25 }] },
    { id: "breach", start: 17.25, fx: "nova", nova: "breach", words: [{ text: "AGAIN...?", in: 18, out: 18.125 }] },

    // The words become the light, then the light goes out: half a second without a word before the giant ones land.
    { id: "noir", start: 19.25, fx: "rays", rays: "noir", cut: "flash", move: { az: [16, 6], h: 3.2, y: 2.9 }, words: [{ text: "RAYS", rows: [wall("RA", -0.97, -0.3, -0.1, 0.95), wall("YS", 0.3, 0.97, -0.1, 0.95)] }] },
    { id: "white", start: 20, fx: "rays", rays: "white", move: { az: [-6, -16], h: 3.5, y: 4.1 }, words: [{ text: "LIGHT", rows: [wall("LIGHT", -0.86, 0.86, 0.46, 0.95)] }] },
    { id: "chalk", start: 20.5, fx: "rays", look: "chalk", shatterAt: 21, chalk: { distance: 2.5, radius: 430, depth: 0.5 }, words: [{ text: "CHALK" }] },
    { id: "climax", start: 21.5, fx: "rays", rays: "climax", flareAt: [21.5, 22.5], move: { az: [10, 0], h: [3.9, 3.5], y: [3, 3.5] },
      words: [
        { text: "RISE", out: 22, rows: [wall("RISE", -0.95, 0.95, -0.1, 0.95)] },
        { text: "HALFTONE", in: 22.5, look: "topline", fit: [48, 1032, 56, 220] },
        { text: "IN", in: 22.75, out: 23.5, giant: [48, 1032, 256, 600] }, { text: "VERT", in: 23, out: 23.5, giant: [48, 1032, 624, 976] },
        { text: "BURN", in: 23.5, giant: [48, 1032, 256, 976] },
      ],
      burn: { from: 138, frames: 27, word: "BURN", rect: [48, 1032, 256, 976] } },
    { id: "end", start: 24.25, fx: "card", words: [{ text: "HALLUCINATIONS", look: "card", optical: 1, size: 6, tall: 1.5, fit: [0, 1080, 0, 1080], in: 24.5, out: 25.4, box: 2, rundown: 9 }] },
  ];
  const LIGHT = { key: [0.8, 6.5, 0.7], fill: 0.2, rim: 0.7 }; // the shell of the mannequin is nearly white

  // [seconds, pose, seconds the move takes]
  const TRACK = [
    [0, "proud", 0], [1, "stand", 0], [1.5, "proud", 0.25], [2, "raise", 0.25], [2.5, "command", 0.2], [3, "proud", 0.2], [3.5, "stand", 0],
    [4.5, "proud", 0], [6, "command", 0.3], [7, "wide", 0.2],
    [7.5, "raise", 0], [8, "bow", 0], [8.5, "command", 0], [9, "arch", 0], [9.5, "strike", 0],
    [10, "windup", 0], [10.5, "strike", 0.25], [11.25, "stand", 0], [11.35, "wide", 0.6], [12.25, "windup", 0], [12.4, "kick", 0.12], [13, "proud", 0], [13.15, "raise", 0.25],
    [13.75, "arch", 0], [15.25, "proud", 0], [16.25, "wide", 0], [17.25, "raise", 0], [18.25, "proud", 0.4],
    [19.25, "proud", 0], [20, "wide", 0], [20.5, "stomp", 0], [20.51, "lift", 0.3], [20.88, "stomp", 0.12], [21.5, "arch", 0], [21.9, "wide", 0.7], [23.5, "bow", 0.7],
  ];

  // ================================================================ the picture
  let renderAt = () => {};

  async function build() {
    // The canvas has as many pixels as the screen it is drawn for: 540 in a draft, 1080 with --resolution square.
    const canvas = document.getElementById("stage"), size = Math.round(540 * (window.devicePixelRatio || 1));
    canvas.width = canvas.height = size;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(1); renderer.setSize(size, size, false);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    const score = H.createScore({ duration: DURATION, bpm: 120, shots: SHOTS }), flashes = H.planFlashes(score);
    const subject = H.createMannequin({ THREE, track: TRACK });
    scene.add(subject.object);

    const passes = H.createPasses({ THREE, renderer, size }), post = H.createPost({ THREE, renderer, size, passes });
    const rig = H.createCameraRig({ THREE }), lights = H.createLightRig({ THREE, scene });
    const type = H.createHalftoneType({ THREE, renderer, size, passes });
    const lines = H.createLineArt({ THREE, renderer, scene, size, passes }); // one line map for the blueprints, the rays and the inverted words
    const shared = { THREE, renderer, scene, size, passes, subject, type, score };
    const make = (name, more) => H[name]({ ...shared, ...more });
    const FX = {
      swiss: make("createSwissVector"),
      hud: make("createHudCutin"),
      cover: make("createCoverStage", { track: { artist: "Drawn by code" } }),
      stage: make("createBlueprintStage", { lines }),
      nova: make("createNovaPanic"),
      rays: make("createSilhouetteRays", { lines, shots: ["noir", "white", "climax"] }),
      card: { render(ctx, state, cam, target) { passes.copy(black, target); type.draw(ctx, target); } },
    };
    const black = passes.canvas(1, 1, () => {});
    const giant = H.createInvertedWords({ THREE, renderer, size, passes }), mark = H.createWatermark({ THREE, renderer, size, passes, text: "hallucinations" });
    const stretch = make("createPixelStretch"), fire = make("createFlameDissolve");
    await Promise.all([FX.cover.ready, FX.nova.ready]); // their fonts

    let drawn = -1;
    renderAt = (time) => {
      const ctx = score.at(time), { shot } = ctx, fx = FX[shot.fx], target = post.main;
      if (ctx.f === drawn) return;
      drawn = ctx.f;
      const state = subject.pose(ctx.t);
      rig.apply(ctx, camera, state, shot.move);
      if (fx.applyCamera) fx.applyCamera(ctx, state, camera);
      lights.update(camera, state, fx.look ? fx.look(ctx) : LIGHT);
      fx.render(shot.fx === "rays" ? { ...ctx, words: ctx.words.filter((w) => !w.look) } : ctx, state, camera, target); // the top line is type, not wall
      if (shot.fx === "rays") {
        giant.draw(ctx, target, { lines, heart: fx.heartAt(ctx, state, camera) });
        type.draw(ctx, target, { only: (w) => w.look });
      }
      stretch.bridge(ctx, target, { state, camera });
      fire.render(ctx, target);
      if (shot.fx !== "card" && shot.fx !== "cover") mark.draw(target); // the player has its buttons there
      post.finish({ f: ctx.f, crisp: shot.fx === "card", flash: flashes[ctx.f] || 0 });
    };
    renderAt(0);
  }

  const timeline = gsap.timeline({ paused: true }), clock = { at: 0, get t() { return this.at; }, set t(x) { this.at = x; renderAt(x); } };
  timeline.fromTo(clock, { t: 0 }, { t: DURATION, duration: DURATION, ease: "none" }, 0);
  window.addEventListener("hf-seek", (e) => renderAt(e.detail.time));

  // HyperFrames waits for this promise before it takes the first frame.
  window.__hf = window.__hf || {};
  window.__hf.buildReady = window.__hf.buildReady || {};
  window.__hf.buildReady.demo = build().then(() => { window.__timelines = window.__timelines || {}; window.__timelines.main = timeline; });
})();
