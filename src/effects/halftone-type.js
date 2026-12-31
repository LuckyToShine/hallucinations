// Hallucinations: halftone type.
// Three printers for finished pictures. They need no subject and no camera, and all of them use the 45-degree dot
// screen that is locked to the frame, so a dot has one size on every word.
//
// 1. H.createHalftoneType: words with crisp pixel stairs, a solid 3 px rim, dots inside and a phosphor glow, level or
//    tilted in 3D. A word opens as a solid box of the same dots that swaps dots and gaps on every frame, then all its
//    letters stand at once: no fade, no slide, no letter by letter.
//
//      const type = H.createHalftoneType({ THREE, renderer, size, passes });
//      const score = H.createScore({ duration: 4, shots: [{ id: "a", start: 0, words: [
//        { text: "HELLO", in: 0.5, look: "press", fit: [60, 1020, 760, 980] },
//        { text: "SIDE", in: 1.5, zone: [40, 420, 80, 520], yaw: 24, tall: 1.6 }] }] });
//      type.draw(score.at(t), post.main, { ground: "dark" });
//
//    draw(ctx, target, { ground, only }): prints ctx.words over what is in target, colours multiplied by alpha.
//      ground  look of the words that name none: "dark" (white ink, default), "light" (black ink) or any look
//      only    (word) => boolean, to print some of them
//
//    Fields of a word, all optional, places in 1080-space with y down:
//      look      a name (white, black, press, crimson, hot, ice, topline, card) or { ink, gap, open, halo, cell, dot }:
//                ink = rim and dots, gap = between the dots, open = the same inside the reveal box, halo = glow, as [r, g, b] 0..1
//      fit       [left, right, top, bottom]: the largest setting in true proportion, level. Default [60, 1020, 760, 980]
//      zone      the same for a tilted word: yaw, pitch, roll in degrees, persp = tan of half its own field of view (0.5)
//      at        [0.5, 0.5]: where it sits in the room that is left over, from the left and from the top
//      stretch   true: the letters fill `fit` to the pixel          within   the whole line this word is a part of, sets its size
//      size      1080-space pixels per font pixel, not the largest  tall     1, stretch upwards
//      lines     "TWO|LINES", align 0..1                            cell, dot  16 and 5, pitch and radius of the screen
//      optical   2, font pixels between letters; null keeps cells   gaps, bold as in H.Type.layout, bold is 1
//      box       frames of the reveal box, by default 1 to 3 depending on how long the word stays
//      rundown   n: in its last n frames the word falls onto its centre line and goes dark, like a tube switched off
//
// 2. H.createInvertedWords: giant words in front of everything that turn the picture over inside their letters.
//
//      const giant = H.createInvertedWords({ THREE, renderer, size, passes });
//      // word: { text: "LOUD", in: 2, giant: [48, 1032, 256, 976] }, the rectangle its letters are stretched to
//      giant.draw(ctx, target, { lines, heart });
//
//      dim     0.58, level of the picture round the letters         colors  { paper, body, line, accent, glow }
//      lines   a createLineArt() object, drawn for this frame: the subject turns light blue with navy lines and the
//              dark ground turns white. Without it the picture is simply shown as a negative
//      heart   [x, y, size]: a red heart inside the letters         box     3, frames of the reveal box
//
// 3. H.createWatermark: a small line of cut-out dots that picks black or white ink from the picture under it.
//
//      const mark = H.createWatermark({ THREE, renderer, size, passes, text: "your.handle" });
//      mark.draw(post.main); // last, just before post.finish()
//
//      position  [540, 1044], the middle of its baseline            px      3, size of a font pixel      opacity  0.25
//
// Maps and shapes are built the first time a word is drawn and kept by content. Call H.Type.setGlyphs before that.
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, ramp, smooth, DEG } = H.math, { LIB, SCREEN } = H.GLSL;
  const { ADV, ROWS } = H.Type;
  const PAD = 0.75;        // how far a reveal box reaches past the ink, font pixels
  const HALO = 8, SUB = 4; // map of a word: margin for the glow in font pixels, texels per font pixel
  const RIM = 3;           // solid edge of every stroke, 1080-space pixels

  const grey = (v) => [v, v, v];
  const LOOKS = {
    white: { ink: grey(1), gap: [0.3, 0.36, 0.5], open: [0.07, 0.09, 0.18], halo: [0.36, 0.42, 0.52] }, // on dark
    black: { ink: [0.02, 0.02, 0.03], gap: [0.16, 0.16, 0.19], open: [0.78, 0.79, 0.82], halo: grey(0) }, // on light
    press: { ink: grey(0), gap: [0.36, 0, 0.08], open: [1, 0, 0.22], halo: [0.2, 0, 0.044] },
    crimson: { ink: [1, 0, 0.22], gap: [0.62, 0, 0.13], open: [0.08, 0, 0.003], halo: [0.22, 0, 0.05] },
    hot: { ink: grey(1), gap: [0.34, 0.006, 0.014], open: [0.34, 0.006, 0.014], halo: grey(0) }, // white over red
    ice: { ink: grey(1), gap: [0.56, 0.62, 0.66], open: [0.04, 0.05, 0.06], halo: grey(0) },
    topline: { ink: grey(1), gap: [0.52, 0.58, 0.7], open: [0.16, 0.19, 0.28], halo: [0.3, 0.36, 0.46], cell: 8, dot: 2.4 },
    card: { ink: grey(1), gap: grey(0.5), open: grey(0.12), halo: grey(0.24), cell: 8, dot: 2.4 },
  };
  function lookOf(look, base) {
    if (typeof look === "string" && !LOOKS[look]) throw new Error(`Hallucinations: no look "${look}"`);
    return typeof look === "string" ? LOOKS[look] : { ...base, ...look };
  }

  // ================================================================ shaders
  // position: x and y times w, then w, for a frame that runs -1..1. So a word lands on the same place whatever the scene camera does.
  // squash: 1, or less while the word falls onto its middle.
  const SPOT = "attribute vec2 last; varying vec2 q, far; uniform vec2 mid, squash; void main(){ q = uv; far = last; gl_Position = vec4(mix(mid * position.z, position.xy, squash), 0., position.z); }";
  // q: place in font pixels. A letter edge is exactly one screen pixel soft, at any size and tilt.
  // PAGE: pixel in 1080-space, exact on every row, so an edge that falls between two pixels never frays.
  const PAGE = "\n#define PAGE vec2(gl_FragCoord.x * side, 1080. - gl_FragCoord.y * side)\n";
  const INK = SCREEN + PAGE + `
    varying vec2 q, far; uniform sampler2D map; uniform vec2 dim; uniform float side;
    vec2 w;
    float ink1(vec2 p){ vec2 s = floor(p + .5); return texture2D(map, (s + clamp((p - s) / w, -.5, .5) / ${SUB}.) / dim).r; }
    // Least (x) and most (y) ink on a ring of r pixels round here: tells the rim inside a letter and the edge outside it.
    vec2 ring(float r){
      vec2 a = dFdx(q) * r / side, b = dFdy(q) * r / side, c = vec2(1., 0.), d[4];
      d[0] = a; d[1] = b; d[2] = (a + b) * .7; d[3] = (a - b) * .7;
      for (int i = 0; i < 4; i++) { float m = ink1(q + d[i]), n = ink1(q - d[i]); c = vec2(min(c.x, min(m, n)), max(c.y, max(m, n))); }
      return c;
    }
    void measure(){ vec2 a = dFdx(q), b = dFdy(q); w = max(sqrt(a * a + b * b), 1e-4); }`;
  const LETTERS = INK + `
    uniform vec3 ink, gap, halo; uniform vec2 dots; uniform float level;
    void main(){
      measure();
      float a = ink1(q), glow = texture2D(map, q / dim).b;
      vec3 c = mix(gap, ink, max(1. - ring(${RIM}.).x, dotScreen(PAGE, dots.y, side, dots.x)));
      gl_FragColor = vec4(c * a + halo * glow * glow * glow * glow * (1. - a), a) * level;
    }`;
  const BOX = INK + `
    uniform vec3 ink, gap; uniform vec2 dots; uniform float neg;
    void main(){
      measure();
      vec2 e = min(q, far - q) / w; float d = min(e.x, e.y), a = clamp(d + .5, 0., 1.), rim = smoothstep(${RIM}. + .6 * side, ${RIM}. - .6 * side, d * side);
      gl_FragColor = vec4(mix(gap, ink, max(rim, abs(neg - dotScreen(PAGE, dots.y, side, dots.x)))), 1.) * a;
    }`;

  // ================================================================ a word on its grid
  // Map of a word. r: ink. b: square root of the glow round it. Row 0 is the bottom.
  function inkMap(THREE, { put, w, h, bold }) {
    const cw = w + HALO * 2, ch = h + HALO * 2, W = cw * SUB, N = ch * SUB, cells = new Uint8Array(cw * ch), px = new Uint8Array(W * N * 4), ink = new Float32Array(W * N);
    put.forEach(([g, x, y]) => {
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < ADV; i++) if (g.on(i, j)) { const c = (y + j + HALO) * cw + x + i + HALO; cells.fill(1, c, c + 1 + bold); }
    });
    for (let j = 0; j < N; j++) for (let i = 0; i < W; i++) ink[j * W + i] = cells[Math.floor(j / SUB) * cw + Math.floor(i / SUB)];
    // Running mean of 2r + 1 texels along n lines of `length`; three rounds on both axes come close to a Gaussian.
    const mean = (src, r, length, step, n, jump) => {
      const out = new Float32Array(W * N);
      for (let l = 0; l < n; l++) for (let i = -r, sum = 0, o = l * jump; i < length; i++) {
        if (i + r < length) sum += src[o + (i + r) * step];
        if (i > r) sum -= src[o + (i - r - 1) * step];
        if (i >= 0) out[o + i * step] = sum / (2 * r + 1);
      }
      return out;
    };
    const blur = (src, r) => { for (let i = 0; i < 3; i++) src = mean(mean(src, r, W, 1, N, W), r, N, W, W, 1); return src; };
    const near = blur(ink, SUB), far = blur(near, SUB * 2);
    for (let k = 0; k < W * N; k++) { px[k * 4] = ink[k] * 255; px[k * 4 + 2] = Math.round(255 * Math.sqrt(0.5 * near[k] + 0.5 * far[k])); px[k * 4 + 3] = 255; }
    const texture = new THREE.DataTexture(px, W, N, THREE.RGBAFormat);
    texture.magFilter = texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true;
    return { texture, dim: [cw, ch] };
  }

  // Places a set word: one plane for the letters with their glow, then one box per line.
  function shape(THREE, T, o) {
    const rect = ([a, b, c, d]) => [[a, c], [b, c], [b, d], [a, d]], boxes = T.rows.map((r) => [r[0] - PAD, r[1] + PAD, r[2] - PAD, r[3] + PAD]);
    const persp = o.persp === undefined ? 0.5 : o.persp, turn = new THREE.Quaternion(), v = new THREE.Vector3(), [ux, uy] = o.at || [0.5, 0.5], cap = T.h - 2;
    let size = o.size, tall = o.tall || 1, x = 0, y = 0;
    const put = (p) => { const k = size / 540; v.set((p[0] - T.w / 2) * k, (p[1] - T.h / 2) * k * tall, 0).applyQuaternion(turn); return [v.x + x, v.y + y, 1 - v.z * persp]; };
    const extent = () => {
      const e = [9, -9, 9, -9];
      boxes.forEach((b) => rect(b).map(put).forEach(([X, Y, W]) => { e[0] = Math.min(e[0], X / W); e[1] = Math.max(e[1], X / W); e[2] = Math.min(e[2], Y / W); e[3] = Math.max(e[3], Y / W); }));
      return e;
    };
    if (o.zone) { // the largest size at which the tilted boxes still fit
      turn.setFromEuler(new THREE.Euler((o.pitch || 0) * DEG, (o.yaw || 0) * DEG, (o.roll || 0) * DEG));
      const [l, r, t, b] = [o.zone[0] / 540 - 1, o.zone[1] / 540 - 1, 1 - o.zone[2] / 540, 1 - o.zone[3] / 540];
      // Moving a word changes its perspective a little, so placing it takes a few rounds.
      const settle = () => { let e; for (let i = 0; i < 6; i++) { e = extent(); x += l - e[0] + ux * (r - l - e[1] + e[0]); y += t - e[3] - uy * (t - b - e[3] + e[2]); } return e; };
      let lo = 0.5, hi = 200;
      x = (l + r) / 2; y = (t + b) / 2;
      if (size === undefined) {
        for (let i = 0; i < 24; i++) { size = (lo + hi) / 2; const e = settle(); if (e[1] - e[0] <= r - l && e[3] - e[2] <= t - b) lo = size; else { hi = size; x = (l + r) / 2; y = (t + b) / 2; } }
        size = lo;
      }
      settle();
    } else {
      const [l, r, t, b] = o.fit || [60, 1020, 760, 980];
      if (o.stretch) { size = (r - l) / T.w; tall = (b - t) / cap / size; }
      if (size === undefined) size = Math.min((r - l) / (o.within ? H.Type.layout(o.within, o.set).w : T.w), (b - t) / cap / tall);
      x = (l + ux * (r - l - T.w * size) + (T.w * size) / 2) / 540 - 1;
      y = 1 - (t + uy * (b - t - cap * size * tall) + (cap * size * tall) / 2) / 540;
    }
    const pos = [], uv = [], last = [], e = extent();
    [[-HALO, T.w + HALO, -HALO, T.h + HALO], ...boxes].forEach((r) => {
      const st = rect([0, r[1] - r[0], 0, r[3] - r[2]]), P = rect(r).map(put);
      [0, 1, 2, 0, 2, 3].forEach((i) => { pos.push(...P[i]); uv.push(...st[i]); last.push(...st[2]); });
    });
    const g = new THREE.BufferGeometry(), attribute = (name, a, n) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    attribute("position", pos, 3); attribute("uv", uv, 2); attribute("last", last, 2);
    return { geometry: g, count: pos.length / 3, mid: [(e[0] + e[1]) / 2, (e[2] + e[3]) / 2] };
  }

  // What both small printers share: words by content, one mesh, one draw call per word.
  function createSetter({ THREE, renderer, size, passes }) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size }), maps = new Map(), shapes = new Map(), mesh = new THREE.Mesh();
    mesh.frustumCulled = false;
    const kept = (cache, key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
    function set(text, o) {
      const how = { optical: o.optical === undefined ? 2 : o.optical === null ? undefined : o.optical, gaps: o.gaps, bold: o.bold === undefined ? 1 : o.bold, align: o.align };
      const key = JSON.stringify([text, how]), T = () => H.Type.layout(text, how);
      const map = kept(maps, key, () => inkMap(THREE, T()));
      const place = kept(shapes, key + JSON.stringify([o.fit, o.zone, o.at, o.size, o.tall, o.stretch, o.within, o.yaw, o.pitch, o.roll, o.persp]), () => shape(THREE, T(), { ...o, set: how }));
      return { map: map.texture, dim: map.dim, ...place };
    }
    const material = (fs, u, vs = SPOT) => X.material(fs, { map: null, dim: [1, 1], side: 1080 / X.size, mid: [0, 0], squash: [1, 1], ...u }, { vertexShader: vs, side: THREE.DoubleSide, extensions: { derivatives: true } });
    // boxes: draw the reveal boxes and not the letters
    function print(m, S, boxes, target, u) {
      mesh.geometry = S.geometry; mesh.material = X.set(m, { map: S.map, dim: S.dim, mid: S.mid, ...u });
      S.geometry.setDrawRange(boxes ? 6 : 0, boxes ? S.count - 6 : 6);
      X.drawObject(mesh, target);
    }
    function dispose() { maps.forEach((m) => m.texture.dispose()); shapes.forEach((s) => s.geometry.dispose()); maps.clear(); shapes.clear(); if (own) X.dispose(); }
    return { X, set, material, print, dispose };
  }

  const boxFrames = (w, or) => { const life = w.f1 - w.f0; return w.box !== undefined ? w.box : or !== undefined ? or : life < 15 ? 1 : life < 24 ? 2 : 3; };

  // ================================================================ 1. words
  function createHalftoneType(o) {
    const S = createSetter(o), paint = { ink: [1, 1, 1], gap: [0, 0, 0], dots: [16, 5] };
    const letters = S.material(LETTERS, { ...paint, halo: [0, 0, 0], level: 1 }), box = S.material(BOX, { ...paint, neg: 0 });

    function draw(ctx, target, { ground = "dark", only } = {}) {
      const words = ctx.words.filter((w) => !w.giant && (!only || only(w)));
      if (!words.length) return;
      const base = lookOf(ground === "dark" ? "white" : ground === "light" ? "black" : ground, LOOKS.white);
      S.X.guard(null, () => words.forEach((w) => {
        const L = w.look ? lookOf(w.look, base) : base, W = S.set(w.lines || w.text, w), k = ctx.f - w.f0, boxed = k < boxFrames(w);
        const dots = [w.cell || L.cell || 16, w.dot || L.dot || 5];
        if (boxed) { S.print(box, W, true, target, { ink: L.ink, gap: L.open || L.gap, dots, neg: k % 2 }); return; }
        const u = w.rundown ? ramp(ctx.f, w.f1 - w.rundown, w.f1) : 0; // faster and faster
        S.print(letters, W, false, target, { ink: L.ink, gap: L.gap, halo: L.halo || [0, 0, 0], dots, level: Math.pow(1 - u * u, 0.73), squash: [1 + 0.06 * u * u, 1 - u * u] });
      }));
    }
    return { draw, looks: LOOKS, dispose: S.dispose };
  }

  // ================================================================ 2. giant inverted words
  const GAP = 32; // between giant letters, 1080-space pixels
  // word: r = letters or box, g = box, b = distance from them / 280.
  // lines: the line map. body: its raw buffer, which knows the surfaces that must stay empty.
  const INVERTED = LIB + SCREEN + PAGE + `
    uniform sampler2D pic, word, lines, body; uniform vec4 rect; uniform vec3 paper, skin, line, accent, glow, heart; uniform float grow, reach, neg, dim, side, mapped;
    vec4 at(vec2 p){ // the word that has just landed is a little too big, about the middle of its lower edge
      vec2 o = vec2((rect.x + rect.y) * .5, rect.w), q = o + (p - o) / grow, d = max(rect.xz - q, q - rect.yw);
      if (max(d.x, d.y) > reach) q = p;
      return texture2D(word, vec2(q.x, 1080. - q.y) / 1080.);
    }
    float hollow(vec2 u){ vec4 c = texture2D(body, u); return step(.001, c.a) * step(.925, fract(c.b)); }
    float heartShape(vec2 p){ p = vec2(abs(p.x), .42 - p.y); return p.x + p.y > 1. ? length(p - vec2(.25, .75)) - .3536 : max(-1., min(length(p - vec2(0., 1.)), length(p - .5 * max(p.x + p.y, 0.))) * sign(p.x - p.y)); }
    void main(){
      vec3 c = texture2D(pic, v).rgb; vec2 p = PAGE; vec4 w = at(p), l = texture2D(lines, v) * mapped;
      float deep = 1., d = .25 / 1080., him = max(l.b, l.r);
      for (int i = 0; i < 8; i++) { float a = float(i) * .785398; deep = min(deep, at(p + 3. * vec2(cos(a), sin(a))).r); }
      float ink = max(1. - deep, abs(neg * w.g - dotScreen(p, 5.2, side, 16.)));
      vec3 ground = c * dim, gap = mix(vec3(.46, .53, .68), vec3(.26, .31, .44), w.g);
      vec3 turned = mix(1. - c, mix(paper, paper * vec3(.9, .915, .94), smoothstep(0., .58, dot(ground, vec3(.3, .55, .15)))), mapped);
      vec3 ice = mix(skin, line, max(smoothstep(.12, .5, l.g), l.r));
      ice = mix(ice, vec3(.02, .02, .04), mapped * .25 * (hollow(v + d) + hollow(v - d) + hollow(v + vec2(d, -d)) + hollow(v + vec2(-d, d))));
      turned = mix(turned * mix(gap, vec3(1.), ink), ice * mix(mix(gap, vec3(1.), .55), vec3(1.), ink), him); // half as strong on the subject, so that it stays whole
      if (heart.z > 0.) turned = mix(turned, accent, smoothstep(.03, -.03, heartShape((p - heart.xy) / heart.z)));
      vec3 halo = glow * exp(-w.b * 280. / 15.) * (1. - .75 * him);
      gl_FragColor = vec4(mix(1. - (1. - mix(ground, c, him)) * (1. - halo), turned, w.r), 1.);
    }`;

  function giantMap(THREE, words) {
    const N = 1080, px = new Uint8Array(N * N * 4), far = new Float32Array(N * N).fill(1e6), D = Math.SQRT2;
    // Even edges give the same stairs in a 540 draft and in the final render. Row 0 of a texture is the bottom.
    const even = (v) => clamp(Math.round(v / 2) * 2, 0, N);
    const fill = (x0, x1, y0, y1, g) => { for (let y = even(y0); y < even(y1); y++) for (let x = even(x0); x < even(x1); x++) { const o = (N - 1 - y) * N + x; px[o * 4] = 255; px[o * 4 + 1] = g; far[o] = 0; } };
    words.forEach(({ text, rect: [x0, x1, y0, y1], boxed }) => {
      if (boxed) { fill(x0 - 10, x1 + 10, y0 - 10, y1 + 10, 255); return; }
      const G = [...text].map((ch) => H.Type.bits(ch)), k = (x1 - x0 - GAP * (G.length - 1)) / G.reduce((a, b) => a + b.w, 0);
      let pen = x0;
      G.forEach((b) => {
        const h = (y1 - y0) / b.h;
        for (let j = 0; j < b.h; j++) for (let i = 0; i < b.w; i++) if (b.cell[j * b.w + i]) fill(pen + i * k, pen + (i + 1) * k, y1 - (j + 1) * h, y1 - j * h, 0);
        pen += b.w * k + GAP;
      });
    });
    // Distance to the letters, in two sweeps.
    const near = (o, q, d) => { if (far[q] + d < far[o]) far[o] = far[q] + d; };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = y * N + x; if (x) near(o, o - 1, 1); if (y) { near(o, o - N, 1); if (x) near(o, o - N - 1, D); if (x < N - 1) near(o, o - N + 1, D); } }
    for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) {
      const o = y * N + x; if (x < N - 1) near(o, o + 1, 1); if (y < N - 1) { near(o, o + N, 1); if (x < N - 1) near(o, o + N + 1, D); if (x) near(o, o + N - 1, D); }
      px[o * 4 + 2] = Math.min(255, (far[o] / 280) * 255); px[o * 4 + 3] = 255;
    }
    const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat); t.needsUpdate = true; // nearest texel: hard stairs
    return t;
  }

  function createInvertedWords({ THREE, renderer, size = 1080, passes, dim = 0.58, box = 3, colors = {} }) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size }), pic = X.target(size), maps = new Map();
    const C = { paper: [0.985, 0.985, 0.99], body: [0.702, 0.859, 1], line: [0.016, 0.035, 0.19], accent: [1, 0, 0.22], glow: [0.42, 0.56, 0.78], ...colors };
    const none = X.canvas(1, 1, () => {});
    const m = X.material(INVERTED, { pic: pic.texture, word: null, lines: none, body: none, rect: [0, 0, 0, 0], paper: C.paper, skin: C.body, line: C.line, accent: C.accent, glow: C.glow, heart: [0, 0, 0], grow: 1, reach: 0, neg: 0, dim: 1, side: 1080 / size, mapped: 0 }, X.solid());

    function draw(ctx, target, { lines, heart } = {}) {
      const all = ctx.shot.words.filter((w) => w.giant), from = Math.min(...all.map((w) => w.f0)), to = Math.max(...all.map((w) => w.f1)), f = ctx.f;
      if (f < from || f >= to || !all.length) return; // between two giant words the picture stays dimmed
      const now = all.filter((w) => f >= w.f0 && f < w.f1).map((w) => ({ text: w.text, rect: w.giant, k: f - w.f0 - boxFrames(w, box), boxed: f < w.f0 + boxFrames(w, box) }));
      const key = JSON.stringify(now.map((w) => [w.text, w.rect, w.boxed]));
      if (!maps.has(key)) maps.set(key, giantMap(THREE, now));
      const last = now[now.length - 1], blink = now.find((w) => w.boxed), punch = last && last.k >= 0 && last.k < 5;
      X.guard(null, () => {
        X.copy(target, pic);
        X.pass(m, target, {
          word: maps.get(key), lines: lines ? lines.texture : none, body: lines ? lines.buffer : none, mapped: lines ? 1 : 0, heart: heart || [0, 0, 0],
          rect: last ? last.rect : [0, 0, 0, 0], reach: now.length > 1 ? GAP / 2 : 1080, grow: punch ? 1 + 0.05 * Math.pow(1 - last.k / 4, 2) : 1, neg: blink ? Math.abs(blink.k) % 2 : 0, dim: 1 - (1 - dim) * smooth(ramp(f, from - 1, from + 2)),
        });
      });
    }
    return { draw, dispose() { maps.forEach((t) => t.dispose()); if (own) X.dispose(); } };
  }

  // ================================================================ 3. watermark
  const LIGHT = "uniform sampler2D pic; float light(vec2 p){ return dot(clamp(texture2D(pic, vec2(p.x, 1080. - p.y) / 1080.).rgb, 0., 1.), vec3(.3, .55, .15)); }";
  // lean: what the picture under the whole line asks for. It decides wherever the picture is a mid-tone.
  const UNDER = LIGHT + `
    varying vec2 q; varying float lean; uniform vec4 area;
    void main(){
      float m = 0.; for (int j = 0; j < 3; j++) for (int i = 0; i < 16; i++) m += light(area.xy + area.zw * (vec2(float(i), float(j)) + .5) / vec2(16., 3.)) / 48.;
      lean = clamp((m - .5) * 8., -1., 1.) * .2; q = uv; gl_Position = vec4(position.xy, 0., position.z);
    }`;
  // One choice of ink per 6 px cell, from the 48 x 36 px round it, so fine detail in the picture never flips single dots.
  const MARK = INK + LIGHT + `
    varying float lean; uniform float opacity;
    void main(){
      measure();
      vec2 p = (floor(PAGE / 6.) + .5) * 6., r = ring(1.5); float a = ink1(q), l = lean;
      for (int j = 0; j < 4; j++) for (int i = 0; i < 5; i++) l += light(p + vec2(float(i) - 2., float(j) - 1.5) * 12.) * .05;
      float edge = (1. - a) * r.y, k = max(a * max(1. - r.x, dotScreen(PAGE, 1.4, side, 4.)), edge) * opacity;
      gl_FragColor = vec4(vec3(abs(1. - step(.5, l) - step(.5, edge))) * k, k);
    }`;

  function createWatermark({ THREE, renderer, size = 1080, passes, text = "your.handle", position = [540, 1044], px = 3, opacity = 0.25 }) {
    const S = createSetter({ THREE, renderer, size, passes }), pic = S.X.target(size), wide = H.Type.measure(text, H.Type.EM * px), [x, y] = position, tall = H.Type.CAP * px;
    const W = S.set(text, { optical: null, bold: 0, size: px, fit: [x - wide / 2, x + wide / 2, y - tall, y] });
    const m = S.material(MARK, { pic: pic.texture, area: [x - wide / 2, y - tall, wide, tall], opacity }, UNDER);
    function draw(target) { S.X.guard(null, () => { S.X.copy(target, pic); S.print(m, W, false, target); }); }
    return { draw, dispose: S.dispose };
  }

  H.createHalftoneType = createHalftoneType;
  H.createInvertedWords = createInvertedWords;
  H.createWatermark = createWatermark;
})(typeof window !== "undefined" ? window : globalThis);
