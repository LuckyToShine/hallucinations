// Hallucinations: rorschach.
// Wet black ink on bone paper. A figure is printed on one half of a sheet; every fold through the spine gives it a mirror
// image, and the two halves together are a creature. The sheet is a real page turning in space: it bends while it moves,
// shades itself, lets the stain show through its back, and threads of ink hang between the halves until they snap.
// The last creature can open its eyes. It is the one thing on the sheet that is not symmetrical: both eyes look the same way.
//
//   const blot = H.createRorschach({ THREE, renderer, width, height, subject });
//   const ctx = score.at(t);
//   blot.render(ctx);                                  // a finished picture on the canvas, or render(ctx, target)
//
// The subject is a silhouette, not a mesh: { pose(t) -> { bones, veil, hub, spots, wash } }, on one half of the sheet, where x
// runs from the spine (0) to the outer edge (1) and y from -0.72 to 0.72. It must give the same answer for the same t.
//   bones    up to 32 of [x0, y0, r0, x1, y1, r1, blend]: round limbs in full black that flow together over `blend`
//   veil     48 points of a closed curve: cloth in thin grey ink. hub: [x, y] the folds of the cloth run away from
//   spots    two of [x, y, radius, strength]: rings that the water has left in the veil. Below zero: a dark pool. wash: how dark the veil is
// Options
//   colors   { paper "#e6dac2", ink "#0b0a0d", desk "#582620", stamp "#a3221b" }, any subset, written as hex
//   light    [x, y, z] towards the window, default [-0.46, 0.5, 0.72]
//   samples  multisampling of the picture, default 4, needs WebGL 2. threads 760 between the halves, detail 1024 side of the ink map
// ctx.shot, all times in frames after the cut. A shot is one blot: it starts shut and the next one starts when it is shut again
//   open     frames the sheet takes to open, default 30. 0: it lies open from the first frame
//   shut     frames it takes to shut before the cut, default 14. 0: it stays open
//   hinge    [a, b, c] share of the turn that the left half does: while shut, while it opens, while it shuts. Default [1, 1, 1].
//            0.5 lifts both halves like a book
//   flaps    [[frame, degrees, length]]: the open sheet beats like a wing
//   blank    "left" or "right": this half has no ink on it yet
//   grow     [from, to, frames]: the ink spreads out of its thinnest line. 1 is the full figure, above 1 it bleeds further
//   soak     [[frame, x], ...]: how dark the veil is, 1 as the subject says
//   drop     { at: [x, y], size, frame: it lands, run: frames the ink takes to run out into the figure }, on the right half
//   eyes     { at: [x, y], size, slant, open: [[frame, 0..1], ...], look: [[frame, x, y], ...], pupil: [[frame, radius], ...] }
//   cam      [[frame, { look: [x, y, z], dist, tilt, az, roll, fov }], ...], degrees. tilt 0 looks straight down on the sheet
//   words    { text, at: [x, y] left end of the baseline on the sheet (x -1..1), px height of the capitals, type: letters per
//            second, ink: "ink" or "stamp" }, printed on the paper. Dry, so they never fold over. Up to four per shot
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, smooth, DEG } = H.math;
  const HALF = 0.72, BONES = 32, VEIL = 48, LABELS = 4, DEFAULT_LIGHT = [-0.46, 0.5, 0.72];

  // ================================================================ shaders
  const NOISE = H.GLSL.LIB.slice(H.GLSL.LIB.indexOf("float h1"), H.GLSL.LIB.indexOf("vec3 tone"));
  // The figure as two distances, one map for both halves. r: body, g: veil. Negative inside.
  const FIELD = NOISE + `
    varying vec2 v; uniform vec4 a[${BONES}], b[${BONES}]; uniform vec2 veil[${VEIL}]; uniform float count; uniform vec4 flow;
    float limb(vec2 p, vec4 A, vec4 B){ // a cone with round ends
      vec2 d = B.xy - A.xy, q = p - A.xy; float l2 = max(dot(d, d), 1e-6), h = clamp(dot(q, d) / l2, 0., 1.);
      return length(q - d * h) - mix(A.z, B.z, h);
    }
    float smin(float x, float y, float k){ float h = max(k - abs(x - y), 0.) / k; return min(x, y) - h * h * k * .25; }
    float body(vec2 p){ float d = 9.; for (int i = 0; i < ${BONES}; i++) if (float(i) < count) d = smin(d, limb(p, a[i], b[i]), a[i].w); return d; }
    float cloth(vec2 p){
      float d = 9., s = 1.; vec2 e, w, f;
      for (int i = 0; i < ${VEIL}; i++) {
        vec2 P = veil[i], Q = i == ${VEIL - 1} ? veil[0] : veil[i + 1]; e = P - Q; w = p - Q; f = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-9), 0., 1.); d = min(d, dot(f, f));
        bvec3 c = bvec3(p.y >= Q.y, p.y < P.y, e.x * w.y > e.y * w.x); if (all(c) || all(not(c))) s = -s;
      }
      return s * sqrt(d);
    }
    void main(){
      vec2 p = vec2(v.x, (v.y - .5) * ${(2 * HALF).toFixed(3)}), m = vec2(-p.x, p.y);
      vec2 d = vec2(smin(body(p), body(m), .03), min(cloth(p), cloth(m))); // the two halves run together at the spine
      if (flow.z < 3.) { vec2 f = p - flow.xy; float w = vn(vec2(atan(f.y, f.x) * 3., length(f) * 3.)) * .16 - .08; d = vec2(-smin(-d.x, -(length(f) + w - flow.z), .05), max(d.y, length(f) + w * 1.6 - flow.w)); } // it runs out from where the drop fell
      gl_FragColor = vec4(d, 0., 1.);
    }`;
  // How high the ink stands: a pool with round shoulders, blurred afterwards so that highlights run smoothly.
  const POOL = NOISE + `
    varying vec2 v; uniform sampler2D field; uniform float spread;
    void main(){
      vec2 p = vec2(v.x, (v.y - .5) * ${(2 * HALF).toFixed(3)}), f = texture2D(field, v).rg - spread;
      float e = clamp(-f.x / .034, 0., 1.), w = clamp(-f.y / .02, 0., 1.);
      gl_FragColor = vec4(sqrt(1. - (1. - e) * (1. - e)) * (1. + .5 * (vn(p * 9. + 4.) - .5)) + .1 * w * smoothstep(.45, .8, vn(p * 7. + 31.)), 0., 0., 1.);
    }`;

  const SPACE = `
    uniform float fold[2], curl[2]; // angle of the left and of the right half, and how far each bends
    // A point s along a half that leaves the spine at angle t and bends by c on its way. xy: place in the x-z plane, z: angle there
    vec3 arc(float s, float t, float c){ float e = t + c * s; return abs(c) < .002 ? vec3(s * cos(t), s * sin(t), t) : vec3((sin(e) - sin(t)) / c, (cos(t) - cos(e)) / c, e); }`;
  const PAGE_VS = SPACE + `
    uniform float side; varying vec2 q; varying vec3 W, N;
    void main(){
      float s = position.x, rough = sin(position.y * 31. + side) * .0016 + sin(position.y * 83.) * .0009; s += step(.999, s) * rough;
      vec3 r = side < 0. ? arc(s, fold[0], curl[0]) : arc(s, fold[1], curl[1]);
      q = vec2(position.x, position.y + step(.7199, abs(position.y)) * sin(s * 47. + position.y) * .0016);
      N = vec3(-sin(r.z) * side, 0., cos(r.z)); W = vec3(r.x * side, q.y, r.y) - N * .0024;
      gl_Position = projectionMatrix * viewMatrix * vec4(W, 1.);
    }`;
  const LIGHT = `
    uniform vec3 eye, sun;
    float sun1(vec3 P, float t, float side){ // share of the light that gets past one half of the sheet, soft with distance
      vec2 d = vec2(cos(t) * side, sin(t)), n = vec2(-d.y, d.x); float k = dot(n, sun.xz); if (abs(k) < 1e-3) return 1.;
      float l = -dot(n, P.xz) / k; if (l < .004) return 1.;
      vec3 h = P + sun * l; float s = dot(h.xz, d), w = .012 + .3 * l;
      return 1. - smoothstep(-w * .3, w * .3, s) * smoothstep(1. + w, 1. - w, s) * smoothstep(${HALF} + w, ${HALF} - w, abs(h.y)) * smoothstep(.004, .03, l);
    }
    // The window throws its cross on everything.
    float cross1(vec3 P){ vec2 p = P.xy - sun.xy / sun.z * P.z; p = vec2(p.x * .94 + p.y * .34, p.y * .94 - p.x * .34) - vec2(.1, .02); vec2 a = abs(p), w = vec2(1.28, .86); float pane = smoothstep(w.x + .09, w.x - .09, a.x) * smoothstep(w.y + .09, w.y - .09, a.y) * mix(1., smoothstep(.0, .11, abs(p.x + .02)), .8) * mix(1., smoothstep(0., .11, abs(p.y - .1)), .8); return mix(.52, 1., pane); }
    uniform vec4 ball; // the drop on its way down
    float shade(vec3 P){ vec3 d = ball.xyz - P; float l = max(dot(d, sun), 0.), e = length(d - sun * l), w = .01 + .22 * l; return ball.w > 0. ? 1. - .9 * smoothstep(ball.w + w, ball.w - w, e) * clamp(ball.w / w, .0, 1.) : 1.; }
    // What the wet ink mirrors: a tall window with a cross in it, a strip of lamp light and a dim ceiling.
    vec3 room(vec3 R){
      if (R.z < .02) return vec3(.012, .011, .010);
      vec2 w = R.xy / R.z, a = abs(w - vec2(-.62, .66)), b = abs(w - vec2(1.05, -.1));
      float pane = smoothstep(.40, .36, a.x) * smoothstep(.56, .52, a.y) * smoothstep(.02, .06, a.x) * smoothstep(.02, .06, abs(w.y - .78)), strip = smoothstep(.16, .05, b.x) * smoothstep(1.3, .6, b.y);
      return vec3(.94, 1., 1.1) * pane * (1.1 + 1.9 * smoothstep(.2, 1.2, w.y) * smoothstep(-.1, -1., w.x)) + vec3(1.1, .92, .7) * strip * .5 + vec3(.03, .034, .042) * (.3 + R.z);
    }`;

  const INK = NOISE + SPACE + LIGHT + `
    varying vec2 q; varying vec3 W, N; uniform sampler2D field, pool; uniform vec3 paper, ink, stamp; uniform vec2 hub; uniform vec4 spots[2], iris, lid; uniform float side, blank, spread, wet, open, wash;
    uniform sampler2D w0, w1, w2, w3; uniform vec4 box[${LABELS}], run[${LABELS}]; // words: x, y, width, height; letters typed, stamp
    vec2 at(vec2 p){ return texture2D(field, vec2(p.x, p.y / ${(2 * HALF).toFixed(3)} + .5)).rg - spread; }
    float deep(vec2 p){ return texture2D(pool, vec2(p.x, p.y / ${(2 * HALF).toFixed(3)} + .5)).r; }
    float print(sampler2D t, int i, vec4 b, vec4 r, vec2 p){ vec2 u = (p - b.xy) / b.zw; return step(0., u.x) * step(u.x, min(1., r.x)) * step(0., u.y) * step(u.y, 1.) * smoothstep(.34, .62, texture2D(t, u).r + (vn(p * 190.) - .5) * .5); }
    // Drops that flew off the edge: one per cell, rarer further out.
    float drops(vec2 p, float cell, float far){
      vec2 g = floor(p * cell); float m = 0.;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 c = g + vec2(i, j), o = (c + .15 + .7 * vec2(h2(c), h2(c + 37.))) / cell; if (o.x < 0.) continue;
        vec2 f = at(o); float d = min(f.x, f.y + .02), r = (.09 + .3 * pow(h2(c + 71.), 5.)) / cell;
        if (d > r && h2(c + 9.) < .42 * exp(-d / far)) m = max(m, smoothstep(r, r * .8, length((p - o) * vec2(1. + .5 * h2(c + 5.), 1.)) * (1. + .5 * vn(p * cell * 3.))));
      }
      return m;
    }
    void main(){
      vec3 V = normalize(eye - W), n = normalize(N); bool front = dot(n, V) > 0.; vec3 up = front ? n : -n;
      vec2 p = q, P = vec2(q.x * side, q.y); // on the half, on the whole sheet
      // ---- paper: fibres, a tooth that catches the light, a little age towards the edges
      float grain = vn(P * 420.) * .5 + vn(P * vec2(160., 900.) + 7.) * .3 + vn(P * vec2(900., 140.)) * .3, cloud = fbm(P * 3.1 + 5.), fibre = smoothstep(.86, .99, vn(vec2(P.x * 30. + 9. * vn(P * 14.), P.y * 260. + 30. * vn(P * 11. + 3.))));
      vec3 c = paper * (.93 + .09 * cloud) * (.955 + .09 * (grain - .5)) * (1. - fibre * .07);
      float rim = min(1. - p.x, ${HALF} - abs(p.y)); c *= mix(vec3(.9, .84, .74), vec3(1.), smoothstep(-.01, .12, rim + .05 * (cloud - .5)));

      // ---- where the ink is. Coarse wander, fine feathers, and hairs that run along the fibres of the paper
      vec2 warp = vec2(vn(p * 11. + 2.), vn(p * 11. + 19.)) - .5; float n1 = fbm(p * 13. + warp * 2.) - .5, n2 = vn(p * 75.) - .5, hair = pow(1. - abs(vn(p * vec2(95., 70.) + warp * 9.) * 2. - 1.), 5.);
      vec2 f = at(p + warp * .012); float lost = side < 0. ? 1. : 0., wild = smoothstep(.38, .68, vn(p * 6.5 + 60.));
      float dB = f.x + n1 * .016 + n2 * .004, dV = f.y + n1 * .034 + n2 * .007; hair *= wild; dB -= hair * .0055 * smoothstep(.006, .0, dB); dV -= hair * .010 * smoothstep(.009, .0, dV); float have = 1. - blank, px = fwidth(p.y) * .75 + .0006;
      float body = smoothstep(px, -px, dB + lost * .0015), cloth = smoothstep(px * 2., -px * 2., dV);

      // thin ink: folds that run away from the hub, tide marks along the edge, water rings, darker where the body feeds it
      vec2 h = p - hub; float turn = atan(h.y, h.x), folds = fbm(vec2(turn * 5.5 + n1 * 1.2, length(h) * 1.4)), veins = pow(1. - abs(vn(vec2(turn * 9. + n1, length(h) * .8 + 3.)) * 2. - 1.), 9.);
      float pools = smoothstep(.35, .75, fbm(p * 5.3 + warp + 11.)), thin = .34 + 1.5 * folds * folds + 1.5 * pools * folds * folds + 1.1 * veins * smoothstep(.0, .2, length(h));
      thin *= wash; thin += 1.3 * exp(-abs(dV + .003) / .0035) + .5 * exp(-max(-dV, 0.) / .03) + 1.3 * exp(-max(dB, 0.) / .035);
      for (int i = 0; i < 2; i++) { float d = (length((p - spots[i].xy) * vec2(1., 1.15)) + n1 * .014) / spots[i].z, k = max(spots[i].w, 0.) * smoothstep(1.35, 1.2, d); thin += max(-spots[i].w, 0.) * smoothstep(1.3, .3, d); thin = mix(thin, mix(.16, 3.4, max(smoothstep(.52, .46, d), smoothstep(.74, .84, d))), k); }
      float dense = max(body * (4.4 + .9 * deep(p)), cloth * thin);
      dense = max(dense, (1. - max(body, cloth)) * (.20 * exp(-max(dV, 0.) / .012) + .26 * exp(-max(dB, 0.) / .010)) * (.6 + .8 * hair)); // what the paper drinks past the edge
      dense = max(dense, 3.6 * max(drops(p, 21., .03), max(drops(p + 3.7, 52., .05), drops(p + 8.1, 120., .03))));
      dense *= 1. - lost * .42 * smoothstep(.42, .8, fbm(p * 34. + 40.) * .7 + .4 * vn(p * 130.) * vn(p * 9. + 8.)) * smoothstep(-.03, .004, dB); // the copy is a little dry at the edges
      float eyeOn = 0., gloss = body; vec3 sclera = vec3(0.);

      // ---- the eyes: bone paper that the ink gives back
      if (open > 0.) {
        vec2 e = p - iris.xy; float cs = cos(lid.z), sn = sin(lid.z); e = vec2(cs * e.x + sn * e.y, cs * e.y - sn * e.x) / iris.z;
        float x = clamp(1. - e.x * e.x, 0., 1.), top = open * (.56 * x + .08 * e.x * x), low = -open * .36 * x * (1. + .15 * e.x), edge = min(top - e.y, e.y - low) + (n2 * .05 + n1 * .05), a = smoothstep(.0, .035, edge) * step(abs(e.x), 1.);
        vec2 g = vec2(iris.w * side, lid.w); vec2 gr = vec2(cs * g.x + sn * g.y, cs * g.y - sn * g.x), o = e - vec2(0., .06) - gr * .36; float r = length(o), an = atan(o.y, o.x), R = .36;
        float rays = vn(vec2(an * 9., r * 5.)) * .6 + vn(vec2(an * 23., r * 9. + 4.)) * .5, inIris = smoothstep(R + .02, R - .01, r + n2 * .012), pupil = smoothstep(lid.y + .014, lid.y - .006, r + n2 * .01);
        float ring = smoothstep(R - .1, R, r), veinsE = pow(1. - abs(vn(e * vec2(5., 13.) + n1 * 3.) * 2. - 1.), 12.) * smoothstep(.3, .95, abs(e.x));
        float de = mix(.07 + .55 * smoothstep(.2, 0., edge) + .5 * veinsE + .35 * smoothstep(.55, 1., abs(e.x)), .5 + 1.9 * rays * rays * smoothstep(R, .1, r) + 2.1 * ring * ring, inIris); de = mix(de, 4.2, pupil);
        de += 2.4 * smoothstep(.2, .0, top - e.y) * smoothstep(.2, .0, top - e.y) * step(e.y, top); // the upper lid throws a shadow on it
        dense = mix(dense, de, a); eyeOn = a; gloss = mix(gloss, max(pupil, inIris * .55), a);
        vec2 s = o - vec2(-.11 * side, .13); sclera = vec3(1.) * a * inIris * (smoothstep(.07, .05, length(s * vec2(1., .8)))  + .5 * smoothstep(.03, .015, length(o - vec2(.1 * side, -.12))));
      }
      dense *= have * (front ? 1. : 0.); gloss *= have;

      // ---- the back of the sheet: only what has soaked through
      if (!front) dense = (.5 * smoothstep(.02, -.03, f.x + n1 * .05) + .16 * smoothstep(.02, -.03, f.y + n1 * .06)) * (.65 + .6 * vn(p * 60.)) * (1. - blank * .999);
      vec3 stain = exp(-dense * (vec3(1.) + (1. - ink / max(ink.r, max(ink.g, ink.b))) * .35) * 1.05); c = c * stain + ink * (1. - stain);

      // ---- words, dry and printed
      if (front) { float k[${LABELS}]; k[0] = print(w0, 0, box[0], run[0], P); k[1] = print(w1, 1, box[1], run[1], P); k[2] = print(w2, 2, box[2], run[2], P); k[3] = print(w3, 3, box[3], run[3], P);
        for (int i = 0; i < ${LABELS}; i++) c = mix(c, mix(ink * 1.6, stamp, run[i].y), k[i] * (.9 + .1 * grain)); }

      // ---- light
      float other = side < 0. ? sun1(W + up * .003, fold[1], 1.) : sun1(W + up * .003, fold[0], -1.), gap = 3.14159 - fold[0] - fold[1];
      vec3 tooth = normalize(up + vec3(vn(P * 300.) - .5, vn(P * 300. + 50.) - .5, 0.) * .10 * (1. - clamp(dense, 0., 1.)));
      float lam = max(dot(tooth, sun), 0.), sky = .5 + .5 * up.z, pit = front ? mix((1. - cos(gap)) * .5, 1., .18 + .3 * p.x) : 1., gutter = front ? 1. - .34 * exp(-p.x / .009) - .16 * exp(-p.x / .06) : 1. - .25 * exp(-p.x / .01);
      float sunny = cross1(W) * shade(W); vec3 lit = vec3(1.06, 1., .9) * lam * (front ? other : 1.) * 1.12 * sunny + vec3(.30, .32, .36) * sky * pit;
      lit += vec3(.95, .86, .7) * .22 * (1. - cos(3.14159 - gap)) * .5 * (front ? 1. : 0.) * (1. - .6 * p.x); // light that the other half hands on
      float thru = front ? 0. : max(dot(-up, sun), 0.) * .22; // and a little that shines through the sheet
      c *= (lit + thru * vec3(1., .8, .55)) * gutter;

      // ---- the wet look: the window in the pool, sharper and brighter at a low angle
      if (front && gloss > .01) {
        vec2 o = vec2(.0045, 0.); vec2 s = vec2(deep(p + o.xy) - deep(p - o.xy), deep(p + o.yx) - deep(p - o.yx)) / .009 * .030;
        s += (vec2(vn(p * 24. + 5.), vn(p * 24. + 55.)) - .5) * .022 + (vec2(vn(p * 7.), vn(p * 7. + 9.)) - .5) * .12; s *= 1. - eyeOn * .85;
        vec3 T = normalize(cross(vec3(0., 1., 0.), n)), m = normalize(n - T * s.x * side - vec3(0., 1., 0.) * s.y);
        float fres = .045 + .9 * pow(1. - clamp(dot(m, V), 0., 1.), 5.); vec3 R = reflect(-V, m);
        float seen = mix(.3, 1., other) * smoothstep(.0, .5, 1. - cos(gap));
        c += room(R) * (fres * 3.4) * gloss * wet * seen * smoothstep(-.0, -.006, dB + (eyeOn > .5 ? -.02 : 0.));
      }
      c += sclera * .85;
      gl_FragColor = vec4(c, 1.);
    }`;

  // Threads of ink between two points that touched a moment ago. They thin in the middle, snap, and draw back into drops.
  const THREAD_VS = NOISE + SPACE + `
    attribute vec4 seed, more; uniform sampler2D field; uniform float on, spread, tick; varying vec3 W, N;
    vec3 leaf(vec2 p, float s){ vec3 r = s < 0. ? arc(p.x, fold[0], curl[0]) : arc(p.x, fold[1], curl[1]); return vec3(r.x * s, p.y, r.y); }
    void main(){
      float d = texture2D(field, vec2(seed.x, seed.y / ${(2 * HALF).toFixed(3)} + .5)).r - spread, u = position.x, turn = position.y;
      vec3 A = leaf(seed.xy, -1.), B = leaf(seed.xy + vec2(more.x, more.y), 1.), C = B - A; float len = length(C), reach = .08 + .95 * seed.w * seed.w, q = len / reach;
      float r0 = (.0035 + .0145 * seed.z * seed.z) * clamp(-d / .03, 0., 1.5), mid = abs(u * 2. - 1.), neck = mix(1., .13 + .12 * seed.z, smoothstep(.15, .95, q)), prof = mix(neck, 1., mid * mid * mid) + .55 * pow(mid, 9.);
      float back = smoothstep(1., 1.55, q), cut = 1. - back * 1.02, end = mid - (1. - cut); // after the snap both ends run home
      if (q > 1.) prof = mid < back ? 0. : prof * mix(1., .9, back) + .7 * exp(-pow((mid - back) * 16. - 1.2, 2.)) * (1. - back);
      float r = r0 * prof * step(d, -.003) * on * step(.02, len) * step(back, .985);
      vec3 mean = (A + B) * .5, p = A + C * u; float bow = (1. - mid * mid);
      p.y += bow * (sin(tick * .35 + seed.z * 40.) * .006 * len - .05 * len * len); p.z -= bow * .16 * len * (1. - .6 * smoothstep(.2, 1., q)); // surface tension pulls it towards the spine
      vec3 X = normalize(C + 1e-5), Y = normalize(cross(X, vec3(0., 1., .2))), Z = cross(X, Y);
      N = Y * cos(turn) + Z * sin(turn); W = p + N * r; gl_Position = r > 0. ? projectionMatrix * viewMatrix * vec4(W, 1.) : vec4(2., 2., 2., 1.);
    }`;
  const THREAD_FS = LIGHT + "varying vec3 W, N; uniform vec3 ink; void main(){ vec3 n = normalize(N), V = normalize(eye - W); float f = .05 + .9 * pow(1. - clamp(dot(n, V), 0., 1.), 4.); gl_FragColor = vec4(ink * .9 + room(reflect(-V, n)) * f * 2.2, 1.); }";

  // The drop that starts it, and what it throws up. seed.x < 0 is the drop itself.
  const DROP_VS = `
    attribute vec4 seed; uniform vec4 ball; uniform vec3 hit; varying vec3 W, N; // hit: x, y, seconds since it landed
    void main(){
      vec3 c, k = vec3(1.); float r, t = hit.z;
      if (seed.x < 0.) { c = ball.xyz; r = ball.w; k = vec3(.9, .9, 1. + .28 * step(position.z, 0.) * 0. + .5 * max(position.z, 0.)); }
      else { float a = seed.x * 6.2831853, v = .35 + 1.9 * seed.y * seed.y, up = .6 + 1.9 * seed.z * (1. - .6 * seed.y); c = vec3(hit.xy + vec2(cos(a), sin(a)) * (.03 + v * t), up * t - 4.6 * t * t); r = (.0022 + .013 * pow(seed.w, 5.)) * step(0., t) * step(0., c.z); vec3 go = vec3(cos(a) * v, sin(a) * v, up - 9.2 * t); c += go * position.x * r * 1.1; k = vec3(1.); }
      N = normalize(position / k); W = c + position * k * r; gl_Position = r > 0. ? projectionMatrix * viewMatrix * vec4(W, 1.) : vec4(2., 2., 2., 1.);
    }`;
  const DESK_VS = "varying vec3 W; void main(){ W = position; gl_Position = projectionMatrix * viewMatrix * vec4(W, 1.); }";
  const DESK_FS = NOISE + SPACE + LIGHT + `
    varying vec3 W; uniform vec3 desk;
    void main(){
      float n = fbm(W.xy * vec2(2.2, 26.)) * .5 + fbm(W.xy * vec2(9., 120.)) * .3 + vn(W.xy * 300.) * .2, far = exp(-dot(W.xy, W.xy) * .11);
      float s = sun1(W, fold[0], -1.) * sun1(W, fold[1], 1.); vec3 V = normalize(eye - W), R = reflect(-V, normalize(vec3((n - .5) * .05, (n - .5) * .09, 1.)));
      float near = smoothstep(.10, -.02, max(abs(W.x) - 1., abs(W.y) - ${HALF})); // contact
      vec3 c = desk * (.55 + .9 * n) * (.22 + .95 * s * sun.z * cross1(W) * shade(W)) * (1. - .55 * near) + vec3(.9, 1., 1.15) * exp(-3. * dot(R.xy / R.z - vec2(-.62, .66), R.xy / R.z - vec2(-.62, .66))) * .014 * (.4 + n);
      gl_FragColor = vec4(c * (.25 + .75 * far), 1.);
    }`;
  // Exposure, a soft shoulder, vignette and a grain that is the same whenever this frame is drawn.
  const GRADE = NOISE + `
    varying vec2 v; uniform sampler2D tex; uniform float tick, aspect;
    void main(){
      vec3 c = texture2D(tex, v).rgb; vec2 d = (v - .5) * vec2(aspect, 1.);
      c *= 1. - .42 * smoothstep(.45, 1.15, length(d)); c = c * (1. + c * .12) / (1. + c * .34) * 1.16; c = pow(max(c, 0.), vec3(.4545));
      c += (h2(v * vec2(1920., 1080.) + tick * 17.3) - .5) * .022 * (1. - .5 * c.g); gl_FragColor = vec4(c, 1.);
    }`;

  // ================================================================ effect
  function createRorschach({ THREE, renderer, width = 1920, height = 1080, subject, colors, light = DEFAULT_LIGHT, samples = 4, threads = 760, detail = 1024 } = {}) {
    const X = H.createPasses({ THREE, renderer, size: detail }), rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b].map((x) => Math.pow(x, 2.2)); };
    const css = { paper: "#e6dac2", ink: "#0b0a0d", desk: "#582620", stamp: "#a3221b", ...colors }, C = {}; Object.keys(css).forEach((k) => { C[k] = rgb(css[k]); });
    const sun = new THREE.Vector3(...light).normalize().toArray(), deg = (x) => x * DEG;
    const field = X.target(detail, { type: "float" }), pool = X.target(detail, { type: "float" }), via = X.target(detail, { type: "float" });
    const o = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.HalfFloatType, stencilBuffer: false };
    const multi = renderer.capabilities.isWebGL2 && THREE.WebGLMultisampleRenderTarget && samples > 1, main = multi ? new THREE.WebGLMultisampleRenderTarget(width, height, o) : new THREE.WebGLRenderTarget(width, height, o); if (multi) main.samples = samples;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, width / height, 0.05, 60);

    // ---- materials. Arrays of vectors are filled in place.
    const many = (n, V) => Array.from({ length: n }, () => new THREE[V]()), A = many(BONES, "Vector4"), B = many(BONES, "Vector4"), Q = many(VEIL, "Vector2"), spots = many(2, "Vector4"), box = many(LABELS, "Vector4"), run = many(LABELS, "Vector4");
    const solid = X.solid(), put = (m, u) => { Object.keys(u).forEach((k) => { m.uniforms[k] = { value: u[k] }; }); return m; };
    const mField = put(X.material(FIELD, { count: 0, flow: [0, 0, 9, 9] }, solid), { a: A, b: B, veil: Q }), mPool = X.material(POOL, { field: field.texture, spread: 0 }, solid), mGrade = X.material(GRADE, { tex: main.texture, tick: 0, aspect: width / height }, solid);
    const fold = [0, 0], curl = [0, 0], eye = new THREE.Vector3(), ball = new THREE.Vector4(), nothing = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat); nothing.needsUpdate = true;
    const world = (fragmentShader, vertexShader, uniforms, more) => put(X.material(fragmentShader, { sun, ...uniforms }, { ...solid, vertexShader, depthTest: true, depthWrite: true, side: THREE.DoubleSide, extensions: { derivatives: true }, ...more }), { fold, curl, eye, ball });
    const sheetGeometry = new THREE.PlaneGeometry(1, 2 * HALF, 96, 24).translate(0.5, 0, 0);
    const halves = [-1, 1].map((side) => {
      const m = new THREE.Mesh(sheetGeometry, put(world(INK, PAGE_VS, { field: field.texture, pool: pool.texture, paper: C.paper, ink: C.ink, stamp: C.stamp, hub: [0, 0], iris: [0, 0, 1, 0], lid: [0, 0.15, 0, 0], side, blank: 0, spread: 0, wet: 1, wash: 1, open: 0, w0: nothing, w1: nothing, w2: nothing, w3: nothing }), { spots, box, run }));
      m.frustumCulled = false; scene.add(m);
      return m;
    });
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).translate(0, 0, -0.012), world(DESK_FS, DESK_VS, { desk: C.desk })); scene.add(desk);
    const web = (() => {
      const g = new THREE.InstancedBufferGeometry(), tube = [], index = [], L = 30, S = 7, rnd = H.mulberry32(0x1b107), seed = [], more = [];
      for (let i = 0; i <= L; i++) for (let j = 0; j < S; j++) tube.push(i / L, (j / S) * Math.PI * 2, 0);
      for (let i = 0; i < L; i++) for (let j = 0; j < S; j++) { const a = i * S + j, b = i * S + ((j + 1) % S); index.push(a, a + S, b, b, a + S, b + S); }
      for (let i = 0; i < threads; i++) { const r = rnd(); seed.push(0.004 + 0.72 * r * r, (rnd() - 0.5) * 1.3, rnd(), rnd()); more.push((rnd() - 0.5) * 0.02, (rnd() - 0.5) * 0.05, 0, 0); }
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(tube), 3)); g.setIndex(index); g.setAttribute("seed", new THREE.InstancedBufferAttribute(new Float32Array(seed), 4)); g.setAttribute("more", new THREE.InstancedBufferAttribute(new Float32Array(more), 4)); g.instanceCount = threads;
      const m = new THREE.Mesh(g, world(THREAD_FS, THREAD_VS, { field: field.texture, ink: C.ink, on: 0, spread: 0, tick: 0 })); m.frustumCulled = false; scene.add(m);
      return m;
    })();

    const splash = (() => {
      const ico = new THREE.IcosahedronGeometry(1, 4), g = new THREE.InstancedBufferGeometry(), rnd = H.mulberry32(0xd209), seed = [-1, 0, 0, 0];
      for (let i = 0; i < 160; i++) seed.push(rnd(), rnd(), rnd(), rnd());
      g.setAttribute("position", ico.attributes.position); g.setAttribute("seed", new THREE.InstancedBufferAttribute(new Float32Array(seed), 4)); g.instanceCount = 161;
      const m = new THREE.Mesh(g, world(THREAD_FS, DROP_VS, { ink: C.ink, hit: [0, 0, -1] })); m.frustumCulled = false; scene.add(m);
      return m;
    })();

    // ---- words, set once in the face of the library and kept as textures: 4 texels for a font pixel, so that corners go soft
    const set = new Map();
    function word(text) {
      if (!set.has(text)) {
        const T = H.Type.bits(text, { optical: 2 }), ends = H.Type.layout(text, { optical: 2 }).put.map(([g, x]) => x + g.x1), k = 4, pad = 4, w = T.w * k + 2 * pad, h = T.h * k + 2 * pad, d = new Uint8Array(w * h * 4);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = Math.floor((x - pad) / k), j = Math.floor((y - pad) / k); if (i >= 0 && j >= 0 && i < T.w && j < T.h && T.cell[j * T.w + i]) d.fill(255, (y * w + x) * 4, (y * w + x) * 4 + 4); }
        const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
        set.set(text, { t, w: w / k, h: h / k, cap: T.h, pad: pad / k, ends });
      }
      return set.get(text);
    }

    // ================================================================ timing
    const at = (keys, k, pick, ease = smooth) => { // value of a list of [frame, ...] keys
      if (k <= keys[0][0]) return pick(keys[0]);
      for (let i = 1; i < keys.length; i++) if (k < keys[i][0]) { const a = keys[i - 1], b = keys[i], u = ease((k - a[0]) / (b[0] - a[0])), x = pick(a), y = pick(b); return Array.isArray(x) ? x.map((z, j) => lerp(z, y[j], u)) : lerp(x, y, u); }
      return pick(keys[keys.length - 1]);
    };
    // Opening between 0 (shut) and 1 (flat), k frames into a shot of n.
    function turnAt(shot, k, n) {
      const open = shot.open === undefined ? 30 : shot.open, shut = shot.shut === undefined ? 14 : shot.shut, [a, b, c] = shot.hinge || [1, 1, 1];
      let s = 1, w = b;
      if (open && k < open * 1.5) { const u = k / open; s = u < 0.24 ? 0.36 * (1 - Math.pow(1 - u / 0.24, 2)) : u < 0.58 ? 0.36 + 0.13 * ((u - 0.24) / 0.34) : u < 1 ? lerp(0.49, 1, 1 - Math.pow(1 - (u - 0.58) / 0.42, 2.2)) : 1 - 0.03 * Math.sin(Math.min(1, (u - 1) / 0.5) * Math.PI); w = lerp(a, b, smooth(clamp(u * 2.2))); } // it jumps, hangs on its threads, lets go and settles once
      (shot.flaps || []).forEach(([f, d, l]) => { const u = (k - f) / l; if (u > 0 && u < 1) s = Math.min(s, 1 - (d / 180) * Math.sin(Math.PI * Math.pow(u, 0.8))); });
      if (shut && k > n - shut) { const u = (k - n + shut) / shut; s = Math.min(s, 1 - u * u * u * (0.35 + 0.65 * u)); w = lerp(b, c, smooth(clamp(u * 1.6))); }
      return { s, w };
    }
    function foldOf({ shot, k, n }) {
      const now = turnAt(shot, k, n), a = turnAt(shot, Math.max(0, k - 0.5), n).s, b = turnAt(shot, Math.min(n, k + 0.5), n).s, S = (1 - now.s) * Math.PI;
      const bend = clamp((b - a) * 11, -1, 1) * Math.sin(S) * 1.15 + (1 - now.s) * now.s * 0.5; // it trails behind its own movement
      return { left: S * now.w, right: S * (1 - now.w), bl: bend * clamp(now.w * 1.6), br: bend * clamp((1 - now.w) * 1.6), opening: shot.open !== 0 && k < (shot.open || 30) * 1.5, s: now.s };
    }

    const aim = new THREE.Vector3();
    function shoot({ shot, k }) {
      const keys = shot.cam || [[0, {}]], get = (name, or) => at(keys, k, (x) => (x[1][name] === undefined ? or : x[1][name]));
      const look = get("look", [0, 0, 0]), dist = get("dist", 3.1), tilt = deg(get("tilt", 0)), az = deg(get("az", 0)), roll = deg(get("roll", 0));
      aim.set(...look); camera.position.set(Math.sin(tilt) * Math.sin(az), -Math.sin(tilt) * Math.cos(az), Math.cos(tilt)).multiplyScalar(dist).add(aim);
      camera.up.set(-Math.sin(az), Math.cos(az), 0); if (tilt > 1.2) camera.up.set(0, 0, 1);
      camera.fov = get("fov", 30); camera.lookAt(aim); camera.rotateZ(roll); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); eye.copy(camera.position);
    }

    // ================================================================ one frame
    function render(ctx, to = null) {
      const { shot, k, t, f } = ctx, P = subject.pose(t), F = foldOf(ctx), grow = shot.grow ? lerp(shot.grow[0], shot.grow[1], smooth(clamp(k / shot.grow[2]))) : 1, spread = (grow - 1) * 0.06;
      A.forEach((a, i) => { const b = P.bones[i]; if (b) { a.set(b[0], b[1], b[2], b[6] || 0.02); B[i].set(b[3], b[4], b[5], 0); } }); Q.forEach((q, i) => q.set(...P.veil[i])); spots.forEach((s, i) => s.set(...(P.spots ? P.spots[i] : [0, 0, 1, 0])));
      fold[0] = F.left; fold[1] = F.right; curl[0] = -F.bl; curl[1] = -F.br;
      const D = shot.drop, left = D ? (D.frame - k) / H.FPS : 0, runs = D && k >= D.frame ? 1 - Math.pow(1 - clamp((k - D.frame) / D.run), 2.2) : 0;
      ball.set(...(D && left > 0 ? [D.at[0], D.at[1], D.size * 1.2 + left * 0.9 + left * left * 2.2, D.size] : [0, 0, 0, 0])); splash.visible = !!D; if (D) X.set(splash.material, { hit: [D.at[0], D.at[1], left > 0 ? -1 : -left] });
      shoot(ctx);

      const E = shot.eyes, open = E ? at(E.open, k, (x) => x[1]) : 0, gaze = E ? at(E.look, k, (x) => [x[1], x[2]], (u) => smooth(clamp(u))) : [0, 0];
      const labels = shot.words.slice(0, LABELS).map((w, i) => { const g = word(w.text), px = (w.px || 0.05) / g.cap, age = t - w.t0, on = f >= w.f0 && f < w.f1; box[i].set(w.at[0] - g.pad * px, w.at[1] - g.pad * px, g.w * px, g.h * px); run[i].set(on ? (w.type ? (g.ends[Math.min(g.ends.length, Math.floor(age * w.type) + 1) - 1] + g.pad + 1) / g.w : 1) : 0, w.ink === "stamp" ? 1 : 0, 0, 0); return g.t; });
      for (let i = labels.length; i < LABELS; i++) { box[i].set(9, 9, 1, 1); run[i].set(0, 0, 0, 0); }
      halves.forEach((m, i) => X.set(m.material, { hub: P.hub, spread, wash: (P.wash === undefined ? 1 : P.wash) * (shot.soak ? at(shot.soak, k, (x) => x[1]) : 1), blank: shot.blank === ["left", "right"][i] ? 1 : 0, open, iris: E ? [...E.at, E.size, gaze[0]] : [0, 0, 1, 0], lid: [0, E ? at(E.pupil || [[0, 0.15]], k, (x) => x[1]) : 0, deg(E ? E.slant || 0 : 0), gaze[1]], w0: labels[0] || nothing, w1: labels[1] || nothing, w2: labels[2] || nothing, w3: labels[3] || nothing }));
      X.set(web.material, { on: F.opening && !shot.blank ? smooth(clamp((0.985 - F.s) / 0.2)) * smooth(clamp((F.s - 0.03) / 0.1)) : 0, spread, tick: f }); web.visible = F.opening;

      X.guard(null, () => {
        X.pass(mField, field, { count: P.bones.length, flow: D ? [...D.at, runs * 1.15 - 0.09, runs * 1.5 - 0.5] : [0, 0, 9, 9] }); X.pass(mPool, pool, { spread }); X.blur(pool, pool, via, 2.4); X.blur(pool, pool, via, 2.4);
        renderer.setRenderTarget(main); renderer.setClearColor(0, 1); renderer.clear(); renderer.render(scene, camera);
        X.pass(mGrade, to, { tick: f });
      });
      renderer.setRenderTarget(null);
    }
    return { render, camera, foldOf, dispose() { X.dispose(); main.dispose(); sheetGeometry.dispose(); web.geometry.dispose(); desk.geometry.dispose(); set.forEach((w) => w.t.dispose()); nothing.dispose(); } };
  }

  H.createRorschach = createRorschach;
})(typeof window !== "undefined" ? window : globalThis);
