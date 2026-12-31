// Hallucinations: swiss-vector.
// Flat poster plates in four inks (grey, black, white, one hot colour). The subject is printed from its own meshes as a
// cutout in three flat inks with a keyline round it, between contour plots, tape, checkerboards, flares, node trees and
// a wireframe room. Hits land a shape or cut the lens in; between hits the lens creeps, and nothing ever shakes.
// The last plate is a transition: on every hit the rows of the picture are torn sideways, spring back within four
// frames, and more of them show the second picture.
//
//   const swiss = H.createSwissVector({ THREE, renderer, scene, size, passes, subject, type });
//   const score = H.createScore({ duration: 2, shots: [
//     { id: "a", start: 0, plate: "plot", hits: [0, 13, 26, 33], words: [{ text: "SERIES" }] },
//     { id: "b", start: 1, plate: "tear", hits: [20, 28, 36] },
//   ] });
//   const ctx = score.at(t), state = subject.pose(ctx.t);
//   rig.apply(ctx, camera, state, ctx.shot.move);   // only "tear" looks through this camera, a plate has its own lens
//   swiss.render(ctx, state, camera, post.main);
//
// Options
//   inks     { grey "#bababa", black "#000000", white "#ffffff", hot "#ff0038", cyan "#00e6ff", hole "#05050a" }, any subset
//   light    [-0.56, 0.52, 0.645]  where the light comes from, seen through the lens
//   steps    [0.315, 0.875]        light at which the darkest ink ends and the lightest one starts
//   plates   { name: (p) => settings }  your own plates, see `plates` below for how one is written
// ctx.shot
//   plate    "plot" (default), "copies", "room", "disc", "tree", "burst", "tear", an own name, or a function
//   hits     frames after the cut. Default: four, evenly spread. On a plate the cut itself is always hit 0
//   under    true puts the words behind the subject
//   view     { anchor, az, el, d, s, x, y }  the lens on the subject: angles in degrees, d metres away, s pixels per metre
//            at the anchor, which lands on x, y (1080-space)
//   cuts     [{ z, x, y, r, dx }]  one per hit: zoom, point of the page in the middle, roll, drift in pixels a frame
//   variant  "base" or "alt" (default), the outfit on a plate. "tear" goes from "base" to "alt"
//   slab     false leaves out the sheet that carries the words on "plot" and "copies"
//
// A material with userData.blank prints as a black hole, and one with userData.lineArt = false not at all (see line-art.js).
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, DEG } = H.math;

  // ================================================================ shaders
  // The cutout. r: ink shows, g: all of the subject, b: light times r. Holes keep a rim of ink, so they never reach the
  // outline, and a speck of ground closed in on all sides within `gap` (between fingers) is filled.
  const CUT = `
    varying vec2 v; uniform sampler2D g; uniform vec3 light; uniform float rim, gap;
    float at(vec2 d){ return step(.001, texture2D(g, v + d).a); }
    float near(vec2 d){ return max(max(at(d * .15), at(d * .4)), max(at(d * .7), at(d))); }
    void main(){
      vec4 c = texture2D(g, v); float body = step(.001, c.a), hole = body * step(.925, fract(c.b)), inside = 1.;
      if (body < .5 && near(vec2(gap, 0.)) > .5 && near(vec2(-gap, 0.)) > .5 && near(vec2(0., gap)) > .5 && near(vec2(0., -gap)) > .5) {
        vec2 d = vec2(gap, -gap) * .7071; body = min(min(near(d.xx), near(d.yy)), min(near(d.xy), near(d.yx)));
      }
      if (hole > 0.) for (int i = 0; i < 16; i++) { float n = float(i) * .39269908; inside = min(inside, at(vec2(cos(n), sin(n)) * rim)); }
      float ink = body * (1. - hole * inside), lit = dot(vec3(c.xy, sqrt(max(0., 1. - dot(c.xy, c.xy)))), light) * .5 + .5;
      gl_FragColor = vec4(ink, body, ink * lit, 1.);
    }`;

  // A plate from back to front: ground and graphics, flat copies, words, keyline, subject, graphics.
  const PLATE = `
    varying vec2 v; uniform sampler2D body, words, back, front; uniform float key, under; uniform vec2 steps;
    uniform vec3 dark, mid, lite, edge, hole, copyInk[4], copy[4]; // copy: shift to the right and down in pixels, scale; 0 = none
    vec3 over(vec3 c, vec4 t){ return c * (1. - t.a) + t.rgb; }
    void main(){
      vec3 c = texture2D(back, v).rgb;
      for (int i = 0; i < 4; i++) if (copy[i].z > 0.) {
        vec2 q = (v - .5 - copy[i].xy * vec2(1., -1.) / 1080.) / copy[i].z + .5;
        if (min(q.x, q.y) > 0. && max(q.x, q.y) < 1.) { vec4 b = texture2D(body, q); c = mix(mix(c, hole, b.g), copyInk[i], b.r); }
      }
      if (under > .5) c = over(c, texture2D(words, v));
      vec4 b = texture2D(body, v); float line = b.g;
      for (int i = 0; i < 32; i++) { // 24 points round, 8 half way
        float n = float(i) * (i < 24 ? .2617994 : .7853982), r = i < 24 ? 1. : .5;
        line = max(line, texture2D(body, v + vec2(cos(n), sin(n)) * r * key / 1080.).g);
      }
      float l = b.b / max(b.r, .01), w = clamp(fwidth(l), .002, .03);
      vec3 man = mix(mix(dark, mid, smoothstep(steps.x - w, steps.x + w, l)), lite, smoothstep(steps.y - w, steps.y + w, l));
      c = mix(c, edge, line); c = mix(c, hole, b.g); c = mix(c, man, b.r);
      gl_FragColor = vec4(over(c, texture2D(front, v)), 1.);
    }`;

  // The two pictures of the tear, on transparent black: a flat silhouette, and black on black, drawn by its lit rim and highlights.
  const FLAT = "varying vec2 v; uniform sampler2D body; uniform vec3 ink; void main(){ float a = texture2D(body, v).r; gl_FragColor = vec4(ink * a, a); }";
  const EDGES = `
    varying vec2 v; uniform sampler2D g, lines; uniform vec3 light, white, cyan;
    float mask(vec2 d){ return texture2D(lines, v + d / 1080.).b; }
    void main(){
      vec4 l = texture2D(lines, v), c = texture2D(g, v);
      vec2 out_ = vec2(mask(vec2(3., 0.)) - mask(vec2(-3., 0.)), mask(vec2(0., 3.)) - mask(vec2(0., -3.)));
      float open = step(.001, c.a) * (1. - step(.925, fract(c.b))), s = open * dot(vec3(c.xy, sqrt(max(0., 1. - dot(c.xy, c.xy)))), normalize(light + vec3(0., 0., 1.)));
      vec3 col = cyan * max(smoothstep(.35, .65, l.g), smoothstep(.93, .94, s));
      col = mix(col, white, smoothstep(.975, .98, s));
      col = mix(col, dot(out_, vec2(.8, -.6)) > 0. ? white : cyan, smoothstep(.3, .6, l.r));
      gl_FragColor = vec4(col, max(l.b, l.r));
    }`;

  // Slabs of rows jump sideways, a pixel column is pulled out into bars, and `share` of the slabs show picture b.
  const TEAR = `
    varying vec2 v; uniform sampler2D a, b; uniform float share, seed, jump, pull, side; uniform vec3 white, cyan;
    const vec3 LUM = vec3(.3, .55, .15);
    float h1(float n){ return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
    vec4 pick(vec2 p, float on){
      vec2 u = vec2(p.x, 1080. - p.y) / 1080.; if (u.x < 0. || u.x > 1.) return vec4(0.);
      return on > .5 ? texture2D(b, u) : texture2D(a, u);
    }
    void main(){
      vec2 p = vec2(v.x, 1. - v.y) * 1080.;
      float band = floor(p.y / 72.), n = h1(band * 1.9 + 2.), row = band * 9. + floor(fract(p.y / 72.) * (n < .3 ? 1. : n < .65 ? 2. : 4.));
      float q = h1(row * 1.7 + seed), on = share > 0. ? step(h1(row * 3.1 + 5.), share) : 0.;
      p.x += jump * (h1(row * 5.3 + seed) * 2. - 1.) * step(.3, q);
      vec4 c = pick(p, on);
      if (pull > 0.) {
        // some slabs flash as one ink: the first picture where it is bright, the second as its own negative
        if (q > .62) { float l = dot(c.rgb, LUM); c.rgb = (q > .8 ? cyan : white) * (on > .5 ? c.a * step(l, .1) : step(.2, l)); }
        float s = floor(p.y / 12.), w = h1(s * 2.3 + seed);
        if (w > .55) { // from the column on, the row repeats that one pixel
          float x0 = 500. + side * (h1(s * 7.7 + seed) * 420. - 260.), d = (p.x - x0) * side; vec3 m = pick(vec2(x0, s * 12. + 6.), on).rgb;
          if (d > 0. && d < pull * w * w && max(m.g, m.b) > .5) c.rgb = m.r > .5 ? white : cyan;
        }
      }
      gl_FragColor = vec4(c.rgb, 1.);
    }`;

  // ================================================================ drawing kit
  // Everything takes a 2D context first and draws in 1080-space, y down.
  function createKit(size, inks) {
    const { black: BLACK, white: WHITE, hot: HOT } = inks, TAU = Math.PI * 2;
    const path = (g, pts, close = true) => { g.beginPath(); pts.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](x, y)); if (close) g.closePath(); };
    const poly = (g, ink, pts) => { g.fillStyle = ink; path(g, pts); g.fill(); };
    const wire = (g, ink, w, pts, close) => { g.strokeStyle = ink; g.lineWidth = w; path(g, pts, close); g.stroke(); };
    const ring = (g, ink, w, x, y, rx, ry = rx, a = 0, b = TAU) => { g.strokeStyle = ink; g.lineWidth = w; g.beginPath(); g.ellipse(x, y, rx, ry, 0, a, b); g.stroke(); };
    const at = (g, x, y, deg, draw) => { g.save(); g.translate(x, y); g.rotate(deg * DEG); draw(); g.restore(); };
    // The lens over a whole plate: page point x, y stands in the middle of the frame, zoom z, turned by r degrees.
    const lens = (g, { x = 540, y = 540, z = 1, r = 0 } = {}) => {
      const k = size / 1080;
      g.setTransform(k, 0, 0, k, 0, 0); g.translate(540, 540); g.rotate(r * DEG); g.scale(z, z); g.translate(-x, -y);
    };

    function checks(g, x, y, nx, ny, s, a = BLACK, b = WHITE) {
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const ink = (i + j) % 2 ? b : a; if (ink) { g.fillStyle = ink; g.fillRect(x + i * s, y + j * s, s, s); } }
    }
    function star5(g, x, y, s, ink) {
      g.fillStyle = ink;
      ["10001", "01010", "00100", "01010", "10001"].forEach((row, j) => [...row].forEach((c, i) => { if (+c) g.fillRect(x + i * s, y + j * s, s, s); }));
    }

    // Tape with hairline drawings on it. It shoots in along its own length: u 0..1. run: how far the print has slid.
    function tape(g, x, y, deg, w, u, run = 0, ink = HOT, hair = WHITE) {
      if (u <= 0) return;
      at(g, x, y, deg, () => {
        const L = 1900, x0 = L - 2 * L * u, h = w / 2, thin = 1.8;
        g.beginPath(); g.rect(x0, -h, L * 2, w); g.clip(); g.fillStyle = ink; g.fillRect(x0, -h, L * 2, w);
        for (let i = -9; i < 10; i++) {
          const X = i * w * 1.55 - (run % (w * 6.2)), k = ((i % 4) + 4) % 4;
          if (k === 0) for (let n = 1; n < 5; n++) ring(g, hair, thin, X, h, (w * 0.92 * n) / 4, undefined, Math.PI, Math.PI * 1.5);
          else if (k === 1) {
            wire(g, hair, thin, [[X, -h * 0.7], [X + w, -h * 0.7], [X + w, h * 0.7], [X, h * 0.7]]);
            for (let n = 0; n < 6; n++) wire(g, hair, thin, [[X + h, -h * 0.7], [X + (w * n) / 5, h * 0.7]], false);
          } else if (k === 2) {
            ring(g, hair, thin, X + h, 0, w * 0.42); ring(g, hair, thin, X + h, 0, w * 0.2, w * 0.42);
            wire(g, hair, thin, [[X - w * 0.1, 0], [X + w * 1.1, 0]], false);
          } else star5(g, X + w * 0.2, -w * 0.3, w * 0.12, hair);
        }
      });
    }

    // A flare: n thorns, every other one shorter, drawn in to a small body.
    function flare(g, x, y, R, deg, ink = HOT, n = 5) {
      if (R <= 0) return;
      const tip = (i) => { const a = (i / n) * TAU, l = R * ((i % n) % 2 ? 0.72 : 1); return [Math.cos(a) * l, Math.sin(a) * l]; };
      at(g, x, y, deg, () => {
        g.fillStyle = ink; g.beginPath(); g.moveTo(...tip(0));
        for (let i = 0; i < n; i++) { const b = ((i + 0.5) / n) * TAU; g.quadraticCurveTo(Math.cos(b) * R * 0.1, Math.sin(b) * R * 0.1, ...tip(i + 1)); }
        g.fill();
      });
    }

    // A room of wire in true perspective, 14 x 14 metres and 5 high. eye: x, height, z, turn and tilt of the lens. tiles: [x, z] of filled floor squares.
    function room(g, ink, w, { x = 0, y = 1.6, z = 0, turn = 0, tilt = 0 } = {}, tiles = []) {
      const c = Math.cos(turn * DEG), s = Math.sin(turn * DEG), ct = Math.cos(tilt * DEG), st = Math.sin(tilt * DEG), near = 0.15;
      const P = (X, Y, Z) => { const a = X - x, b = Y - y, d = Z - z, u = a * c - d * s, q = a * s + d * c; return [u, b * ct - q * st, b * st + q * ct]; };
      const on = ([a, b, d]) => [540 + (a / d) * 760, 540 - (b / d) * 760];
      const line = (A, B) => {
        let p = P(...A), q = P(...B);
        if (p[2] < q[2]) [p, q] = [q, p];
        if (p[2] < near) return;
        if (q[2] < near) { const u = (p[2] - near) / (p[2] - q[2]); q = p.map((v, i) => lerp(v, q[i], u)); }
        wire(g, ink, w, [on(p), on(q)], false);
      };
      tiles.forEach(([X, Z]) => {
        const q = [[X, 0, Z], [X + 1, 0, Z], [X + 1, 0, Z + 1], [X, 0, Z + 1]].map((v) => P(...v));
        if (q.every((v) => v[2] > near)) poly(g, ink, q.map(on));
      });
      for (let i = -7; i <= 7; i++) { line([i, 0, 0], [i, 0, 14]); line([i, 5, 0], [i, 5, 14]); line([i, 0, 14], [i, 5, 14]); }
      for (let i = 0; i <= 14; i++) { line([-7, 0, i], [7, 0, i]); line([-7, 5, i], [7, 5, i]); [-7, 7].forEach((X) => line([X, 0, i], [X, 5, i])); }
      for (let i = 1; i < 5; i++) { [-7, 7].forEach((X) => line([X, i, 0], [X, i, 14])); line([-7, i, 14], [7, i, 14]); }
    }

    // Numbered nodes and arrows, like a process tree: [x, y, parent]. n: how many are on.
    const NODES = [[540, 150, 0], [300, 260, 0], [770, 235, 0], [140, 420, 1], [420, 395, 1], [660, 400, 2], [930, 380, 2], [70, 560, 3], [560, 570, 5], [830, 570, 6], [960, 760, 9], [700, 780, 8]];
    function tree(g, n = NODES.length, R = 40) {
      NODES.slice(1, n).forEach(([x, y, up]) => {
        const [X, Y] = NODES[up], d = Math.hypot(x - X, y - Y), shaft = [[R, 0], [d - R - 14, 0]], tip = [[d - R, 0], [d - R - 26, -13], [d - R - 26, 13]];
        at(g, X, Y, Math.atan2(y - Y, x - X) / DEG, () => { wire(g, BLACK, 9, shaft, false); wire(g, WHITE, 5, shaft, false); poly(g, WHITE, tip); wire(g, BLACK, 2.5, tip); });
      });
      NODES.slice(0, n).forEach(([x, y], i) => {
        g.fillStyle = BLACK; g.beginPath(); g.arc(x, y, R, 0, TAU); g.fill();
        g.fillStyle = WHITE; H.Type.drawText(g, String((i * 7 + 2) % 20), x, y + R * 0.4, R * 1.15, { align: "center" });
      });
    }

    const bars = (g, x, y, w, h, vals, ink) => vals.forEach((v, i) => { g.fillStyle = ink; g.fillRect(x + (i * w) / vals.length, y - h * v, (w / vals.length) * 0.66, h * v); });
    // A contour plot: axes with ticks, eccentric rings.
    function plot(g, x, y, w, h, ink = BLACK) {
      wire(g, ink, 3, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
      for (let i = 0; i <= 8; i++) { const X = x + (w * i) / 8, Y = y + (h * i) / 8; wire(g, ink, 3, [[X, y + h], [X, y + h + 14]], false); wire(g, ink, 3, [[x, Y], [x - 14, Y]], false); }
      for (let i = 1; i < 8; i++) ring(g, ink, 2.4, x + w * (0.4 + 0.012 * i), y + h * 0.5, w * 0.062 * i, h * 0.058 * i);
    }
    function chevrons(g, x, y, n, s, ink) {
      for (let i = 0; i < n; i++) { const X = x + i * s * 1.15; poly(g, ink, [[X, y], [X + s * 0.45, y], [X + s * 0.95, y + s * 0.6], [X + s * 0.45, y + s * 1.2], [X, y + s * 1.2], [X + s * 0.5, y + s * 0.6]]); }
    }
    // Cut circuit plates that close in from both sides, u 0..1.
    const PLATES = [[[0, 0], [170, 0], [170, 90], [90, 170], [90, 330], [0, 420]], [[0, 460], [60, 400], [130, 330], [200, 330], [200, 390], [120, 470], [120, 640], [0, 760]], [[0, 800], [150, 650], [150, 760], [60, 850], [60, 1080], [0, 1080]], [[90, 870], [180, 780], [180, 960], [110, 1030], [110, 1080], [90, 1080]], [[120, 190], [200, 110], [200, 290], [120, 300]]];
    function circuit(g, u, ink = HOT) {
      if (u > 0) [0, 1].forEach((k) => { g.save(); if (k) { g.translate(1080, 0); g.scale(-1, 1); } g.translate(-230 * (1 - u), 0); PLATES.forEach((q) => poly(g, ink, q)); g.restore(); });
    }
    return { poly, wire, ring, at, lens, checks, star5, tape, flare, room, tree, bars, plot, chevrons, circuit };
  }

  // ================================================================ plates
  // A plate draws on two canvases, p.back behind the subject and p.front before it, and returns how the subject is printed:
  //   view    lens on the subject, see ctx.shot.view            key, edge  width and ink of the keyline
  //   dark, mid, lite  its three inks                           copies     [[shift x, shift y, scale, ink]], up to four flat ones behind it
  //   fit, look        where the words go and their look, when they do not say so themselves
  // p: { f, n, ctx, state, hits, e (frames that slow down, for drifts), ink, kit, back, front,
  //      land(i, frames) 0 before hit i, 1 once it has arrived; cut(list) sets the lens of the hit on both canvases; ground(ink); slab(ink, y) }
  // Everything drifts and shoots to the left.
  const PLATES = {
    plot(p) {
      const { f, e, ink, kit, back: b, front: w } = p, three = p.land(3) > 0;
      p.ground(ink.grey);
      p.cut([{}, { z: 1.2, x: 560, y: 470, r: -5 }, { z: 1.95, x: 566, y: 250 }, { z: 1.06, x: 520, y: 520, r: 6 }]);
      kit.plot(b, 70, 70, 470, 330); kit.poly(b, ink.black, [[690, -80], [1200, -80], [1200, 330], [1010, 330]]); kit.star5(b, 905, 60, 26, ink.white);
      kit.tape(b, 540, 520, -33, 200, 1, f * 7); kit.tape(b, 620, 640, 21, 130, p.land(1), f * 9, ink.black);
      kit.flare(b, 250, 560, 330 * p.land(2), -18 + e * 0.5); if (three) kit.checks(b, 720, 330, 6, 4, 74);
      if (p.land(2)) kit.chevrons(w, 640 - (e - p.hits[2]) * 5, 610, 7, 62, ink.white);
      p.slab(ink.white, 736);
      return { view: { az: -14, el: -4, s: 205, x: 560, y: 450 }, key: 7, edge: ink.white, dark: ink.black, mid: ink.hot, lite: ink.white, fit: [60, 1020, 775, 985] };
    },
    copies(p) {
      const { ink, kit, back: b, front: w } = p, u = p.land(0, 8), n = p.land(1);
      p.ground(ink.hot);
      const c = p.cut([{ dx: 1.2 }, { z: 1.45, x: 590, y: 430, dx: 1.2 }]);
      kit.poly(b, ink.white, [[-200, 210], [700, 210], [860, 370], [1400, 370], [1400, 610], [-200, 610]]); kit.checks(b, -120, 610, 24, 2, 62);
      for (let i = 0; i < 7; i++) kit.wire(b, ink.black, 2.5, [[60 + i * 190, -200], [60 + i * 190, 1200]], false);
      if (n) { kit.flare(b, 840, 420, 420 * n, 20); kit.wire(w, ink.black, 5, [[330, 60], [750, 60], [750, 640], [330, 640]]); }
      p.slab(ink.grey, 716);
      return { view: { az: 0, el: -4, s: 158, x: 540, y: 440 }, key: 6, edge: ink.black, dark: ink.white, mid: ink.white, lite: ink.white, fit: [60, 1020, 760, 985],
        copies: [[-460 * u * c.z, 0, 1, ink.grey], [460 * u * c.z, 0, 1, ink.grey], [-230 * u * c.z, 0, 1, ink.black], [230 * u * c.z, 0, 1, ink.black]] };
    },
    room(p) {
      const { f, e, ink, kit, back: b, front: w } = p, late = p.land(2) > 0;
      p.ground(ink.grey); kit.lens(b); kit.lens(w);
      kit.room(b, ink.black, 2.2, { x: 1.6 - e * 0.05, y: 2.1, z: 1.2 + e * 0.05, turn: late ? 20 - e * 0.35 : -14 + e * 0.35, tilt: 7 }, [[-4, 5], [-2, 7], [1, 6], [3, 8], [2, 4], [-5, 9], [4, 11]]);
      kit.circuit(w, p.land(3), ink.hot);
      p.cut([{}, { z: 2.15, x: 490, y: 260 }, { z: 1.12, x: 500, y: 520, r: -7 }, { z: 0.96 }]);
      kit.ring(b, ink.hot, 74, 330, 420, 300, 300, -0.6, -0.6 + 4.9 * p.land(0, 12)); if (late) kit.tape(b, 700, 250, -24, 170, p.land(2), f * 8);
      kit.star5(b, 850, 90, 30, late ? ink.white : ink.hot);
      return { view: { az: 0, el: -3, s: 138, x: 330, y: 440 }, key: 6, edge: ink.white, dark: ink.black, mid: ink.hot, lite: ink.white, fit: [520, 1040, 640, 860] };
    },
    disc(p) {
      const { e, ink, kit, back: b } = p;
      p.ground(ink.black); kit.lens(b);
      kit.room(b, "#6a6a6a", 1.8, { x: -1 + e * 0.05, y: 2.4, z: 2 + e * 0.08, turn: 12 - e * 0.6, tilt: 3 });
      p.cut([{}, { z: 1.3, x: 540, y: 430, r: 4 }, { z: 1.08, x: 560, y: 520, r: -4 }, { z: 1.5, x: 540, y: 340 }]);
      kit.poly(b, ink.hot, [[540, -90], [1130, 500], [1400, 620], [1400, 1300], [-320, 1300], [-320, 620], [-50, 500]]);
      [380, 430, 446].forEach((r, i) => kit.ring(b, ink.white, i ? 3 : 14, 540, 440, r, r, e * 0.05 + i, e * 0.05 + i + 4.4 * p.land(0, 9)));
      kit.checks(b, 40, 120, 3, 3, 52, ink.white, null); if (p.land(1)) kit.checks(b, 850, 110, 4, 4, 52, ink.white, null);
      if (p.land(2)) kit.tape(b, 540, 900, 7, 120, p.land(2), p.f * 9, ink.white, ink.black);
      return { view: { az: 16, el: -8, d: 7, s: 190, x: 540, y: 470 }, key: 6, edge: ink.black, dark: ink.black, mid: ink.white, lite: ink.white, fit: [50, 1030, 690, 960] };
    },
    tree(p) {
      const { f, ink, kit, back: b } = p, late = p.land(2) > 0;
      p.ground(ink.grey);
      p.cut([{}, { z: 1.32, x: 640, y: 400 }, { z: 1.04, x: 560, y: 560, r: -8 }, { z: 1.18, x: 500, y: 500, r: 3 }]);
      if (late) kit.tape(b, 540, 300, -12, 150, p.land(2), f * 8);
      kit.ring(b, ink.hot, 60, 780, 470, 250, 250, 2.2, 2.2 + 5 * p.land(0, 10)); kit.tree(b, 5 + Math.min(7, Math.floor(f / 2)));
      kit.bars(b, 600, 1090, 480, 420 * p.land(late ? 2 : 0, 9), late ? [0.55, 0.4, 0.75, 0.7, 0.9, 1] : [0.3, 0.45, 0.4, 0.62, 0.8, 1], late ? ink.black : ink.hot);
      return { view: { az: -22, el: -4, d: 8, s: 215, x: 810, y: 520 }, key: 7, edge: ink.white, dark: ink.black, mid: ink.hot, lite: ink.white, fit: [40, 440, 660, 900] };
    },
    burst(p) {
      const { e, ink, kit, back: b } = p;
      p.ground(ink.hot);
      p.cut([{ dx: 1.5 }, { z: 1.16, x: 480, y: 500, r: -5, dx: 1 }, { z: 1.4, x: 420, y: 490, r: 3 }, { z: 1.05, x: 560, y: 560, r: 5 }]);
      kit.poly(b, ink.white, [[-300, 640], [470, 640], [600, 510], [1500, 510], [1500, 1400], [-300, 1400]]);
      kit.flare(b, 380, 380, 760 * p.land(0), 8 + e * 0.8, ink.black, 7); kit.checks(b, 660, 60, 7, 4, 60);
      kit.poly(b, ink.white, [[430, 1400], [430, 690], [600, 520], [1500, 520], [1500, 1400]]); // a clean field for the word
      if (p.land(2)) kit.tape(b, 700, 900, -20, 130, p.land(2), p.f * 9, ink.black);
      return { view: { az: 24, el: -6, d: 6, s: 430, x: 320, y: 830 }, key: 8, edge: ink.white, dark: ink.black, mid: ink.hot, lite: ink.white, fit: [540, 1040, 620, 940] };
    },
    // The first picture of the tear, before its first hit: a flat silhouette on black. The graphics leave to the left in time for the hit.
    tear(p) {
      const { f, e, ink, kit, back: b } = p, first = p.hits[0], out = (lead) => 1300 * Math.pow(clamp((f - first + lead) / 9), 2);
      p.ground(ink.black); kit.lens(b); kit.lens(p.front);
      const leave = (lead, draw) => { b.save(); b.translate(-out(lead), 0); draw(); b.restore(); };
      if (f < first) {
        leave(12, () => { kit.poly(b, ink.grey, [[560, -20], [1100, -20], [1100, 470], [830, 470], [560, 200]]); kit.ring(b, ink.white, 3, 300, 330, 210); kit.ring(b, ink.white, 12, 300, 330, 236, 236, e * 0.05, e * 0.05 + 3.6); });
        leave(11, () => kit.checks(b, 780, 60, 4, 4, 60));
        kit.tape(b, 540, 1010, -4, 100, clamp((f + 1) / 6) * clamp((first - 2 - f) / 7), f * 10, ink.white, ink.black);
      }
      return { key: 9, edge: ink.black, dark: ink.hot, mid: ink.hot, lite: ink.hot, fit: [40, 1040, 420, 760], look: "crimson" };
    },
  };

  // ================================================================ effect
  function createSwissVector({ THREE, renderer, scene, size = 1080, passes, subject, type, inks, light = [-0.56, 0.52, 0.645], steps = [0.315, 0.875], plates } = {}) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size });
    const ink = { grey: "#bababa", black: "#000000", white: "#ffffff", hot: "#ff0038", cyan: "#00e6ff", hole: "#05050a", ...inks }, kit = createKit(size, ink), all = { ...PLATES, ...plates };
    const rgb = (css) => new THREE.Color(css).toArray(), white = rgb(ink.white), cyan = rgb(ink.cyan), solid = X.solid();
    const art = H.createLineArt({ THREE, renderer, scene, size, passes: X });
    const body = X.target(size * 2, { type: "byte" }), words = X.target(size), pics = [0, 1].map(() => X.target(size, { type: "byte" }));
    // Redrawn every frame. Kept on the CPU: a canvas that moves between CPU and GPU changes its edges on the way.
    const [back, front] = [0, 1].map(() => {
      const c = document.createElement("canvas"); c.width = c.height = size;
      const texture = new THREE.CanvasTexture(c); texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter; texture.premultiplyAlpha = true;
      return { g: c.getContext("2d", { willReadFrequently: true }), texture };
    });

    const none = () => [0, 1, 2, 3].map(() => new THREE.Vector3());
    const M = {
      cut: X.material(CUT, { g: art.buffer, light, rim: 4.5 / 1080, gap: 0 }, solid),
      plate: X.material(PLATE, { body: body.texture, words: words.texture, back: back.texture, front: front.texture, key: 7, under: 0, steps, dark: [0, 0, 0], mid: [0, 0, 0], lite: [0, 0, 0], edge: [0, 0, 0], hole: rgb(ink.hole), copyInk: null, copy: null }, { ...solid, extensions: { derivatives: true } }),
      flat: X.material(FLAT, { body: body.texture, ink: rgb(ink.hot) }, solid),
      edges: X.material(EDGES, { g: art.buffer, lines: art.texture, light, white, cyan }, solid),
      tear: X.material(TEAR, { a: null, b: null, share: 0, seed: 0, jump: 0, pull: 0, side: 1, white, cyan }, solid),
    };
    const copyInk = none(), copy = none(); X.set(M.plate, { copyInk, copy }); // set() copies single vectors, so lists are handed in once

    // The lens on the subject: puts p at pixel x, y with s pixels per metre there. d: distance, short is dramatic.
    const eye = new THREE.PerspectiveCamera(), shift = new THREE.Matrix4();
    function look(p, { az = 0, el = 0, d = 9, s = 200, x = 540, y = 540 }, page) {
      // the subject takes the lens of the page too
      const c = Math.cos(page.r * DEG), n = Math.sin(page.r * DEG), a = (x - page.x) * page.z, b = (y - page.y) * page.z;
      const X0 = 540 + a * c - b * n, Y0 = 540 + a * n + b * c, near = 0.1, h = (540 / (s * page.z)) * (near / d);
      eye.position.set(p.x + Math.sin(az * DEG) * Math.cos(el * DEG) * d, p.y + Math.sin(el * DEG) * d, p.z + Math.cos(az * DEG) * Math.cos(el * DEG) * d);
      eye.lookAt(p); eye.updateMatrixWorld(true);
      eye.projectionMatrix.makePerspective(-h, h, h, -h, near, 100);
      eye.projectionMatrix.premultiply(shift.set(c, n, 0, X0 / 540 - 1, -n, c, 0, 1 - Y0 / 540, 0, 0, 1, 0, 0, 0, 0, 1));
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    }
    function cutout(camera, variant, gap) {
      if (subject.setVariant) subject.setVariant(variant);
      art.draw(camera);
      X.pass(M.cut, body, { gap: gap / 1080 });
    }
    const print = (ctx, to, { fit, look: ground = "press" }) => type.draw({ ...ctx, words: ctx.words.map((w) => (w.fit || w.zone ? w : { ...w, fit })) }, to, { ground });

    // One lens per hit: it lands a little too close, settles within five frames and creeps on, ever slower.
    function lensAt({ x = 540, y = 540, z = 1, r = 0, dx = 0 }, k) {
      const zoom = 1 + 0.1 * (1 - Math.exp(-0.022 * k)) + 0.05 * Math.pow(1 - clamp((k + 1) / 5), 2);
      return { x: x + dx * 60 * (1 - Math.exp(-k / 60)), y, z: z * zoom, r };
    }

    const tornBy = [1, 0.42, 0.12]; // of the jump, on the hit and the two frames after it
    // Any two textures of finished pictures. f: frame, hits: frames of the tears. Before the first hit it shows a, after the last one b.
    function tear(a, b, target, { f, hits }) {
      const n = hits.filter((x) => x <= f).length - 1, k = f - hits[n], e = n < 0 ? 0 : tornBy[k] || 0;
      X.pass(M.tear, target, { a: a.texture || a, b: b.texture || b, share: n < 0 ? 0 : Math.pow((n + 1) / hits.length, 0.9), seed: n * 37 + k * 11 + 3, jump: 230 * e, pull: 900 * e, side: n % 2 ? -1 : 1 });
    }

    function drawPlate(plate, ctx, state, camera, target, hits) {
      const { shot, k: f, n } = ctx, land = (i, frames = 6) => (hits[i] === undefined || f < hits[i] ? 0 : 1 - Math.pow(1 - clamp((f - hits[i] + 1) / frames), 4));
      const sheeted = ctx.shot.words.length > 0 && !shot.under && shot.slab !== false; let page = lensAt({}, 0);
      [back, front].forEach(({ g }) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, size, size); });
      const s = plate({
        ctx, state, f, n, hits, land, ink, kit, back: back.g, front: front.g, e: 90 * (1 - Math.exp(-f / 90)),
        ground(css) { kit.lens(back.g); back.g.fillStyle = css; back.g.fillRect(0, 0, 1080, 1080); },
        cut(list) {
          const L = shot.cuts || list, i = Math.max(0, hits.filter((x) => x <= f).length - 1);
          page = lensAt(L[i % L.length], f - (hits[i] || 0)); kit.lens(back.g, page); kit.lens(front.g, page);
          return page;
        },
        slab(css, y) { // the sheet a word is printed on
          if (!sheeted) return;
          kit.lens(front.g); kit.poly(front.g, css, [[0, y], [880, y], [950, y - 62], [1080, y - 62], [1080, 1080], [0, 1080]]); kit.checks(front.g, 0, y - 28, 22, 1, 28);
        },
      });
      [back, front].forEach(({ texture }) => { texture.needsUpdate = true; });

      const view = { ...s.view, ...shot.view }, through = s.view || shot.view ? eye : camera;
      if (through === eye) look(state.anchors[view.anchor || "heart"], view, page);
      cutout(through, shot.variant || (plate === PLATES.tear ? "base" : "alt"), through === eye ? 0.075 * (view.s || 200) * page.z : 9);
      const worded = type && ctx.words.length, under = worded && shot.under;
      if (under) { renderer.setRenderTarget(words); renderer.setClearColor(0, 0); renderer.clear(); print(ctx, words, s); }
      copy.forEach((v, i) => { const q = (s.copies || [])[i]; v.set(...(q ? q.slice(0, 3) : [0, 0, 0])); if (q) copyInk[i].set(...rgb(q[3])); });
      X.pass(M.plate, target, { key: s.key, under: under ? 1 : 0, edge: rgb(s.edge), dark: rgb(s.dark), mid: rgb(s.mid), lite: rgb(s.lite) });
      if (worded && !under) print(ctx, target, s);
    }

    // From the silhouette of the first outfit to the line drawing of the second, both through the lens of the shot.
    function drawTear(ctx, state, camera, target, hits) {
      const view = ctx.shot.view; if (view) look(state.anchors[view.anchor || "heart"], view, lensAt({}, 0));
      const through = view ? eye : camera;
      cutout(through, "base", 9); X.pass(M.flat, pics[0]);
      if (subject.setVariant) subject.setVariant("alt");
      art.draw(through, { w: 1.3, wide: 2.2 }); X.pass(M.edges, pics[1]);
      tear(...pics, target, { f: ctx.k, hits });
      if (type && ctx.words.length) print(ctx, target, { fit: [60, 1020, 800, 980], look: "white" });
    }

    function render(ctx, state, camera, target) {
      const { shot, n } = ctx, name = shot.plate || "plot", plate = typeof name === "function" ? name : all[name];
      if (!plate) throw new Error(`Hallucinations: no plate "${name}"`);
      const isTear = plate === PLATES.tear, spread = (isTear ? [0.4, 0.6, 0.8] : [0, 0.25, 0.5, 0.75]).map((u) => Math.round(u * n)), hits = (shot.hits || spread).slice().sort((a, b) => a - b);
      if (!isTear && hits[0] !== 0) hits.unshift(0);
      X.guard(scene, () => { if (isTear && ctx.k >= hits[0]) drawTear(ctx, state, camera, target, hits); else drawPlate(plate, ctx, state, camera, target, hits); });
      if (subject.setVariant) subject.setVariant("alt");
    }
    function dispose() { [back, front].forEach(({ texture }) => texture.dispose()); art.dispose(); if (own) X.dispose(); }
    return { render, tear: (a, b, target, options) => X.guard(null, () => tear(a, b, target, options)), kit, inks: ink, dispose };
  }

  H.createSwissVector = createSwissVector;
})(typeof window !== "undefined" ? window : globalThis);
