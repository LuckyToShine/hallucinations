// Hallucinations effect: silhouette and rays.
// The subject as a black figure with a thin burning rim, before letters as tall as the frame. The letters are the light:
// shafts of it stream past the figure, flare on every word and beat, and a heart of flame beats in its chest. The wall of
// type can be bent, tilted and turned; the word always reaches the same edges of the frame.
// A second look, "chalk", is a close-up of one part of the body in white dots on black that bursts into dust on a hit.
//
// H.createSilhouetteRays({ THREE, renderer, scene, size = 1080, passes, subject, score, shots, lines })
//   subject  { object, pose(t) } with the anchors crown, head, heart, and whatever `focus` names
//   score    with it, the words of its shots are baked while building; shots: ids to bake, default all.
//            Any other word is baked on its first frame
//   lines    optional, a createLineArt() to share
// ctx.shot, all optional; times are film seconds:
//   rays      "noir" (default) | "white" | "climax" | { set: "noir", ...own values, see LIGHTS below }
//   flareAt   second, or a list of them, at which the shafts flash up
//   look      "chalk"      focus  anchor of the close-up, default "footR"      shatterAt  second at which it bursts
//   chalk     { az: [-47, -39], el: 13, distance: 2.5, y: 0.25, x: -0.22, roll: 4, depth: 0.4, radius: 360, blow: -1, letters: true }
// A word:
//   rows      [{ text, x0, x1, y0, y1, gap: 0.03 }] in frame units (-1..1, y up); every row is stretched to its box
//   lines     "TWO|LINES" when there are no rows. lamp: overrides rays.lamp. giant: keeps the word off the wall
//
//   const rays = H.createSilhouetteRays({ THREE, renderer, scene, size, passes, subject, score });
//   // shot: { id: "b", start: 2, rays: "noir", words: [{ text: "GIANT", in: 2, rows: [{ x0: -0.95, x1: 0.95, y0: -0.1, y1: 0.95 }] }] }
//   const ctx = score.at(t), state = subject.pose(ctx.t);
//   rig.apply(ctx, camera, state, ctx.shot.move);
//   rays.applyCamera(ctx, state, camera);   // takes over for the look "chalk", else does nothing
//   rays.render(ctx, state, camera, post.main);
//   post.finish();
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, ramp, smooth, DEG } = H.math;
  const { LIB } = H.GLSL;
  const list = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
  const span = (x) => (Array.isArray(x) ? x : [x, x]);

  // white: 1 = dark letters on a bright ground. power: strength of the shafts. bend: how much taller the wall gets towards
  // its sides, tilt: perspective [x, y], rot: degrees. hot, ground, accent: colours of letters, dark and haze.
  // sun: [from, to] across the frame (0..1) of a light above it that travels, so that the shafts sweep; without it the light
  // sits behind the head. lamp: brightness of a lamp behind the crown, the source of the shafts when it is on.
  // rim, lines: brightness of the edge and of the drawing inside the figure. burn: how ragged the letters are. heart: colour or false.
  const BASE = { white: 0, power: 1.3, bend: 0.05, tilt: [0, 0], rot: 0, hot: [1, 0.98, 0.94], ground: [0.012, 0.014, 0.02], accent: [0.35, 0.45, 0.6], sun: null, lamp: 0, rim: 2, lines: 0.5, burn: 0.34, heart: [0.02, 0.62, 1] };
  const LIGHTS = {
    noir: { tilt: [-0.14, 0], rot: -8, sun: [0.42, 0.05] },
    white: { white: 1, power: 1, bend: 0.22, tilt: [0, 0.05], hot: [1, 1, 1], ground: [0, 0, 0], accent: [0.3, 0.5, 0.9] },
    climax: { power: 1.6, bend: 0.16, tilt: [0, -0.1], rot: -2, hot: [1, 0.99, 0.96], ground: [0.012, 0.015, 0.02], accent: [0.35, 0.5, 0.65], lamp: 0.9 },
  };

  // ================================================================ shaders
  // A word map: r = ink, g, b, a = three blurs of it, each wider. It covers -1.3 .. 1.3 of the frame.
  const FRAME = 1.3;
  const PACK = "varying vec2 v; uniform sampler2D t0, t1, t2, t3; void main(){ gl_FragColor = vec4(texture2D(t0, v).r, texture2D(t1, v).r, texture2D(t2, v).r, texture2D(t3, v).r); }";
  const WORD = LIB + `
    uniform sampler2D word; uniform vec2 slide, tilt; uniform vec4 fit; uniform float zoom, rot, bend, time, burn, seed;
    vec2 lens(vec2 n){ // from the frame onto a curved wall of type: taller towards the sides, tilted, turned
      n -= slide; float c = cos(rot), s = sin(rot); n = vec2(c * n.x + s * n.y, c * n.y - s * n.x);
      n /= 1. + dot(tilt, n); n.y /= 1. + bend * n.x * n.x; return (n * fit.xy + fit.zw) / zoom;
    }
    vec4 W(vec2 n){ vec2 u = lens(n) / 1.3 * .5 + .5; return u.x < 0. || u.x > 1. || u.y < 0. || u.y > 1. ? vec4(0.) : texture2D(word, u); }
    float ink(vec2 n, vec4 w){ // broken, burning edge
      float k = (fbm(n * 15. + vec2(seed, -time * 2.4)) - .5) * burn + (vn(n * 74. + vec2(-time * 3., seed)) - .5) * burn * .7;
      return smoothstep(.45, .53, w.g + k * smoothstep(.02, .3, w.g));
    }`;
  // What sends light: the letters and the lamp, minus the body in front of them. r: light, g: haze, b: body.
  const SOURCE = WORD + `
    uniform sampler2D L; uniform float white, lamp; uniform vec2 sun;
    void main(){
      vec2 n = v * 2. - 1.; vec4 w = W(n); float body = texture2D(L, v).b, i = ink(n, w);
      float l = mix((i + w.b * .1) * (.35 + 1.3 * smoothstep(.3, .7, vn(n * vec2(15., 6.) + vec2(time * 1.4, seed)))), 1. - i * .92, white);
      l = max(l, lamp * smoothstep(.30, .03, length((v - sun) * vec2(1., .85))));
      gl_FragColor = vec4(l * (1. - body), w.b * (1. - body), body, 1.);
    }`;
  // One of three passes of a radial blur: 9 taps each, so 729 along a ray.
  const RAY = `varying vec2 v; uniform sampler2D tex; uniform vec2 c; uniform float reach, fall;
    void main(){ vec2 d = (c - v) * reach; vec4 s = vec4(0.); float k = 1., n = 0.; for (int i = 0; i < 9; i++) { s += texture2D(tex, v + d * float(i)) * k; n += k; k *= fall; } gl_FragColor = s / n; }`;
  const SCENE = WORD + `
    uniform sampler2D L, ray, soft; uniform vec2 heart, src, sun; uniform vec3 hot, ground, accent, blood; uniform float white, power, rim, lines, turn, heartK, crest, small, flare;
    void main(){
      vec2 n = v * 2. - 1., p = P; vec4 w = W(n), l = texture2D(L, v), sf = texture2D(soft, v); float i = ink(n, w), r = texture2D(ray, v).r, body = l.b;
      // Tongues of fire stand on every upper edge of the letters and lean to the left.
      float tall = smoothstep(.30, .85, vn(vec2(n.x * 23. + n.y * 6. + seed, n.y * 4.5 - time * 6.5))) * (.5 + vn(vec2(n.x * 61., n.y * 9. - time * 11.))) * (.55 + burn);
      float lick = smoothstep(.34, .62, W(n - vec2(-.30, 1.) * tall * .085).g) * (1. - i) * (1. - .5 * tall);
      // The haze is split into beams that fan out from the light and turn round it.
      vec2 sq = normalize(v - sun + 1e-4); float ta = time * .22, ca = cos(ta), sa = sin(ta); sq = vec2(ca * sq.x + sa * sq.y, ca * sq.y - sa * sq.x);
      float beam = vn(sq * 17. + 40. + turn) * .55 + vn(sq * 46. + 90. + time * .8) * .45;
      beam = mix(1.1, .25 + 1.9 * smoothstep(.36, .66, beam), smoothstep(.03, .17, length(v - sun)));
      // Close to a letter the haze thins out, so counters and gaps stay dark and the letters stay the brightest thing.
      float shaft = (1. - exp(-pow(r, 1.15) * power * 1.35 * beam)) * mix(1., .16, smoothstep(.03, .45, w.b)) * mix(1., .5, smoothstep(.02, .22, w.a)), fog = w.b * .16 + w.a * .22;
      vec3 dark = ground + hot * i + (1. - i) * (mix(accent, hot, .3) * fog + mix(accent, hot, clamp(shaft * 1.2, 0., 1.)) * shaft * flare + mix(accent, hot, .45) * lick);
      // On white the letters are cut out of deep ink and throw shafts of shadow.
      float shade = smoothstep(.96, .45, r) * smoothstep(.25, 1.5, beam);
      vec3 lite = mix(vec3(.975, .98, .985) - vec3(.31, .28, .2) * shade, vec3(.012, .02, .06), i);
      lite = mix(lite, vec3(1.), l.r * white); // a clean light rim between the figure and the letters
      vec3 c = mix(dark, lite, white);
      // The figure: black, a thin hot rim fed by the light around it, contour lines that catch the heart and the rays.
      // On a small head the rim would fill it, so there the drawn outline stands alone (small).
      float thin = .93 * small * smoothstep(.95, .7, length((p - src) / crest + vec2(0., .6))), edge = smoothstep(.93 - thin, .50 - thin, sf.b), near = exp(-length((p - heart) / vec2(1., 1.15)) / 120.) * heartK;
      vec2 gr = vec2(texture2D(soft, v + vec2(.004, 0.)).b - texture2D(soft, v - vec2(.004, 0.)).b, texture2D(soft, v - vec2(0., .004)).b - texture2D(soft, v + vec2(0., .004)).b);
      edge *= smoothstep(.04, .26, length(gr)); // a hand is so narrow that the rim would fill it: only the edge itself burns
      float faces = dot(normalize(-gr + 1e-5), normalize(vec2(sun.x, 1. - sun.y) * 1080. - p + vec2(0., -90.) + 1e-3)); // edges that look at the light burn, the others only glow
      vec2 q = (p - src) / vec2(crest * 1.35, crest); float top = exp(-dot(q, q) * .5);
      float light = mix(.14 + .75 * top + 1.5 * smoothstep(-.1, .9, faces) * (.7 + sf.g + r * power), .16 + .34 * smoothstep(-.2, .8, faces), white);
      vec3 rimC = mix(mix(accent, hot, .85), vec3(.06, .36, 1.), white);
      vec3 him = vec3(.004, .006, .01) + rimC * edge * edge * light * rim;
      him += mix(vec3(.6, .76, .92), vec3(.16, .46, 1.), white) * l.g * lines * (.42 + .5 * r * (1. - white) + 2.4 * near) + blood * near * .3;
      him += mix(accent, hot, .4) * shaft * .05 * (1. - white); // haze in front of it
      c = mix(c, him, body);
      c = mix(c, mix(rimC, vec3(1.), .5), l.r * clamp(light * .85 - .12, 0., 1.) * (1. - white) * mix(.55, 1., top));
      gl_FragColor = vec4(c, 1.);
    }`;
  // A heart shape pulled apart by rising flame. Drawn as light.
  const HEART = LIB + `
    uniform vec2 at; uniform vec3 blood; uniform float s, time, k, beat;
    float shape(vec2 q){ q.y += .18; q.x = abs(q.x); q.y -= sqrt(q.x) * .52; return length(q * vec2(1., 1.08)) - .58; }
    void main(){
      vec2 q = (P - at) / s; q.y = -q.y; float up = smoothstep(-.7, 1.8, q.y);
      vec2 d = vec2(fbm(q * 2.1 + vec2(3., -time * 2.6)), fbm(q * 2.1 + vec2(11., -time * 3.1))) - .5;
      vec2 f = q + d * vec2(.5 + 1.5 * up, .4 + 1.1 * up); f.x -= .52 * up * up; f.y /= 1. + up * .9;
      float e = shape(f * (1. - .1 * beat)), fl = fbm(q * 4.4 + vec2(0., -time * 5.2)), r = length(q);
      float body = smoothstep(.10, -.12, e), core = smoothstep(.02, -.42, e + (fl - .5) * .5), lick = smoothstep(.42, 0., e) * smoothstep(.44, .66, fl);
      vec3 deep = blood * blood * .7 + blood * .1, pale = mix(blood, vec3(1.), .8);
      vec3 c = deep * lick * .9 + blood * body * (.55 + .8 * fl) + pale * core * 1.1 + mix(deep, blood, .2) * (exp(-r * 1.5) * .6 + exp(-r * .55) * .17);
      gl_FragColor = vec4(c * k, 0.);
    }`;
  const SPARK_VS = `
    attribute vec4 a, b; uniform vec2 at; uniform vec3 blood; uniform float s, time, px; varying vec3 c;
    void main(){
      float u = fract(a.x + time * (.5 + .9 * a.y)); vec2 p = (vec2(b.x, b.y) - .5) * vec2(1.05, .95);
      p.y -= u * (1.1 + 1.7 * a.z); p.x += .8 * u * u * (1. + 1.6 * a.w) + .22 * sin(time * 9. + a.w * 40.) * u;
      vec2 q = at + p * s;
      gl_Position = vec4(q.x / 540. - 1., 1. - q.y / 540., 0., 1.); gl_PointSize = max(1.5, (2. + 5. * b.z * b.z) * (1. - .6 * u) * px * s / 90.);
      c = mix(blood, mix(blood, vec3(1.), .8), step(.55, b.w)) * smoothstep(0., .08, u) * (1. - smoothstep(.55, 1., u));
    }`;
  const SPARK_FS = "varying vec3 c; void main(){ float r = length(gl_PointCoord - .5); if (r > .5) discard; gl_FragColor = vec4(c * smoothstep(.5, .3, r), 0.); }";

  // ---- chalk
  // How bright the dots are: the shine of the part pushed up, a light from the upper left and one from behind, the drawing on top. Everything beyond `radius` sinks into the black.
  const TONE = LIB + `
    uniform sampler2D tex, L, g; uniform vec2 at; uniform float radius;
    void main(){
      vec4 l = texture2D(L, v); float y = dot(texture2D(tex, v).rgb, vec3(.3, .55, .15));
      vec2 e = texture2D(g, v).xy; vec3 n = vec3(e, sqrt(max(0., 1. - dot(e, e)))); float d = max(0., dot(n, vec3(-.52, .70, .49))), back = pow(1. - n.z, 2.2);
      float k = max(.05 + (.18 * d + .7 * d * d) * (.35 + .65 * l.a) + .3 * back * smoothstep(-.2, .7, n.x), smoothstep(.25, 1.1, y)) * l.b;
      k = max(k, max(l.g, l.r * .9)) * smoothstep(1., .62, length((P - at) / vec2(1., .8)) / radius);
      gl_FragColor = vec4(k, l.b, 0., 1.);
    }`;
  // Each dot of a jittered lattice shows when the tone under it passes its own threshold. After the hit it leaves when the
  // shock reaches it, thrown up and blown to one side, drawn as a short streak.
  const DUST_VS = `
    attribute vec4 a, b; uniform sampler2D tone; uniform vec2 at, hit; uniform float span, age, px, floorY, blow; varying float o, rad, box; varying vec2 way;
    float wave(float x){ float i = floor(x), f = x - i; f = f * f * (3. - 2. * f); return mix(fract(sin(i * 127.1) * 43758.5), fract(sin((i + 1.) * 127.1) * 43758.5), f) - .5; }
    void main(){
      vec2 home = at + a.xy * span, u = vec2(home.x, 1080. - home.y) / 1080.;
      float l = u.x < 0. || u.x > 1. || u.y < 0. || u.y > 1. ? 0. : texture2D(tone, u).r, on = step(.06 + .88 * a.z, l);
      float d = length((home - hit) * vec2(.8, 1.)), q = max(0., age - d / 5600. - .045 * b.x * b.x - .012), go = (1. - exp(-q * 3.6)) / 3.6, k = b.y * b.y;
      vec2 vel = vec2((900. + 6200. * k) * blow, -(2600. * b.z * b.z * (.35 + k) + 160. + 1100. * b.w * b.w) + (home.y - hit.y) * .5);
      vec2 p = home + vel * go + vec2(wave(home.y * .013 + q * 5. + b.x * 2.), wave(home.x * .013 + q * 4. + b.x)) * 520. * go;
      if (p.y > floorY && age >= 0.) p.y = floorY - (p.y - floorY) * (.3 + b.x);
      o = on * (1. - smoothstep(.10 + .42 * b.w * b.w, .2 + .46 * b.w * b.w, q));
      float r = (1.1 + .75 * l) * (q > 0. ? mix(1., .5 + 1.3 * b.w * b.w * b.w * b.w, min(1., q * 5.)) : 1.);
      way = q > 0. ? vel * exp(-q * 3.6) / 60. * .55 : vec2(0.); float len = length(way); way *= min(1., 30. / max(len, .001)) * .5 * px; o /= 1. + .04 * min(len, 30.);
      gl_Position = o > .01 ? vec4(p.x / 540. - 1., 1. - p.y / 540., 0., 1.) : vec4(3., 3., 3., 1.);
      rad = max(.62, r * px); box = 2. * (rad + length(way)) + 2.; gl_PointSize = box;
    }`;
  const DUST_FS = "varying float o, rad, box; varying vec2 way; void main(){ vec2 q = (gl_PointCoord - .5) * box; q -= way * clamp(dot(q, way) / max(dot(way, way), .0001), -1., 1.); float a = clamp(rad + .5 - length(q), 0., 1.) * o; gl_FragColor = vec4(a); }";
  const LETTERS = LIB + `
    uniform sampler2D word;
    void main(){
      vec2 p = P; vec4 w = texture2D(word, (v * 2. - 1.) / 1.3 * .5 + .5);
      float grain = vn(p * vec2(.10, .34) + 3.) * .5 + vn(p * .55) * .5, tooth = smoothstep(.27, .36, grain); // the tooth of the board
      float ink = smoothstep(.4, .6, w.r + (vn(p * .5) - .5) * .25 * step(.02, w.g)), dust = step(.972, h2(floor(p / 2.4))) * w.g * (1. - ink) * .7;
      gl_FragColor = vec4(vec3(.94) * (ink * mix(.12, 1., tooth) + dust), 1.) * max(ink, dust);
    }`;

  // ================================================================ letters
  // The rows of a word on the wall, in frame units. A word without rows fills the frame: one line its upper half, more lines all of it.
  function rowsOf(w, chalk) {
    if (w.rows) return w.rows.map((r) => ({ text: w.text, gap: 0.03, ...r }));
    const text = (w.lines || w.text).split("|"), n = text.length, [x0, x1, y0, y1] = chalk ? [-0.92, -0.08, 0.78 - 0.44 * n, 0.78] : [-0.95, 0.95, n > 1 ? -0.9 : -0.1, 0.95], h = (y1 - y0) / n;
    return text.map((s, i) => ({ text: s, x0, x1, y0: y1 - h * (i + 1) + (i < n - 1 ? 0.06 : 0), y1: y1 - h * i, gap: 0.03 }));
  }

  function createSilhouetteRays({ THREE, renderer, scene, size = 1080, passes, subject, score, shots, lines }) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size }), art = lines || H.createLineArt({ THREE, renderer, scene, size, passes: X });
    const side = Math.round(size / 4), hero = X.msaa(), aux = X.target(), [q1, q2, q3, q4] = [0, 1, 2, 3].map(() => X.target(side)), L = art.texture, blank = X.canvas(4, 4, () => {});
    const LIGHT = { blendDst: THREE.OneFactor }, W = { word: null, slide: [0, 0], tilt: [0, 0], fit: [1, 1, 0, 0], zoom: 1, rot: 0, bend: 0, time: 0, burn: 0.3, seed: 0, L, white: 0, sun: [0.5, 0.5] };
    const M = {
      pack: X.material(PACK, { t0: null, t1: null, t2: null, t3: null }, X.solid()),
      source: X.material(SOURCE, { ...W, lamp: 0 }, X.solid()),
      ray: X.material(RAY, { tex: null, c: [0.5, 0.5], reach: 0.1, fall: 1 }, X.solid()),
      scene: X.material(SCENE, { ...W, ray: q1.texture, soft: q3.texture, heart: [0, 0], src: [0, 0], hot: [1, 1, 1], ground: [0, 0, 0], accent: [1, 1, 1], blood: [0, 0, 0], power: 1, rim: 1, lines: 1, turn: 0, heartK: 1, crest: 100, small: 0, flare: 1 }, X.solid()),
      heart: X.material(HEART, { at: [0, 0], blood: [0, 0, 0], s: 60, time: 0, k: 1, beat: 0 }, LIGHT),
      tone: X.material(TONE, { tex: hero.texture, L, g: art.buffer, at: [540, 540], radius: 330 }, X.solid()),
      letters: X.material(LETTERS, { word: null }),
    };
    const rnd = H.mulberry32(0x7e6a);
    function cloud(n, first, vertexShader, fragmentShader, uniforms, options) {
      const a = new Float32Array(n * 4), b = new Float32Array(n * 4), g = new THREE.BufferGeometry();
      for (let i = 0; i < n; i++) { a.set(first(i), i * 4); for (let k = 0; k < 4; k++) b[i * 4 + k] = rnd(); }
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute("a", new THREE.BufferAttribute(a, 4)); g.setAttribute("b", new THREE.BufferAttribute(b, 4));
      const m = new THREE.Points(g, X.material(fragmentShader, uniforms, { vertexShader, ...options })); m.frustumCulled = false;
      return m;
    }
    const sparks = cloud(420, () => [rnd(), rnd(), rnd(), rnd()], SPARK_VS, SPARK_FS, { at: [0, 0], blood: [0, 0, 0], s: 60, time: 0, px: 1 / X.side }, LIGHT);
    const N = 340; // dots across the lattice
    const dust = cloud(N * N, (i) => { const y = Math.floor(i / N); return [((i % N) + 0.5 * (y % 2) + 0.75 * rnd()) / N * 2 - 1, (y + 0.75 * rnd()) / N * 2 - 1, rnd(), 0]; }, DUST_VS, DUST_FS,
      { tone: aux.texture, at: [540, 540], hit: [540, 900], span: 540, age: -1, px: 1 / X.side, floorY: 3000, blow: -1 });

    // ---------------------------------------------------------------- word maps
    const maps = {}, half = [0, 1, 2, 3, 4].map(() => null);
    function wordMap(rows) {
      const key = JSON.stringify(rows); if (maps[key]) return maps[key];
      const n = 1024, at = (x) => (x / FRAME * 0.5 + 0.5) * n, down = (y) => (0.5 - y / FRAME * 0.5) * n;
      const ink = X.canvas(n, n, (g) => rows.forEach((r) => {
        const chars = [...r.text], box = chars.map((ch) => (ch === " " ? { x0: 0, x1: 4 } : H.Type.glyph(ch))), wide = r.x1 - r.x0, gap = r.gap * wide;
        const k = (wide - gap * (chars.length - 1)) / box.reduce((s, b) => s + b.x1 - b.x0, 0), sx = at(k) - at(0), sy = (down(r.y0) - down(r.y1)) / H.Type.CAP;
        let pen = r.x0;
        chars.forEach((ch, i) => {
          g.setTransform(sx, 0, 0, sy, at(pen) - box[i].x0 * sx, down(r.y0) + sy);
          H.Type.drawText(g, ch, 0, 0, H.Type.EM); // one font pixel = one unit
          pen += (box[i].x1 - box[i].x0) * k + gap;
        });
      }));
      half.forEach((t, i) => { half[i] = t || X.target(512); });
      const [near, mid, far, wide, via] = half, out = X.target(n, { type: "byte" });
      X.copy(ink, far); X.blur(far, near, via, 0.8); X.blur(near, far, via, 2.4); X.blur(far, wide, via, 2.4); X.blur(wide, mid, via, 4); X.blur(mid, far, via, 9); X.blur(far, wide, via, 9);
      X.pass(M.pack, out, { t0: ink, t1: near.texture, t2: mid.texture, t3: wide.texture });
      return (maps[key] = out.texture);
    }
    if (score) X.guard(null, () => score.shots.forEach((s) => { if (!shots || shots.includes(s.id)) s.words.forEach((w) => { if (!w.giant) wordMap(rowsOf(w, s.look === "chalk")); }); }));

    // ---------------------------------------------------------------- figure and rays
    const lightOf = (shot) => { const o = typeof shot.rays === "string" ? { set: shot.rays } : shot.rays || {}, set = LIGHTS[o.set || "noir"]; if (!set) throw new Error(`Hallucinations: unknown light set "${o.set}"`); return { ...BASE, ...set, ...o }; };
    const wordOf = (ctx) => ctx.words.filter((w) => !w.giant).pop();
    // How hard the heart beats: on every word and on every beat of the score.
    const pulseOf = (ctx) => { const w = wordOf(ctx); return Math.max(w ? Math.exp(-(ctx.t - w.t0) * 14) : 0, 0.8 * Math.min(1, ctx.score.hit(ctx.t, 9))); };
    function heartAt(ctx, state, camera) {
      const p = X.project(state.anchors.heart, camera), c = X.project(state.anchors.crown, camera);
      return [...p, clamp(Math.hypot(c[0] - p[0], c[1] - p[1]) * 0.25, 12, 120) * (1 + 0.22 * pulseOf(ctx))];
    }

    function figure(ctx, state, camera, target) {
      const { t, u: whole, shot } = ctx, S = lightOf(shot), w = wordOf(ctx), age = w ? t - w.t0 : 9, u = w ? ramp(t, w.t0, w.t1) : 0, slam = Math.exp(-age * 14), pulse = pulseOf(ctx);
      art.draw(camera, { w: 1, wide: S.white > 0.5 ? 5 : 1.6 });
      const at = (n) => X.project(state.anchors[n], camera), head = at("head"), crown = at("crown"), [hx, hy, hs] = heartAt(ctx, state, camera), tall = Math.hypot(crown[0] - hx, crown[1] - hy);

      // However the wall bends and tilts, the word is scaled so that it touches the same edges of the frame.
      const rot = (S.rot + u * 3.5) * DEG, bend = S.bend + 0.16 * u, E = 0.97;
      const wall = (x, y) => { const c = Math.cos(rot), s = Math.sin(rot); let a = c * x + s * y, b = c * y - s * x; const k = 1 + S.tilt[0] * a + S.tilt[1] * b; a /= k; b /= k; return [a, b / (1 + bend * a * a)]; };
      const rows = w ? rowsOf(w) : [], hi = Math.max(0.5, ...rows.map((r) => r.y1)), lo = Math.min(-0.3, ...rows.map((r) => r.y0));
      const left = Math.max(wall(-E, hi)[0], wall(-E, lo)[0]), right = Math.min(wall(E, hi)[0], wall(E, lo)[0]), top = Math.min(...[-0.9, 0, 0.9].map((x) => wall(x, E)[1])), fx = 1.9 / (right - left);
      const seed = ctx.shot.words.indexOf(w) * 7 + shot.i;
      const wallOf = { word: wordMap(rows), slide: [0.02 * (1 - u), 0], tilt: S.tilt, fit: [fx, 0.95 / top, 0.95 - right * fx, 0], zoom: lerp(0.9, 1, u) + 0.12 * slam, rot, bend, time: t, burn: S.burn + 0.3 * u, seed, white: S.white };

      // A lamp behind the crown, a light above the frame that travels, or the wall right behind the head.
      const lamp = (w && w.lamp !== undefined ? w.lamp : S.lamp) * (0.85 + 0.35 * pulse);
      const sun = lamp > 0 ? [crown[0] / 1080 + 0.012 * Math.sin(t * 3.1), 1 - lerp(crown[1], head[1], 0.45) / 1080] : S.sun ? [lerp(S.sun[0], S.sun[1], whole), 1.1] : [head[0] / 1080 + lerp(0.2, -0.2, whole), Math.min(1.1, 1.41 - head[1] / 1080)];
      X.pass(M.source, q2, { ...wallOf, lamp, sun });
      X.blur(q2, q3, q4, 0.9); // soft copy of body and light for the rim, then the shafts
      [[q2, q1, 9, 0.955], [q1, q2, 81, 1], [q2, q1, 729, 1]].forEach(([from, to, n, fall]) => X.pass(M.ray, to, { tex: from.texture, c: sun, reach: 0.9 / n, fall }));

      const flash = list(shot.flareAt).reduce((s, a) => (t >= a - 1e-4 ? Math.max(s, Math.pow(1 - ramp(t, a, a + 8 / 60), 2)) : s), 0), blood = S.heart || [0, 0, 0];
      X.pass(M.scene, target, { ...wallOf, sun, turn: seed, heart: [hx, hy], src: head, hot: S.hot, ground: S.ground, accent: S.accent, blood, power: S.power * (1 + 0.3 * Math.max(slam, 0.5 * pulse)), rim: S.rim, lines: S.lines,
        heartK: S.heart ? 0.85 + 0.6 * pulse : 0, crest: tall * 0.75, small: 1 - smooth(ramp(tall, 110, 200)), flare: 1 + 0.4 * flash });
      if (!S.heart) return;
      X.pass(M.heart, target, { at: [hx, hy], blood, s: hs, time: t, k: 0.95 + 0.45 * pulse, beat: pulse });
      X.set(sparks.material, { at: [hx, hy], blood, s: hs * 1.2, time: t }); X.drawObject(sparks, target);
    }

    // ---------------------------------------------------------------- chalk close-up
    const isChalk = (ctx) => ctx.shot.look === "chalk";
    const CLOSE = { az: [-47, -39], el: 13, distance: 2.5, y: 0.25, x: -0.22, roll: 4, depth: 0.4, radius: 360, blow: -1, letters: true };
    // Until it bursts the part rides in the picture; from then on it is the part of the hit frame, coming apart.
    const burstAt = (ctx) => (ctx.shot.shatterAt === undefined ? Infinity : ctx.shot.shatterAt);
    const seenAt = (ctx) => Math.min(ctx.t, burstAt(ctx));

    // The camera aims at where the part will be on the hit, or at the end of the shot. On the way there it rides along, but
    // lags by up to 20 cm, so the part still moves in the picture; on the hit both stop dead.
    function closeUp(ctx, camera) {
      const C = { ...CLOSE, ...ctx.shot.chalk }, name = ctx.shot.focus || "footR", T = burstAt(ctx), end = subject.pose(Math.min(T, ctx.shot.t1 - 1 / H.FPS)), heading = end.heading, p = end.anchors[name].clone();
      const off = subject.pose(seenAt(ctx)).anchors[name].clone().sub(p), az = heading + lerp(...span(C.az), ctx.u) * DEG, el = C.el * DEG, d = C.distance, h = d * Math.tan(17 * DEG), hit = ctx.t >= T - 1e-4 ? Math.exp(-(ctx.t - T) * 16) : 0;
      p.addScaledVector(off, 1 - 0.2 / (0.2 + off.length())); p.y += C.y;
      camera.position.set(p.x + d * Math.sin(az) * Math.cos(el), p.y + d * Math.sin(el), p.z + d * Math.cos(az) * Math.cos(el)); camera.up.set(0, 1, 0); camera.lookAt(p);
      camera.fov = 34; camera.aspect = 1; camera.near = 0.1; camera.far = 200;
      camera.translateX(C.x * h); camera.translateY(hit * 0.05 * h * Math.sin(ctx.t * 150)); camera.rotateZ(C.roll * DEG);
      camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    }
    const lens = new THREE.PerspectiveCamera(), tmp = new THREE.Vector3();
    function chalk(ctx, target) {
      const C = { ...CLOSE, ...ctx.shot.chalk }, name = ctx.shot.focus || "footR", age = ctx.t - burstAt(ctx);
      X.copy(blank, target); // black; a clear alone would not reach the texture of a multisampled target
      if (age < 1) {
        closeUp(ctx, lens); subject.pose(seenAt(ctx));
        const p = subject.pose(seenAt(ctx)).anchors[name];
        lens.far = Math.max(1, C.depth - tmp.copy(p).applyMatrix4(lens.matrixWorldInverse).z); lens.updateProjectionMatrix(); // nothing further back is drawn
        X.layer(scene, lens, 0, hero, { shadows: true }); art.draw(lens, { w: 2.4, wide: 5 });
        const at = X.project(p, lens), floorY = X.project(tmp.set(p.x, 0, p.z), lens)[1] + 30;
        X.pass(M.tone, aux, { at, radius: C.radius });
        X.set(dust.material, { at: [clamp(at[0], 300, 780), clamp(at[1], 300, 780)], hit: at, age: age >= -1e-4 ? Math.max(0, age) : -1, floorY: Math.max(floorY, at[1] + 40), blow: C.blow }); X.drawObject(dust, target);
      }
      if (C.letters) ctx.words.forEach((w) => { if (!w.giant) X.pass(M.letters, target, { word: wordMap(rowsOf(w, true)) }); });
    }

    return {
      lines: art, heartAt, ownsCamera: isChalk,
      applyCamera(ctx, state, camera) { if (!isChalk(ctx)) return; closeUp(ctx, camera); subject.pose(ctx.t); },
      render(ctx, state, camera, target) { X.guard(scene, () => (isChalk(ctx) ? chalk(ctx, target) : figure(ctx, state, camera, target))); subject.pose(ctx.t); },
      dispose() { sparks.geometry.dispose(); dust.geometry.dispose(); if (!lines) art.dispose(); if (own) X.dispose(); },
    };
  }

  H.createSilhouetteRays = createSilhouetteRays;
})(typeof window !== "undefined" ? window : globalThis);
