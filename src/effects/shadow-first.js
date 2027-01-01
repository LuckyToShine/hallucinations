// Hallucinations: shadow-first.
// Sulfur, black and one strip of ivory. The subject is the pointer of a sundial, and its shadow is early: it makes every move
// before the body does. Then the two trade places. The shadow peels off the floor like a sticker and fills up into a body, while
// the body slides down its own light into the floor and becomes the shadow, and the picture turns from yellow to black.
//
//   const dial = H.createShadowFirst({ THREE, renderer, scene, width: 1280, height: 720, subject });
//   const score = H.createScore({ duration: 6, shots: [
//     { id: "a", start: 0, lead: 0.5, sun: [11, 12], view: { el: 45, h: 4.4, at: [0, 0, 2.6] } },
//     { id: "b", start: 2, lead: [0.5, 1], sun: [12, 36], view: { el: 60, h: 12 } },                  // a whole day
//     { id: "c", start: 4, lead: 1, sun: 6, part: "peel", peel: { from: 0, frames: 50 }, view: { az: 10, el: 8, h: 3.6, at: [2, 2.6, 0] } },
//     { id: "d", start: 5, lead: 1, sun: 6, part: "after", view: { az: 90, el: 9, h: 4, at: [0, 2, 0] }, words: [{ text: "AFTER", on: [-4, 3, 4, 3] }] },
//   ] });
//   const ctx = score.at(t);
//   dial.applyCamera(ctx, camera); dial.render(ctx, camera);                 // or render(ctx, camera, yourTarget)
//
// How early is it? The shadow is subject.pose(t + lead), thrown by the sun of second t. It is not a copy that was moved or a
// clip that was offset: whatever the body does next, the floor already shows. Give the subject clear moves with rests
// between them, as long as the lead, and the two answer each other. While the lead grows, the shadow also runs faster.
//
// How the sun moves. The dial stands at 75 degrees north on a planet that leans 30 degrees, so the sun never sets: it goes
// round once in 24 hours, 45 degrees high at noon and 15 at midnight. Direction, length of the shadow, the 24 hour marks and the
// closed curve through them all come from sunAt(hour). Noon is in the south, -z, so at noon the shadow falls towards +z, at
// 6 towards +x and at 18 towards -x. A shadow as long as `reach` ends on the curve, at the mark of its hour.
//
// This picture is not square: it fills a canvas of width x height. It therefore brings its own targets, lens and last pass,
// and does not use createPost. Floor lettering is an alphabet of straight strokes drawn here, in meshes, so it is sharp at any
// distance. It works in WebGL 1 and 2.
//
// Options
//   width, height  of the canvas in pixels
//   ss        2: figures, shadows and lettering are drawn this many times larger and scaled down
//   colors    { sulfur "#f6df0e", ink "#0b0a07", paper "#fff8dc", ochre "#b98a00" }, any subset
//   reach     5.75: height of the thing whose shadow ends on the curve, in metres
//   latitude, tilt   75 and 30 degrees
// ctx.shot
//   lead      seconds the shadow is early, a number or [start, end]
//   sun       hour, a number or [start, end]; 30 is 6 in the morning of the next day. sunEase: "even" (default) or "swing"
//   part      "before" (default): the body is solid. "peel": they trade places. "after": the shadow is solid, the body lies flat
//   peel      { from, frames }: when the trade starts, in frames after the cut, and how long it takes. Default: 0, 54
//   flip      frame after the cut when the ground starts to turn black, in a "peel" shot. Default: 0.3 of the trade
//   view      { at: [x, y, z], az, el, roll, fov, h, x, y, run }. at: the point looked at. az 0 looks from +z, 90 from +x. h: half the
//             height of the frame in metres at that point. x, y: where the point lands, -1..1. Each value may be [start, end]
//   kicks     [seconds] at which the lens takes a knock
//   clock     { on: [x, z, width, height], turn, gap }: the hour of the sun in giant figures on the floor, hours | minutes
//   words     [{ text, in, out, on: [x, z, width, height], turn, rise }]: floor lettering, centred on x, z and turned round
//             the vertical by `turn` degrees. 0 reads from +z. rise: frames it takes to shoot up
//   marks     [{ at: seconds, on: [x, z], r }]: a burst of printed strokes on the floor, r metres wide, gone after a third of a second
//   dial      false leaves out the curve, the marks and the numerals, "marks" only the numerals
//   disc      radius of the sun in the sky, in degrees, 7
//   trail     0..1, strength of the dotted wake behind a fast shadow, 1
// On the subject: material colours are only read as light or dark. material.userData.mark = true keeps a thin feature, such as the
// line of a face, in full contrast on both figures. Meshes must be rigid: a SkinnedMesh is drawn in its rest pose.
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, ramp, smooth, hash, DEG } = H.math, { LIB, SCREEN } = H.GLSL;
  const pick = (v, u, or) => (v === undefined ? or : Array.isArray(v) ? lerp(v[0], v[1], u) : v);

  // ================================================================ lettering
  // Every letter stands in a box 1 wide and 1 high and is built from convex pieces that may overlap. Bars are named like the parts
  // of a digital clock: a top, b upper right, c lower right, d bottom, e lower left, f upper left, g middle. Corners are cut off:
  // 1 top left, 2 top right, 3 bottom right, 4 bottom left.
  const SX = 0.33, SY = 0.19, CX = 0.17, CY = 0.1, M = 0.5;
  const BAR = { a: [0, 1 - SY, 1, 1], d: [0, 0, 1, SY], g: [0, M - SY / 2, 1, M + SY / 2], f: [0, M - SY / 2, SX, 1], e: [0, 0, SX, M + SY / 2], b: [1 - SX, M - SY / 2, 1, 1], c: [1 - SX, 0, 1, M + SY / 2] };
  const LETTERS = {
    0: "abcdef1234", 2: "abged23", 3: "abgcd23", 4: "fgbc", 5: "afgcd3", 6: "afgcde134", 7: "abc2", 8: "abcdefg1234", 9: "abcdfg123",
    A: "abcefg12", B: "abcdefg23", C: "afed14", D: "abcdef23", E: "afged", F: "afge", G: "afedc14", H: "fegbc", L: "fed", O: "abcdef1234", P: "abfeg2", S: "afgcd13", U: "febcd34",
    1: [[[0.34, 0], [0.34 + SX, 0], [0.34 + SX, 1], [0.34, 1]], [[0.08, 0.72], [0.34, 0.8], [0.34, 1], [0.3, 1], [0.08, 0.9]]],
    I: [[[0.335, 0], [0.665, 0], [0.665, 1], [0.335, 1]]],
    J: "bcd34", T: "a|", R: ["abfeg2", [[0.42, 0.46], [0.62, 0.4], [1, 0], [0.63, 0]], [[0.3, 0.46], [0.7, 0.46], [1, 0], [0.63, 0]]],
    Y: [[[0, 1], [SX, 1], [0.665, 0.42], [0.335, 0.42]], [[1, 1], [1 - SX, 1], [0.335, 0.42], [0.665, 0.42]], [[0.335, 0], [0.665, 0], [0.665, 0.45], [0.335, 0.45]]],
    K: ["fe", [[0.2, 0.42], [0.64, 1], [1, 1], [0.4, 0.3]], [[0.3, 0.62], [0.62, 0.62], [1, 0], [0.62, 0]]],
    V: [[[0, 1], [SX, 1], [0.665, 0], [0.335, 0]], [[1, 1], [1 - SX, 1], [0.335, 0], [0.665, 0]]], X: [[[0, 1], [0.36, 1], [1, 0], [0.64, 0]], [[1, 1], [0.64, 1], [0, 0], [0.36, 0]]],
    N: ["febc", [[0, 1], [0.34, 1], [1, 0], [0.66, 0]]], Z: ["ad", [[0.6, 0.85], [1, 0.85], [0.4, 0.15], [0, 0.15]]], Q: ["abcdef1234", [[0.5, 0.3], [0.72, 0.3], [1, 0], [0.74, 0]]],
    M: ["febc", [[0, 1], [0.3, 1], [0.6, 0.5], [0.4, 0.5]], [[1, 1], [0.7, 1], [0.4, 0.5], [0.6, 0.5]]], W: ["febc", [[0, 0], [0.3, 0], [0.6, 0.5], [0.4, 0.5]], [[1, 0], [0.7, 0], [0.4, 0.5], [0.6, 0.5]]],
    "-": "g", ".": [[[0.34, 0], [0.66, 0], [0.66, SY], [0.34, SY]]], ":": [[[0.34, 0.2], [0.66, 0.2], [0.66, 0.2 + SY], [0.34, 0.2 + SY]], [[0.34, 0.62], [0.66, 0.62], [0.66, 0.62 + SY], [0.34, 0.62 + SY]]], " ": [],
  };
  const CUT = { 1: [0, 1, 1, -1], 2: [1, 1, -1, -1], 3: [1, 0, -1, 1], 4: [0, 0, 1, 1] }; // corner and the way inwards
  function trim(poly, [cx, cy, ix, iy]) { // keeps what lies on the inner side of a cut corner
    const side = ([x, y]) => ((x - cx) * ix) / CX + ((y - cy) * iy) / CY - 1, out = [];
    poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], a = side(p), b = side(q); if (a >= 0) out.push(p); if (a * b < 0) { const u = a / (a - b); out.push([lerp(p[0], q[0], u), lerp(p[1], q[1], u)]); } });
    return out;
  }
  const bars = (code) => {
    if (code === "a|") return [[[0, 1 - SY], [1, 1 - SY], [1, 1], [0, 1]], [[0.335, 0], [0.665, 0], [0.665, 1], [0.335, 1]]];
    const cuts = [...code].filter((c) => CUT[c]).map((c) => CUT[c]);
    return [...code].filter((c) => BAR[c]).map((c) => { const [x0, y0, x1, y1] = BAR[c]; return cuts.reduce(trim, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]); }).filter((p) => p.length > 2);
  };
  const glyph = (c) => { const g = LETTERS[c]; if (g === undefined) return LETTERS["-"] && bars("g"); return typeof g === "string" ? bars(g) : g.flatMap((x) => (typeof x === "string" ? bars(x) : [x])); };

  // ================================================================ shaders
  // Both figures go through one vertex shader that knows two ways to lie down.
  //   pour  every point slides along its own ray of light until it meets the floor, so the feet arrive first and the hat last
  //   peel  the flat shadow is a sheet. Past the crease it rolls up round a cylinder, then stands, then fills up to its real depth
  const PLACE = `
    uniform vec3 ray, pivot; uniform vec2 dir; uniform float cotan, pour, crease, roll, angle, rise, fill; uniform int way;
    varying vec3 sheet; varying float laid; // normal of the sheet, for its two sides; 1 where a point has reached the floor
    vec3 place(vec3 p){
      sheet = vec3(0., 1., 0.); laid = 0.;
      float need = max(p.y, 0.) / -ray.y;
      if (way == 0) return p;
      if (way == 1) { vec3 q = p + ray * min(need, pour); if (need <= pour) { q.y = .004 + need * .006; laid = 1.; } return q; }
      vec2 r = p.xz - pivot.xz, side = vec2(-dir.y, dir.x); float depth = dot(r, dir), s = depth + p.y * cotan;
      float a = max(s - crease, 0.), phi = min(a / roll, angle), len = a - phi * roll, sn = sin(phi), cs = cos(phi);
      float along = min(s, crease) + roll * sn + len * cs, up = roll * (1. - cs) + len * sn;
      sheet = vec3(-dir.x * sn, cs, -dir.y * sn);
      float tall = mix(1., 1. / cotan, rise); along = mix(along, crease + (along - crease) * tall, rise); up *= tall; // a shadow is longer than its body
      vec3 q = vec3(pivot.x, 0., pivot.z) + vec3(dir.x * along, up, dir.y * along) + vec3(side.x, 0., side.y) * dot(r, side) + sheet * (.006 + need * .003);
      return mix(q, p, fill);
    }`;
  const FIG_VS = PLACE + `
    uniform vec3 eye; uniform float line; varying vec3 n, w, o; varying float deep;
    void main(){
      vec4 p = modelMatrix * vec4(position, 1.); n = normalize((vec4(normalMatrix * normal, 0.) * viewMatrix).xyz);
      o = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); deep = p.y;
      if (line > 0.) { vec3 q = place(p.xyz); p.xyz += n * line * distance(q, eye); }
      w = place(p.xyz); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
    }`;
  const FIG_FS = `
    uniform vec3 ray, eye, sulfur, ink, paper, ochre; uniform float tone, mark, line, dark, flat_, under, flip, grid; uniform vec3 pivot; varying vec3 n, w, o, sheet; varying float deep, laid;
    // Engraved lines round the limbs: k is the share of the surface they cover. They turn to an even tint where they get too fine.
    float cut(float x, float k){ float a = fwidth(x) * .75 + 1e-4, d = abs(fract(x) - .5) * 2.; return mix(smoothstep(1. - k - a, 1. - k + a, d) * step(.02, k), k, smoothstep(.45, 1., a)); }
    void main(){
      vec3 N = normalize(n), V = normalize(eye - w); if (dot(N, V) < 0. && flat_ < .5) N = -N;
      vec3 beside = normalize(cross(V, vec3(0., 1., 0.)) * .9 + V * .55 - ray * .7 + vec3(0., .25, 0.)); float still = max(flat_, step(.5, laid)), lit = dot(N, -ray), soft = dot(N, beside), edge = 1. - abs(dot(N, V)), x = o.y / .062 + .4; vec3 c;
      if (dark < .5) { // the body: ivory, shaded with black lines
        float k = tone > .5 ? .66 * smoothstep(.34, -.5, soft) : 0.;
        c = tone > .5 ? mix(paper, ink, cut(x, k * (1. - still))) : mix(ink, paper, cut(x, .3 * smoothstep(.55, 1., soft) * (1. - still)));
        c = mix(c, ink, mark); if (line > 0.) c = ink;
        if (line == 0.) c = mix(c, paper, still * step(distance(w.xz, pivot.xz), flip)); // on black ground what lies there is all ivory
      } else { // the shadow: black, and light only scratches it
        float k = (tone > .5 ? .5 : .22) * smoothstep(.2, 1., lit) + .5 * smoothstep(.72, .98, edge) * smoothstep(-.1, .5, lit);
        c = mix(ink, sulfur, cut(x, k * (1. - flat_))); c = mix(c, sulfur, mark * (1. - flat_)); if (line > 0.) c = mix(sulfur, ink, flat_);
        float back = step(dot(normalize(sheet), V), 0.) * step(under, deep); // the sticky side of the sheet. Ink runs up it from the feet
        c = mix(c, mix(paper, ochre, cut((gl_FragCoord.x - gl_FragCoord.y) / grid, .3)), back);
      }
      gl_FragColor = vec4(c, 1.);
    }`;
  const SHADE_VS = PLACE + "void main(){ gl_Position = projectionMatrix * viewMatrix * vec4(place((modelMatrix * vec4(position, 1.)).xyz), 1.); }";
  const PRINT_VS = "uniform vec4 grow; void main(){ vec3 p = position; p.y = grow.x + (p.y - grow.x) * grow.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }";
  const FLAT_FS = "uniform vec4 ch; void main(){ gl_FragColor = ch; }";

  const GROUND = LIB + SCREEN + `
    uniform sampler2D mask; uniform mat4 inv; uniform vec3 eye, sun, sulfur, ink, paper, ochre; uniform vec2 res, pivot, slip; uniform float disc, flip, warm, tick, wake, glow;
    float pr(float a, float b){ return a + b - 2. * a * b; } // one print over the other takes the ink away again
    void main(){
      vec4 a = inv * vec4(v * 2. - 1., -1., 1.), b = inv * vec4(v * 2. - 1., 1., 1.); vec3 rd = normalize(b.xyz / b.w - a.xyz / a.w);
      vec2 s = v * res * 1080. / res.y; float px = 1080. / res.y, pa = fwidth(rd.y);
      vec2 g = eye.xz + rd.xz * min(eye.y / max(-rd.y, 1e-4), 400.); float far = length(g - eye.xz);
      vec3 yellow = sulfur * warm;
      // ---- the floor
      vec4 m = texture2D(mask, v); float fine = smoothstep(26., 7., far);
      float big = fbm(g * .35 + 3.), grit = vn(g * 46.) * .6 + vn(g * 19.) * .4, print = m.r;
      vec3 sand = yellow * (1. + .05 * (big - .5) * 2. - .1 * fine * smoothstep(.68, .9, grit));
      vec3 coal = ink + yellow * .05 * fine * smoothstep(.7, .95, grit) + yellow * .012 * big;
      float rub = 1. - fine * smoothstep(.74, .8, grit * .8 + .2 * big) * .9; // lettering on a floor is worn
      float black = pr(print * rub, m.g);
      float edge = flip - length(g - pivot) + (vn(g * 1.3) - .5) * 1.6 + (vn(g * 7.) - .5) * .35, over = step(.01, flip) * smoothstep(-.02, .02 + fwidth(edge), edge);
      float dots = dotScreen(s, sqrt(clamp(m.b * (1. - m.g) * wake, 0., 1.)) * 5.3, px, 10.);
      float haze = smoothstep(16., 90., far), mist = dotScreen(s, haze * 8.6, px, 12.);
      float soft = clamp(texture2D(mask, v + slip).g - m.g, 0., 1.);
      vec3 day = mix(sand, ochre * warm, soft * .9); day = mix(day, coal, max(dots, black));
      day = mix(day, coal, mist * (1. - black));
      vec3 night = mix(coal, yellow, print * rub); night = mix(night, yellow, mist * (1. - print));
      vec3 col = mix(day, night, over);
      // ---- the sky
      float d = acos(clamp(dot(rd, sun), -1., 1.)), up = rd.y, da = fwidth(d);
      float far2 = smoothstep(.0, 1., up * 1.7 + .25 * d), sd = dotScreen(s, 8.6 * clamp(1.15 * exp(-max(d - disc, 0.) * 2.6) - .12, 0., 1.) * smoothstep(.02, .2, up), px, 12.), sn = dotScreen(s, 8.6 * clamp(far2 * 1.25 - .62, 0., 1.), px, 12.);
      vec3 sky0 = mix(ink, yellow, sd * glow), sky1 = mix(yellow, ink, sn * .9); float turned = smoothstep(-.03, .0, log(max(flip, 1.) / 70.) * .55 - max(up, 0.) - .02 * vn(s * .05));
      vec3 sky = mix(sky0, sky1, turned);
      float in_ = smoothstep(da, -da, d - disc), halo = smoothstep(da, -da, abs(d - disc * 1.13) - disc * .018) + smoothstep(da, -da, abs(d - disc * 1.3) - disc * .008);
      sky = mix(sky, mix(yellow, ink, turned), clamp(halo, 0., 1.)); sky = mix(sky, paper, in_);
      col = mix(col, sky, smoothstep(-pa, pa, rd.y));
      gl_FragColor = vec4(col, 1.);
    }`;
  const LAST = LIB + `
    uniform sampler2D base, fig; uniform vec2 res; uniform float tick;
    void main(){
      vec2 s = v * res * 1080. / res.y; vec4 f = texture2D(fig, v); vec3 c = texture2D(base, v).rgb * (1. - f.a) + f.rgb;
      float g = h2(floor(s / 1.5) + tick * 17.) - .5; float l = dot(c, vec3(.3, .55, .15));
      gl_FragColor = vec4(c + g * mix(.035, .05, l), 1.);
    }`;

  // ================================================================ effect
  function createShadowFirst({ THREE, renderer, scene, width = 1920, height = 1080, ss = 2, subject, colors, reach = 5.75, latitude = 75, tilt = 30 } = {}) {
    const X = H.createPasses({ THREE, renderer, size: height }), aspect = width / height, owned = [], keep = (x) => { owned.push(x); return x; };
    const css = { sulfur: "#f6df0e", ink: "#0b0a07", paper: "#fff8dc", ochre: "#b98a00", ...colors }, C = Object.keys(css).reduce((o, k) => { o[k] = new THREE.Vector3(...new THREE.Color(css[k]).toArray()); return o; }, {});
    // A stencil comes with 24 bits of depth in WebGL 1, and figures that lie flat need every one of them.
    const buffer = (w, h, depth) => keep(new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: depth, stencilBuffer: depth }));
    const mask = buffer(width * ss, height * ss, false), fig = buffer(width * ss, height * ss, true), base = buffer(width, height, false);

    // ---------------------------------------------------------------- the sun
    const sinL = Math.sin(latitude * DEG), cosL = Math.cos(latitude * DEG), sinT = Math.sin(tilt * DEG), cosT = Math.cos(tilt * DEG);
    // Hour -> { to: unit vector at the sun, dir: [x, z] the shadow falls to, el, cotan: length of the shadow of one metre }
    function sunAt(hour) {
      const a = (hour - 12) * 15 * DEG, up = sinL * sinT + cosL * cosT * Math.cos(a), south = sinL * cosT * Math.cos(a) - cosL * sinT, west = cosT * Math.sin(a), flat = Math.hypot(south, west);
      return { hour, to: new THREE.Vector3(west, up, -south), dir: [-west / flat, south / flat], el: Math.asin(up), cotan: flat / up };
    }
    const hourOf = (ctx) => { const e = ctx.shot.sunEase === "swing" ? lerp(smooth(ctx.u), ctx.u, 0.35) : ctx.u; return pick(ctx.shot.sun, e, 10); };
    const leadOf = (ctx) => pick(ctx.shot.lead, smooth(ctx.u), 0.5);

    // ---------------------------------------------------------------- what is printed on the floor
    const paint = (ch, vertexShader, uniforms) => keep(new THREE.ShaderMaterial({ uniforms: { ch: { value: new THREE.Vector4(...ch) }, ...uniforms }, vertexShader, fragmentShader: FLAT_FS, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquationAlpha: THREE.MaxEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }));
    const floor = new THREE.Scene(), plain = paint([1, 0, 0, 1], PRINT_VS, { grow: { value: new THREE.Vector4(0, 1, 0, 0) } });
    const shape = (polys) => { // convex pieces to triangles, on the x-y plane
      const p = []; polys.forEach((q) => { for (let i = 1; i < q.length - 1; i++) [q[0], q[i], q[i + 1]].forEach(([x, y]) => p.push(x, y, 0)); });
      const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(p), 3)); return g;
    };
    const faces = new Map(), face = (c) => { if (!faces.has(c)) faces.set(c, shape(glyph(c))); return faces.get(c); };
    // A line of letters that fills width x height, its middle on the origin. turn: where its reader stands, 0 is +z.
    function lettering(text, [x, z, w, h], turn = 0, gap = 0.16, material = plain) {
      const g = new THREE.Group(), n = text.length, one = w / (n + (n - 1) * gap); g.rotation.order = "YXZ"; g.position.set(x, 0, z); g.rotation.set(-90 * DEG, turn * DEG, 0);
      g.userData.slots = [...text].map((c, i) => { const m = new THREE.Mesh(face(c), material); m.frustumCulled = false; m.scale.set(one, h, 1); m.position.set(-w / 2 + i * one * (1 + gap), -h / 2, 0); g.add(m); return m; });
      floor.add(g); return g;
    }
    const dial = new THREE.Group(), numerals = new THREE.Group(); floor.add(dial); dial.add(numerals);
    (() => {
      const on = (h, r) => { const s = sunAt(h); return [s.dir[0] * r, s.dir[1] * r]; }, far = (h) => reach * sunAt(h).cotan, quads = [];
      const radial = (h, r0, r1, w) => { const [x, z] = on(h, 1), a = [-z * w, x * w]; quads.push([[x * r0 + a[0], -(z * r0 + a[1])], [x * r1 + a[0], -(z * r1 + a[1])], [x * r1 - a[0], -(z * r1 - a[1])], [x * r0 - a[0], -(z * r0 - a[1])]]); };
      const curve = (r, w, from, to, n) => { for (let i = 0; i < n; i++) { const h0 = lerp(from, to, i / n), h1 = lerp(from, to, (i + 1) / n), a = on(h0, r(h0) - w), b = on(h1, r(h1) - w), c = on(h1, r(h1) + w), d = on(h0, r(h0) + w); quads.push([a, b, c, d].map(([x, z]) => [x, -z])); } };
      curve(far, 0.035, 0, 24, 288); curve((h) => far(h) + 2.55, 0.02, 0, 24, 288); curve(() => 1.05, 0.02, 0, 24, 96);
      for (let i = 0; i < 24 * 12; i++) { const h = i / 12, f = far(h), big = i % 12 === 0, half = i % 6 === 0; radial(h, f - (big ? 0.5 : half ? 0.3 : 0.16), f, big ? 0.05 : 0.018); if (big) { radial(h, 1.05, 1.3, 0.03); radial(h, 1.55, f - 0.9, 0.009); } }
      const g = new THREE.Mesh(shape(quads), plain); g.rotation.x = -90 * DEG; g.frustumCulled = false; dial.add(g);
      for (let h = 1; h <= 24; h++) { const s = sunAt(h), r = far(h) + 1.35, t = lettering(String(h), [s.dir[0] * r, s.dir[1] * r, h > 9 ? 1.5 : 0.72, 1.5], Math.atan2(s.dir[0], s.dir[1]) / DEG); numerals.add(t); }
    })();
    const burst = (() => {
      const rnd = H.mulberry32(0x5f1), quads = Array.from({ length: 26 }, (_, i) => { const a = ((i + 0.7 * rnd()) / 26) * Math.PI * 2, r0 = 0.45 + 0.2 * rnd(), r1 = r0 + 0.16 + 0.4 * rnd() * rnd(), w = 0.012 + 0.014 * rnd(), c = Math.cos(a), s = Math.sin(a); return [[c * r0, s * r0], [c * r1 - s * w, s * r1 + c * w], [c * (r1 + 0.05), s * (r1 + 0.05)], [c * r1 + s * w, s * r1 - c * w]]; });
      return Array.from({ length: 3 }, () => { const m = new THREE.Mesh(shape(quads), plain); m.rotation.x = -90 * DEG; m.frustumCulled = false; floor.add(m); return m; });
    })();
    const clocks = new Map(), words = new Map();
    const clockOf = (shot) => { if (!shot.clock) return null; if (!clocks.has(shot)) { const { on, turn = 0, gap } = shot.clock; clocks.set(shot, lettering("00 00", on, turn, gap === undefined ? 0.12 : gap)); } return clocks.get(shot); };
    const wordOf = (w) => { if (!words.has(w)) { const m = paint([1, 0, 0, 1], PRINT_VS, { grow: { value: new THREE.Vector4(0, 1, 0, 0) } }); words.set(w, { g: lettering(w.text, w.on, w.turn, w.gap, m), m }); } return words.get(w); };

    // ---------------------------------------------------------------- materials of the figures
    const place = () => ({ ray: { value: new THREE.Vector3() }, pivot: { value: new THREE.Vector3() }, dir: { value: new THREE.Vector2(0, 1) }, cotan: { value: 1 }, pour: { value: 0 }, crease: { value: 0 }, roll: { value: 1 }, angle: { value: 0 }, rise: { value: 0 }, fill: { value: 0 }, way: { value: 0 } });
    const U = { ...place(), eye: { value: new THREE.Vector3() }, sulfur: { value: C.sulfur }, ink: { value: C.ink }, paper: { value: C.paper }, ochre: { value: C.ochre }, dark: { value: 0 }, flat_: { value: 0 }, under: { value: 0 }, flip: { value: 0 }, grid: { value: (17 * height * ss) / 1080 } }, lineW = { value: 0.002 };
    const skins = new Map(), hull = keep(new THREE.ShaderMaterial({ uniforms: { ...U, tone: { value: 0 }, mark: { value: 0 }, line: lineW }, vertexShader: FIG_VS, fragmentShader: FIG_FS, side: THREE.BackSide, extensions: { derivatives: true } }));
    const skinOf = (m) => {
      if (!skins.has(m.uuid)) { const c = m.color || { r: 1, g: 1, b: 1 }; skins.set(m.uuid, keep(new THREE.ShaderMaterial({ uniforms: { ...U, tone: { value: c.r * 0.3 + c.g * 0.55 + c.b * 0.15 > 0.3 ? 1 : 0 }, mark: { value: m.userData.mark ? 1 : 0 }, line: { value: 0 } }, vertexShader: FIG_VS, fragmentShader: FIG_FS, side: THREE.DoubleSide, extensions: { derivatives: true } }))); }
      return skins.get(m.uuid);
    };
    const shade = paint([0, 1, 0, 1], SHADE_VS, U), parts = []; subject.object.traverse((o) => { if (o.isMesh) parts.push({ o, m: o.material }); });
    const dress = (f) => parts.forEach(({ o, m }) => { o.material = f ? f(Array.isArray(m) ? m[0] : m) : m; });

    // Flakes of ink that come off while the sheet is torn from the floor. Each one knows when the crease passes it.
    const chips = (() => {
      const rnd = H.mulberry32(0xc41b), N = 130, seeds = Array.from({ length: N }, () => [rnd(), rnd(), rnd(), rnd(), rnd(), rnd()]), make = () => { const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 9), 3)); return g; };
      const room = new THREE.Scene(), meshes = [C.ink, C.sulfur].map((c) => { const m = new THREE.Mesh(make(), keep(new THREE.ShaderMaterial({ uniforms: { ch: { value: new THREE.Vector4(c.x, c.y, c.z, 1) } }, vertexShader: "void main(){ gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }", fragmentShader: FLAT_FS, side: THREE.DoubleSide }))); m.frustumCulled = false; room.add(m); return m; });
      return (camera, pivot, sun, peel, seconds) => { // seconds: how long the whole trade takes
        const far = reach * 0.86 * sun.cotan, [dx, dz] = sun.dir;
        meshes.forEach((m, which) => {
          const p = m.geometry.attributes.position;
          seeds.forEach(([a, b, c, d, e, h], i) => {
            const s = a * far * 0.97, born = 0.64 * Math.pow(1 - s / far, 1 / 1.35), age = (peel.k - born) * seconds, y = (1.6 + 4.6 * c) * age - 5.2 * age * age, on = i % 2 === which && age > 0 && y > 0;
            const along = s - (0.3 + 1.8 * d) * age, across = (b - 0.5) * (1.1 + 2.4 * age), size = on ? 0.03 + 0.11 * e * e : 0, turn = h * 6 + age * (4 + 9 * d);
            for (let j = 0; j < 3; j++) { const q = turn + j * 2.09 + (j === 1 ? 0.5 * e : 0), u = Math.cos(q) * size, v = Math.sin(q) * size, w = Math.sin(turn * 1.3) * u; p.setXYZ(i * 3 + j, pivot.x + dx * (along + u) - dz * (across + w), Math.max(0.01, y + v), pivot.z + dz * (along + u) + dx * (across + w)); }
          });
          p.needsUpdate = true;
        });
        renderer.setRenderTarget(fig); renderer.render(room, camera);
      };
    })();
    const ground = X.material(GROUND, { mask: mask.texture, inv: new THREE.Matrix4(), eye: U.eye.value, sun: new THREE.Vector3(), sulfur: C.sulfur, ink: C.ink, paper: C.paper, ochre: C.ochre, res: [width, height], pivot: [0, 0], slip: [0, 0], disc: 0.12, flip: 0, warm: 1, tick: 0, wake: 1, glow: 1 }, { ...X.solid(), extensions: { derivatives: true } });
    const last = X.material(LAST, { base: base.texture, fig: fig.texture, res: [width, height], tick: 0 }, X.solid());

    // ================================================================ the trade
    // Everything that happens in a "peel" shot, from the seconds since it began. k runs 0..1 over the trade.
    function tradeOf(ctx, sun) {
      const { shot, k: f, n } = ctx, { from = 0, frames = 54 } = shot.peel || {}, k = (f - from) / frames;
      const open = ramp(k, 0, 0.3), stand = smooth(ramp(k, 0.38, 0.72)), over = Math.sin(ramp(k, 0.55, 1) * Math.PI) * 0.1;
      return {
        k, pour: k <= 0 ? 0 : Math.pow(ramp(k, 0.14, 0.64), 1.5) * (reach * 1.5) / Math.sin(sun.el),
        crease: 1 - Math.pow(ramp(k, 0, 0.64), 1.35), roll: lerp(1.5, 0.35, ramp(k, 0.1, 0.7)),
        angle: lerp(lerp(0.3, 2.5, smooth(open)), Math.PI / 2, stand) + over, rise: stand, fill: smooth(ramp(k, 0.7, 1)), ink: lerp(-0.2, reach * 1.3, Math.pow(ramp(k, 0.56, 0.84), 1.5)),
        flip: Math.max(0, f - (shot.flip === undefined ? from + frames * 0.3 : shot.flip)),
        peeling: k > 0, n,
      };
    }

    // Where the far end of a flat shadow is, from the feet.
    const tipOf = ({ anchors: { crown }, pos }, { dir, cotan }) => (crown.x - pos.x) * dir[0] + (crown.z - pos.z) * dir[1] + (crown.y + 0.3) * cotan;

    // ================================================================ camera
    const eye = new THREE.Vector3(), aim = new THREE.Vector3();
    function applyCamera(ctx, camera) {
      const { at = [0, 2.6, 0], run = 0.3, ...w } = ctx.shot.view || {}, e = lerp(1 - Math.pow(1 - ctx.u, 2.6), ctx.u, run), moving = Array.isArray(at[0]);
      aim.set(...[0, 1, 2].map((i) => (moving ? lerp(at[0][i], at[1][i], e) : at[i])));
      let kick = 0; (ctx.shot.kicks || []).forEach((x) => { const d = ctx.t - x; if (d >= -1e-4) kick = Math.max(kick, Math.exp(-d * 12)); });
      const fov = pick(w.fov, e, 32), h = pick(w.h, e, 4) * (1 - 0.035 * kick), d = h / Math.tan((fov * DEG) / 2), az = pick(w.az, e, 0) * DEG, el = pick(w.el, e, 30) * DEG;
      camera.position.set(aim.x + d * Math.sin(az) * Math.cos(el), Math.max(0.05, aim.y + d * Math.sin(el)), aim.z + d * Math.cos(az) * Math.cos(el));
      if (el > 1.5) camera.up.set(-Math.sin(az), 0, -Math.cos(az)); else camera.up.set(0, 1, 0);
      camera.lookAt(aim); camera.up.set(0, 1, 0);
      camera.rotateZ((pick(w.roll, e, 0) + kick * 1.1 * Math.sin(ctx.t * 83)) * DEG);
      camera.translateX(-pick(w.x, e, 0) * h * aspect + 0.02 * h * kick * Math.sin(ctx.t * 141)); camera.translateY(-pick(w.y, e, 0) * h + 0.02 * h * kick * Math.cos(ctx.t * 117));
      Object.assign(camera, { fov, aspect, near: 0.5, far: 300 }); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    }

    // ================================================================ frame
    const inv = new THREE.Matrix4(), p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
    const light = (sun) => { U.ray.value.copy(sun.to).negate(); U.dir.value.set(...sun.dir); U.cotan.value = sun.cotan; };
    const lay = (way, more = {}) => { U.way.value = way; Object.keys(more).forEach((k) => { U[k].value = more[k]; }); };
    const channel = (r, g, b) => shade.uniforms.ch.value.set(r, g, b, 1);
    function draw(camera, to) { renderer.setRenderTarget(to); renderer.render(scene, camera); }
    function figure(camera) { dress(() => hull); draw(camera, fig); dress(skinOf); draw(camera, fig); }

    function render(ctx, camera, target = null) {
      const { shot, t, f } = ctx, part = shot.part || "before", sun = sunAt(hourOf(ctx)), lead = leadOf(ctx), peel = part === "peel" ? tradeOf(ctx, sun) : null;
      const solid = part === "after" || (peel && peel.peeling), turned = part === "after" ? 1e3 : peel ? 11 * Math.pow(peel.flip / 14, 5) : 0;
      U.eye.value.copy(camera.position); light(sun); U.flip.value = turned; lineW.value = (1.9 / 1080) * 2 * Math.tan((camera.fov * DEG) / 2);
      X.guard(scene, () => {
        // ---- the mask: red what is printed, green the shadow, blue its wake
        renderer.setRenderTarget(mask); renderer.setClearColor(0, 0); renderer.clear();
        dial.visible = shot.dial !== false; numerals.visible = shot.dial !== "marks"; clocks.forEach((g) => { g.visible = false; }); words.forEach(({ g }) => { g.visible = false; });
        const clock = clockOf(shot);
        if (clock) { clock.visible = true; const fast = Math.abs(sun.hour - hourOf(ctx.score.at(Math.max(shot.t0, t - 1 / 60)))) > 0.1, m = Math.floor((((sun.hour % 24) + 24) % 24) * (fast ? 1 : 60) + 1e-6) * (fast ? 60 : 1), s = `${String(Math.floor(m / 60)).padStart(2, "0")} ${String(m % 60).padStart(2, "0")}`; clock.userData.slots.forEach((o, i) => { o.geometry = face(s[i]); }); }
        ctx.words.forEach((w) => { if (!w.on) return; const { g, m } = wordOf(w), u = ramp(f - w.f0 + 1, 0, w.rise === undefined ? 9 : w.rise), b = 1 - Math.pow(1 - u, 3) * Math.cos(u * 4); g.visible = true; m.uniforms.grow.value.set(0, b, 0, 0); });
        burst.forEach((m) => { m.visible = false; });
        (shot.marks || []).filter((x) => t >= x.at - 1e-4 && t - x.at < 0.3).slice(-3).forEach((x, i) => { const u = (t - x.at + 1 / 60) / 0.32, m = burst[i]; m.visible = true; m.position.set(x.on[0], 0, x.on[1]); m.rotation.z = x.at * 7; m.scale.setScalar(x.r * (1 - Math.pow(1 - u, 3))); });
        renderer.render(floor, camera);

        if (!solid) {
          dress(() => shade); lay(1, { pour: 1e4 });
          if (shot.trail !== 0) for (let i = 7; i > 0; i--) { // where the shadow was: another sun and another pose
            const was = ctx.score.at(Math.max(shot.t0, t - i / 75)); if (was.shot !== shot) continue;
            light(sunAt(hourOf(was))); subject.pose(was.t + leadOf(was)); channel(0, 0, 0.75 * Math.pow(1 - i / 8, 1.1)); draw(camera, mask);
          }
          light(sun); subject.pose(t + lead); channel(0, 1, 0); draw(camera, mask);
        }

        // ---- the figures
        renderer.setRenderTarget(fig); renderer.setClearColor(0, 0); renderer.clear();
        if (solid) { // the shadow is a body now
          const s = subject.pose(t + lead); U.pivot.value.copy(s.pos);
          Object.assign(U.dark, { value: 1 }); U.flat_.value = peel ? 1 - peel.fill : 0; U.under.value = peel ? peel.ink : 1e3;
          if (peel && peel.fill < 1) lay(2, { crease: peel.crease * tipOf(s, sun), roll: peel.roll, angle: peel.angle, rise: peel.rise, fill: peel.fill }); else lay(0);
          figure(camera);
        }
        subject.pose(t); U.dark.value = 0;
        if (part === "after") { U.flat_.value = 1; lay(1, { pour: 1e4 }); } else if (peel && peel.peeling) { U.flat_.value = ramp(peel.k, 0.45, 0.8); lay(1, { pour: peel.pour }); } else { U.flat_.value = 0; lay(0); }
        figure(camera); dress(null);

        if (peel && peel.peeling) chips(camera, U.pivot.value, sun, peel, ((shot.peel || {}).frames || 54) / 60);

        // ---- the picture
        inv.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse).invert();
        p0.set(0, 0, 0).project(camera); p1.set(-sun.dir[0] * 0.05, 0, -sun.dir[1] * 0.05).project(camera);
        const slip = [(p1.x - p0.x) * aspect, p1.y - p0.y], l = Math.hypot(...slip) || 1;
        X.pass(ground, base, { inv, sun: sun.to, pivot: [subject.pose(t).pos.x, 0], slip: [(-slip[0] / l / aspect) * 0.006, (-slip[1] / l) * 0.006], disc: (shot.disc === undefined ? 7 : shot.disc) * DEG, flip: turned, warm: lerp(0.9, 1, ramp(sun.el / DEG, 15, 40)), tick: f, wake: shot.trail === undefined ? 1 : shot.trail });
        X.pass(last, target, { tick: f % 97 });
      });
      renderer.setRenderTarget(null);
    }
    function dispose() { owned.forEach((x) => x.dispose()); X.dispose(); }
    return { applyCamera, render, sunAt, leadOf, hourOf, dispose };
  }

  H.createShadowFirst = createShadowFirst;
})(typeof window !== "undefined" ? window : globalThis);
