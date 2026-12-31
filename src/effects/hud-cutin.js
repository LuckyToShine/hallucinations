// Hallucinations: hud-cutin.
// Crimson tactical HUD. Three moves that follow each other well:
//   targets  close-ups that cut in on parts of the subject: three frames as a torn, starry flat silhouette, two white-hot
//            ones, then lit under a reticle, a callout, timecode, barcodes and a hopping grid, before a terminal page
//   sweep    the subject stands dark before the page while a wall of hexagons builds up. A front of 20 px blocks climbs
//            from the soles to the crown and swaps setVariant("base") for "alt"; the wall flips to the hot colour ring by ring
//   letters  two giant letters in font-pixel stairs, one on each side of the subject, turn the finished picture over
//
//   const hud = H.createHudCutin({ THREE, renderer, scene, size, passes, subject, type });
//   const score = H.createScore({ duration: 4, shots: [
//     { id: "a", start: 0, hud: "targets", targets: [{ anchor: "footL", label: "BOOT", sub: "ALLOY / GRIP" }, { anchor: "crown", label: "VISOR" }] },
//     { id: "b", start: 2, hud: "sweep", letters: "GO" },
//   ] });
//   const ctx = score.at(t), state = subject.pose(ctx.t);
//   hud.applyCamera(ctx, state, camera); lights.update(camera, state);
//   hud.render(ctx, state, camera, post.main);
//
// Options
//   colors   { field "#e0001b" ground, hot "#ff0e2b" the wall after the flip, line "#ffffff", front "#1adbff" and
//              deep "#0a4dff" the sweep and the starry frames, star "#ffd65c" }, any subset
//   copy     { title "TARGET", state "LOCKED", unit "SCAN / 01", item "ITEM", badge ["SYSTEM", "READY"] }
//   log      lines of the terminal page behind everything
//   letters  "GO"
// ctx.shot
//   hud      "targets" (default), "sweep" or "letters"
//   targets  [{ anchor, label, sub, hits, view, box }]. hits: [frame it cuts in, frames it locks on again...], by default every
//            target gets an even share of the shot. view: { az, el, roll (degrees), d (metres), fov, x, y (where the anchor
//            lands, -1..1), push (metres the lens closes in) }. box: side of the reticle in 1080-space
//   sweep    [first, last] frame of the sweep, by default 0.17 and 0.58 of the shot
//   letters  two characters, lettersAt: frame they slam in. Either of them lets a "sweep" shot run on into the letters
//   variant  "base" or "alt" (default), the outfit in "targets" and "letters"
//   view     for "sweep" and "letters": overrides of their lens, the same fields as in a target
//   under    true puts the words behind the subject
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, ramp, smooth, hash, DEG } = H.math, { LIB } = H.GLSL;

  const LOG = [
    "> BOOT /CORE/VISION .................. OK", "SENSOR ARRAY ..................... ONLINE", "LINK 01 .......................... STABLE", "LINK 02 .......................... STABLE",
    "CALIBRATE AXIS X/Y/Z ................. OK", "SAMPLE RATE 48000 / DEPTH 24", "> LOAD PROFILE.DAT --FORCE", "  MESH.BIN   9216 TRIS ............ READY",
    "  RIG.BIN      15 NODES ........... READY", "  SURFACE.BIN   6 SLOTS ........... READY", "  CACHE ........................... FLUSH", "WARN: DRIFT 0.0021 ABOVE NOMINAL",
    "WARN: DRIFT 0.0014 ABOVE NOMINAL", "DRIFT CORRECTED", "> TRACK --ALL --LOCK", "  [##########..........]  50%", "  [################....]  80%", "  [####################] 100%",
    "ANCHOR 01 ....................... TRACKED", "ANCHOR 02 ....................... TRACKED", "ANCHOR 03 ....................... TRACKED", "FRAME BUDGET .................. 16.667 MS",
    "OCCLUSION ........................ NONE", "> SCAN --STAGE 2 --VERBOSE", "  0040  4F 1A 88 C0 00 7E 21 10", "  0048  7C 3D 02 91 5B 0E 44 04", "  0050  00 C1 6F 2E 66 6C 75 78",
    "SILHOUETTE BUFFER ................. READY", "PIXEL SORT ........................ ARMED", "OUTPUT ........................... LOCKED",
  ];

  // ================================================================ shaders
  const LINE = "float band(float e, float a, float b){ return smoothstep(a - .8, a + .8, e) * (1. - smoothstep(b - .8, b + .8, e)); }";
  // The sweep: 0 at the soles, 1 above the crown, one front, slightly diagonal, a staircase of blocks.
  const FRONT = `
    uniform vec2 span; uniform float prog;
    float front(vec2 q, float block){
      vec2 c = (q + .5) * block; float s = (span.x - c.y) / (span.x - span.y);
      return s * .84 + .08 + (c.x - 540.) * .00022 + .012 * sin(floor(q.x / 2.) * .9) + .012 * (h2(q) - .5);
    }`;

  const BACK = LIB + LINE + `
    uniform sampler2D page, badge, halo, under; uniform vec3 field, hot, ink, gold; uniform float tick, smear, scroll, wall, flip, wash, aura, nimbus, zoom; uniform vec2 core, star; uniform vec4 calm;
    float needle(vec2 d, float L){ float a = abs(d.x) / L, h = 9. * (1. - a); return a < 1. ? smoothstep(h + .9, h - .9, abs(d.y)) : 0.; }
    void main(){
      vec2 p = P, q = p; vec3 col = field;
      // the terminal page; on the white-hot frames it tears into columns
      if (smear > 0.) { q.x = (floor(p.x / 120.) + h1(floor(p.x / 120.) + tick)) * 120.; q.y += floor(h1(floor(p.x / 120.) + 9.) * 40.) * 17.; }
      float print = texture2D(page, vec2(q.x / 1080., 1. - (q.y + scroll) / 1088.)).r;
      float block = step(p.x, 596.) * step(p.y, 520.) * step(p.x, h1(floor((p.y + scroll) / 17.)) * 420. + 190.);
      vec2 edge = min(p - calm.xy, calm.zw - p); float quiet = smoothstep(-6., 26., min(edge.x, edge.y)); // words stand on a field without print
      col = mix(col, field * .82, block * .55);
      col = mix(col, field * .455, print * (.8 + smear * .2) * (1. - .92 * quiet));
      col = mix(col, field * .91, quiet * .55);
      #ifdef WALL
        const float S = 164.;
        vec2 r = vec2(1.7320508 * S, S), o = p + vec2(47., 20.), a = mod(o, r) - r * .5, b = mod(o - r * .5, r) - r * .5;
        vec2 g = dot(a, a) < dot(b, b) ? a : b, id = floor((o - g) / (r * .5) + .5), at = p - g, u = abs(g);
        float e = S * .5 - max(u.y, u.y * .5 + u.x * .8660254), n = h2(id), away = length((at - vec2(540., 560.)) / vec2(1., 1.1));
        float on = wall * 1.5 - (.62 * n + .38 * (1. - at.x / 1080.)), rim = band(e, 2.5, 8.), inner = band(e, 14., 16.5);
        float full = step(.16, on) * step(.09, h1(n * 77. + floor(tick / 6.) * .37));
        vec3 cell = mix(mix(field * .142, field * .57, rim), field * .376, inner);
        cell = mix(cell, hot * .93, texture2D(badge, vec2(.5 + g.x / 190., .5 - g.y / 165.)).r * (.72 + .28 * step(.5, h1(n * 31. + floor(tick / 4.)))));
        col = mix(col, mix(mix(col, field * .41, rim + inner * .5), cell, full), step(0., on));
        col = mix(col, field * 1.02, smoothstep(.02, .5, texture2D(halo, v).a) * aura);
        // the payoff: the cells behind the subject flip to the clean, hot colour, ring by ring
        float lit = step(away, flip), wave = step(flip - 120., away) * lit * wash;
        vec3 clean = mix(mix(hot, hot * .72, smoothstep(120., 760., away * .925)), hot * .52, rim * .75);
        col = mix(col, mix(clean, mix(hot, ink, .8), wave * .75), lit);
        float far = length(p - core) / zoom; col = mix(col, ink, nimbus * (band(far, 392., 398.) + .55 * band(far, 412., 414.5)));
        if (star.x > 0.) { float c = cos(star.y), s = sin(star.y); vec2 d = p - core; d = vec2(c * d.x + s * d.y, c * d.y - s * d.x); col = mix(col, gold, max(needle(d, star.x), needle(d.yx, star.x * 1.15))); }
      #endif
      vec4 t = texture2D(under, v);
      gl_FragColor = vec4(col * (1. - t.a) + t.rgb, 1.);
    }`;

  // The subject: starry silhouette, white-hot, lit, and the sweep from picture a to picture b.
  const BODY = LIB + FRONT + `
    uniform sampler2D a, b, halo; uniform vec3 field, ink, cold, deep; uniform float starry, white, slice, tick, dim, sweep, gain, rim, line;
    // a contour just outside the subject; hairline seams inside do not count
    float outline(vec2 u, float r){
      vec2 o = vec2(r, r * .7071) / 1080.;
      vec4 s = vec4(texture2D(a, u + vec2(o.x, 0.)).a, texture2D(a, u - vec2(o.x, 0.)).a, texture2D(a, u + vec2(0., o.x)).a, texture2D(a, u - vec2(0., o.x)).a);
      vec4 t = vec4(texture2D(a, u + o.yy).a, texture2D(a, u - o.yy).a, texture2D(a, u + vec2(o.y, -o.y)).a, texture2D(a, u + vec2(-o.y, o.y)).a);
      vec4 hi = max(s, t), lo = min(s, t);
      return min(max(max(hi.x, hi.y), max(hi.z, hi.w)), 1.) * step(min(min(lo.x, lo.y), min(lo.z, lo.w)), .1);
    }
    void main(){
      vec2 p = P, u = v; vec4 col;
      if (slice > 0.) { float row = floor(p.y / 27.); if (h1(row * 3.1 + tick) < slice) u.x += (h1(row + tick * 5.) - .5) * .7 * slice; }
      vec2 q = floor(p / 20.); float d = prog - front(q, 20.), show = sweep * step(0., d), near = sweep * smoothstep(.07, .01, abs(d));
      if (near > 0. && h2(q + 3.) < near) { u = (q + .5) * 20. / 1080.; u.y = 1. - u.y; } // blocks near the front drop to one sample
      vec4 t = show > .5 ? texture2D(b, u) : texture2D(a, u);
      float m = min(t.a, 1.), hal = texture2D(halo, u).a; if (hal < .002 && m < .002) discard;
      vec3 c = t.rgb / max(t.a, .02);
      if (starry > .5) {
        float lum = dot(tone(c), vec3(.3, .55, .15)), w = sin(p.x * .0068 - p.y * .0105 + tick * .09) + .6 * sin(p.x * .013 + p.y * .006 + 2. - tick * .06);
        vec3 k = mix(deep, mix(deep, cold, .7), smoothstep(-1.1, 1.2, w + (lum - .45) * 1.5));
        col = vec4(mix(k, mix(cold, ink, .4), smoothstep(.62, .25, hal) * .55), 1.) * m;
      } else if (white > .5) { // lit surfaces burn white, folds stay dark, a white rim holds the outline
        float lum = dot(tone(c * gain * 1.5), vec3(.3, .55, .15));
        vec3 k = mix(field * .3, mix(field, ink, .13), smoothstep(.07, .40, lum)); k = mix(k, mix(field, ink, .68), smoothstep(.38, .62, lum));
        col = vec4(mix(k, ink, max(smoothstep(.60, .86, lum), smoothstep(.52, .24, hal) * .8)), 1.) * m;
      } else {
        vec3 k = tone(c * gain); k = mix(k, k * k * (3. - 2. * k), .85);
        float dark = dim * (1. - show);
        k = mix(k, k * (field * .26 + .03) + field * .05, dark); k += mix(field, ink, .84) * smoothstep(.64, .26, hal) * rim * (1. - dark);
        col = vec4(k, 1.) * m;
      }
      if (line > 0. && m < 1.) col += vec4(ink, 1.) * outline(u, line) * (1. - m);
      if (sweep > 0.) { // a hard front with a short tail over the part just revealed
        float j = h2(q + floor(tick / 2.) * 7.), e = d > 0. ? 1. - d / .062 : 1. + d / .02;
        vec3 k = d < 0. ? deep : e > .84 ? mix(cold, ink, .86) : e > .62 ? cold : e > .36 ? mix(deep, cold, .45) : deep * .9;
        vec2 cu = (q + .5) * 20. / 1080.; cu.y = 1. - cu.y;
        float over = min(step(.12, max(texture2D(a, cu).a, texture2D(b, cu).a)) + step(.10, texture2D(halo, cu).a) * step(.72, j), 1.) * step(d > 0. ? j * .55 - .02 : j, e);
        col = mix(col, vec4(k, 1.), over);
        float g = exp(-abs(d) * 26.) * smoothstep(0., .45, hal) * (1. - over); col = vec4(col.rgb + deep * g * .8, max(col.a, g * .8));
      }
      gl_FragColor = col;
    }`;

  // Four-point stars. kind 0 lives inside the silhouette, 1 grows spikes on its edge, 2 sparkles round it.
  const HASH = LIB.slice(LIB.indexOf("float h1"), LIB.indexOf("float vn"));
  const STAR_VS = HASH + `
    attribute vec4 a; attribute vec2 k; uniform sampler2D tex; uniform vec3 amp; uniform float tick, px, age; varying vec2 q; varying float w;
    float M(vec2 u){ return texture2D(tex, u).a; }
    void main(){
      vec2 c = a.xy, o; float on = 0., s = 0., kind = k.x;
      if (kind < .5) {
        on = step(.4, M(c)); s = (5. + 36. * pow(a.w, 5.)) * (.55 + .45 * sin(tick * .55 + a.z * 40.)) * amp.x;
      } else if (kind < 1.5) {
        o = vec2(9. / 1080., 0.); vec4 m = vec4(M(c + o), M(c - o), M(c + o.yx), M(c - o.yx));
        on = step(.4, max(max(m.x, m.y), max(m.z, m.w)) - min(min(m.x, m.y), min(m.z, m.w))); s = (13. + 26. * a.z + 74. * pow(a.w, 9.)) * amp.y;
      } else {
        o = vec2((34. + 40. * a.z) / 1080., 0.);
        on = step(M(c), .1) * step(.4, max(max(M(c + o), M(c - o)), max(M(c + o.yx), M(c - o.yx)))) * step(h1(a.z * 91. + floor(tick / 3.)), .35 + .65 * amp.z);
        c.y += age * (.0004 + .0011 * a.w); s = (4. + 9. * a.z + 26. * pow(a.w, 3.)) * amp.z * (.7 + .3 * sin(tick * .9 + a.z * 50.));
      }
      q = position.xy; w = 1.3 / max(s * px, .5);
      gl_Position = on * s > .8 ? vec4(c * 2. - 1. + position.xy * vec2(1., k.y) * s / 540., 0., 1.) : vec4(2., 2., 2., 1.);
    }`;
  const STAR_FS = "varying vec2 q; varying float w; uniform vec3 ink; void main(){ float m = smoothstep(1. + w, 1. - w, pow(abs(q.x), .44) + pow(abs(q.y), .44)); if (m < .01) discard; gl_FragColor = vec4(ink, 1.) * m; }";

  // Chips off the sweep front. They ride up with it for a few frames.
  const CHIP_VS = HASH + FRONT + `
    attribute vec4 a, b; uniform sampler2D old, fresh; uniform float rate; uniform vec4 box; varying vec2 q; varying vec3 s;
    void main(){
      vec2 c = mix(box.xy, box.zw, a.xy), u = vec2(c.x, 1080. - c.y) / 1080.;
      float age = (prog - front(floor(c / 20.), 20.)) * rate, life = .035 + .055 * b.y; // seconds
      float on = step(0., age) * step(age, life) * step(.4, max(texture2D(old, u).a, texture2D(fresh, u).a));
      c = floor((c + vec2((b.z - .5) * 46., -(40. + 90. * a.z)) * (age / life)) / 5.) * 5.;
      float r = floor(mix(5., 11., a.w * a.w) * (1. - .45 * step(.6, age / life)));
      q = position.xy * r; s = vec3(r, step(.6, fract(a.w * 17.3)), step(.5, fract(b.z * 9.7)));
      gl_Position = on > .5 ? vec4((c + position.xy * r) / 540. * vec2(1., -1.) + vec2(-1., 1.), 0., 1.) : vec4(2., 2., 2., 1.);
    }`;
  const CHIP_FS = "varying vec2 q; varying vec3 s; uniform vec3 ink, cold; void main(){ vec2 d = abs(q); if (max(d.x, d.y) < s.x - 4. && s.y < .5) discard; gl_FragColor = vec4(mix(ink, cold, s.z), 1.); }";

  const SHEET = "varying vec2 v; uniform sampler2D tex; void main(){ gl_FragColor = texture2D(tex, v); }"; // premultiplied, laid over the picture
  // Two fields of 400 x 920, centred at (260, 540) and (820, 540). Inside a letter the picture is its own negative.
  const TURN = LIB + `
    uniform sampler2D tex, word; uniform float zoom;
    void main(){
      vec2 p = P; float e = step(540., p.x); vec2 q = (p - vec2(mix(260., 820., e), 540.)) / (vec2(400., 920.) * zoom) + .5;
      float on = texture2D(word, vec2((clamp(q.x, .002, .998) + e) * .5, 1. - q.y)).r * step(0., min(q.x, q.y)) * step(max(q.x, q.y), 1.);
      vec3 c = clamp(texture2D(tex, v).rgb, 0., 1.); gl_FragColor = vec4(mix(c, 1. - c, on), 1.);
    }`;

  // ================================================================ the HUD, drawn in 1080-space with y down
  const pad = (v, n = 2) => String(v).padStart(n, "0");
  const timecode = (f) => `${pad(Math.floor(f / 60))}:${pad(f % 60)}`;

  function pen(g, INK, FIELD) {
    const rect = (x, y, w, h, ink = INK, a = 1) => { g.globalAlpha = a; g.fillStyle = ink; g.fillRect(x, y, w, h); g.globalAlpha = 1; };
    const frame = (x, y, w, h, s = 3) => { rect(x, y, w, s); rect(x, y + h - s, w, s); rect(x, y + s, s, h - 2 * s); rect(x + w - s, y + s, s, h - 2 * s); };
    const line = (x0, y0, x1, y1, s = 3) => { g.strokeStyle = INK; g.lineWidth = s; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
    const text = (s, x, y, px, ink = INK, o) => { g.fillStyle = ink; return H.Type.drawText(g, s, x, y, px, o); };
    // Numerals as the outline of their pixels.
    function ghost(s, x, y, px, a) {
      const k = px / H.Type.EM; g.globalAlpha = a; g.strokeStyle = INK; g.lineWidth = 3; g.beginPath();
      [...s].forEach((ch, n) => {
        const { on } = H.Type.glyph(ch), X = (i) => x + (n * H.Type.ADV + i) * k, Y = (j) => y - (j - 1) * k;
        const seg = (i0, j0, i1, j1) => { g.moveTo(X(i0), Y(j0)); g.lineTo(X(i1), Y(j1)); };
        for (let j = 0; j < H.Type.ROWS; j++) for (let i = 0; i < H.Type.ADV; i++) if (on(i, j)) {
          if (!on(i - 1, j)) seg(i, j, i, j + 1); if (!on(i + 1, j)) seg(i + 1, j, i + 1, j + 1);
          if (!on(i, j - 1)) seg(i, j, i + 1, j); if (!on(i, j + 1)) seg(i, j + 1, i + 1, j + 1);
        }
      });
      g.stroke(); g.globalAlpha = 1;
    }
    function grid(x, y, cols, rows, s = 24) {
      rect(x, y, cols * s, rows * s);
      for (let i = 1; i < cols; i++) rect(x + i * s - 1, y, 2, rows * s, FIELD);
      for (let i = 1; i < rows; i++) rect(x, y + i * s - 1, cols * s, 2, FIELD);
    }
    function barcode(x, y, w, h, seed) {
      for (let X = 0, i = 0; X < w; i++) { const b = 2 + Math.floor(hash(seed * 31 + i) * 3) * 2; if (X + b <= w) rect(x + X, y, b, h); X += b + 2 + Math.floor(hash(seed * 57 + i + 0.5) * 3) * 2; }
    }
    return { rect, frame, line, text, ghost, grid, barcode };
  }

  // Lens and reticle that suit a part of the body: [anchor, view, side of the box, how far below the anchor its middle is,
  // as a share of the side]. Right-hand anchors get the mirrored lens of the left-hand ones.
  const PARTS = [
    [/^foot/, { az: 40, el: 7, d: 4.3, roll: -30, x: -0.12, y: -0.08, push: 0.35 }, 270, 0],
    [/^(hand|wrist)/, { az: 16, el: 3, d: 3.3, roll: -24, x: -0.09, y: 0.08, push: 0.25 }, 290, 0],
    [/^crown/, { az: 9, el: -5, d: 4.1, roll: -7, x: 0.16, y: 0.42, push: 0.3 }, 440, 0.38],
    [/^head/, { az: 9, el: -5, d: 4.1, roll: -7, x: 0.16, y: 0.1, push: 0.3 }, 440, 0],
    [/./, { az: -24, el: 4, d: 4.6, roll: 8, x: 0.1, y: 0, push: 0.3 }, 400, 0],
  ];
  const DEFAULTS = [{ anchor: "footL", label: "BASE", sub: "GROUND / CONTACT" }, { anchor: "wristR", label: "GRIP", sub: "JOINT / LOAD" }, { anchor: "crown", label: "OPTICS", sub: "SENSOR / ARRAY" }];
  const NEAR = 10; // metres between lens and subject in the sweep, at the moment of the flip
  const PANELS = [[700, 330, 12, 3], [40, 654, 8, 3], [860, 330, 6, 5], [930, 560, 4, 7], [60, 300, 3, 8], [760, 420, 3, 9], [40, 560, 9, 4], [820, 610, 7, 4], [900, 700, 5, 3]]; // x, y, columns, rows

  // ================================================================ effect
  function createHudCutin({ THREE, renderer, scene, size = 1080, passes, subject, type, colors, copy, log = LOG, letters = "GO" } = {}) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size }), tmp = new THREE.Vector3();
    const css = { field: "#e0001b", hot: "#ff0e2b", line: "#ffffff", front: "#1adbff", deep: "#0a4dff", star: "#ffd65c", ...colors }, say = { title: "TARGET", state: "LOCKED", unit: "SCAN / 01", item: "ITEM", badge: ["SYSTEM", "READY"], ...copy };
    const rgb = (c) => new THREE.Color(c).toArray(), field = rgb(css.field), hot = rgb(css.hot), ink = rgb(css.line), cold = rgb(css.front), deep = rgb(css.deep);

    // ---- drawn once
    const page = X.canvas(1080, 1088, (g) => {
      const rnd = H.mulberry32(0x4d50);
      for (let i = 0; i < 64; i++) {
        const y = i * 17 + 13; H.Type.drawText(g, `${pad(400 + i * 7, 5)} ${log[i % log.length]}`, 14, y, 15);
        if (rnd() < 0.86) H.Type.drawText(g, `${(0x7ff000 + Math.floor(rnd() * 4095)).toString(16).toUpperCase()}  ${log[(i * 7 + 3) % log.length].trim().slice(0, 40)}`, 610, y, 15);
      }
    });
    page.wrapT = THREE.RepeatWrapping;
    const badge = X.canvas(570, 495, (g, w) => { // the print of one hexagon, three times its size
      const tri = (y, s) => { g.beginPath(); g.moveTo(w / 2, y); g.lineTo(w / 2 + 48, y + 70 * s); g.lineTo(w / 2 - 48, y + 70 * s); g.fill(); };
      const px = Math.min(66, 440 / (Math.max(...say.badge.map((s) => s.length)) * 0.6));
      tri(78, 1); tri(417, -1); say.badge.forEach((s, i) => H.Type.drawText(g, s, w / 2, 236 + i * 68, px, { align: "center" })); g.fillRect(w / 2 - 190, 248, 380, 4);
      g.fillStyle = "#000"; H.Type.drawText(g, "!", w / 2 + 1, 143, 50, { align: "center" });
    }, { mip: true });
    const words = new Map();
    function lettering(s) { // each letter stretched to its half
      if (!words.has(s)) words.set(s, X.canvas(800, 920, (g) => [...s].slice(0, 2).forEach((c, n) => {
        const { w, h, cell } = H.Type.bits(c); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (cell[j * w + i]) g.fillRect(n * 400 + (i * 400) / w, 920 - ((j + 1) * 920) / h, 400 / w + 0.5, 920 / h + 0.5);
      })));
      return words.get(s);
    }

    // ---- redrawn every frame. Kept on the CPU: a canvas that moves between CPU and GPU changes its edges on the way.
    const [under, over] = [0, 1].map(() => {
      const c = document.createElement("canvas"); c.width = c.height = size;
      const texture = new THREE.CanvasTexture(c); texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter; texture.premultiplyAlpha = true;
      const g = c.getContext("2d", { willReadFrequently: true });
      return { g, texture, ...pen(g, css.line, css.field) };
    });

    const rt = { base: X.msaa(), alt: X.msaa(), type: X.target(), picture: X.target(size, { type: "byte" }), halo: X.target(Math.round(size / 8)), swap: X.target(Math.round(size / 8)) };
    const solid = X.solid(), span = [980, 100], back = { page, badge, halo: rt.halo.texture, under: under.texture, field, hot, ink, gold: rgb(css.star), tick: 0, smear: 0, scroll: 0, wall: 0, flip: 0, wash: 0, aura: 0, nimbus: 0, zoom: 1, core: [540, 400], star: [0, 0], calm: [0, 0, -99, -99] };
    const M = {
      page: X.material(BACK, back, solid), wall: X.material(BACK, back, { ...solid, defines: { WALL: 1 } }),
      body: X.material(BODY, { a: null, b: rt.alt.texture, halo: rt.halo.texture, field, ink, cold, deep, span, prog: 0, starry: 0, white: 0, slice: 0, tick: 0, dim: 0, sweep: 0, gain: 1, rim: 0, line: 0 }),
      sheet: X.material(SHEET, { tex: null }), turn: X.material(TURN, { tex: rt.picture.texture, word: null, zoom: 1 }, solid),
    };

    // ---- sprites
    function sprites(attributes, count, vertexShader, fragmentShader, uniforms) {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      Object.keys(attributes).forEach((k) => g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(attributes[k]), attributes[k].length / count)));
      g.instanceCount = count;
      const m = new THREE.Mesh(g, X.material(fragmentShader, uniforms, { vertexShader, side: THREE.DoubleSide })); m.frustumCulled = false;
      return m;
    }
    const rnd = H.mulberry32(0x57a2), a = [], k = [], four = (n) => Array.from({ length: n * 4 }, () => rnd());
    [17, 40, 26].forEach((n, kind) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { a.push((x + rnd()) / n, (y + rnd()) / n, rnd(), rnd()); k.push(kind, kind === 1 ? 0.7 + rnd() * 0.9 : 1); } }); // jittered grids: even cover, no clumps
    const stars = sprites({ a, k }, k.length / 2, STAR_VS, STAR_FS, { tex: rt.alt.texture, amp: [0, 0, 0], tick: 0, px: size / 1080, age: 0, ink });
    const chips = sprites({ a: four(320), b: four(320) }, 320, CHIP_VS, CHIP_FS, { old: rt.base.texture, fresh: rt.alt.texture, rate: 0.55, box: [200, 100, 880, 980], span, prog: 0, ink, cold });

    // ================================================================ timing
    const mode = (shot) => shot.hud || "targets";
    function targetsOf({ shot, n }) {
      const list = shot.targets || DEFAULTS, cuts = list.map((t, i) => {
        const mirror = /R$/.test(t.anchor) ? -1 : 1, [, lens, box, drop] = PARTS.find(([re]) => re.test(t.anchor)), hits = t.hits || [Math.round((i * n) / list.length)];
        return { label: t.anchor.toUpperCase(), sub: "", box, ...t, drop, free: mirror > 0 && /^(foot|hand|wrist)/.test(t.anchor), i, of: list.length, hits, a: hits[0], view: { fov: 32, ...lens, az: lens.az * mirror, roll: lens.roll * mirror, x: lens.x * mirror, ...t.view } };
      }).sort((p, q) => p.a - q.a);
      cuts.forEach((c, i) => { c.b = i + 1 < cuts.length ? cuts[i + 1].a : n; });
      return cuts;
    }
    const targetAt = (ctx) => { const cuts = targetsOf(ctx); return cuts.filter((c) => c.a <= ctx.k).pop() || { ...cuts[0], a: 0 }; };
    // Frames of a sweep shot: a, b the sweep; two white-hot frames from b on; at: the letters, never for a sweep without them.
    function sweepOf({ shot, n }) {
      if (mode(shot) === "letters") return { a: -99, b: -40, at: shot.lettersAt || 0, spelled: true };
      const [a, b] = shot.sweep || [Math.round(n * 0.17), Math.round(n * 0.58)], spelled = shot.letters !== undefined || shot.lettersAt !== undefined;
      return { a, b, spelled, at: !spelled ? Infinity : shot.lettersAt === undefined ? Math.min(n - 8, b + 6) : shot.lettersAt };
    }
    // The lens comes closer during the sweep, steps in on the white frames and springs back within five, to leave room for the letters.
    function distance({ k, n }, { a: from, b, at, spelled }) {
      const rest = NEAR / (spelled ? 0.8 : 0.93), u = clamp(k / b), push = at < Infinity ? Math.max(at, b + 8) : b + 8;
      if (k < b) return lerp(NEAR * 1.12, NEAR * 1.06, u * (2 - u));
      return lerp(rest, NEAR, Math.pow(1 - ramp(k, b, b + 5), 3)) - 0.6 * smooth(ramp(k, push, Math.max(n, push + 1)));
    }

    // ================================================================ camera
    function shoot(camera, at, face, { az, el, d, fov, roll = 0, x = 0, y = 0 }) {
      const A = face + clamp(az, -70, 70) * DEG, E = el * DEG, h = d * Math.tan((fov * DEG) / 2);
      camera.position.set(at.x + d * Math.sin(A) * Math.cos(E), Math.max(0.12, at.y + d * Math.sin(E)), at.z + d * Math.cos(A) * Math.cos(E));
      camera.up.set(0, 1, 0); camera.lookAt(at); camera.rotateZ(roll * DEG);
      camera.translateX(-x * h); camera.translateY(-y * h);
      Object.assign(camera, { fov, aspect: 1, near: 0.1, far: 200 }); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    }
    function applyCamera(ctx, state, camera) {
      if (mode(ctx.shot) === "targets") {
        const c = targetAt(ctx), u = clamp((ctx.k - c.a) / (c.b - c.a)), V = c.view;
        const again = c.hits.slice(1).reduce((s, x) => s + (ctx.k >= x ? 1 - Math.exp(-(ctx.k - x + 1) / 1.6) : 0), 0); // every new lock steps in
        shoot(camera, tmp.copy(state.anchors[c.anchor]), state.heading, { ...V, d: V.d - V.push * (1 - Math.pow(1 - u, 2.2)) - V.d * 0.07 * again });
      } else {
        const s = sweepOf(ctx); tmp.set(state.pos.x, 2.95 + state.pos.y, state.pos.z);
        shoot(camera, tmp, state.heading, { az: 0, el: ctx.k < s.b ? -6 : -7, d: distance(ctx, s), fov: 34, ...ctx.shot.view });
      }
    }

    // ================================================================ targets
    const timer = (f) => { const t = timecode(f - (f % 2)); over.rect(28, 20, 184, 60, css.field); [0, 2.5].forEach((d) => over.text(t, 42 + d, 67, 50)); };
    const apart = ([x, y, w, h], [X, Y, W, Hh]) => x + w < X || X + W < x || y + h < Y || Y + Hh < y;

    function drawTargets(ctx, state, camera, target, calm) {
      const { f, k: at } = ctx, c = targetAt(ctx), j = at - c.a, starry = j < 3, white = !starry && j < 5, r = j - 5;
      const since = at - c.hits.filter((x) => x <= at).pop(), age = Math.min(since, Math.max(r, 0));
      const lock = since < 2 ? 1.5 : since < 4 ? 1.2 : 1, side = c.box * lock, [cx, cy] = X.project(state.anchors[c.anchor], camera), x = cx - side / 2, y = cy - side / 2 + c.drop * c.box;

      // ---- behind the subject
      under.ghost(timecode(f - (f % 2)), -16, 760, 420, 0.4);
      const box = [x - 20, y - 60, side + 40, side + 120], words_ = [calm[0], calm[1], calm[2] - calm[0], calm[3] - calm[1]];
      const free = PANELS.filter((p) => { const q = [p[0], p[1], p[2] * 24, p[3] * 24]; return apart(q, box) && apart(q, words_); });
      if (free.length) under.grid(...free[Math.floor(j / 4 + c.i * 2) % free.length]);
      if (white) for (let i = 0; i < 6; i++) under.rect(380 + hash(f + i * 3) * 560, 250 + hash(f * 2 + i) * 480, 120 + hash(i + f * 5) * 260, 4 + Math.floor(hash(i * 7 + f) * 3) * 6, css.line, i % 3 ? 0.8 : 0.45);

      // ---- before the subject. A limb comes in from its own side of the body, the item block stands on the other one
      const O = over; timer(f);
      O.barcode(250, 36, 132, 44, c.i * 11 + 1); O.barcode(404, 36, 196, 44, c.i * 11 + 2); O.text(say.unit, 250, 106, 20); O.text(`F${pad(f, 4)}`, 600, 106, 20, css.line, { align: "right" });
      O.frame(x, y, side, side); [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, w]) => { const X0 = x + u * side, Y0 = y + w * side; O.rect(u ? X0 - 34 : X0, w ? Y0 - 9 : Y0, 34, 9); O.rect(u ? X0 - 9 : X0, w ? Y0 - 34 : Y0, 9, 34); });
      const [bx, by, bw, bh] = [700, 36, 340, 118]; // callout: a bar that fills, then what it has to say
      O.line(bx, by + bh, x + side, y); O.rect(bx, by, bw, bh, css.field); O.frame(bx, by, bw, bh, 4);
      const fit = (s, px) => Math.min(px, (bw - 40) / (s.length * 0.6));
      if (starry) O.rect(bx, by, (bw * (j + 1)) / 3, bh);
      else { O.rect(bx, by, bw, 70); O.text(say.title, bx + bw / 2, by + 54, fit(say.title, 54), css.field, { align: "center" }); O.text(say.state, bx + bw / 2, by + 106, fit(say.state, 38), css.line, { align: "center" }); }
      const [ix, iy] = c.free ? [752, 200] : [40, 150], full = starry ? 0 : clamp(3 + r * 2, 3, 12);
      O.text(`${say.item} ${pad(c.i + 1)}`, ix, iy, 22); O.text(c.sub, ix, iy + 28, 22);
      for (let i = 0; i < 12; i++) if (i < full) O.rect(ix + i * 24, iy + 42, 18, 16); else O.frame(ix + i * 24, iy + 42, 18, 16, 2);
      if (r >= 0) { // the name of the part, under the reticle unless words or the edge are in the way
        const w = c.label.length * 18 + 24, low = y + side + 10, Y = low + 38 > 1050 || !apart([x, low, w + 70, 38], words_) ? y - 48 : low;
        O.rect(x + w, Y, 74, 38, css.field); O.rect(x, Y, w, 38); O.text(c.label, x + 12, Y + 29, 30, css.field); O.text(`${c.i + 1}/${c.of}`, x + w + 12, Y + 29, 30);
      }

      X.blur(rt.alt, rt.halo, rt.swap, 0.9);
      paint(ctx, target, M.page, { smear: white ? 1 : 0, calm }, { a: rt.alt.texture, starry: starry ? 1 : 0, white: white ? 1 : 0, slice: j < 2 ? 0.75 - 0.25 * j : 0, dim: 0, sweep: 0, gain: 0.92, rim: 0.35, line: 0 },
        { age, amp: starry ? [1, 0, 0] : white ? [0, 0.42, 0] : [0, 0, 0.32 + 0.9 * Math.exp(-age / 4)] });
    }

    // ================================================================ sweep and letters
    function drawSweep(ctx, state, camera, target, s) {
      const { k: at } = ctx, hit = at - s.b, done = hit >= 0, white = done && hit < 2, sweeping = at >= s.a && !done, zoom = NEAR / distance(ctx, s);
      const all = Object.values(state.anchors).map((p) => X.project(p, camera)), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), foot = Math.max(...ys) + 26, top = Math.min(...ys) - 40, prog = lerp(-0.02, 1.13, (at - s.a) / (s.b - s.a));
      if (!done) timer(ctx.f);
      X.blur(at < s.a ? rt.base : rt.alt, rt.halo, rt.swap, done ? 0.9 : 1.5);
      const first = ctx.f - at; // the wall is at rest before the hold begins
      paint(ctx, target, M.wall, { smear: 0, calm: [0, 0, -99, -99], tick: Math.min(ctx.f, first + s.b + 6), wall: ramp(at, s.a - 12, s.a + 20), flip: done ? Math.min(1100, 180 + hit * 165) : 0, wash: done ? Math.exp(-hit / 3) : 1, nimbus: done ? smooth(ramp(hit, 0, 5)) : 0, zoom, core: X.project(state.anchors.heart, camera), aura: done ? 0 : 0.85, star: done && hit < 7 ? [(560 * Math.pow(1 - hit / 7, 0.7) + 80) * zoom, 16 * Math.exp(-hit / 3) * DEG] : [0, 0] },
        { a: (done ? rt.alt : rt.base).texture, starry: 0, white: white ? 1 : 0, slice: at < 5 && !done ? 0.4 : 0, dim: done ? 0 : ramp(at, -3, 5), sweep: sweeping ? 1 : 0, prog, span: [foot, top], gain: 0.95, rim: done ? 0.32 + 0.6 * Math.exp(-Math.max(0, hit - 2) / 6) : 0.3, line: done ? 3 : 0 },
        { age: Math.max(0, hit - 2), amp: white ? [0, 0.42, 0] : done ? [0, 0, 1.1 * Math.exp(-hit / 7)] : [0, 0, 0] },
        sweeping && { prog, span: [foot, top], rate: (s.b - s.a) / 69, box: [Math.min(...xs) - 60, top, Math.max(...xs) + 60, foot] });
    }

    // ================================================================ frame
    // Back to front: page or wall with the lower HUD sheet, words when they stand behind, subject, sparkles, chips, words, upper sheet.
    function paint(ctx, target, ground, g, body, star, chip) {
      const worded = type && ctx.words.length, lay = (texture) => X.pass(M.sheet, target, { tex: texture });
      [under, over].forEach((s) => { s.texture.needsUpdate = true; });
      if (worded) { renderer.setRenderTarget(rt.type); renderer.setClearColor(0, 0); renderer.clear(); type.draw({ ...ctx, words: ctx.words.map((w) => (w.fit || w.zone ? w : { ...w, fit: FIT })) }, rt.type); }
      X.pass(ground, target, { tick: ctx.f, scroll: Math.floor(ctx.f / 2) * 17, ...g });
      if (worded && ctx.shot.under) lay(rt.type.texture);
      X.pass(M.body, target, { tick: ctx.f, ...body });
      if (star.amp.some((v) => v > 0)) { X.set(stars.material, { tick: ctx.f, tex: body.a, ...star }); X.drawObject(stars, target); }
      if (chip) { X.set(chips.material, chip); X.drawObject(chips, target); }
      if (worded && !ctx.shot.under) lay(rt.type.texture);
      lay(over.texture);
    }
    const FIT = [40, 1040, 800, 980];

    function render(ctx, state, camera, target) {
      const { shot, k: at } = ctx, aimed = mode(shot) === "targets", s = aimed ? null : sweepOf(ctx), spelled = !aimed && at >= s.at, to = spelled ? rt.picture : target;
      const dress = (name) => { if (subject.setVariant) subject.setVariant(name); }, model = (name, to_) => { dress(name); X.layer(scene, camera, 0, to_, { shadows: true }); };
      const rects = ctx.words.map((w) => w.fit || w.zone || FIT), calm = type && rects.length ? [Math.min(...rects.map((q) => q[0])) - 10, Math.min(...rects.map((q) => q[2])) - 20, Math.max(...rects.map((q) => q[1])) + 10, Math.max(...rects.map((q) => q[3])) + 20] : [0, 0, -99, -99];
      X.guard(scene, () => {
        [under, over].forEach(({ g }) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, size, size); g.scale(size / 1080, size / 1080); });
        if (!aimed && at < s.b) model("base", rt.base);
        if (aimed || at >= s.a) model(at < (s ? s.b : 0) ? "alt" : shot.variant || "alt", rt.alt);
        if (aimed) drawTargets(ctx, state, camera, to, calm); else drawSweep(ctx, state, camera, to, s);
        // Slammed in with two oversized frames, then it rests.
        if (spelled) X.pass(M.turn, target, { word: lettering(shot.letters || letters), zoom: [1.16, 1.06][at - s.at] || 1 });
      });
      dress("alt");
    }
    function dispose() { [under, over].forEach((s) => s.texture.dispose()); [stars, chips].forEach((m) => m.geometry.dispose()); if (own) X.dispose(); }
    return { applyCamera, render, dispose };
  }

  H.createHudCutin = createHudCutin;
})(typeof window !== "undefined" ? window : globalThis);
