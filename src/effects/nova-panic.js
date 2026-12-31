// Hallucinations: nova-panic.
// A transformation told as a system crash, in signal red, star blue and white. Four scenes that follow each other well:
//   corridor  two walls of giant words rush away behind the darkened subject. Then the lights go out, the figure burns red,
//             goes nova in cyan under fat white flares, and the last frame is black
//   fault     the subject is a hole full of stars. A needle cross swings upright while one word tiles the inside of a drum
//   limbs     cut-ins on parts of the body. A starry limb slides in as torn strips with rings of text turning round it; the
//             print breaks into pixels, one white frame grows spikes, and the limb is back in its second outfit, shedding
//             sparks under a timecode, a hopping grid, a loading bar and a tight title that drags a pile of outlines
//   breach    a dark figure in front of a boot log that types itself. Hollow squares pour out of a hand, hexagons close in
//             from one side, and the shell of the figure cracks open in blue. A word in this scene takes over the picture
//             while it lasts: rows of it, cut off at the top, behind the starry figure
//
//   const nova = H.createNovaPanic({ THREE, renderer, scene, size, passes, subject });
//   await nova.ready;                                                        // the font of the big type
//   const score = H.createScore({ duration: 6, shots: [
//     { id: "a", start: 0, nova: "corridor", words: [{ text: "DO NOT LOOK|AT THE LIGHT" }] },
//     { id: "b", start: 1, nova: "fault", words: [{ text: "FAULT" }] },
//     { id: "c", start: 1.5, nova: "limbs", targets: [{ anchor: "footL" }, { anchor: "handL", label: "SPARK", sub: "CHARGED" }], words: [{ text: "holdstill", in: 2.4 }] },
//     { id: "d", start: 3.5, nova: "breach", words: [{ text: "AGAIN...?", in: 4.2, out: 4.33 }] },
//   ] });
//   const ctx = score.at(t), state = subject.pose(ctx.t);
//   nova.applyCamera(ctx, state, camera); lights.update(camera, state, nova.look(ctx));
//   nova.render(ctx, state, camera, post.main);
//
// Options
//   colors   { field "#fb0020" ground, ink "#ffffff", dark "#140003" what is left when the lights go out, deep "#0050ff" and
//              light "#0aa0ff" the stars and the cracks, glow "#2610ff" the halo of the nova }, any subset
//   copy     { badge ["CORE", "UNSTABLE"] the print of a hexagon, rings [lines of text that turn round a limb] }
//   log      lines of the boot log
//   font     "Inter, system-ui, sans-serif", any CSS family with weights 700 and 900
// ctx.shot
//   nova     "corridor", "fault", "limbs" (default) or "breach"
//   words    belong to the scene here and need no `type`: "LEFT|RIGHT" are the walls of the corridor, the tile of the fault,
//            the title of the limbs, the rows of the breach
//   view     { az, el, roll (degrees), h (half the height of the frame in metres), x, y (where the anchor lands, -1..1) }
//   variant  "base" or "alt": the outfit in "corridor" and "fault" ("base") and in "breach" ("alt")
//   ignite   corridor: frame the lights go out, by default 15 before the cut
//   targets  limbs: [{ anchor, at, change, label, sub, note, rings, view }]. at: frame it cuts in, by default every target gets
//            an even share. change: frames until the white one. label, sub: what the loading bar says when it is full.
//            note: "THREE|SHORT|LINES" beside the limb. rings: [[share of the way from joint to anchor, radius, height]] in
//            metres. view also takes lean, the angle of the limb on the screen: the lens rolls until it lies there, in any pose
//   melt     limbs, breach: false leaves out the pixels that grow at the end of one and shrink at the start of the other
//   from     breach: anchor the squares pour out of, "handL"
//   turn     breach: frame the hexagons and the cracks start, by default the end of the word, or 0.35 of the shot
// The optional anchors kneeL, kneeR, elbowL and elbowR make the rings and the roll exact. Without them the direction of a limb
// is taken from wrist to hand and from heart to foot.
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, ramp, smooth, hash, DEG } = H.math, { LIB } = H.GLSL;

  // The drawing moves 24 times a second on the 60 fps grid, like the animation it borrows from. The lens moves on every frame.
  const step = (frames) => Math.floor(frames * 0.4 + 1e-6);

  const LOG = [
    "nova: waking up on 15 joints", "nova: clock 24 Hz, picture 60 Hz", "mem: 9216 triangles mapped at 0x0040", "mem: 512 stars reserved, 0 returned", "bus: left wall ..... ok", "bus: right wall .... ok",
    "light0: level 0.35", "light0: level 0.07", "light0: link lost, retry 1", "light0: link lost, retry 2", "shell: outfit base mounted read-only", "shell: outfit alt found, not trusted", "ring0: turning", "ring1: turning, other way",
    "hand0: 300 squares pending", "hand0: buffer is warm", "WARN: pose held for 24 steps", "WARN: figure is brighter than its outline", "hex: 61 cells, 0 closed", "hex: closing from the right", "hex: do not stand near the edge",
    "shell: hairline at 0.02 m", "shell: hairline at 0.11 m", "shell: there is something blue in here", "ERR: cannot unmount shell, device is busy", "ERR: star outside of its silhouette", "trace: heart, neck, head, crown", "trace: crown, crown, crown", "panic: not syncing, too bright", "---[ end of figure ]---",
  ];
  const RINGS = [
    "hold still while the light moves in, every joint is counted twice,", "nothing in this picture is standing still but the camera,", "breathe out and keep the pose until the bar is full,", "the outline goes first and the rest of you will follow,",
    "do not look straight at the bright parts of yourself,", "if a star falls off please put it back where it was,", "this is only going to take a second or two,",
  ];

  // ================================================================ shaders
  const TOOLS = `
    float band(float e, float a, float b, float s){ return smoothstep(a - s, a + s, e) * (1. - smoothstep(b - s, b + s, e)); }
    vec2 spin2(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(c * d.x + s * d.y, c * d.y - s * d.x); }`;

  // What stands behind the subject. One scene per define; the lower HUD sheet lies on top of all of them.
  const GROUND = LIB + TOOLS + `
    uniform sampler2D page, under, wallL, wallR, tile, badge; uniform vec3 field, ink, dark;
    uniform float power, words, far, fill, typed, drift, lean, scroll; uniform vec2 len, cell, core;
    // On the white frame columns 96 px wide keep one sample per line, so everything printed turns into bars.
    vec2 coarse(vec2 p){ return cell.x > 0. ? (floor(p / cell) + .5) * cell : p; }
    float print(vec2 p){ return texture2D(page, vec2(p.x / 1080., 1. - (p.y + scroll) / 1088.)).r; }
    // The inside of a drum round the viewer: rows fan out and letters grow towards both sides.
    vec2 drum(vec2 p, float f){ vec2 d = spin2(p - 540., lean); return vec2((atan(d.x, f) + drift) * f, d.y * f / length(vec2(d.x, f))); }
    void main(){
      vec2 p = P, q = coarse(p); vec3 col = mix(dark, field, power);
      #ifdef CORRIDOR // a pixel sees its wall at depth 1 / x; the words end at the depth 'far'
        vec2 d = p - core; float z = 540. / max(abs(d.x), 1.), right = step(0., d.x);
        vec2 u = vec2((far - z) / mix(len.x, len.y, right), .5 - d.y / max(abs(d.x), 1.) / 1.06);
        float t = mix(texture2D(wallL, vec2(1. - u.x, u.y)).r, texture2D(wallR, u).r, right) * step(0., u.x) * step(u.x, 1.) * step(abs(u.y - .5), .5);
        col = mix(col, mix(vec3(.2, .16, .16), mix(field, ink, .76), power), t * words);
      #endif
      #ifdef FAULT
        const vec2 C = vec2(158., 58.); vec2 w = drum(p, 600.), id = floor(w / C), c = w / C - id;
        float n = .6 * h2(floor(id / vec2(2., 3.)) + 3.) + .4 * h2(id + 41.);
        col = mix(col, field * .42, step(n, fill) * texture2D(tile, vec2(c.x, 1. - c.y)).r * .9);
      #endif
      #ifdef LIMBS
        float row = floor((q.y + scroll) / 17.), edge = 470. + 330. * h1(floor(row / 5.) * 1.7);
        col = mix(col, field * .8, step(q.x, edge - 190.) * step(h1(row * 2.3), .82) * .5);
        col = mix(col, field * .5, print(q) * mix(.3, .85, step(q.x, edge)));
      #endif
      #ifdef BREACH
        float row = floor(p.y / 17.), on = step(row, typed) * step(p.x, row < floor(typed) ? 1080. : fract(typed) * 700.);
        col = mix(col, dark, print(p) * on * (p.x < 640. ? .82 : .6) * power);
        const float S = 158.; vec2 w = drum(p, 640.), r = vec2(1.7320508 * S, S), o = w + vec2(31., 74.), a = mod(o, r) - r * .5, b = mod(o - r * .5, r) - r * .5;
        vec2 g = dot(a, a) < dot(b, b) ? a : b, id = floor((o - g) / (r * .5) + .5), m = w - g; g.x = -g.x; // the drum is seen from the inside, its print is not
        float e = S * .5 - max(abs(g.y), abs(g.y) * .5 + abs(g.x) * .8660254), n = h2(id), blur = smoothstep(300., 560., abs(p.x - 540.)); // out of focus at the sides
        float s = 1.1 + 6. * blur, open = fill * 1.55 - (.95 * (1. - (m.x / 640. + .75) / 1.5) + .3 * n), closed = step(.12 + .12 * h1(n * 50.), open);
        float rim = band(e, 3., 9., s), inner = band(e, 15., 18., s), text = texture2D(badge, vec2(.5 - g.x / 182., .5 - g.y / 158.), blur * 3.).r;
        vec3 shut = mix(mix(dark * .8, field * .54, max(rim, inner * .85)), field * mix(.66, .46, smoothstep(.2, .6, open)), text) * mix(.16, 1., power);
        col = mix(col, mix(mix(col, field * .5 * power, rim), shut, closed), step(0., open));
      #endif
      vec4 h = texture2D(under, vec2(q.x, 1080. - q.y) / 1080.);
      gl_FragColor = vec4(col * (1. - h.a) + h.rgb, 1.);
    }`;

  // The subject from its picture and the blurred alpha of it. Colours leave multiplied by alpha, so light needs no cover.
  const BODY = LIB + TOOLS + `
    uniform sampler2D a, halo; uniform vec3 field, ink, dark, deep, light, glow; uniform float tick, tear, grain, gain, grow, iris, unit; uniform vec2 core, strip;
    vec3 cosmos(vec2 p){ float w = sin(p.x * .0051 - p.y * .0083 + tick * .11) + .7 * sin(p.x * .0117 + p.y * .0049 + 2. - tick * .07); return mix(deep, light, smoothstep(-.7, 1.5, w)); }
    #ifdef SHELL // distance to the nearest border between random cells
      float border(vec2 x){
        vec2 n = floor(x), f = x - n, near; float d = 9., e = 9.;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(i, j), r = g + vec2(h2(n + g), h2(n + g + 17.)) - f; if (dot(r, r) < d) { d = dot(r, r); near = r; } }
        for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 g = vec2(i, j), r = g + vec2(h2(n + g), h2(n + g + 17.)) - f, k = r - near; if (dot(k, k) > 1e-4) e = min(e, dot(.5 * (near + r), normalize(k))); }
        return e;
      }
    #endif
    void main(){
      vec2 p = P, u = v;
      if (tear > 0.) { // strips of uneven height slide in from both sides
        float A = floor(p.y / 87.), B = floor(p.y / 19.);
        u.x += (step(h1(A * 3.1 + 5.), tear * 1.3) * (h1(A + tick * 5.) - .5) * 1.1 + step(h1(B * 1.7 + tick), tear * .5) * (h1(B + tick * 3.) - .5) * .5) * tear;
      }
      if (abs(p.x - strip.x) < 9.) u.y -= strip.y / 1080.; // the needle has cut a strip out
      if (grain > 0.) { u = (floor(u * 1080. / grain) + .5) * grain / 1080.; p = (floor(p / grain) + .5) * grain; }
      vec4 t = texture2D(a, u); float m = min(t.a, 1.), h = texture2D(halo, v).a; if (grain > 0.) m = step(.5, m);
      if (m < .002 && h < .002) discard;
      vec3 c = tone(t.rgb / max(t.a, .02) * gain), k; float lum = dot(c, vec3(.3, .55, .15)); vec4 col = vec4(0.);
      #ifdef SHADE // printed on the red ground
        col = vec4(field * mix(.13, .86, smoothstep(.12, .95, lum)), 1.) * m;
      #endif
      #ifdef EMBER
        k = mix(field * .35, mix(field, ink, .16), smoothstep(.1, .7, lum)); col = vec4(k * m + field * h * h * (1. - m) * 1.1, m);
      #endif
      #ifdef NOVA
        float near = smoothstep(2.5, .2, length(p - core) / unit);
        k = mix(mix(light, vec3(0., 1., 1.), .75), ink, near * near); col = vec4(k * m + glow * smoothstep(.02, .55, h) * (1. - m), max(m, smoothstep(.02, .4, h)));
      #endif
      #ifdef STARRY
        k = cosmos(p);
        if (iris > 0.) { vec2 d = (p - core) / unit; float r = length(d * vec2(1.75, 1.)), lid = step(d.y, mix(-.25, .45, iris)); k = mix(k, mix(glow, ink, .5), exp(-abs(r - .27) * 13.) * lid * .9); k = mix(k, ink, step(abs(r - .27), .055) * lid); }
        col = vec4(k, 1.) * m;
      #endif
      #ifdef WHITE
        col = vec4(ink, 1.) * m;
      #endif
      #ifdef LIT
        k = mix(c, c * c * (3. - 2. * c), .8); col = vec4(k, 1.) * m;
      #endif
      #ifdef SHELL
        k = mix(dark, c * vec3(.34, .2, .22), .9) + field * smoothstep(.86, .36, h) * .3;
        if (grow > 0.) { // the shell breaks open along pixel steps, and there is sky inside
          vec2 q = (floor(p / 9.) + .5) * 9., d = (q - core) / unit; float r = length(d), open = grow * 1.5 - r * .85 + .5 * vn(d * 2.7 + 4.), e = border(d * vec2(1.5, .95) + vec2(3.21, 8.4)), w = clamp(open, 0., 1.) * .1 * smoothstep(.3, .62, vn(d * 1.9 + 11.));
          k += glow * clamp(open, 0., 1.) * exp(-e * 7.) * .34;
          k = mix(k, light * .8, step(w + .035, e) * step(e, w + .05) * step(.25, open)); // a hairline runs ahead of the crack
          if (e < w) k = mix(mix(cosmos(q), deep, .35), mix(light, ink, .25), step(w * .62, e)) + ink * smoothstep(.26, .0, r) * .7;
        }
        col = vec4(k, 1.) * m;
      #endif
      gl_FragColor = col;
    }`;

  // Four-point stars. kind 0 twinkles inside the silhouette, 1 grows spikes on its edge, 2 comes off the edge and drifts away.
  const STAR_VS = LIB.slice(LIB.indexOf("float h1"), LIB.indexOf("float vn")) + `
    attribute vec4 a; attribute float kind; uniform sampler2D tex; uniform vec3 amp; uniform vec2 core; uniform float tick, age, px; varying vec2 q; varying vec2 w;
    float M(vec2 u){ return step(.4, texture2D(tex, u).a); }
    float edge(vec2 c, float r){ vec2 o = vec2(r / 1080., 0.); float s = M(c + o) + M(c - o) + M(c + o.yx) + M(c - o.yx); return step(.5, s) * step(s, 3.5); }
    void main(){
      vec2 c = a.xy; float on = 0., s = 0., tall = 1.25;
      if (kind < .5) {
        float near = smoothstep(430., 60., length(vec2(c.x, 1. - c.y) * 1080. - core));
        on = M(c); s = (5. + 24. * pow(a.w, 4.) + 46. * near * a.w * a.w) * (.62 + .38 * sin(tick * .8 + a.z * 40.)) * amp.x;
      } else if (kind < 1.5) {
        on = edge(c, 9.); s = (12. + 30. * a.z + 88. * pow(a.w, 7.)) * amp.y; tall = .9 + a.z;
      } else {
        on = edge(c, 30.) * step(h1(a.z * 91. + floor(tick / 2.)), 1.1 - age * .045);
        c += (vec2(a.z, fract(a.w * 7.7)) - .5) * .012 * age; s = (7. + 44. * pow(a.w, 3.)) * amp.z * exp(-age * .11) * (.75 + .25 * sin(tick * 1.3 + a.z * 50.));
      }
      q = position.xy; w = vec2(1.4 / max(s * px, .5), kind);
      gl_Position = on * s > 1. ? vec4(c * 2. - 1. + position.xy * vec2(1., tall) * s / 540., 0., 1.) : vec4(2., 2., 2., 1.);
    }`;
  const STAR_FS = `varying vec2 q; varying vec2 w; uniform vec3 ink; void main(){
    vec2 d = abs(q); float m = smoothstep(1. + w.x, 1. - w.x, pow(d.x, .42) + pow(d.y, .42)), g = w.y < .5 ? max(0., 1. - length(q) * 1.6) : 0.;
    gl_FragColor = vec4(ink * (m + g * g * .4 * (1. - m)), m); }`;

  // Up to six crosses of light. spot: x, y, reach in pixels, turn. fat: how thick the arms are next to the middle, 0 is a needle.
  const FLARE = LIB + TOOLS + `
    uniform vec4 spot[6]; uniform float fat[6]; uniform vec3 ink;
    float arm(vec2 d, float L, float f, inout float g){
      float a = abs(d.x) / L; if (a > 1.) return 0.;
      float h = clamp(L * .012, 1.4, 5.) * (1. - a) + f * 2.6 * pow(a + .1, .7) * pow(1. - a, 2.6), y = abs(d.y);
      g += f > 0. ? exp(-max(y - h, 0.) / (f * .45)) * (1. - a) * .36 : 0.;
      return smoothstep(h + .9, h - .9, y) * step(.3, h);
    }
    void main(){
      float on = 0., g = 0.;
      for (int i = 0; i < 6; i++) if (spot[i].z > 0.) { vec2 d = spin2(P - spot[i].xy, spot[i].w); on = max(on, max(arm(d, spot[i].z, fat[i], g), arm(d.yx, spot[i].z * .86, fat[i], g))); }
      g = min(g, 1.) * (1. - on); if (on + g < .003) discard;
      gl_FragColor = vec4(ink * (on + g), on + g * .5);
    }`;

  const RING_VS = "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }";
  const RING_FS = "varying vec2 v; uniform sampler2D tex; uniform vec3 ink; uniform float turn, span; void main(){ float m = texture2D(tex, vec2(fract(v.x + turn), .5 + (v.y - .5) * span)).r; gl_FragColor = vec4(ink, 1.) * m; }";
  const SHEET = "varying vec2 v; uniform sampler2D tex; uniform vec2 cell; void main(){ vec2 c = cell / 1080.; gl_FragColor = texture2D(tex, cell.x > 0. ? (floor(v / c) + .5) * c : v); }";
  // The finished picture in blocks, each the mean of four samples. smear: columns that run down like wet paint.
  const MELT = LIB + `
    uniform sampler2D tex; uniform float cell, smear;
    void main(){
      vec2 p = P; float c = floor(p.x / 14.), run = 90. + 260. * h1(c + 3.); if (h1(c * 1.3) < smear) p.y = floor(p.y / run) * run;
      vec2 q = (floor(p / cell) + .5) * cell; q.y = 1080. - q.y; vec2 o = vec2(cell * .25, -cell * .25); vec4 s = vec4(0.);
      s += texture2D(tex, (q + o.xx) / 1080.) + texture2D(tex, (q + o.yy) / 1080.) + texture2D(tex, (q + o.xy) / 1080.) + texture2D(tex, (q + o.yx) / 1080.);
      gl_FragColor = vec4(s.rgb * .25, 1.);
    }`;

  // ================================================================ how a part of the body is shown
  // [anchor, joint, lens, side of the reticle, rings]. lean: 0 points right, 90 up. Written for the left side of the body, which
  // is on the right of the picture; the right side gets the mirror image, lens and layout.
  const PARTS = [
    [/^foot/, "knee", { az: 58, el: 6, lean: 217, h: 1.16, x: -0.26, y: -0.1 }, 250, [[0.42, 0.29, 0.4], [-0.1, 0.31, 0.3]]],
    [/^(hand|wrist)/, "elbow", { az: 24, el: 3, lean: 17, h: 1.26, x: 0.6, y: 0.24 }, 250, [[0.2, 0.235, 0.42], [0.78, 0.165, 0.22]]],
    [/^(crown|head)/, "heart", { az: 22, el: 2, lean: 80, h: 1.15, x: 0.1, y: 0.5 }, 330, [[0.98, 0.45, 0.17], [0.42, 0.62, 0.26]]],
    [/./, "", { az: 24, el: 2, lean: 84, h: 1.5, x: 0.1, y: 0 }, 380, [[1, 0.75, 0.3]]],
  ];
  const DEFAULTS = [{ anchor: "footL" }, { anchor: "handL", label: "SPARK", sub: "CHARGED" }];
  const GRIDS = [[216, 172, 15, 5], [404, 372, 2, 11], [330, 690, 6, 6], [560, 750, 10, 4], [560, 706, 20, 7], [690, 676, 15, 10]]; // x, y, columns, rows of 21 px

  // ================================================================ effect
  function createNovaPanic({ THREE, renderer, scene, size = 1080, passes, subject, colors, copy, log = LOG, font = "Inter, system-ui, sans-serif" } = {}) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size }), tmp = new THREE.Vector3(), axis = new THREE.Vector3(), quat = new THREE.Quaternion();
    const css = { field: "#fb0020", ink: "#ffffff", dark: "#140003", deep: "#0050ff", light: "#0aa0ff", glow: "#2610ff", ...colors }, say = { badge: ["CORE", "UNSTABLE"], rings: RINGS, ...copy };
    const C = Object.keys(css).reduce((o, k) => { o[k] = new THREE.Color(css[k]).toArray(); return o; }, {}), { field, ink, dark, deep, light, glow } = C;
    const ready = typeof document !== "undefined" && document.fonts ? Promise.all([700, 900].map((w) => document.fonts.load(`${w} 40px ${font}`))).then(() => {}, () => {}) : Promise.resolve();

    // ---- printed once, the ones with the big type on first use, when the font is there
    const page = X.canvas(1080, 1088, (g) => {
      const rnd = H.mulberry32(0x90fa); let t = 0;
      for (let i = 0; i < 64; i++) {
        t += rnd() * 0.04; H.Type.drawText(g, `[${t.toFixed(6).padStart(11)}] ${log[i % log.length]}`, 12, i * 17 + 13, 15);
        if (rnd() < 0.8) H.Type.drawText(g, `${Math.floor(rnd() * 0xffffff).toString(16).padStart(6, "0")} ${log[(i * 7 + 5) % log.length].slice(0, 38)}`, 640, i * 17 + 13, 15);
      }
    });
    page.wrapT = THREE.RepeatWrapping;
    const prints = new Map(), print = (key, make) => { if (!prints.has(key)) prints.set(key, make()); return prints.get(key); };
    const face = (g, weight, px, track = 0) => { g.font = `${weight} ${px}px ${font}`; g.letterSpacing = `${(track * px).toFixed(2)}px`; };
    const CAP = 0.727; // height of the capitals of Inter, in em
    const wide = (() => { const g = document.createElement("canvas").getContext("2d"); return (s, weight, px, track) => { face(g, weight, px, track); return g.measureText(s).width; }; })();
    const wall = (s) => print(`wall ${s}`, () => { // as high as its capitals
      const px = 190 / CAP, w = Math.min(4096, Math.ceil(wide(s || " ", 700, px, -0.01)) + 8), t = X.canvas(w, 200, (g) => { face(g, 700, px, -0.01); g.fillText(s, 4, 195); }, { mip: true });
      t.anisotropy = 8;
      return { t, len: (w / 200) * 1.06 };
    });
    const tile = (s) => print(`tile ${s}`, () => X.canvas(352, 120, (g) => { stretched(g, s, 10, 14, 332, 96, 700); }));
    const badge = () => print("badge", () => X.canvas(546, 474, (g, w) => { // one hexagon at three times its size
      say.badge.forEach((s, i) => { const px = Math.min(74, 430 / (s.length * 0.6)); H.Type.drawText(g, s, w / 2, 232 + i * 78, px, { align: "center" }); });
      [[118, -1], [356, 1]].forEach(([y, s]) => { g.lineWidth = 9; g.beginPath(); g.moveTo(w / 2, y + s * 44); g.lineTo(w / 2 + 50, y); g.lineTo(w / 2, y - s * 44); g.lineTo(w / 2 - 50, y); g.closePath(); g.stroke(); g.fillRect(w / 2 - 7, y - 20, 14, 26); g.fillRect(w / 2 - 7, y + 12, 14, 12); });
    }, { mip: true }));
    const loops = () => print("loops", () => { // lines that run all the way round
      const t = X.canvas(1536, 288, (g) => { face(g, 900, 50); say.rings.slice(0, 5).forEach((s, i) => { const n = Math.max(1, Math.round(1536 / g.measureText(`${s} `).width)); for (let j = 0; j < n; j++) { g.save(); g.translate((j * 1536) / n, 46 + i * 57); g.scale(1536 / n / g.measureText(`${s} `).width, 1); g.fillText(s, 0, 0); g.restore(); } }); }, { mip: true });
      t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
      return t;
    });
    // Capitals pulled to fill a rectangle.
    function stretched(g, s, x, y, w, h, weight) { face(g, weight, 100); const m = g.measureText(s).width || 1; g.save(); g.translate(x, y + h); g.scale(w / m, h / (100 * CAP)); g.fillText(s, 0, 0); g.restore(); }

    // ---- redrawn every frame. Kept on the CPU: a canvas that moves between CPU and GPU changes its edges on the way.
    const [under, over] = [0, 1].map(() => {
      const c = document.createElement("canvas"); c.width = c.height = size;
      const texture = new THREE.CanvasTexture(c); texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter; texture.premultiplyAlpha = true;
      const g = c.getContext("2d", { willReadFrequently: true });
      const rect = (x, y, w, h, fill = css.ink) => { g.fillStyle = fill; g.fillRect(x, y, w, h); };
      const frame = (x, y, w, h, s = 3) => { g.strokeStyle = css.ink; g.lineWidth = s; g.strokeRect(x + s / 2, y + s / 2, w - s, h - s); };
      return { g, texture, rect, frame, wipe() { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, size, size); g.scale(size / 1080, size / 1080); g.globalAlpha = 1; g.lineJoin = "miter"; g.miterLimit = 3; } };
    });

    // ---- materials
    const small = Math.round(size / 8), rt = { base: X.msaa(), alt: X.msaa(), picture: X.target(size), halo: X.target(small), swap: X.target(small) }, solid = X.solid();
    const G = { page, under: under.texture, wallL: null, wallR: null, tile: null, badge: null, field, ink, dark, power: 1, words: 1, far: 4, fill: 0, typed: 0, drift: 0, lean: 0, scroll: 0, len: [1, 1], cell: [0, 0], core: [540, 540] };
    const B = { a: null, halo: rt.halo.texture, field, ink, dark, deep, light, glow, tick: 0, tear: 0, grain: 0, gain: 1, grow: 0, iris: 0, unit: 200, core: [540, 540], strip: [-99, 0] };
    const only = (code, uniforms, names, options) => names.reduce((o, n) => { o[n] = X.material(code, uniforms, { ...options, defines: { [n]: 1 } }); return o; }, {});
    const ground = only(GROUND, G, ["CORRIDOR", "FAULT", "LIMBS", "BREACH"], solid), body = only(BODY, B, ["SHADE", "EMBER", "NOVA", "STARRY", "WHITE", "LIT", "SHELL"]);
    const sheet = X.material(SHEET, { tex: over.texture, cell: [0, 0] }), melt = X.material(MELT, { tex: rt.picture.texture, cell: 1, smear: 0 }, solid);
    const flare = X.material(FLARE, { spot: null, fat: null, ink }), spots = Array.from({ length: 6 }, () => new THREE.Vector4());
    X.set(flare, { spot: spots, fat: [0, 0, 0, 0, 0, 0] });

    const stars = (() => {
      const g = new THREE.InstancedBufferGeometry(), rnd = H.mulberry32(0x90a1), a = [], kind = [];
      [23, 44, 24].forEach((n, k) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { a.push((x + rnd()) / n, (y + rnd()) / n, rnd(), rnd()); kind.push(k); } }); // jittered grids: even cover, no clumps
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      g.setAttribute("a", new THREE.InstancedBufferAttribute(new Float32Array(a), 4)); g.setAttribute("kind", new THREE.InstancedBufferAttribute(new Float32Array(kind), 1)); g.instanceCount = kind.length;
      const m = new THREE.Mesh(g, X.material(STAR_FS, { tex: null, amp: [0, 0, 0], core: [540, 540], tick: 0, age: 0, px: size / 1080, ink }, { vertexShader: STAR_VS, side: THREE.DoubleSide })); m.frustumCulled = false;
      return m;
    })();
    // Rings live in a scene of their own. Their far half is drawn before the subject and the near half after it.
    const orbit = new THREE.Scene(), tube = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true);
    const rings = [0, 1, 2].map(() => { const m = new THREE.Mesh(tube, X.material(RING_FS, { tex: null, ink, turn: 0, span: 1 }, { vertexShader: RING_VS })); m.frustumCulled = false; orbit.add(m); return m; });
    const seeds = (() => { const rnd = H.mulberry32(0x5c0a); return Array.from({ length: 300 }, () => [rnd(), rnd(), rnd(), rnd(), rnd()]); })();

    // ================================================================ timing
    const mode = (shot) => shot.nova || "limbs", wordOf = (ctx) => (ctx.words[0] ? ctx.words[0].text : "");
    function targetAt({ shot, n, k }) {
      const list = shot.targets || DEFAULTS, cuts = list.map((t, i) => {
        const flip = /R$/.test(t.anchor), side = (t.anchor.match(/[LR]$/) || [""])[0], [, joint, lens, box, loop] = PARTS.find(([re]) => re.test(t.anchor));
        return { box, rings: loop, ...t, i, flip, joint: joint && (joint === "heart" ? joint : joint + side), a: t.at === undefined ? Math.round((i * n) / list.length) : t.at, view: { fov: 30, ...lens, ...(flip && { az: -lens.az, lean: 180 - lens.lean, x: -lens.x }), ...t.view } };
      }).sort((p, q) => p.a - q.a);
      cuts.forEach((c, i) => { c.b = i + 1 < cuts.length ? cuts[i + 1].a : n; c.last = i + 1 === cuts.length; });
      const c = cuts.filter((x) => x.a <= k).pop() || cuts[0];
      return { ...c, turn: c.change === undefined ? Math.max(3, Math.round(step(c.b - c.a) * 0.42)) : step(c.change) };
    }
    // From the joint to the end of the limb.
    function limbOf(c, { anchors: A, pos }) {
      const to = A[c.anchor], from = new THREE.Vector3();
      if (c.joint && A[c.joint]) from.copy(A[c.joint]);
      else if (/^(hand|wrist)/.test(c.anchor)) { const s = c.anchor.slice(-1); from.copy(A[`wrist${s}`]).sub(A[`hand${s}`]).setLength(1).add(A[`wrist${s}`]); }
      else if (/^foot/.test(c.anchor)) from.copy(A.heart);
      else from.set(to.x, to.y - 1, to.z);
      if (from.distanceTo(to) < 0.01) from.set(pos.x, to.y - 1, pos.z);
      return { from, to };
    }
    const turnOf = ({ shot, n }) => (shot.turn !== undefined ? shot.turn : shot.words.length ? shot.words[0].f1 - shot.f0 : Math.round(n * 0.35));
    const igniteOf = ({ shot, n }) => (shot.ignite === undefined ? Math.max(1, n - 15) : shot.ignite);

    // ================================================================ camera
    function shoot(camera, at, heading, { az, el, h, fov = 30, roll = 0, x = 0, y = 0 }, limb, lean) {
      const A = heading + az * DEG, E = el * DEG, d = h / Math.tan((fov * DEG) / 2);
      camera.position.set(at.x + d * Math.sin(A) * Math.cos(E), Math.max(0.12, at.y + d * Math.sin(E)), at.z + d * Math.cos(A) * Math.cos(E));
      camera.up.set(0, 1, 0); camera.lookAt(at);
      if (limb) { axis.copy(limb.to).sub(limb.from).applyQuaternion(quat.copy(camera.quaternion).invert()); camera.rotateZ(Math.atan2(axis.y, axis.x) - lean * DEG); }
      camera.rotateZ(roll * DEG); camera.translateX(-x * h); camera.translateY(-y * h);
      Object.assign(camera, { fov, aspect: 1, near: 0.1, far: 200 }); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    }
    function applyCamera(ctx, state, camera) {
      const { shot, k, n, u } = ctx, m = mode(shot), out = 1 - Math.pow(1 - u, 2.4);
      if (m === "limbs") {
        const c = targetAt(ctx), w = clamp((k - c.a) / (c.b - c.a)), limb = limbOf(c, state), s = c.flip ? -1 : 1;
        shoot(camera, limb.to, state.heading, { ...c.view, h: c.view.h * lerp(1.1, 0.94, 1 - Math.pow(1 - w, 2)), x: c.view.x + s * 0.1 * (1 - w) * (1 - w) }, limb, c.view.lean + s * lerp(-3, 2, w));
      } else if (m === "breach") {
        const close = k >= turnOf(ctx) || wordOf(ctx), at = turnOf(ctx), w = close ? ramp(k, at, n) : clamp(k / Math.max(1, at)), right = /R$/.test(shot.from || "") ? -1 : 1;
        // From behind: first the raised hand and the back of the head, then the head alone, coming closer.
        const lens = close ? { az: 146 * right, el: 3, h: lerp(1.45, 1.2, w), x: -0.02 * right, y: 0.12, roll: -4 * right } : { az: 160 * right, el: -4, h: lerp(1.62, 1.5, w), x: 0.34 * right, y: -0.34, roll: 5 * right };
        shoot(camera, state.anchors.head, state.heading, { ...lens, ...shot.view });
      } else { // falling: the whole figure, head down
        tmp.set(state.pos.x, 2.9 + state.pos.y, state.pos.z);
        shoot(camera, tmp, state.heading, { az: 12, el: 4, h: m === "fault" ? lerp(3.75, 3.5, out) : lerp(3.1, 3.9, out), roll: 180 + (m === "fault" ? lerp(5, 2, out) : lerp(-7, 3, out)), y: 0.02, ...shot.view });
      }
    }
    function look(ctx) {
      const m = mode(ctx.shot);
      return m === "breach" ? { key: [2.2, 6, 0.35], fill: 0.2, rim: 1 } : { key: [0.7, 7, 0.9], fill: 0.5, rim: 0.6 };
    }

    // ================================================================ drawing
    const dress = (name) => { if (subject.setVariant) subject.setVariant(name); };
    const model = (name, camera, blur = 1) => { const to = name === "base" ? rt.base : rt.alt; dress(name); X.layer(scene, camera, 0, to, { shadows: true }); X.blur(to, rt.halo, rt.swap, blur); return to.texture; };
    const unitOf = (p, camera) => { tmp.copy(p).applyMatrix4(camera.matrixWorldInverse); return 540 / (-tmp.z * Math.tan((camera.fov * DEG) / 2)); }; // pixels per metre at p
    // list: [x, y, reach, turn in degrees, fat], the biggest light first
    function shine(list, to) {
      spots.forEach((s, i) => { const l = list[i]; if (l) s.set(l[0], l[1], l[2], l[3] * DEG); else s.set(0, 0, 0, 0); });
      X.pass(flare, to, { fat: spots.map((_, i) => (list[i] ? list[i][4] || 0 : 0)) });
    }
    const half = (side, camera, to) => { rings.forEach((r) => { r.material.side = side; }); renderer.setRenderTarget(to); renderer.render(orbit, camera); };
    function paint(to, name, g, look_, b, { star, loop, behind, light: lights, camera } = {}) {
      under.texture.needsUpdate = true;
      X.pass(ground[name], to, g);
      if (behind) shine(behind, to);
      if (loop) half(THREE.BackSide, camera, to);
      X.pass(body[look_], to, b);
      if (star) { X.set(stars.material, { tex: b.a, tick: b.tick, core: b.core, age: 0, ...star }); X.drawObject(stars, to); }
      if (loop) half(THREE.FrontSide, camera, to);
      if (lights) shine(lights, to);
      over.texture.needsUpdate = true; X.pass(sheet, to, { cell: g.cell });
    }
    const REST = { tear: 0, grain: 0, gain: 1, grow: 0, iris: 0, strip: [-99, 0] }, GREST = { power: 1, words: 1, fill: 0, typed: 0, drift: 0, lean: 0, scroll: 0, cell: [0, 0] };

    // ---------------------------------------------------------------- corridor
    function drawCorridor(ctx, state, camera, to) {
      const { k, f } = ctx, at = igniteOf(ctx), e = k < at ? -1 : step(k - at), tick = step(f), [l, r = ""] = wordOf(ctx).split("|"), L = wall(l), R = wall(r);
      const head = X.project(state.anchors.head, camera), hips = X.project(tmp.copy(state.anchors.heart).lerp(state.anchors.footR, 0.35), camera), heart = X.project(state.anchors.heart, camera);
      if (e >= 5) { X.pass(ground.CORRIDOR, to, { ...GREST, field: [0, 0, 0], dark: [0, 0, 0], words: 0 }); return; } // out
      const a = model(ctx.shot.variant || "base", camera, e < 2 ? 0.9 : 2.1);
      const g = { ...GREST, field, dark, core: [540, 540], wallL: L.t, wallR: R.t, len: [L.len, R.len], far: clamp((L.len + R.len) / 2 + 0.9, 3, 14) * (1 - 0.62 * Math.exp(-k / 3.2)) + 0.006 * k, power: e < 0 ? 1 : [0.3, 0.03, 0.02, 0.02, 0.16][e], words: e < 0 ? 1 : [1, 0.6, 0.5, 0, 0][e] };
      const b = { ...REST, a, tick, core: head, unit: unitOf(state.anchors.head, camera), gain: e < 0 ? 0.8 : 1.1 };
      const glint = [[head[0] + 20, head[1] - 26, 92, tick * 31, 0], [hips[0] - 30, hips[1], 54, 20 - tick * 23, 0]];
      if (e < 0) paint(to, "CORRIDOR", g, "SHADE", b, { light: glint });
      else if (e < 2) paint(to, "CORRIDOR", g, "EMBER", b, { light: e ? [[head[0], head[1] - 40, 430, 45, 0]] : glint });
      else {
        const s = e - 2, turn = [2, 45, 37][s];
        paint(to, "CORRIDOR", g, "NOVA", b, { star: { amp: [1.5, 0, 0] }, light: [[head[0], head[1] - 60, [500, 620, 560][s], turn, [40, 46, 42][s]], [hips[0], hips[1], [230, 190, 150][s], turn, 17], [heart[0] - 74, heart[1] - 14, 200, 45, 6], [heart[0] + 60, heart[1] + 36, 230, 45, 7], [head[0] - 70, head[1] + 26, 180, 45, 6], [head[0] + 84, head[1] - 30, 170, 45, 5]] });
      }
    }

    // ---------------------------------------------------------------- fault
    function drawFault(ctx, state, camera, to) {
      const { k, n, f, shot } = ctx, s = step(k), hold = s - (s % 2), u = clamp(hold / Math.max(1, step(n) - 1)), a = model(shot.variant || "base", camera), head = X.project(state.anchors.head, camera), core = X.project(state.anchors.heart, camera);
      const cut = ramp(u, 0.55, 1), x = core[0] + 6;
      paint(to, "FAULT", { ...GREST, tile: tile(wordOf(ctx) || "FAULT"), fill: 0.16 + 0.84 * Math.pow(u, 0.8), drift: 0.1 - 0.0016 * k, lean: 0.1 * (1 - u) }, "STARRY", { ...REST, a, tick: step(f), core: head, strip: [x, cut * 170] },
        { star: { amp: [1, 0, 0] }, behind: [[x, core[1] + 20, 660, 17 * Math.exp(-hold / 3.2), 3]] });
    }

    // ---------------------------------------------------------------- limbs
    const pad = (v) => String(v).padStart(2, "0"), timecode = (f) => { const s = step(f); return `${pad(Math.floor(s / 24))}:${pad(s % 24)}`; };
    function drawLimbs(ctx, state, camera, to) {
      const { k, f } = ctx, c = targetAt(ctx), s = step(k - c.a), r = s - c.turn, tick = step(f), title = wordOf(ctx), limb = limbOf(c, state), spot = X.project(limb.to, camera), root_ = X.project(limb.from, camera);
      const starry = r <= 0, white = r === 1, lit = r > 1, mx = (x, w = 0) => (c.flip ? 1080 - x - w : x), broken = r === 0 || r === 2 ? [9, 9] : white ? [96, 5] : [0, 0];
      const U = under, O = over, a = model(r < 0 ? "base" : "alt", camera, 0.8);

      // ---- behind the subject: the giant clock, barcodes, the hopping grid, the pile of outlines
      if (!title) { U.g.strokeStyle = css.ink; U.g.lineWidth = 2; U.g.globalAlpha = 0.6; face(U.g, 700, 520, -0.06); U.g.strokeText(timecode(f), -52, 1088); U.g.globalAlpha = 1; }
      if (!c.label) [[356, 118], [512, 160], [690, 120]].forEach(([x, w], i) => { if (i < 2 || lit) for (let X0 = 0, j = 0; X0 < w; j++) { const b = 3 + 3 * Math.floor(hash(c.i * 9 + i * 31 + j) * 3); if (X0 + b <= w) U.rect(mx(x, w) + X0, 16, b, 62); X0 += b + 3 + 3 * Math.floor(hash(i * 57 + j + 0.5) * 2); } });
      if (r < 6 && s > 1 && !c.label && !title) {
        const [x, y, cols, rows] = GRIDS[(c.i * 2 + Math.floor(s / 2)) % GRIDS.length], q = 21, x0 = mx(x, cols * q);
        U.rect(x0, y, cols * q, rows * q); for (let i = 1; i < cols; i++) U.rect(x0 + i * q - 1, y, 2, rows * q, css.field); for (let i = 1; i < rows; i++) U.rect(x0, y + i * q - 1, cols * q, 2, css.field);
        for (let i = 0; i < rows; i++) U.rect(x0 - 16, y + i * q + 5, 10, 10);
      }
      if (title) {
        const track = -0.085, px = Math.min(190, (640 / wide(title, 900, 100, track)) * 100), w = wide(title, 900, px, track), x = mx(1046 - w, w), y = 1000, copies = starry ? Math.min(8, s * 2) : 0;
        face(U.g, 900, px, track); U.g.lineWidth = 2; U.g.strokeStyle = css.ink; U.g.fillStyle = css.field;
        for (let i = copies; i > 0; i--) { const X0 = x + (c.flip ? -1 : 1) * 40 * i, Y0 = y - 46 * i - (tick % 3) * 6; U.g.fillText(title, X0, Y0); U.g.strokeText(title, X0, Y0); }
        O.g.fillStyle = css.ink; face(O.g, 900, px, track); O.g.fillText(title, x, y);
      } else { face(O.g, 700, 138, -0.05); O.g.fillStyle = css.ink; O.g.fillText(timecode(f), 22, 1040); }
      if (c.note && r >= 6) c.note.split("|").forEach((t, i) => { face(U.g, 700, 86, -0.08); U.g.strokeStyle = css.ink; U.g.lineWidth = 1.8; const w = wide(t, 700, 86, -0.08); U.g.strokeText(t, mx(700, w), 760 + i * 66); });

      // ---- before the subject: the loading bar and the thread to its reticle
      if (c.label) {
        const w = 300, h = 90, x = mx(96, w), y = 70, side = c.box, rx = spot[0] - side / 2, ry = spot[1] - side * (/^crown/.test(c.anchor) ? 0.2 : 0.5), load = starry ? lerp(0.42, 0.64, s / c.turn) : white ? 0.76 : 1, told = r >= 5;
        if (told) { O.rect(x, y, w, h, css.field); O.frame(x, y, w, h, 6); O.g.fillStyle = css.ink; stretched(O.g, c.label, x + 18, y + 16, w - 36, c.sub ? 34 : 58, 700); if (c.sub) stretched(O.g, c.sub, x + 18, y + 58, w - 36, 17, 700); }
        else if (r === 3) O.frame(x, y, w, h, 6);
        else { O.frame(x, y, w, h, 3); O.rect(x, y, w * load, h); }
        if ((starry && s > 1 && s % 7 !== 4) || r >= 6) { O.frame(rx, ry, side, side, 2.5); O.g.lineWidth = 2; O.g.beginPath(); O.g.moveTo(c.flip ? x : x + w, y + h / 2); O.g.lineTo(c.flip ? rx + side : rx, ry); O.g.stroke(); }
      }

      const loop = starry && s > 0 && c.rings.length > 0;
      if (loop) {
        axis.copy(limb.to).sub(limb.from); const long = axis.length(); quat.setFromUnitVectors(tmp.set(0, 1, 0), axis.divideScalar(long));
        rings.forEach((m, i) => {
          const q = c.rings[i]; m.visible = !!q; if (!q) return;
          const pop = 1 + 0.5 * Math.exp(-(s - 1) / 1.1); // they snap on from outside
          m.position.copy(limb.from).addScaledVector(axis, long * q[0]); m.quaternion.copy(quat); m.scale.set(q[1] * pop, q[2], q[1] * pop); m.updateMatrixWorld(true);
          X.set(m.material, { tex: loops(), turn: (i % 2 ? -1 : 1) * k * 0.0042 + i * 0.37, span: Math.min(1, q[2] / (q[1] * 1.18)) });
        });
      }
      const b = { ...REST, a, tick, core: root_, tear: s < 4 ? [1, 0.66, 0.36, 0.12][s] : 0 };
      paint(to, "LIMBS", { ...GREST, scroll: Math.floor(tick / 2) * 17, cell: broken }, white ? "WHITE" : lit ? "LIT" : "STARRY", b, { camera, loop, star: white ? { amp: [0, 1, 0] } : lit ? { amp: [0, 0, 1], age: r - 2 } : { amp: [1, 0, 0] } });
    }

    // ---------------------------------------------------------------- breach
    // Hollow squares: they appear round a point, rise and fall apart. go: steps since the first one, flow: metres they travel.
    function pour(go, [x, y], unit, spread, flow, count) {
      const g = over.g; g.strokeStyle = css.ink; g.lineWidth = 5;
      for (let i = 0; i < count; i++) {
        const [p, q, r, t, w] = seeds[i], born = Math.sqrt(p) * 24, life = 8 + 13 * q, age = (go - born) % 24; if (go < born || age > life) continue; // more and more of them
        const u = age / life, a = r * Math.PI * 2, d = Math.sqrt(-1.4 * Math.log(1 - 0.96 * t)) * (0.55 + 0.9 * u), X0 = x + (Math.cos(a) * d * spread[0] + flow[0] * u * (0.4 + w)) * unit, Y0 = y - (Math.sin(a) * d * spread[1] + flow[1] * u * (0.4 + w)) * unit;
        g.globalAlpha = u > 0.8 ? 0.45 : 1; g.strokeRect(Math.round(X0 / 5) * 5, Math.round(Y0 / 5) * 5, 20, 20);
      }
      g.globalAlpha = 1;
    }
    function drawBreach(ctx, state, camera, to) {
      const { k, n, f, shot } = ctx, at = turnOf(ctx), s = step(k), late = step(k - at), word = wordOf(ctx), tick = step(f), a = model(shot.variant || "alt", camera, 1), { anchors: A } = state, from = shot.from || "handL";
      const head = X.project(A.head, camera), unit = unitOf(A.head, camera), side = /R$/.test(from) ? -1 : 1, G0 = { ...GREST, badge: badge(), scroll: 0, drift: -0.02 - 0.0006 * k, lean: 0.05 * side };
      if (word) { // the interruption: rows of one word, the tops cut off, and an eye that opens
        const i = step(f - ctx.words[0].f0), px = Math.min(250, (1000 / wide(word, 900, 100, -0.01)) * 100), g = under.g, row = px * CAP * 0.72;
        face(g, 900, px, -0.01); g.fillStyle = css.ink;
        for (let y = -30, j = 0; y < 1080; y += row * 1.42, j++) { g.save(); g.beginPath(); g.rect(0, y, 1080, row); g.clip(); g.fillText(word, 40 + (hash(j * 7 + i) < 0.22 ? (hash(j + i * 3) - 0.5) * 90 : 0), y + row - 2); g.restore(); }
        paint(to, "BREACH", { ...G0, power: 0, fill: 0.45 }, "STARRY", { ...REST, a, tick, core: [head[0], head[1] - 0.1 * unit], unit, grain: 10, tear: i === 0 ? 0.22 : 0.05, iris: clamp((i + 1) / 3) }, { star: { amp: [1.15, 0, 0] } });
        return;
      }
      const turned = k >= at, u = ramp(k, at, n), grow = turned ? smooth(ramp(late, 0, Math.max(6, step(n - at) * 0.8))) : 0;
      if (turned) pour(late + 12, [head[0] + 0.42 * unit * side, head[1] + 0.75 * unit], unit, [0.13, 0.42], [0.62 * side, 0.5], 230);
      else pour(s, X.project(A[from], camera), unit, [0.3, 0.3], [-0.25 * side, 0.55], 300);
      const lights = grow > 0.08 && [[head[0] + 3, head[1] + 2, (50 + 90 * grow) * (0.85 + 0.15 * Math.sin(tick * 1.1)), 0, 7 * grow], [head[0] + 0.3 * unit, head[1] - 0.18 * unit, 60 * grow * (tick % 3 ? 1 : 0.6), 0, 0], [head[0] - 0.24 * unit, head[1] + 0.21 * unit, 50 * grow * (tick % 4 ? 1 : 0.5), 0, 0]];
      paint(to, "BREACH", { ...G0, typed: s * 1.6 - 5, fill: turned ? lerp(0.12, 1.25, Math.pow(u, 0.75)) : 0.1 * ramp(k, at * 0.7, at) }, "SHELL", { ...REST, a, tick, core: head, unit, gain: 0.8, grow }, { light: lights });
    }

    // ================================================================ frame
    // Blocks of the melt: they double towards the end of the limbs and shrink again at the start of the breach.
    function blocksOf(ctx) {
      const { shot, k, n } = ctx, m = mode(shot), left = step(n - 1 - k), s = step(k);
      if (shot.melt === false) return [1, 0];
      if (m === "limbs" && left < 4) return [[40, 20, 10, 5][left], 0];
      if (m === "breach" && s < 4) return [[60, 16, 8, 4][s], [0, 0.75, 0.45, 0.2][s]];
      return [1, 0];
    }
    const SCENES = { corridor: drawCorridor, fault: drawFault, limbs: drawLimbs, breach: drawBreach };
    function render(ctx, state, camera, target) {
      const draw = SCENES[mode(ctx.shot)], [cell, smear] = blocksOf(ctx); if (!draw) throw new Error(`Hallucinations: no nova scene "${ctx.shot.nova}"`);
      X.guard(scene, () => {
        under.wipe(); over.wipe();
        draw(ctx, state, camera, cell > 1 ? rt.picture : target);
        if (cell > 1) X.pass(melt, target, { cell, smear });
      });
      dress("alt");
    }
    function dispose() { [under, over].forEach((s) => s.texture.dispose()); stars.geometry.dispose(); tube.dispose(); if (own) X.dispose(); }
    return { ready, applyCamera, look, render, dispose };
  }

  H.createNovaPanic = createNovaPanic;
})(typeof window !== "undefined" ? window : globalThis);
