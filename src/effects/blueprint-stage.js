// Hallucinations effect: blueprint stage.
// The subject on a sheet of paper or on flat cobalt, dragging a stack of its own past poses behind it. On a hit the
// sheet snaps to a blueprint: pitch black, glowing outlines, a cross on every joint, the way of fist and crown plotted
// as a curve. Behind it stands a drawn plate: a proportion study, a polyhedron with scales, an engraved pit or two hands.
// Words are printed on the sheet, so they stand behind the subject.
//
// H.createBlueprintStage({ THREE, renderer, scene, size = 1080, passes, subject, type, lines })
//   subject  { object, pose(t) }; it is posed at earlier times for the echoes and put back afterwards
//   type     optional, prints ctx.words: type.draw(ctx, target, { ground: "light" | "dark" })
//   lines    optional, a createLineArt() to share
// ctx.shot, all optional; times are film seconds:
//   ground   "paper" (default) | "cobalt" | "blueprint"     snapAt  second at which it turns into a blueprint
//   flat     [k0, k1] frames of the shot drawn in flat blue before pale echoes, best right before snapAt
//   backdrop "grid" (default) | "vitruvian" | "polyhedron" | "ledges" | "hands" | "none" | (pen, info) => {}
//   place    [x, y, scale] of the polyhedron or the hands   sparkAt second at which the spark between the hands opens
//   echo     { count, step: 2, gap: 17, way: [x, y], solid } or false. step: frames between two echoes, gap: px at rest
//   fan      { from, to, count: 6 } the poses of these seconds stay standing as glass ghosts, in place of the stack
//   plot     ["handR", "crown"] anchors whose way is plotted, or false
//   rings    { at, anchor: "footR", upright, size, life: 0.42, bold } or a list: shock hoops on the blueprint
//   crosses  false leaves the joints unmarked
//
//   const stage = H.createBlueprintStage({ THREE, renderer, scene, size, passes, subject, type });
//   const stretch = H.createPixelStretch({ THREE, renderer, size, passes });
//   // shot: { id: "a", start: 0, ground: "paper", snapAt: 0.7, backdrop: "polyhedron", bridge: true }
//   const ctx = score.at(t), state = subject.pose(ctx.t);
//   rig.apply(ctx, camera, state, ctx.shot.move);
//   stage.render(ctx, state, camera, post.main);
//   stretch.bridge(ctx, post.main, { state, camera });
//   post.finish();
//
// H.createPixelStretch({ THREE, renderer, size = 1080, passes }): the bridge over a clean cut. See the end of the file.
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, ramp, hash, frame, DEG } = H.math;
  const { LIB } = H.GLSL;
  const TURN = Math.PI * 2;
  const list = (x) => (x === undefined || x === false ? [] : Array.isArray(x) ? x : [x]);
  const mix3 = (a, b, u) => a.map((x, i) => lerp(x, b[i], u));

  // ================================================================ inks
  const COBALT = [0.03, 0.17, 0.8], CYAN = [0.25, 0.86, 1], INKY = [0.01, 0.02, 0.1], MARKS = [0.72, 0.95, 1], WHITE = [1, 1, 1];
  // sheet: middle and rim of the ground. The rest are the inks of the plates, [colour, strength]: the grid, near edges,
  // hidden edges, hatching, fine work. tone: how deep a facet is tinted, w: line width, skin: the shadows of the hands.
  const GROUNDS = {
    paper: {
      sheet: [[0.965, 0.972, 0.985], [0.85, 0.89, 0.97]], grid: [[0.05, 0.2, 0.8], 0.16], near: [[0.04, 0.2, 0.86], 0.75], far: [[0.05, 0.2, 0.8], 0.3],
      hatch: [[0.05, 0.2, 0.8], 0.62], fine: [[0.03, 0.13, 0.62], 0.9], tone: 0.1, w: 1, skin: [0.93, 0.95, 1], plot: [0.02, 0.1, 0.62],
    },
    cobalt: {
      sheet: [[0.05, 0.22, 0.95], [0.01, 0.07, 0.5]], grid: [[0.5, 0.74, 1], 0.22], near: [[0.62, 0.84, 1], 0.8], far: [[0.5, 0.74, 1], 0.34],
      hatch: [[0.5, 0.74, 1], 0.4], fine: [[0.86, 0.95, 1], 0.9], tone: 0.2, w: 1, skin: [0.17, 0.36, 0.96], plot: WHITE,
    },
    blueprint: {
      sheet: [[0.004, 0.012, 0.05], [0, 0.002, 0.008]], grid: [[0.1, 0.42, 1], 0.34], near: [[0.22, 0.78, 1], 1], far: [[0.07, 0.34, 1], 0.6],
      hatch: [[0.12, 0.52, 1], 0.8], fine: [[0.62, 0.94, 1], 1], tone: 0.22, w: 1.2, skin: [0.01, 0.05, 0.2], plot: CYAN,
    },
  };

  // ================================================================ shaders
  const GROUND = LIB + `
    uniform vec3 c0, c1; uniform vec2 at; uniform float floorY;
    void main(){
      vec2 p = P; vec3 c = mix(c0, c1, smoothstep(120., 900., length((p - at) / vec2(1., 1.1))));
      gl_FragColor = vec4(mix(c, c1 * .9, smoothstep(floorY - .8, floorY + .8, p.y)), 1.); // the floor is one clean step
    }`;
  const GRID = "varying vec2 v; uniform sampler2D tex; uniform vec3 ink; uniform float k; void main(){ float a = texture2D(tex, v).r * k; gl_FragColor = vec4(ink * a, a); }";
  // Words on the sheet. The plate shows a little through the dark between their dots (thru). They lower the alpha of the
  // picture and the subject raises it again: EMIT reads it, so white letters do not glow.
  const PRINTED = "varying vec2 v; uniform sampler2D tex; uniform float thru; void main(){ vec4 w = texture2D(tex, v); float y = max(w.r, max(w.g, w.b)) / max(w.a, .001); gl_FragColor = vec4(w.rgb, w.a * (1. - thru * smoothstep(.45, .2, y))); }";
  const EMIT = "varying vec2 v; uniform sampler2D tex; void main(){ vec4 c = texture2D(tex, v); gl_FragColor = vec4(c.rgb * mix(.12, 1., c.a), 1.); }";
  // One flat drawing of the subject in two tones, its inner lines and its outline. off: shift, hole: blank surfaces are ink.
  const INKED = LIB + `
    uniform sampler2D L; uniform vec2 off; uniform vec3 c0, c1, cl, ce; uniform float a, fill, hole;
    void main(){
      vec2 u = v - off; vec4 l = u.x < 0. || u.x > 1. || u.y < 0. || u.y > 1. ? vec4(0.) : texture2D(L, u);
      vec3 c = mix(mix(c0, c1, smoothstep(.42, .72, l.a)), vec3(.03, .03, .05), hole * smoothstep(.02, .0, l.a) * l.b);
      c = mix(mix(c, cl, l.g), ce, l.r);
      gl_FragColor = vec4(c, 1.) * max(max(l.r, l.g), l.b * fill) * a;
    }`;
  // The lit subject with a drawn outline.
  const HERO = LIB + `
    uniform sampler2D tex, L; uniform vec3 ce, tint;
    void main(){
      vec4 h = texture2D(tex, v), l = texture2D(L, v); float a = clamp(h.a, 0., 1.);
      vec3 c = tone(h.rgb / max(a, .001) * 1.05); float y = dot(c, vec3(.3, .55, .15));
      c *= mix(1., smoothstep(-.05, .6, y) * .35 + .75, .8); c += tint * (1. - y) * .5;
      c = mix(c, ce, l.g * .5 * l.b);
      gl_FragColor = mix(vec4(c * a, a), vec4(ce, 1.), l.r * (1. - l.b * .4));
    }`;
  const GLOW = "varying vec2 v; uniform sampler2D pic, g1, g2; uniform vec3 tint; uniform float k; void main(){ vec3 c = texture2D(pic, v).rgb, h = texture2D(g1, v).rgb * .7 + texture2D(g2, v).rgb * .8; gl_FragColor = vec4(c + h * tint * (1. - c * .8) * k, 1.); }";

  // A pit in wood engraving, ledge under ledge, seen from above and ruled with lines that swell with the shade; a storm
  // turns over it. After Dore's plates for the Inferno (1861). On paper the ink is the shade, at night it is the light.
  const LEDGES = LIB + `
    uniform vec3 ink; uniform vec4 q0, q1; uniform float k, night, u, time, px;
    float rule(float c, float wide, float g){ // one line to a unit of c. wide: how much of it is ink, g: change of c over a pixel
      float d = abs(fract(c) - .5), e = clamp(wide, 0., 1.) * .5, l = clamp((e - d) / max(g, .0001) + .5, 0., 1.) * smoothstep(.03, .12, wide);
      return mix(l, wide, smoothstep(.45, .9, g)); }
    float jag(vec2 d, float n){ return 1. + (vn(d * 3.3 + n * 7.3 + 20.) - .5) * .20 + (vn(d * 12. + n * 3.7 + 50.) - .5) * .085 - abs(vn(d * 30. + n * 9.1 + 80.) - .5) * .06; }
    float inked(float dark){ return mix(dark * dark * 1.1 + .06, .72 * pow(1. - dark, 2.4), night); } // a little on paper, less at night: subject and words stay the strongest
    float rect(vec4 q){ return smoothstep(-60., 90., length(max(max(q.xz - P, P - q.yw), 0.)) - 20.); }
    void main(){
      vec2 p = P, C = vec2(590., 250.); p = C + (p - C) * (1. - .05 * time);
      float R = 900., H = 104., dark = .5, c1 = 0., g1 = .1, c2 = (p.x + p.y * .7) / 9., edge = 0., deep = 7., back = 1300.; vec2 c = C;
      for (int i = 0; i < 7; i++) {
        float n = float(i); vec2 d = (p - c) / vec2(1., .52), a = normalize(d); float r = length(d), q = R * jag(a, n), sp = 11. - n * .7;
        float gr = length(vec2(d.x, d.y / .52)) / r;
        if (r > q) { // on a ledge the lines run round with it: bright at the brink, dark under the wall behind
          float w = clamp((r - q) / max(back - q, 1.), 0., 1.);
          dark = .10 + .62 * smoothstep(.25, 1., w) * (.55 + .45 * smoothstep(.5, -.7, a.x)) + .16 * (vn(p * .02 + n) - .5) + .1 * smoothstep(.6, -.6, a.x);
          c1 = (r + 9. * vn(p * .018 + n * 3.)) / (sp * 1.5); g1 = gr * px / (sp * 1.5); edge = 1. - smoothstep(1.2, 3.4, (r - q) / gr); deep = n; break;
        }
        vec2 e = (p - c - vec2(0., H)) / vec2(1., .52), b = normalize(e); float r2 = length(e), q2 = R * .95 * jag(b, n + .37);
        if (r2 > q2) { // on a wall upright strokes, broken by clefts; it catches the light on the right
          float w = clamp((q - r) / max(q - r + r2 - q2, 1.), 0., 1.), cleft = vn(vec2(p.x * .055 + n * 9., p.y * .009)) * .65 + vn(vec2(p.x * .16, p.y * .02 + n * 5.)) * .35;
          dark = clamp(.66 - .42 * smoothstep(-.25, .85, a.x) + .95 * (cleft - .5) + .22 * w, .1, .96);
          c1 = (p.x + 7. * vn(vec2(p.x * .02, p.y * .03 + n))) / (sp * .82); g1 = px / (sp * .82); c2 = (p.y * .9 + p.x * .5) / (sp * .9);
          edge = 1. - smoothstep(1.2, 3.6, min((q - r) / gr, r2 - q2)); deep = n + .5; break;
        }
        back = q2; c.y += H; R *= .735; H *= .80;
      }
      float below = deep * deep / 49.; dark = mix(dark, night > .5 ? .9 : .1, .75 * below); // the air thickens towards the bottom
      // The storm: bands of wind on spirals, each a bundle of arcs that swell and thin.
      vec2 w = (p - vec2(590., 520.)) / vec2(1., .72); float rw = length(w), lw = log(rw), turn = lw * 4.2 - time * 2.2; vec2 m = w / rw; m = vec2(cos(turn) * m.x + sin(turn) * m.y, cos(turn) * m.y - sin(turn) * m.x);
      float gust = smoothstep(.55, .72, vn(m * 2.3 + 11.) * .7 + vn(m * 6.1 + lw * 1.3 + 31.) * .3) * smoothstep(130., 330., rw), arc = (atan(w.y, w.x) - lw * 4.2) * 110. / 6.2831853;
      float I = rule(c1, inked(dark), g1), x2 = smoothstep(.5, .8, inked(dark));
      I = max(I, rule(c2, x2 * .5, px * 1.2 / 9.) * step(.02, x2)); // crossed where one ruling is not enough
      I = max(I, edge * mix(.9, 1., night) * (1. - .6 * below));
      I = mix(I, rule(arc, mix(.16, .34, night) * (.3 + 1.1 * vn(m * 9. + 5.)), px * 110. * 4.4 / 6.2831853 / rw), gust * .9);
      float a = I * k * u * mix(.42, 1., min(rect(q0), rect(q1))); gl_FragColor = vec4(ink * a, a);
    }`;

  // Two hands in white-line engraving: the skin lies in shade, the light is ruled into it with lines that swell, bend over
  // the forms and are crossed where it is brightest. art: r lines, g body, b light, one hand above the other.
  const HANDS_FS = LIB + `
    uniform sampler2D art; uniform vec2 a, b, turn; uniform vec4 boxA, boxB; uniform vec3 skin, ink; uniform float k, px, unit, tall;
    float rule(float c, float wide, float g){ float d = abs(fract(c) - .5), e = clamp(wide, 0., 1.) * .5; return clamp((e - d) / g + .5, 0., 1.) * smoothstep(.04, .14, wide); }
    void main(){
      vec4 o = vec4(0.); float grow = length(turn);
      for (int i = 0; i < 2; i++) {
        vec2 q = P - (i == 0 ? a : b); q = vec2(q.x * turn.x + q.y * turn.y, q.y * turn.x - q.x * turn.y); vec4 B = i == 0 ? boxA : boxB; vec2 e = q - B.xy;
        if (e.x < 0. || e.y < 0. || e.x > B.z || e.y > B.w) continue;
        vec3 m = texture2DLodEXT(art, vec2(e.x * unit / 1024., (e.y * unit + float(i) * tall) / (2. * tall)), log2(max(1., unit * px * grow))).rgb; // a fixed level: the edge of a hand's own field must not show
        float L = m.b, sp = 4.3, c = (q.x * .35 + q.y * (i == 0 ? .95 : -.95) + .0016 * q.x * q.x * (i == 0 ? 1. : -1.) - L * 15.) / sp, d = (q.y - q.x * .8 + L * 9.) / (sp * 1.15), g = px * grow * 1.15 / sp;
        float I = max(rule(c, .08 + .66 * smoothstep(.12, .95, L), g), rule(d, .36 * smoothstep(.7, 1., L), g));
        float fade = i == 0 ? smoothstep(-330., -270., q.x) : 1. - smoothstep(190., 262., q.x);
        o = mix(o, vec4(mix(skin, ink, max(I * .85, m.r)), 1.), max(m.g, m.r) * fade * k);
      }
      gl_FragColor = o;
    }`;

  // ================================================================ pen
  // Construction lines: one batch of quads with soft edges, in 1080-space pixels.
  function createPen(X, max = 6000) {
    const { THREE } = X, g = new THREE.BufferGeometry(), attr = (n) => new THREE.BufferAttribute(new Float32Array(max * 4 * n), n), index = [];
    const pos = attr(3), uv = attr(2), col = attr(4);
    for (let i = 0; i < max; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    g.setAttribute("position", pos); g.setAttribute("uv", uv); g.setAttribute("ink", col); g.setIndex(index);
    const mesh = new THREE.Mesh(g, X.material("varying vec4 c; varying vec2 u; void main(){ float a = (1. - smoothstep(u.y - .55, u.y + .55, abs(u.x))) * c.a; gl_FragColor = vec4(c.rgb * a, a); }", {}, {
      side: THREE.DoubleSide, vertexShader: "attribute vec4 ink; varying vec4 c; varying vec2 u; void main(){ c = ink; u = uv; gl_Position = vec4(position.x / 540. - 1., 1. - position.y / 540., 0., 1.); }" }));
    mesh.frustumCulled = false;
    let n = 0;
    const corner = (o, x, y, s, half, a) => { pos.setXYZ(o, x, y, 0); uv.setXY(o, s, half); col.setXYZW(o, ...pen.ink, a); };
    const pen = {
      ink: WHITE,
      begin(ink = WHITE) { n = 0; pen.ink = ink; },
      seg(x0, y0, x1, y1, w = 2, a = 1) {
        const d = Math.hypot(x1 - x0, y1 - y0); if (d < 0.01 || a <= 0 || n >= max) return;
        const k = X.side, h = w / 2 + k, nx = (-(y1 - y0) / d) * h, ny = ((x1 - x0) / d) * h, o = n++ * 4, half = w / 2 / k;
        corner(o, x0 + nx, y0 + ny, h / k, half, a); corner(o + 1, x0 - nx, y0 - ny, -h / k, half, a);
        corner(o + 2, x1 - nx, y1 - ny, -h / k, half, a); corner(o + 3, x1 + nx, y1 + ny, h / k, half, a);
      },
      face(p, a = 1) { // a filled convex polygon
        for (let i = 1; i < p.length - 1 && n < max; i += 2) { const o = n++ * 4; [p[0], p[i], p[i + 1], p[i + 2] || p[i + 1]].forEach((q, m) => corner(o + m, q[0], q[1], 0, 9, a)); }
      },
      arc(x, y, r, a0 = 0, a1 = TURN, w = 2, a = 1) {
        const m = Math.ceil(Math.max(1, Math.abs(a1 - a0) * 2, (Math.abs(a1 - a0) * r) / 12)), at = (i) => { const q = lerp(a0, a1, i / m); return [x + Math.cos(q) * r, y + Math.sin(q) * r]; };
        for (let i = 0; i < m; i++) pen.seg(...at(i), ...at(i + 1), w, a);
      },
      dash(x0, y0, x1, y1, w = 2, a = 1, on = 13, off = 10) {
        const d = Math.hypot(x1 - x0, y1 - y0);
        for (let i = 0; i < d; i += on + off) { const p = i / d, q = Math.min(1, (i + on) / d); pen.seg(lerp(x0, x1, p), lerp(y0, y1, p), lerp(x0, x1, q), lerp(y0, y1, q), w, a); }
      },
      // The first share u of a chain of points.
      path(p, w = 2, a = 1, u = 1) { const m = p.length - 1; for (let i = 0; i < m; i++) { const q = clamp(u * m - i); if (q > 0) pen.seg(...p[i], lerp(p[i][0], p[i + 1][0], q), lerp(p[i][1], p[i + 1][1], q), w, a); } },
      dot(x, y, r, a = 1) { pen.arc(x, y, r / 2, 0, TURN, r, a); },
      cross(x, y, r = 13, a = 1) { pen.seg(x - r, y, x + r, y, 1.6, a); pen.seg(x, y - r, x, y + r, 1.6, a); pen.arc(x, y, r * 0.55, 0, TURN, 1.6, a); },
      end(target) { if (!n) return; g.setDrawRange(0, n * 6); pos.needsUpdate = uv.needsUpdate = col.needsUpdate = true; X.drawObject(mesh, target); n = 0; },
      dispose() { g.dispose(); },
    };
    return pen;
  }

  // ================================================================ plate: polyhedron (after Duerer, Melencolia I, 1514)
  // A rhombohedron with face angles of 72 degrees, its two tips cut off so that all 12 corners lie on one sphere:
  // 18 edges, 6 pentagons, 2 triangles. Corners 0-2: top triangle, 3-5 and 6-8: the two rings, 9-11: bottom triangle.
  const SOLID = (() => {
    const h = Math.sqrt((1 + 2 * Math.cos(72 * DEG)) / 3), R = Math.sqrt(1 - h * h), cut = (Math.sqrt(5) - 1) / 2, next = (i) => (i + 1) % 3;
    const ring = (r, y, a) => [0, 1, 2].map((i) => [r * Math.cos((a + 120 * i) * DEG), y, r * Math.sin((a + 120 * i) * DEG)]);
    const corners = [...ring(R * cut, h * (1.5 - cut), 0), ...ring(R, h / 2, 0), ...ring(R, -h / 2, 60), ...ring(R * cut, -h * (1.5 - cut), 60)];
    const faces = [[0, 1, 2], [9, 10, 11], ...[0, 1, 2].map((i) => [i, next(i), 3 + next(i), 6 + i, 3 + i]), ...[0, 1, 2].map((i) => [9 + i, 9 + next(i), 6 + next(i), 3 + next(i), 6 + i])];
    const edges = {};
    faces.forEach((f, k) => f.forEach((a, i) => { const b = f[(i + 1) % f.length], lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 12 + hi; (edges[key] = edges[key] || { a: lo, b: hi, on: [] }).on.push(k); }));
    return { corners, faces, edges: Object.values(edges) };
  })();
  const sub = (p, q) => p.map((x, i) => x - q[i]), dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const unit = (p) => { const l = Math.hypot(...p); return p.map((x) => x / l); };
  const LAMP = [-0.553, 0.623, 0.553]; // where the light on the solid comes from: upper left, before it

  // x, y: its middle, k: edge of the uncut solid in pixels. It drifts, and turns a quarter of a face further on every word.
  function solid(pen, { ctx, u, inks: C }, x, y, k) {
    let yaw = 20 + 11 * ctx.lt;
    ctx.shot.words.forEach((w) => { yaw += 17 * (1 - Math.pow(1 - ramp(ctx.t, w.t0, w.t0 + 0.4), 4)); });
    const a = yaw * DEG, b = 21 * DEG, c = -9 * DEG, eye = 3.1;
    const at = SOLID.corners.map(([X, Y, Z]) => { // turned, tipped towards the lens, leaning
      const x1 = X * Math.cos(a) + Z * Math.sin(a), z1 = Z * Math.cos(a) - X * Math.sin(a), y2 = Y * Math.cos(b) - z1 * Math.sin(b);
      return [x1 * Math.cos(c) - y2 * Math.sin(c), x1 * Math.sin(c) + y2 * Math.cos(c), Y * Math.sin(b) + z1 * Math.cos(b)];
    });
    const flat = ([X, Y, Z]) => { const q = (k * eye) / (eye - Z); return [x + X * q, y - Y * q]; }, P = at.map(flat);
    const F = SOLID.faces.map((f) => {
      const p = f.map((i) => at[i]), mid = [0, 1, 2].map((i) => p.reduce((q, v) => q + v[i], 0) / p.length);
      let n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0]))); if (dot(n, mid) < 0) n = n.map((v) => -v);
      return { p, mid, n, seen: dot(n, unit(sub([0, 0, eye], mid))) };
    });
    pen.ink = C.far[0];
    F.forEach((f, j) => { if (f.seen > 0) pen.face(SOLID.faces[j].map((i) => P[i]), C.tone * u * (0.25 + 0.75 * ramp(dot(f.n, LAMP), 0.9, -0.5))); });
    // Burin work: every facet is ruled, crossed where it turns from the light, crossed again in the deepest shade.
    pen.ink = C.hatch[0];
    F.forEach((f, j) => {
      if (f.seen < 0.02) return;
      const dark = ramp(-dot(f.n, LAMP), -1, 0.45), e1 = unit(sub(f.p[1], f.p[2 % f.p.length])), e2 = cross(f.n, e1);
      [[0.12, 0.35 + 0.65 * dark], [1.15, ramp(dark, 0.35, 0.9)], [-0.85, ramp(dark, 0.7, 1.15)]].forEach(([turn, tone], m) => {
        if (tone <= 0.02) return;
        const A = e1.map((v, i) => v * Math.cos(turn) + e2[i] * Math.sin(turn)), B = e1.map((v, i) => e2[i] * Math.cos(turn) - v * Math.sin(turn));
        const q = f.p.map((v) => [dot(sub(v, f.mid), A), dot(sub(v, f.mid), B)]), lo = Math.min(...q.map((v) => v[1])), hi = Math.max(...q.map((v) => v[1])), rows = Math.round(((hi - lo) * k) / (m ? 11 : 9.5));
        for (let i = 1; i < rows; i++) {
          const o = lerp(lo, hi, (i + 0.3 * (hash(j * 90 + i + m * 7) - 0.5)) / rows), hits = [];
          q.forEach((v, r) => { const g = q[(r + 1) % q.length]; if (v[1] > o !== g[1] > o) hits.push(lerp(v[0], g[0], (o - v[1]) / (g[1] - v[1]))); });
          if (hits.length < 2) continue;
          const from = Math.min(...hits), to = Math.max(...hits), l = from + 0.012, r = to - 0.012 - 0.25 * (1 - tone) * hash(j * 40 + i + 7) * (to - from), N = Math.max(1, Math.ceil(((r - l) * k) / 46));
          const pt = (s) => flat(f.mid.map((v, d) => v + A[d] * lerp(l, r, s) + B[d] * o));
          for (let s = 1, p = pt(0), e; s <= N; s++, p = e) { // a line swells in its middle and towards the lower edge
            e = pt(s / N);
            const low = ramp((p[1] + e[1]) / 2 - y, -0.7 * k, 0.75 * k), swell = Math.sin((Math.PI * (s - 0.5)) / N);
            pen.seg(...p, ...e, (0.5 + 2.9 * tone * (0.35 + 0.65 * low) * (0.45 + 0.55 * swell)) * C.w, C.hatch[1] * (0.45 + 0.55 * tone) * u);
          }
        }
      });
    });
    SOLID.edges.forEach(({ a: i, b: j, on }) => {
      const seen = on.filter((m) => F[m].seen > 0).length, p = P[i], q = [lerp(p[0], P[j][0], u), lerp(p[1], P[j][1], u)];
      pen.ink = (seen ? C.near : C.far)[0];
      if (seen) pen.seg(...p, ...q, (seen === 1 ? 5 : 2.6) * C.w, C.near[1]); else pen.dash(...p, ...q, 1.8 * C.w, C.far[1]);
    });
  }

  // A pair of scales: a beam on a ring, two pans on three cords each. k: half the beam. Every word makes it tremble.
  function scales(pen, { ctx, u, inks: C }, x, y, k) {
    const blow = (a) => (a < 0 ? 0 : Math.exp(-a * 8) * Math.sin(a * 23)), tip = 2.6 * DEG * ctx.shot.words.reduce((s, w) => s + blow(ctx.t - w.t0), 0);
    const c = Math.cos(tip), d = Math.sin(tip), W = C.w * Math.max(0.6, k / 240), A = C.fine[1] * Math.min(1, u * 1.6), R = 0.075 * k;
    const on = (l, h) => [x + (l * c + h * d) * k, y - (h * c - l * d) * k], line = (p, q, w, a = A) => pen.seg(...p, ...q, w * W, a);
    pen.ink = C.fine[0];
    pen.arc(x, y - 0.27 * k - R, R, 0, TURN, 3 * W, A); pen.arc(x, y, 0.035 * k, 0, TURN, 3 * W, A);
    line([x, y - 0.27 * k], [x - 0.05 * k, y], 2.4); line([x, y - 0.27 * k], [x + 0.05 * k, y], 2.4); line(on(0, 0.03), on(0, 0.2), 2);
    [-1, 1].forEach((e) => {
      const beam = (s) => 0.045 * (1 - s * s) + 0.008;
      for (let i = 0; i < 10; i++) { const p = (i / 10) * u, q = ((i + 1) / 10) * u; [1, -1].forEach((g) => line(on(e * p, g * beam(p)), on(e * q, g * beam(q)), 3)); }
      const E = on(e * u, 0), M = [E[0] - d * 0.25 * k, E[1] + 0.92 * k * u], r = 0.34 * k, el = (v, b = 0.2) => [M[0] + Math.cos(v) * r, M[1] + Math.sin(v) * r * b];
      pen.arc(...E, 0.03 * k, 0, TURN, 2.6 * W, A);
      [[0.5, 1], [3.64, 0.9], [4.9, 0.55]].forEach(([v, b]) => line(E, el(v), 2, A * b)); // the cords
      for (let i = 0; i < 28; i++) line(el((i / 28) * TURN), el(((i + 1) / 28) * TURN), 2.6); // the rim, then the bowl below it
      for (let i = 0; i < 14; i++) line(el((i / 14) * Math.PI, 0.62), el(((i + 1) / 14) * Math.PI, 0.62), 2.4 + 2.6 * Math.sin((i / 14) * Math.PI * 0.7));
      for (let i = 1; i < 20; i++) { const v = (i / 20) * Math.PI, s = i / 20; line(el(v, 0.26 + 0.2 * (1 - s)), el(v, 0.6), 0.8 + 2.2 * s, A * 0.75); }
    });
  }

  const MAGIC = [16, 3, 2, 13, 5, 10, 11, 8, 9, 6, 7, 12, 4, 15, 14, 1]; // every row, column and diagonal gives 34; 15 14 is the year of the plate
  function drawGrid(g, magic) {
    const a = 60, d = 240, line = (x0, y0, x1, y1, k) => { g.globalAlpha = k; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
    g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      const p = a + i * d; line(p, 0, p, 1080, 0.8); line(0, p, 1080, p, 0.8);
      if (i % 4 === 0) { const o = p + (i ? 10 : -10); line(o, 0, o, 1080, 0.4); line(0, o, 1080, o, 0.4); }
    }
    if (magic) MAGIC.forEach((n, i) => {
      const x = a + (i % 4) * d, y = a + Math.floor(i / 4) * d; g.globalAlpha = 1; H.Type.drawText(g, String(n), x + d / 2, y + d / 2 + 24, 68, { align: "center" });
      // A burin leaves a corner of some cells hatched.
      if ([1, 6, 8, 15].includes(i)) for (let k = 0; k < 13; k++) { const o = 14 + k * 9, l = 34 + 52 * hash(i * 20 + k); line(x + 10, y + o + l, x + 10 + l, y + o, 0.55 * (1 - k / 15)); }
    });
    g.globalAlpha = 1;
  }

  // ================================================================ plate: proportions (after Leonardo, about 1490)
  // Square and circle on one ground line. The square is as high as the subject, the circle is drawn round its navel.
  function vitruvian(pen, { state, u, inks: C, project }) {
    const S = (n) => project(state.anchors[n]), foot = Math.max(S("footL")[1], S("footR")[1]) + 8, h = (foot - S("crown")[1]) * 1.02;
    const cx = project(state.pos)[0], b = h / 2, R = h * 0.608, cy = foot - R, y0 = foot - h;
    pen.ink = C.near[0];
    [[0, 4.2, 1], [9, 1.6, 0.6]].forEach(([o, w, a]) => {
      pen.path([[cx - b - o, foot + o], [cx - b - o, y0 - o], [cx + b + o, y0 - o], [cx + b + o, foot + o], [cx - b - o, foot + o]], w, a * C.near[1], u);
      pen.arc(cx, cy, R + o, Math.PI / 2, Math.PI / 2 + TURN * u, w, a * C.near[1]);
    });
    pen.ink = C.fine[0];
    pen.seg(cx, 0, cx, 1080, 1.3, 0.4 * u); pen.seg(0, foot, 1080 * u, foot, 1.6, 0.6); pen.dash(cx - R * u, cy, cx + R * u, cy, 1.4, 0.55);
    [-1, 1].forEach((s) => pen.dash(cx + s * b, foot, cx + s * b * (1 - 2 * u), lerp(foot, y0, u), 1.2, 0.4));
    for (let i = 0; i <= 24 * u; i++) { // the body measured in palms, 24 to a man
      const l = i % 6 ? 9 : 22, x = cx - b + (h * i) / 24, y = foot - (h * i) / 24; pen.seg(x, foot + 18, x, foot + 18 + l, 1.6, 0.8); pen.seg(cx - b - 18, y, cx - b - 18 - l, y, 1.6, 0.8);
    }
    for (let i = 0; i < 72 * u; i++) {
      const a = Math.PI / 2 + (i / 72) * TURN, l = i % 6 ? 8 : 20, c = Math.cos(a), d = Math.sin(a); pen.seg(cx + c * (R - 6), cy + d * (R - 6), cx + c * (R - 6 - l), cy + d * (R - 6 - l), 1.6, 0.75);
    }
    pen.cross(cx, cy, 20, 0.9 * u);
  }

  // ================================================================ plate: hands (after Michelangelo, The Creation of Adam, about 1511)
  // Outline, the hollow in it and the creases, in half pixels from the point where the two fingers meet. box: the field of a hand in pixels.
  const HANDS = [
    { box: [-335, -91, 335, 175],
      out: [-670,-76,-634,-84,-590,-100,-546,-124,-510,-131,-497,-136,-465,-159,-428,-174,-350,-168,-270,-150,-190,-144,-177,-136,-158,-108,-148,-103,-107,-95,-73,-77,-37,-29,-27,-9,-8,16,-13,22,-25,25,-37,21,-68,-14,-78,-19,-77,1,-57,75,-62,82,-73,81,-83,75,-89,66,-89,81,-98,83,-108,78,-113,66,-115,51,-138,8,-158,-12,-163,-13,-156,30,-145,58,-148,70,-160,75,-182,67,-185,78,-192,86,-200,83,-207,71,-208,48,-217,36,-230,26,-260,9,-297,-1,-320,-2,-338,-7,-353,-17,-379,-51,-417,-34,-430,-24,-493,43,-590,114,-670,166],
      hole: [-227,-33,-217,-32,-206,-25,-200,-15,-201,-10,-210,-14,-220,-21],
      lines: [[-400,-91,-385,-70,-379,-51],[-310,-160,-270,-141,-243,-133,-190,-125,-177,-119,-163,-106],[-265,-69,-217,-15,-183,5,-160,23],[-233,-47,-207,-62,-197,-70],[-205,-60,-190,-53,-173,-50,-157,-57,-127,-48,-103,-45,-87,-24,-77,-19],[-185,43,-180,36,-170,36,-160,43,-154,53,-153,65],[-185,43,-182,54,-173,65],[-312,-30,-297,-1],[-332,-30,-307,-2],[-123,-12,-117,8,-95,48,-89,66],[-160,-67,-157,-57],[-200,-25,-189,-8,-175,9]] },
    { box: [0, -76, 265, 175],
      out: [8,-5,11,-14,45,-29,70,-33,95,-45,123,-47,165,-43,177,-49,220,-54,273,-78,293,-80,313,-89,333,-93,357,-93,377,-96,390,-105,410,-111,457,-117,503,-132,550,-141,550,42,445,26,390,63,377,78,337,98,300,103,290,125,288,138,290,151,287,168,277,179,267,179,259,170,253,155,251,125,261,101,262,88,235,115,227,145,221,156,219,171,213,183,203,188,193,185,191,180,189,186,182,191,172,191,164,185,154,131,155,115,161,95,152,93,142,85,137,75,138,66,163,53,183,36,187,28,193,23,187,16,177,10,172,3,157,4,118,-4,77,1,60,7,30,9,17,3],
      lines: [[170,-42,167,-29,172,3],[193,-15,203,-2,217,6,225,8],[268,-32,247,-10,238,5,228,15,217,23,203,30,193,31,183,36],[161,95,180,96,197,92,210,83,220,70,267,50,280,48],[138,68,165,88,177,78,181,68,177,62],[198,91,191,148,191,180],[247,63,257,76,273,88,290,95,300,103],[300,60,307,71,320,85,337,92],[280,50,310,81,323,92],[164,135,174,137,185,133],[201,145,208,149,214,144],[257,121,270,118,284,125],[109,-30,111,-17,107,-4],[223,-32,220,-19,228,-9]] },
  ];
  const ART = 3, TALL = 540; // pixels of the sheet to a pixel of a hand, and the height of one hand on the sheet

  // How light the skin is: every form between outline and creases is blown up into a dome and lit from the upper left.
  // solid, crease: 1 = body / line, one number a pixel.
  function relief(solid, crease, w, h) {
    const far = new Float32Array(w * h), D = Math.SQRT2;
    for (let i = 0; i < far.length; i++) far[i] = !solid[i] ? 0 : crease[i] ? 1.6 : 1e4;
    const near = (o, x, y, d) => { if (x >= 0 && x < w && y >= 0 && y < h) far[o] = Math.min(far[o], far[y * w + x] + d); }; // outside the field the arm goes on
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * w + x; near(o, x - 1, y, 1); near(o, x, y - 1, 1); near(o, x - 1, y - 1, D); near(o, x + 1, y - 1, D); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const o = y * w + x; near(o, x + 1, y, 1); near(o, x, y + 1, 1); near(o, x + 1, y + 1, D); near(o, x - 1, y + 1, D); }
    const dome = (d, r) => { const q = 1 - Math.min(1, d / r); return r * Math.sqrt(1 - q * q); };
    let up = far.map((d) => 0.75 * dome(d, 11) + 0.55 * dome(d, 34));
    for (let n = 0; n < 3; n++) for (const [dx, dy] of [[1, 0], [0, 1]]) up = up.map((_, o) => { // box blur, five wide
      const x = o % w, y = (o - x) / w; let s = 0; for (let i = -2; i <= 2; i++) s += up[clamp(y + i * dy, 0, h - 1) * w + clamp(x + i * dx, 0, w - 1)]; return s / 5;
    });
    return up.map((_, o) => {
      const x = o % w, y = (o - x) / w, gx = up[y * w + Math.min(w - 1, x + 1)] - up[y * w + Math.max(0, x - 1)], gy = up[Math.min(h - 1, y + 1) * w + x] - up[Math.max(0, y - 1) * w + x];
      const n = unit([-gx / 2, -gy / 2, 0.8]); return clamp(0.06 + 1.02 * Math.max(0, dot(n, [-0.42, -0.62, 0.66])));
    });
  }

  function drawHands(THREE, g) {
    HANDS.forEach(({ box: [bx, by, w, h], out, hole, lines }, n) => {
      const curve = (l, shut) => { const p = []; for (let i = 0; i < l.length; i += 2) p.push(new THREE.Vector3(l[i] / 2 - bx, l[i + 1] / 2 - by, 0)); return new THREE.CatmullRomCurve3(p, shut, "centripetal").getPoints(p.length * 6); };
      const body = [curve(out, true), ...(hole ? [curve(hole, true)] : [])], creases = lines.map((l) => curve(l, false));
      const fill = (c) => { c.beginPath(); body.forEach((l) => l.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)))); c.fill("evenodd"); };
      const stroke = (c, l, width) => l.forEach((q, i) => { if (!i) return; const p = l[i - 1], d = Math.hypot(q.x - p.x, q.y - p.y) || 1; c.lineWidth = width((q.x - p.x) / d, i / l.length); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke(); });
      const plate = (paint) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const q = c.getContext("2d"); q.fillStyle = q.strokeStyle = "#fff"; q.lineCap = "round"; paint(q); const px = q.getImageData(0, 0, w, h); return { c, q, px, on: px.data.filter((_, i) => i % 4 === 3).map((v) => (v > 127 ? 1 : 0)) }; };
      const solid = plate(fill), light = relief(solid.on, plate((q) => creases.forEach((l) => stroke(q, l, () => 1.6))).on, w, h);
      light.forEach((v, i) => { solid.px.data.set([0, 0, v * 255, 255], i * 4); });
      solid.q.putImageData(solid.px, 0, 0);
      g.save(); g.translate(0, n * TALL); g.scale(ART, ART); g.beginPath(); g.rect(0, 0, w, h); g.clip(); g.imageSmoothingQuality = "high"; g.drawImage(solid.c, 0, 0, w, h);
      g.globalCompositeOperation = "lighter"; g.lineCap = "round"; g.fillStyle = "#0f0"; g.strokeStyle = "#f00"; fill(g);
      body.forEach((l) => stroke(g, l, (low) => 1.8 - 0.8 * low)); // what runs back to the left lies on the shadow side and is drawn heavier
      creases.forEach((l) => stroke(g, l, (_, v) => 0.5 + 1.1 * Math.sin(Math.PI * Math.min(1, 0.12 + v))));
      g.restore();
    });
  }

  // ================================================================ stage
  function createBlueprintStage({ THREE, renderer, scene, size = 1080, passes, subject, type, lines }) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size }), art = lines || H.createLineArt({ THREE, renderer, scene, size, passes: X }), pen = createPen(X);
    const hero = X.msaa(), pic = X.target(), aux = X.target(), [q1, q2, q3] = [4, 4, 4].map((q) => X.target(Math.round(size / q))), [e1, e2] = [8, 8].map((q) => X.target(Math.round(size / q)));
    const L = art.texture, v3 = () => new THREE.Vector3();
    const M = {
      ground: X.material(GROUND, { c0: WHITE, c1: WHITE, at: [540, 540], floorY: 3000 }, X.solid()),
      grid: X.material(GRID, { tex: null, ink: WHITE, k: 1 }),
      ledges: X.material(LEDGES, { ink: WHITE, q0: [0, 0, 0, 0], q1: [0, 0, 0, 0], k: 1, night: 0, u: 1, time: 0, px: X.side }),
      hands: null, // engraved on first use
      printed: X.material(PRINTED, { tex: aux.texture, thru: 0 }, { blendSrcAlpha: THREE.ZeroFactor }),
      inked: X.material(INKED, { L, off: [0, 0], c0: COBALT, c1: COBALT, cl: WHITE, ce: INKY, a: 1, fill: 1, hole: 0 }),
      hero: X.material(HERO, { tex: hero.texture, L, ce: [0.01, 0.02, 0.08], tint: [0, 0, 0] }),
      emit: X.material(EMIT, { tex: pic.texture }, X.solid()),
      glow: X.material(GLOW, { pic: pic.texture, g1: q1.texture, g2: e1.texture, tint: [0.35, 0.85, 1.1], k: 1 }, X.solid()),
    };
    const grids = [false, true].map((magic) => X.canvas(1080, 1080, (g) => drawGrid(g, magic)));
    function handsMaterial() {
      if (M.hands) return M.hands;
      const sheet = X.canvas(1024, TALL * 2, (g) => drawHands(THREE, g), { mip: true }); sheet.flipY = false; sheet.anisotropy = 4;
      return (M.hands = X.material(HANDS_FS, { art: sheet, a: [0, 0], b: [0, 0], turn: [1, 0], boxA: HANDS[0].box, boxB: HANDS[1].box, skin: WHITE, ink: WHITE, k: 1, px: X.side, unit: ART, tall: TALL }));
    }

    const inked = (u) => X.pass(M.inked, pic, { off: [0, 0], a: 1, fill: 1, hole: 0, ...u });
    const poseLines = (t, w, wide, camera) => { subject.pose(t); art.draw(camera, { w, wide }); };
    // Where the subject stood, copied: pose() hands out the same state every time.
    const placeAt = (t) => subject.pose(t).pos.clone();

    // ---- behind everything
    function hands(info) {
      const { ctx, u, inks: C } = info, { shot, t } = ctx, [x, y, size1] = shot.place || [300, 470, 1.15], turn = -11 * DEG, c = Math.cos(turn), d = Math.sin(turn), S = 1.06 * size1;
      const lit = shot.sparkAt !== undefined, age = lit ? t - shot.sparkAt : -9, close = lit ? 1 - Math.pow(1 - ramp(age, -1 / 60, 0.1), 3) : 0, gap = lerp(lerp(74, 40, u), 13, close), on = (a, b) => [x + (a * c - b * d) * S, y + (a * d + b * c) * S];
      pen.ink = C.far[0];
      [64, 118].forEach((r) => pen.arc(x, y, r * size1, 0, TURN * u, 1.4, 0.7));
      pen.dash(...on(-150, 0), ...on(150, 0), 1.4, 0.7); pen.dash(x, y - 150 * size1, x, y + 150 * size1, 1.4, 0.7);
      pen.end(pic);
      X.pass(handsMaterial(), pic, { a: on(-gap / 2, 0), b: on(gap / 2, 0), k: Math.min(1, u * 1.5), skin: C.skin, ink: C.fine[0], turn: [c / S, d / S] });
      if (!lit) return;
      const live = (age < 0 ? 0.55 : 0.85 + 0.9 * Math.exp(-age * 9)) * size1, R = 17 * live; // small while they reach, wide open on the hit
      pen.ink = CYAN;
      [[1, 0, 3], [0, 1, 3], [0.707, 0.707, 1.6], [0.707, -0.707, 1.6]].forEach(([p, q, l], i) => {
        for (let m = 0; m < 6; m++) [1, -1].forEach((s) => { const r0 = (s * R * l * m) / 6, r1 = (s * R * l * (m + 1)) / 6; pen.seg(x + p * r0, y + q * r0, x + p * r1, y + q * r1, (i < 2 ? 10 : 6) * live * (1 - m / 6) + 0.6, 1); });
      });
      pen.ink = WHITE; pen.dot(x, y, R * 0.55);
      if (age >= 0) { pen.ink = CYAN; pen.arc(x, y, (30 + 120 * (1 - Math.exp(-age * 9))) * size1, 0, TURN, 5 * Math.exp(-age * 7) + 0.4, Math.exp(-age * 5)); }
    }
    function ledges({ ctx, u, ground, inks }) {
      const night = ground === "blueprint", rect = (w) => (w ? w.fit || w.zone || [0, 0, 0, 0] : [0, 0, 0, 0]); // thinner behind the words
      X.pass(M.ledges, pic, { ink: inks.near[0], k: night ? 0.95 : 0.62, night: +night, u, time: ctx.lt, px: X.side, q0: rect(ctx.words[0]), q1: rect(ctx.words[1]) });
    }
    const PLATES = {
      grid() {}, vitruvian: (info) => vitruvian(pen, info), hands, ledges,
      polyhedron(info) { const [x, y, k] = info.ctx.shot.place || [430, 420, 1]; solid(pen, info, x, y, 560 * k); scales(pen, info, x - 100 * k, y + 110 * k, 240 * k); },
    };
    function backdrop(info) {
      const kind = info.ctx.shot.backdrop === undefined ? "grid" : info.ctx.shot.backdrop, plate = typeof kind === "function" ? (i) => kind(pen, i) : PLATES[kind];
      if (kind === "none" || !kind) return;
      if (!plate) throw new Error(`Hallucinations: unknown backdrop "${kind}"`);
      if (kind !== "ledges") X.pass(M.grid, pic, { tex: grids[+(kind === "polyhedron")], ink: info.inks.grid[0], k: info.inks.grid[1] });
      pen.begin(info.inks.near[0]); plate(info); pen.end(pic);
    }

    // Shock hoops: on the floor, or upright across the way the subject faces. They run outwards from the hit and thin out.
    function rings(ctx, camera) {
      pen.begin(MARKS);
      list(ctx.shot.rings).forEach(({ at, anchor = "footR", upright = false, size: far = upright ? 1.2 : 5.5, life = 0.42, bold = false }) => {
        const p = (ctx.t - at) / life; if (!(p >= -1e-6 && p <= 1)) return;
        const st = subject.pose(at), o = st.anchors[anchor].clone(), c = Math.cos(st.heading), s = Math.sin(st.heading), q = v3();
        [0, 0.09, 0.2].forEach((late, n) => {
          const u = clamp((p - late) / (1 - late)); if (u <= 0) return;
          const r = (upright ? 0.35 : 0.7) + far * (1 - Math.pow(1 - u, 2.6)) * (1 - n * 0.16), pts = [];
          for (let i = 0; i <= 96; i++) {
            const a = (i / 96) * TURN, x = Math.cos(a) * r, y = Math.sin(a) * r;
            pts.push(X.project(upright ? q.set(o.x + x * c - n * 0.5 * s, o.y + y, o.z - x * s - n * 0.5 * c) : q.set(o.x + x, 0.02, o.z + y), camera));
          }
          pts.forEach((e, i) => { if (i && (bold || n !== 1 || i % 4 < 2)) pen.seg(...pts[i - 1], ...e, bold ? (n === 1 ? 4 : 10) * (1 - 0.4 * u) : (n ? 2 : 6) * (1 - 0.8 * u), bold ? Math.min(1, 1.6 * (1 - u)) : Math.pow(1 - u, 0.7)); });
        });
      });
      pen.end(pic);
    }

    // ---- the subject and its past
    // Past poses, each pushed further back along its travel as the lens sees it, so the stack opens up with the speed.
    // Old ones thin out into line drawings. Returns how far one frame of the past is pushed, in pixels.
    function echoes(ctx, state, camera, ground, flat) {
      const { t, f, k, shot } = ctx, blue = ground === "blueprint", { count = blue ? 6 : 7, step = 2, gap = 17, way, solid: full = false } = shot.echo || {};
      const now = state.pos.clone(), before = placeAt(Math.max(shot.t0, t - 4 / H.FPS)), move = now.clone().sub(before), at = v3();
      const from = X.project(at.copy(now).setY(now.y + 3), camera), seen = (d) => { const p = X.project(at.copy(now).setY(now.y + 3).add(d), camera); return [p[0] - from[0], p[1] - from[1]]; };
      // At rest the stack leans to where the back of the subject is on screen, with a push to the side for frontal views.
      let rest = way;
      if (!rest) { const b = seen(v3().set(-Math.sin(state.heading), 0, -Math.cos(state.heading)).multiplyScalar(0.5)), l = Math.hypot(...b) + 1e-6; rest = [b[0] / l + (b[0] < 0 ? -0.3 : 0.3), b[1] / l - 0.04]; }
      const gone = seen(move.clone().negate()), fast = ramp(Math.hypot(...gone), 1, 10), unit2 = (p) => { const l = Math.hypot(...p) || 1; return [p[0] / l, p[1] / l]; };
      const a = unit2(rest), b = unit2(gone), dir = unit2([lerp(a[0], b[0], fast), lerp(a[1], b[1], fast)]), far = gap + Math.min(gap * 2, move.length() * gap * 2);
      for (let i = count; i >= 1; i--) {
        poseLines((f - Math.min(k, i * step)) / H.FPS, 1, 1.6, camera);
        const u = count > 1 ? (i - 1) / (count - 1) : 0, thin = full ? 0 : u;
        const c = blue ? mix3([0.04, 0.4, 0.95], [0.01, 0.07, 0.3], u) : flat ? mix3([0.6, 0.68, 0.93], [0.88, 0.91, 0.99], u) : ground === "cobalt" ? mix3([0.66, 0.88, 1], [0.05, 0.26, 0.92], u) : mix3(COBALT, [0.66, 0.77, 0.98], u * u);
        inked({ off: [(i * far * dir[0]) / 1080, (-i * far * dir[1]) / 1080], a: lerp(1, blue ? 0.3 : 0.5, thin), fill: blue ? 0 : lerp(1, 0.25, thin), c0: c, c1: mix3(c, WHITE, blue ? 0.1 : 0.18), cl: blue ? c : mix3(c, CYAN, 0.6), ce: blue ? c : INKY });
      }
      return [(dir[0] * far) / step, (dir[1] * far) / step];
    }
    // Poses of a sweep, left standing where it passed; then a faint wave of light climbs through them.
    function fan(ctx, camera, ground) {
      const { from, to, count = 6 } = ctx.shot.fan, age = ctx.f - frame(to), wave = age > 0 ? Math.floor(age / 2) % (count + 2) : -1, blue = ground === "blueprint";
      for (let i = 0; i < count; i++) {
        const t = lerp(from, to, i / Math.max(1, count - 1)); if (t > ctx.t + 1e-6) break;
        poseLines(t, 1.15, 1.9, camera);
        const on = i === wave ? 0.28 : 0, v = 0.35 + (0.35 * i) / count, lit = (a, b) => mix3(a, b, on);
        if (blue) inked({ fill: 0.3 + 0.45 * on, c0: lit([0.006, 0.03, 0.085], [0.1, 0.42, 0.62]), c1: lit([0.02, 0.09, 0.2], [0.2, 0.6, 0.8]), cl: lit([0.12 * v, 0.75 * v, 1.15 * v], WHITE), ce: lit([0.3 * v, 0.95 * v, 1.25 * v], WHITE) });
        else { const c = mix3([0.7, 0.8, 0.98], ground === "cobalt" ? [0.3, 0.55, 1] : COBALT, i / count); inked({ fill: 0.22 + 0.4 * on, c0: c, c1: mix3(c, WHITE, 0.3), cl: c, ce: ground === "cobalt" ? [0.8, 0.92, 1] : c }); }
      }
    }
    // The way some anchors took over the last 18 frames, drawn through the echoes, with a node on every third frame.
    function plot(ctx, camera, ink, drift) {
      const names = ctx.shot.plot === undefined ? ["handR", "crown"] : list(ctx.shot.plot), n = Math.min(18, ctx.k), at = names.map(() => []);
      if (n < 2) return;
      for (let i = n; i >= 0; i--) { const { anchors } = subject.pose((ctx.f - i) / H.FPS); names.forEach((m, j) => { const p = X.project(anchors[m], camera); at[j].push(v3().set(p[0] + i * drift[0], p[1] + i * drift[1], 0)); }); }
      pen.begin(ink);
      at.forEach((p, j) => {
        const c = new THREE.CatmullRomCurve3(p, false, "centripetal").getPoints(n * 6);
        c.forEach((q, i) => { if (i) pen.seg(c[i - 1].x, c[i - 1].y, q.x, q.y, j ? 1.6 : 1.2 + (2.6 * i) / c.length, 0.25 + (0.75 * i) / c.length); });
        p.forEach((q, i) => { if ((n - i) % 3 === 0 && (i < n || !j)) pen.arc(q.x, q.y, i === n ? 14 : 5, 0, TURN, 2, 0.3 + (0.7 * i) / n); });
      });
      pen.end(pic);
    }

    function draw(ctx, state, camera, target) {
      const { shot, f, k, t } = ctx, first = shot.ground || "paper", snap = shot.snapAt === undefined ? Infinity : frame(shot.snapAt), ground = f >= snap ? "blueprint" : first, C = GROUNDS[ground];
      if (!C) throw new Error(`Hallucinations: unknown ground "${ground}"`);
      const blue = ground === "blueprint", flat = !blue && shot.flat && k >= shot.flat[0] && k < shot.flat[1], since = f - (blue && first !== "blueprint" ? snap : shot.f0), project = (p) => X.project(p, camera);
      X.pass(M.ground, pic, { c0: C.sheet[0], c1: C.sheet[1], at: project(state.anchors.heart), floorY: blue ? 3000 : project(v3().set(state.pos.x, 0, state.pos.z))[1] });
      backdrop({ ctx, state, camera, ground, inks: C, project, u: 1 - Math.pow(1 - ramp(since, -2, 9), 3) });
      if (blue) rings(ctx, camera);
      if (type && ctx.words.length) {
        renderer.setClearColor(0, 0); renderer.setRenderTarget(aux); renderer.clear();
        type.draw(ctx, aux, { ground: ground === "paper" ? "light" : "dark" });
        X.pass(M.printed, pic, { thru: blue ? 0.3 : 0 });
      }
      subject.pose(t);
      let drift = [0, 0];
      if (shot.fan) fan(ctx, camera, ground); else if (shot.echo !== false) drift = echoes(ctx, state, camera, ground, flat);
      plot(ctx, camera, C.plot, drift);
      poseLines(t, blue ? 1.15 : 0.9, blue ? 2 : 2.2, camera);
      if (blue) inked({ c0: [0.01, 0.05, 0.13], c1: [0.03, 0.14, 0.3], cl: [0.55, 0.95, 1], ce: WHITE });
      else if (flat) inked({ c0: [0.04, 0.2, 0.84], c1: [0.95, 0.97, 1], cl: [0.5, 0.67, 1], ce: [0.02, 0.05, 0.32], hole: 1 });
      else { X.layer(scene, camera, 0, hero, { shadows: true }); X.pass(M.hero, pic, { tint: ground === "cobalt" ? [0, 0.02, 0.1] : [0, 0, 0] }); }
      if (blue && shot.crosses !== false) {
        const u = 1 - Math.pow(1 - ramp(since, 0, 12), 3); pen.begin(MARKS);
        ["handL", "handR", "footL", "footR", "heart"].forEach((n) => pen.cross(...project(state.anchors[n]), 13, 0.85 * u)); pen.end(pic);
      }
      if (blue) { X.pass(M.emit, q2); X.blur(q2, q1, q3, 1); X.blur(q1, e1, e2, 1.6); }
      X.pass(M.glow, target, { k: +blue });
    }

    return {
      lines: art,
      render(ctx, state, camera, target) { X.guard(scene, () => draw(ctx, state, camera, target)); subject.pose(ctx.t); },
      dispose() { pen.dispose(); if (!lines) art.dispose(); if (own) X.dispose(); },
    };
  }

  // ================================================================ pixel stretch
  // Hard bars of uneven height, each pulled out of one pixel column as 6 px threads of one colour. Nothing is blurred.
  const PULL = LIB + `
    uniform sampler2D pic; uniform float col, pull, seed, size, dir; uniform vec2 band;
    void main(){
      float y = P.y, y0 = 0., th = 0.;
      for (int i = 0; i < 40; i++) { th = 12. + 60. * pow(h1(float(i) + seed), 2.); if (y < y0 + th) break; y0 += th; }
      float x0 = col + (h1(y0 * .37 + seed) - .5) * .16, d = (v.x - x0) * dir; vec2 uv = v;
      if (y > band.x && y < band.y && (pull > 8. || d > 0. && d < pull * (.55 + .45 * h1(y0 * .91 + seed + 5.)))) uv = vec2(x0, 1. - (y0 + (floor((y - y0) / 6.) + .5) * 6.) / 1080.);
      gl_FragColor = vec4(texture2D(pic, (floor(uv * size) + .5) / size).rgb, 1.);
    }`;

  // apply(target, { col, pull, band, seed, dir }): col: the column the colours come from, 0..1. pull: length of the bars in
  // frame widths; over 8 they take whole rows, to both sides. band: rows [top, bottom] in 1080-space. dir: -1 left, 1 right.
  // bridge(ctx, target, { state, camera }): on the last two frames of a shot with `bridge: true` or `bridge: { col, band,
  // pull: [0.24, 2], dir, seed }`. The bars start out of the subject, then take the whole picture; the cut itself stays hard.
  function createPixelStretch({ THREE, renderer, size = 1080, passes }) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size }), was = X.target();
    const pullMat = X.material(PULL, { pic: was.texture, col: 0.5, pull: 0, seed: 0, size, dir: -1, band: [0, 1080] }, X.solid());
    function apply(target, { col = 0.74, pull = 0.24, band = [0, 1080], seed = 0, dir = -1 } = {}) {
      X.guard(null, () => { X.copy(target, was); X.pass(pullMat, target, { col, pull, band, seed, dir }); });
    }
    function bridge(ctx, target, { state, camera, ...options } = {}) {
      const left = ctx.n - ctx.k; if (!ctx.shot.bridge || left > 2) return;
      const b = { ...options, ...ctx.shot.bridge }, pull = b.pull || [0.24, 2], first = left === 2;
      let { col = 0.74, band = [90, 1080] } = b;
      if (state && camera) { // out of the body: its axis, from the crown to the lower foot
        const at = (n) => X.project(state.anchors[n], camera), rows = [at("crown")[1] - 20, Math.max(at("footL")[1], at("footR")[1])];
        if (b.col === undefined) col = clamp(at("heart")[0] / 1080, 0.1, 0.9);
        if (b.band === undefined) band = [clamp(rows[0], 0, 700), clamp(rows[1], 300, 1080)];
      }
      apply(target, { col: first ? col : clamp(col + 0.06, 0, 1), pull: pull[first ? 0 : 1], band: first ? band : [0, 1080], seed: b.seed === undefined ? ctx.shot.f1 : b.seed, dir: b.dir || -1 });
    }
    return { apply, bridge, dispose() { if (own) X.dispose(); } };
  }

  H.createBlueprintStage = createBlueprintStage;
  H.createPixelStretch = createPixelStretch;
})(typeof window !== "undefined" ? window : globalThis);
