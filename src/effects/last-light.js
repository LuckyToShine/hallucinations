// Hallucinations: last-light.
// The subject is a statue of leaded glass, and a lamp behind it throws its colours across a black floor. The statue never moves.
// Its light does: it goes on with the dance the glass was frozen in. Then the glass breaks, the light keeps dancing alone, climbs
// back up, feet first, turning to the lens, and is the real subject. The floor is lit now, and where the light lay is a shadow.
//
//   const light = H.createLastLight({ THREE, renderer, width: 1920, height: 1080, subject, freeze: 2.56, breakAt: 7 });
//   const ctx = score.at(t);
//   light.applyCamera(ctx, camera);
//   light.render(ctx, camera);                                               // draws the finished picture on the canvas
//
// This effect draws wide pictures, which the shared post of this library cannot, so it has its own: bloom, tone curve, grain.
//
// Options
//   width, height  size of the picture in pixels, any shape
//   subject     { mesh, skin(t, positions, normals) }, a skinned triangle mesh standing on y = 0, facing +z, about 5.6 m tall:
//               mesh.position  bind pose, three numbers a vertex      mesh.index  triangles
//               mesh.part      what a vertex is when it is real: 0 skin, 1 bodice, 2 hair, 3 shoe, 4 skirt, 5 tail of hair, 6 only glass
//               mesh.family    which group of seeds may own it        mesh.seeds  [{ kind: family, p: [x, y, z], tone }], one per pane
//               mesh.splits    [{ of, family, part, at }]: where `at` rises above 0, family `of` becomes `family` (seams, necklines)
//               H.glassSubject(object, pose) makes one from any group of meshes, and scatters the seeds itself
//   freeze      second of the subject's own time the glass is made of. The light stands still until then, too
//   breakAt     film second the glass breaks. crackFrom: second the first hairline leaves the feet, by default 1 s earlier
//   slow        [seconds of full speed, rate, second it picks up again]: the time of the shards after the break, [0.07, 0.2, 1.1]
//   riseAt      [from, to] film seconds in which the light climbs back. realAt: the moment it is flesh and the floor is lit.
//               Until realAt the light is a mirror image of the subject, as on the floor: cut there, and keep the pose even for it.
//               It turns past +x on its way to the front, so a lens that goes round from behind +x sees the face all the time
//   lamp        (t) -> [azimuth, elevation] of the lamp in degrees, azimuth 0 straight behind the statue, by default [-6, 38]
//   toward      [x, y, z], a point some of the pieces are thrown at, such as the lens of the shot after the break
//   glass       { tone: "#rrggbb" }, any subset of GLASS below
//   seed        number for panes, shards and dust
// ctx.shot
//   cam         { from, to, at, atTo, fov, roll, up, ease, shake }: from -> to is the path of the lens, at -> atTo what it looks at;
//               via and atVia, optional, bend those two paths towards a point, for a lens that goes round something;
//               fov and roll are a number or [start, end]; up "floor" looks straight down with the lamp at the bottom of the frame
//   lit         [from, to] frames in which the panes light up one after another, for an opening. Default: always lit
//   words       printed on the floor as light, in panes: { text: "LEFT|RIGHT", in, out, size, at: [[x, z], [x, z]], turn }
//               size: metres a letter is high. turn 0 reads from in front of the statue, 180 from behind it
//   thin        0..1: how far pieces in the air fade where they would hide the dancing light from the lens, 0
//   haze        strength of the coloured shafts between the glass and the floor, 1
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, ramp, smooth, hash, DEG } = H.math;

  const GLASS = {
    rose: "#ff6f7d", peach: "#ffa679", moon: "#ffe2c0", gold: "#ffb51f", amber: "#ff8409", honey: "#ffcf5a", ember: "#ff4a12", ruby: "#e8052c", scarlet: "#ff2a1c", magenta: "#e0128c", violet: "#7a1cf0",
    ultra: "#1a1ff2", cobalt: "#0b4dff", azure: "#0f9dff", ice: "#a5ecff", teal: "#00c6b4", emerald: "#00b455",
  };

  // ================================================================ letters: tall arches of glass
  // Each letter is a list of strokes in a box 0..w by 0..1, y down. A stroke is a line that bends at its points: [x, y] or a curve [cx, cy, x, y].
  const ARCH = {
    L: [0.4, [[[0.08, 0], [0.08, 0.92], [0.4, 0.92]]]],
    A: [0.5, [[[0.08, 1], [0.08, 0.42], [0.08, 0.16, 0.25, 0.045], [0.42, 0.16, 0.42, 0.42], [0.42, 1]], [[0.08, 0.62], [0.42, 0.62]]]],
    S: [0.48, [[[0.4, 0.27], [0.38, 0.14, 0.24, 0.045], [0.08, 0.13, 0.08, 0.27], [0.08, 0.42, 0.24, 0.5], [0.4, 0.58, 0.4, 0.73], [0.4, 0.87, 0.24, 0.955], [0.1, 0.86, 0.08, 0.73]]]],
    T: [0.48, [[[0, 0.08], [0.48, 0.08]], [[0.24, 0.08], [0.24, 1]]]],
    I: [0.16, [[[0.08, 0], [0.08, 1]]]],
    G: [0.5, [[[0.42, 0.27], [0.4, 0.13, 0.25, 0.045], [0.08, 0.15, 0.08, 0.36], [0.08, 0.64], [0.08, 0.85, 0.25, 0.955], [0.42, 0.85, 0.42, 0.66], [0.42, 0.54], [0.25, 0.54]]]],
    H: [0.5, [[[0.08, 0], [0.08, 1]], [[0.42, 0], [0.42, 1]], [[0.08, 0.5], [0.42, 0.5]]]],
    O: [0.5, [[[0.25, 0.045], [0.08, 0.15, 0.08, 0.38], [0.08, 0.62], [0.08, 0.85, 0.25, 0.955], [0.42, 0.85, 0.42, 0.62], [0.42, 0.38], [0.42, 0.15, 0.25, 0.045]]]],
    D: [0.5, [[[0.08, 0], [0.08, 1]], [[0.08, 0.08], [0.2, 0.08], [0.42, 0.14, 0.42, 0.4], [0.42, 0.6], [0.42, 0.86, 0.2, 0.92], [0.08, 0.92]]]],
    E: [0.42, [[[0.42, 0.08], [0.08, 0.08], [0.08, 0.92], [0.42, 0.92]], [[0.08, 0.5], [0.36, 0.5]]]],
    N: [0.5, [[[0.08, 1], [0.08, 0.06], [0.42, 0.94], [0.42, 0]]]],
    U: [0.5, [[[0.08, 0], [0.08, 0.64], [0.08, 0.85, 0.25, 0.955], [0.42, 0.85, 0.42, 0.64], [0.42, 0]]]],
    R: [0.5, [[[0.08, 1], [0.08, 0.08], [0.22, 0.08], [0.42, 0.13, 0.42, 0.3], [0.42, 0.47, 0.22, 0.52], [0.08, 0.52]], [[0.24, 0.52], [0.42, 1]]]],
    C: [0.48, [[[0.42, 0.28], [0.4, 0.13, 0.25, 0.045], [0.08, 0.15, 0.08, 0.38], [0.08, 0.62], [0.08, 0.85, 0.25, 0.955], [0.4, 0.87, 0.42, 0.72]]]],
    V: [0.5, [[[0.07, 0], [0.25, 0.97], [0.43, 0]]]],
    Y: [0.5, [[[0.07, 0], [0.25, 0.5], [0.43, 0]], [[0.25, 0.5], [0.25, 1]]]],
    " ": [0.3, []],
  };
  const SPACE = 0.13, wordWidth = (s) => s.split("").reduce((w, c) => w + (ARCH[c] || ARCH[" "])[0] + SPACE, -SPACE);
  // Draws a word in panes, `px` high, with its left top corner at x, y. Lead is black, glass has the colours of `tones`.
  function drawWord(g, text, x, y, px, tones, rnd) {
    text.split("").forEach((c) => {
      const [w, strokes] = ARCH[c] || ARCH[" "], path = (s) => { g.beginPath(); s.forEach((p, i) => { const q = p.map((v, k) => (k % 2 ? y : x) + v * px); if (!i) g.moveTo(q[0], q[1]); else if (q.length === 2) g.lineTo(q[0], q[1]); else g.quadraticCurveTo(q[0], q[1], q[2], q[3]); }); };
      g.lineCap = "butt"; g.lineJoin = "miter"; g.miterLimit = 8;
      // The strokes are cut into panes by dashes: every dash is one pane, every gap is lead.
      strokes.forEach((s) => {
        const cut = 0.17 + rnd() * 0.05, n = 14, at0 = rnd() * tones.length;
        for (let i = 0; i < n; i++) { path(s); g.strokeStyle = tones[Math.floor(at0 + i * 1.7) % tones.length]; g.lineWidth = px * 0.128; g.setLineDash([px * (cut - 0.02), px * (cut * n - cut + 0.02)]); g.lineDashOffset = -px * cut * i; g.stroke(); }
        g.setLineDash([]); // a lighter core, as thick glass has
        path(s); g.globalAlpha = 0.16; g.strokeStyle = "#fff"; g.lineWidth = px * 0.05; g.stroke(); g.globalAlpha = 1;
      });
      x += (w + SPACE) * px;
    });
  }

  // ================================================================ panes: a mesh cut along the borders between seeds
  function cutPanes(subject, seed, mmPiece) {
    const M = subject.mesh, rnd = H.mulberry32(seed), pos = M.position, idx = M.index, groups = {}, splits = M.splits || [];
    M.seeds.forEach((s, i) => { (groups[s.kind] = groups[s.kind] || []).push({ id: i, p: s.p, tone: s.tone }); });
    const d2 = (p, q) => { const x = p[0] - q[0], y = p[1] - q[1], z = p[2] - q[2]; return x * x + y * y + z * z; };
    const nearest = (p, list, n) => { const r = []; for (const s of list) { const d = d2(p, s.p); if (r.length < n || d < r[r.length - 1][0]) { r.push([d, s]); r.sort((a, b) => a[0] - b[0]); if (r.length > n) r.pop(); } } return r; };
    const clip = (poly, side) => { // keeps what is above 0
      const v = poly.map(side); if (v.every((x) => x >= 0)) return poly; if (v.every((x) => x <= 0)) return [];
      const out = []; poly.forEach((a, i) => { const j = (i + 1) % poly.length, b = poly[j]; if (v[i] >= 0) out.push(a); if (v[i] * v[j] < 0) { const u = v[i] / (v[i] - v[j]), mix = (p, q) => p.map((x, k) => x + (q[k] - x) * u); out.push({ b: mix(a.b, b.b), p: mix(a.p, b.p), s: mix(a.s, b.s) }); } });
      return out.length > 2 ? out : [];
    };
    const beats = (a, b) => (q) => d2(q.p, b.p) - d2(q.p, a.p); // above 0 where a is nearer than b
    const gap = (p, a, b) => (d2(p, b.p) - d2(p, a.p)) / (2 * Math.sqrt(d2(a.p, b.p)) + 1e-9);

    const cells = new Map(), put = (tri, poly, s, part) => { let c = cells.get(s.id); if (!c) cells.set(s.id, (c = { seed: s, area: 0, polys: [] })); let area = 0; for (let i = 2; i < poly.length; i++) { const u = [0, 1, 2].map((k) => poly[i - 1].p[k] - poly[0].p[k]), v = [0, 1, 2].map((k) => poly[i].p[k] - poly[0].p[k]); area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } c.area += area; c.polys.push({ tri, poly, part, area }); };
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [idx[t], idx[t + 1], idx[t + 2]], fam = M.family[tri[0]]; if (fam !== M.family[tri[1]] || fam !== M.family[tri[2]]) continue;
      let rest = tri.map((i, k) => ({ b: [+(k === 0), +(k === 1), +(k === 2)], p: [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], s: splits.map((s) => (s.of === fam ? s.at[i] : -1)) })); const pieces = [];
      splits.forEach((s, n) => { const on = clip(rest, (v) => v.s[n]); if (on.length) pieces.push([on, s.family, s.part]); rest = rest.length ? clip(rest, (v) => -v.s[n]) : rest; });
      if (rest.length) pieces.push([rest, fam, M.part[tri[0]]]);
      pieces.forEach(([poly, f, part]) => {
        const list = groups[f]; if (!list) return;
        const near = poly.map((v) => nearest(v.p, list, 3)), owner = near[0][0][1];
        if (near.every((n) => n[0][1] === owner)) { put(tri, poly, owner, part); return; }
        const some = [...new Set([].concat(...near.map((n) => n.map((x) => x[1]))))];
        some.forEach((a) => { let q = poly; for (const b of some) { if (a !== b) q = clip(q, beats(a, b)); if (!q.length) return; } put(tri, q, a, part); });
      });
    }

    // ---- every pane breaks into pieces of its own, and everything goes into one list of triangles
    const out = { tri: [], bary: [], bind: [], tone: [], lead: [], crack: [], part: [], shard: [], grain: [], index: [], shards: [] };
    [...cells.values()].sort((a, b) => a.seed.id - b.seed.id).forEach((c) => {
      const list = groups[M.seeds[c.seed.id].kind], n = clamp(Math.round(c.area / mmPiece), 2, 7), subs = [], tone = c.seed.tone, pick = () => { let a = rnd() * c.area, q = c.polys[0]; for (q of c.polys) { a -= q.area; if (a <= 0) break; } return q.poly[0].p; };
      for (let i = 0; i < n; i++) { let best = null, far = -1; for (let k = 0; k < 6; k++) { const p = pick(), d = subs.length ? Math.min(...subs.map((s) => d2(s.p, p))) : 1; if (d > far) { far = d; best = p; } } subs.push({ p: best }); }
      const rivals = nearest(c.seed.p, list, 15).map((x) => x[1]).filter((s) => s !== c.seed), base = out.shards.length, grain = rnd(), seen = new Map(); subs.forEach(() => out.shards.push({ tone, pane: c.seed.id }));
      const vertex = (tri, v, k, part) => {
        const whole = v.b.indexOf(1), key = whole < 0 ? null : tri[whole] * 64 + k * 8 + part; if (key !== null && seen.has(key)) return seen.get(key);
        let lead = 9, crack = 9; for (const r of rivals) lead = Math.min(lead, gap(v.p, c.seed, r)); v.s.forEach((s) => { lead = Math.min(lead, Math.abs(s)); }); subs.forEach((s, j) => { if (j !== k) crack = Math.min(crack, gap(v.p, subs[k], s)); });
        const id = out.tone.length; out.tri.push(...tri); out.bary.push(...v.b); out.bind.push(...v.p); out.tone.push(tone); out.lead.push(Math.max(0, lead)); out.crack.push(Math.max(0, crack)); out.part.push(part); out.shard.push(base + k); out.grain.push(grain);
        if (key !== null) seen.set(key, id); return id;
      };
      c.polys.forEach(({ tri, poly, part }) => subs.forEach((a, k) => { let q = poly; for (const b of subs) { if (a !== b) q = clip(q, beats(a, b)); if (!q.length) return; } const id = q.map((v) => vertex(tri, v, k, part)); for (let i = 2; i < id.length; i++) out.index.push(id[0], id[i - 1], id[i]); }));
    });
    return out;
  }

  // ================================================================ the break: rigid pieces, baked once on a 120 Hz grid
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const turn = (q, v) => { const [x, y, z, w] = q, a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0]); return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a]; };
  function bakeShards(pieces, seed, seconds, toward) {
    const HZ = 120, N = Math.ceil(seconds * HZ) + 1, n = pieces.length, data = new Float32Array(N * n * 7), rnd = H.mulberry32(seed), G = 17, heart = [0, 1, 2].map((k) => pieces.reduce((a, p) => a + p.c[k] * p.n, 0) / pieces.reduce((a, p) => a + p.n, 0)); heart[1] = 3.1;
    pieces.forEach((s, i) => {
      const c = s.c.slice(), out = [c[0] - heart[0], 0, c[2] - heart[2]], l = Math.hypot(out[0], out[2]) + 0.12, kick = 3.2 + 9.5 * Math.pow(rnd(), 1.5), light = clamp(0.35 / (s.r + 0.1), 0.6, 1.8), r = () => rnd() * 2 - 1;
      const v = [(out[0] / l) * kick * light + r() * 1.5, 0.6 + rnd() * 4.4 + (c[1] - 2.6) * 1.5, (out[2] / l) * kick * light + r() * 3.4 + 1.2], w = [r() * 9 * light, r() * 7 * light, r() * 9 * light]; if (toward && rnd() < 0.13) { const d = [0, 1, 2].map((k) => toward[k] - c[k]), m = Math.hypot(...d), f = 9 + rnd() * 9; for (let k = 0; k < 3; k++) v[k] = (d[k] / m) * f + r() * 1.3; } let q = [0, 0, 0, 1], calm = 0;
      const I = 0.35 * s.r * s.r + 1e-4, dt = 1 / HZ / 2;
      for (let f = 0; f < N; f++) {
        data.set([...c, ...q], (f * n + i) * 7);
        if (calm > 20) continue;
        for (let k = 0; k < 2; k++) {
          v[1] -= G * dt; for (let a = 0; a < 3; a++) { v[a] *= 0.9994; w[a] *= 0.9993; c[a] += v[a] * dt; }
          const dq = qmul([w[0], w[1], w[2], 0], q); q = q.map((x, a) => x + dq[a] * 0.5 * dt); const m = Math.hypot(...q); q = q.map((x) => x / m);
          let low = 0, hits = 0; // corners that went through the floor are pushed back, with friction
          s.pts.forEach((p) => {
            const a = turn(q, p), y = c[1] + a[1] - 0.006; if (y > 0) return; low = Math.min(low, y); hits++;
            const u = [v[0] + w[1] * a[2] - w[2] * a[1], v[1] + w[2] * a[0] - w[0] * a[2], v[2] + w[0] * a[1] - w[1] * a[0]]; if (u[1] > 0) return;
            const J = (-u[1] * (u[1] < -1 ? 1.32 : 1)) / (1 + (a[0] * a[0] + a[2] * a[2]) / I), s2 = Math.hypot(u[0], u[2]) + 1e-6, F = Math.min(0.42 * J, s2 / (1 + (a[1] * a[1]) / I) * 0.5), j = [(-u[0] / s2) * F, J, (-u[2] / s2) * F];
            for (let b = 0; b < 3; b++) v[b] += j[b]; w[0] += (a[1] * j[2] - a[2] * j[1]) / I; w[1] += (a[2] * j[0] - a[0] * j[2]) / I; w[2] += (a[0] * j[1] - a[1] * j[0]) / I;
          });
          c[1] -= low * 0.7; if (hits) for (let a = 0; a < 3; a++) { w[a] *= 0.985; v[a] *= 0.992; }
        }
        calm = c[1] < s.r * 1.3 + 0.05 && Math.hypot(...v) < 0.16 && Math.hypot(...w) < 0.5 ? calm + 1 : 0;
      }
    });
    return { HZ, N, data };
  }

  // ================================================================ shaders
  const NOISE = `
    float h1(float n){ return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
    float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float h3(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
    float vn(vec2 p){ vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + 1.), f.x), f.y); }
    float vn3(vec3 p){ vec3 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
  // Ripples of light that came through uneven glass: two layers of thin bright lines that slide over each other.
  const CAUSTIC = `
    float ripple(vec2 p, float t){ vec2 w = vec2(vn(p * .7 + t * .3), vn(p * .7 + 9.2 - t * .25)) * 2.2; float a = 1. - abs(vn(p + w + t * .2) * 2. - 1.), b = 1. - abs(vn(p * 1.7 - w + 4. - t * .16) * 2. - 1.); return pow(a, 6.) * .9 + pow(b, 7.) * .7; }`;

  const MESH_VS = `
    attribute vec3 nrm, bind, tone; attribute vec4 info; // lead, crack, part, grain
    uniform mat4 vp; uniform float mirror; varying vec3 W, N, B, C; varying vec4 I;
    #ifdef FLAT
      // The light gets up. On the floor it is the picture the lamp throws: as flat as paint, face up and a mirror image. It is not
      // blown up along the rays, which would fold the head away: it curls up from the feet like a strip, at its full length, gets its
      // depth back, and turns half round its own axis, so that the face that looked at the sky comes past the lens to the front.
      // flip -1 keeps it the mirror image all the way, because that is what the picture on the floor is.
      uniform vec3 lamp; uniform vec3 rise; uniform vec2 pivot; uniform float flip; varying float up; varying vec3 N0;
      float raised(float h){ return smoothstep(0., 1., rise.x * (1. + rise.y) - rise.y * clamp(h / 5.9, 0., 1.)); }
      vec3 move(vec3 p){
        if (rise.x >= 1. && flip > 0.) { up = 1.; return p; } // she stands there
        vec3 along = vec3(-lamp.x / lamp.y, 0., -lamp.z / lamp.y), c = vec3(0.); float dh = p.y / 14.;
        for (int i = 0; i < 14; i++) { float a = raised((float(i) + .5) * dh) * 1.5707963; c += (along * cos(a) + vec3(0., sin(a), 0.)) * dh; }
        up = raised(p.y); float a = up * 1.5707963, turn = 3.1415927 * (1. - smoothstep(0., 1., rise.z * 1.25 - .25 * clamp(p.y / 5.9, 0., 1.))), cs = cos(turn), sn = sin(turn), deep = mix(.05, 1., smoothstep(0., .4, up));
        vec3 out1 = vec3(0., -cos(a), sin(a)), axis = normalize(along * cos(a) + vec3(0., sin(a), 0.)); vec2 o = p.xz - pivot; o.x *= flip; vec2 q = vec2(o.x * cs + o.y * sn, o.y * cs - o.x * sn), m = vec2(nrm.x * flip, nrm.z); m = vec2(m.x * cs + m.y * sn, m.y * cs - m.x * sn);
        N = vec3(m.x, 0., 0.) + out1 * m.y + axis * nrm.y;
        vec3 w = vec3(pivot.x, 0., pivot.y) + c + vec3(q.x, 0., 0.) + out1 * q.y * deep + axis * o.y * cos(a); w.y = max(w.y + .09 * (1. - up), .012); return w; }
    #else
      vec3 move(vec3 p){ return p; }
    #endif
    void main(){ N = nrm; W = move(position);
      #ifdef FLAT
        N0 = nrm;
      #endif
      B = bind; C = tone; I = info; vec3 q = W; q.y *= mirror; gl_Position = vp * vec4(q, 1.);
      #ifdef FAR
        gl_Position.z = -gl_Position.z; // seen from the lamp, but the far side of the body wins: the front is what it paints on the floor
      #endif
    }`;
  const MESH_IN = NOISE + `
    varying vec3 W, N, B, C; varying vec4 I; uniform vec3 eye, lamp; uniform float time;
    // Black paint on the pane of the face, and the same lines as lashes, brows and lips on the real one.
    vec4 face(vec3 b){
      if (b.z < .05 || b.y < 4.85 || b.y > 5.4 || abs(b.x) > .2) return vec4(0.);
      float x = abs(b.x), d = x - .084, lid = b.y - (5.117 + 3.2 * d * d + .012 * smoothstep(0., .05, d)), on = smoothstep(.056, .046, abs(d));
      float lash = smoothstep(.0085, .0035, abs(lid)) * on; lash = max(lash, smoothstep(.02, .004, -lid) * step(lid, 0.) * on * (.35 + .5 * step(.5, fract(d * 95.))) * smoothstep(-.02, .03, d));
      float brow = b.y - (5.222 - 2.1 * (d - .012) * (d - .012)), br = smoothstep(.0085 - .05 * max(d, 0.) * .9, .002, abs(brow)) * smoothstep(.066, .05, abs(d - .004));
      vec2 l = vec2(b.x / .06, (b.y - 4.975 + .006 * cos(b.x * 75.)) / .03); float lip = smoothstep(1.05, .85, length(l) + .12 * abs(l.x));
      float seam = smoothstep(.0045, .0015, abs(b.y - 4.9755 - .9 * b.x * b.x)) * smoothstep(.061, .05, x);
      return vec4(lash, br, lip, seam);
    }`;

  const GLASS_FS = MESH_IN + `
    uniform float lit, crackY, glow, hot, leadW, shardK, clear, thin; uniform vec3 spot; uniform mat4 castVp; uniform sampler2D m2;
    void main(){
      vec3 v = normalize(W - eye), l = normalize(lamp), n = normalize(N); float face0 = dot(n, v); if (face0 > 0.) n = -n; // n looks at the lens
      float lead = I.x, streak = vn3(B * vec3(9., 3.2, 9.) + I.w * 31.), fine = vn3(B * vec3(34., 12., 34.) + I.w * 7.), seedy = smoothstep(.83, .9, vn3(B * 58. + I.w * 3.));
      vec3 wob = vec3(vn3(B * 11. + 3.), vn3(B * 11. + 17.), vn3(B * 11. + 41.)) - .5; vec3 m = normalize(n + wob * .13);
      // light that comes through: most when the lens looks towards the lamp, some from everywhere because the glass is milky
      float through = dot(v, l), back = max(dot(-n, l), 0.), front = max(dot(n, l), 0.);
      float a = .2 + .62 * pow(back, .7) + .34 * front + .75 * pow(through * .5 + .5, 4.) + 1.5 * pow(max(through, 0.), 14.);
      float on = smoothstep(0., .12, lit * 1.25 - (.72 * clamp(length(W - spot) / 1.6, 0., 1.) + .28 * I.w)); a *= mix(.02, 1., on) + 1.5 * on * (1. - smoothstep(.12, .5, lit * 1.25 - (.72 * clamp(length(W - spot) / 1.6, 0., 1.) + .28 * I.w)));
      vec3 tint = mix(C, C * C * 1.25, .45 * streak); tint = pow(tint, vec3(1.18)); vec3 col = tint * a * (.34 + .62 * streak + .2 * fine) * glow;
      col += mix(C, vec3(1.), .4) * seedy * a * .2;
      col *= .55 + .45 * smoothstep(0., .07, lead);
      // reflections: tall windows somewhere behind the lens, and the lamp itself
      vec3 r = reflect(v, m); float fr = .05 + .95 * pow(1. - abs(dot(m, v)), 5.);
      float az = atan(r.x, r.z), pane = smoothstep(.16, .13, abs(az - .62)) * smoothstep(.07, .13, r.y) * smoothstep(.78, .7, r.y) + .7 * smoothstep(.1, .07, abs(az + .95)) * smoothstep(0., .1, r.y) * smoothstep(.9, .8, r.y); pane *= step(.012, abs(r.y - .42));
      float sun = pow(max(dot(r, l), 0.), 90.) * 3.; vec3 shine = vec3(.75, .87, 1.) * pane * (.1 + fr) * 1.6 + vec3(1., .86, .62) * sun * (.3 + fr) + vec3(.35, .45, .7) * fr * .2;
      vec4 paint = face(B); float ink = I.z < .5 ? clamp(max(max(paint.x, paint.y), max(paint.w, paint.z * .35)), 0., 1.) : 0.; col *= 1. - ink * .96;
      // lead: a round dark profile with a worn bright ridge, also along the outline of every limb
      float w = leadW, e = clamp(lead / w, 0., 1.), rim = (1. - smoothstep(.1, .24, abs(face0))) * step(I.z, 5.5) * step(abs(I.z - 4.), 9.);
      vec3 g = vec3(dFdx(lead), dFdy(lead), 0.); float gl = length(g.xy) + 1e-6;
      float leadOn = 1. - smoothstep(w * .82, w * 1.02, lead), ridge = exp(-pow((e - .28) * 4.5, 2.)); float slope = dot(g.xy / gl, normalize(vec2(-.6, .8)));
      vec3 metal = vec3(.012, .013, .017) + vec3(.3, .33, .4) * ridge * (.14 + .5 * pow(max(slope, 0.), 2.)) * (.5 + .5 * fine) + vec3(1., .75, .45) * pow(max(dot(r, l), 0.), 12.) * ridge * .5;
      float leads = max(leadOn * (1. - shardK), rim * .8 * (1. - shardK)); col = mix(col + shine, metal * (.25 + .75 * max(on, .25)), leads);
      // hairlines climb from the feet, white hot at the tip
      float front2 = crackY + .5 * (vn3(B * 2.3 + 5.) - .5) + .3 * (vn3(B * 7.) - .5) - W.y, cw = max(.0011 + .0012 * smoothstep(0., 1.2, front2), fwidth(I.y) * .7), line = (1. - smoothstep(cw, cw * 2., I.y)) * smoothstep(0., .04, front2);
      col += (vec3(1., .93, .8) * (.5 + 4.5 * exp(-max(front2, 0.) * 5.)) + C * .8) * line * (1. - shardK) + C * exp(-max(I.y, 0.) * 60.) * exp(-abs(front2) * 5.) * 1.4 * (1. - shardK);
      // a broken edge is bright
      float edge = 1. - smoothstep(.0, .007, min(I.y, I.x)); col += mix(C, vec3(1.), .55) * edge * shardK * (.16 + 1.6 * pow(max(dot(r, l), 0.), 3.)); col += C * hot * (1. + 2. * streak);
      float pale = I.z < .5 ? smoothstep(4.84, 4.9, B.y) : 0.; float dim = mix(mix(.58 - .3 * fr - .42 * pale, .74 - .2 * fr, shardK), 0., leads) * clear;
      if (thin > 0. && W.y > .1) { // a piece in the air that hides the light on the floor behind it lets the light through
        vec3 g = eye + (W - eye) * (eye.y / max(eye.y - W.y, .01)); vec4 q = castVp * vec4(g.x, 0., g.z, 1.); vec2 u = q.xy / q.w * .5 + .5; float k = step(W.y, eye.y - .01) * step(abs(u.x - .5), .5) * step(abs(u.y - .5), .5);
        k *= thin * smoothstep(.1, .5, W.y) * smoothstep(.06, .4, texture2D(m2, u).a); col *= 1. - k; dim = mix(dim, 1., k); }
      gl_FragColor = vec4(col, dim);
    }`;

  // The picture the lamp throws: flat colour, lead, and the lines of the face.
  const CAST_FS = MESH_IN + `
    uniform float gain, leadW, flesh; uniform vec3 dirv;
    void main(){ if (flesh > .5 && I.z > 5.5) discard;
      float streak = vn3(B * vec3(9., 3.2, 9.) + I.w * 31.), rim = 1. - smoothstep(.16, .3, abs(dot(normalize(N), dirv))); vec4 p = face(B);
      float lead = max(1. - smoothstep(leadW * .9, leadW * 1.3, I.x), rim * step(I.z, 5.5)); lead = max(lead, I.z < .5 ? max(max(p.x, p.y), max(p.w, p.z * .4)) : 0.);
      gl_FragColor = vec4(mix(C, C * C * 1.2, .4 * streak) * (.72 + .55 * streak) * (1. - lead) * gain, 1.);
    }`;
  const CHIP_FS = "varying vec3 C; uniform float gain; void main(){ gl_FragColor = vec4(C * gain, 0.); }";

  // The subject as light, and as flesh. real 0..1 climbs from the feet to the head.
  const BODY_FS = MESH_IN + `
    varying float up; varying vec3 N0; uniform float real, show, leadW, stain, bounce, keyK; uniform vec3 dirv, key;
    float G(float x, float k){ return exp(-x * x * k); }
    void main(){
      vec3 v = normalize(W - eye), n = normalize(N), l = normalize(lamp); if (I.z > 3.5 && dot(n, v) > 0.) n = -n; float nv = max(dot(n, -v), 0.);

      // ---- light
      float streak = vn3(B * vec3(9., 3.2, 9.) + I.w * 31. + vec3(0., -time * .8, 0.)), flatRim = 1. - smoothstep(.16, .3, abs(dot(normalize(N0), dirv))); vec4 p = face(B);
      float lead = max(1. - smoothstep(leadW * .9, leadW * 1.3, I.x), flatRim * (1. - up) * step(I.z, 5.5)); lead = max(lead, I.z < .5 ? max(max(p.x, p.y), p.w) : 0.);
      vec3 glow = mix(C, C * C * 1.2, .4 * streak) * (.85 + .6 * streak) * (1. - lead * mix(1., .72, up)); float edge = pow(1. - nv, 2.2) * up; glow = glow * mix(1., .62 + .5 * nv, up) + mix(C, vec3(1., .9, .75), .45) * edge * 1.5 + C * smoothstep(.0, .5, up) * smoothstep(1., .5, up) * .6 * (.6 + .6 * nv); glow *= .8 + .12 * sin(time * 9. + W.y * 2.5) * smoothstep(0., .5, up);
      // ---- flesh, hair and cloth
      float part = floor(I.z + .5), wrap = dot(n, l), lit = max(wrap, 0.), soft = clamp(wrap * .6 + .4, 0., 1.), rimL = pow(1. - nv, 3.) * smoothstep(-.3, .5, dot(-v, -l) + wrap * .7);
      float sky = n.y * .5 + .5, k = max(dot(n, key), 0.), kw = clamp(dot(n, key) * .7 + .3, 0., 1.); vec3 warm = vec3(1., .8, .58), cool = vec3(.52, .66, 1.), floorC = vec3(1., .78, .56) * bounce; vec3 alb, c;
      float under = part < .5 ? smoothstep(1.55, 2.05, B.y) * smoothstep(3.3, 3.1, B.y) : 0.; // legs inside the skirt
      float ao = 1. - .75 * under; if (part < .5) ao *= 1. - .5 * smoothstep(4.86, 4.72, B.y) * smoothstep(4.5, 4.66, B.y) * max(n.z, 0.);
      vec3 h = normalize(l - v), hk = normalize(key - v); float near = clamp(1. - W.y / 6., 0., 1.);
      if (part < .5) {
        alb = mix(vec3(.62, .36, .25), vec3(.68, .4, .28), vn3(B * 24.)); alb = mix(alb, vec3(.56, .13, .12), p.z * .8); alb = mix(alb, vec3(.72, .3, .24), .4 * smoothstep(.09, .02, length(vec2(abs(B.x) - .115, B.y - 5.05))) * step(.05, B.z));
        float ink = max(p.x, p.y * .8); alb = mix(alb, vec3(.03, .018, .016), ink); alb *= 1. - .6 * p.w;
        c = alb * (warm * (lit * 1.5 + .3 * vec3(1., .4, .25) * G(wrap + .05, 14.)) + cool * .1 * sky + floorC * (1. - sky) * (.12 + .5 * near) + vec3(1., .88, .76) * (k * 1.25 + .1 * kw + .08 * vec3(1., .4, .25) * G(dot(n, key), 12.)) * keyK);
        c += (warm * pow(max(dot(n, h), 0.), 40.) * .35 + vec3(1., .95, .9) * pow(max(dot(n, hk), 0.), 30.) * .13 * keyK) * (1. - ink) + warm * rimL * .9;
      } else if (part < 1.5 || (part > 3.5 && part < 4.5)) {
        float skirt = step(3.5, part), weave = .96 + .04 * sin(B.x * 420.) * sin(B.y * 420.); alb = vec3(.86, .82, .75) * weave;
        float thin = skirt * max(-wrap, 0.) ; float fold = skirt > .5 ? .55 + .45 * smoothstep(-.5, .8, dot(n, normalize(vec3(W.x - B.x * 0., 0., 1.)))) : 1.;
        c = alb * (warm * (lit * 1.25 + thin * .62) + cool * .13 * sky + floorC * (1. - sky) * .24 + floorC * near * .2 + vec3(1., .92, .82) * (k * .9 + kw * .1) * keyK) * mix(1., fold, .35);
        c += warm * pow(max(dot(n, h), 0.), 22.) * .3 + vec3(1.) * pow(max(dot(n, hk), 0.), 26.) * .12 * keyK + warm * rimL * .8;
        c *= 1. - .55 * skirt * (1. - smoothstep(0., .1, abs(B.y - 3.28))) ;
        c *= 1. - .6 * (1. - smoothstep(.0, .008, I.x)) * step(part, 1.5); // stitched seams where the lead was
      } else if (part > 2.5 && part < 3.5) { alb = vec3(.5, .02, .035); c = alb * (warm * lit * 1.4 + cool * .1 * sky + floorC * .4 + kw * .5 * keyK) + vec3(1., .8, .7) * (pow(max(dot(n, hk), 0.), 50.) * .4 * keyK + pow(max(dot(n, h), 0.), 50.) * .7) + warm * rimL * .5; }
      else { // hair: two bands of shine across the strands
        float strand = vn(vec2(atan(B.x, B.z + .2) * 42., B.y * 2.2)), band = sin(acos(clamp(dot(normalize(vec3(B.x * .3, -1., .25)), h), -1., 1.))), bk = sin(acos(clamp(dot(normalize(vec3(B.x * .3, -1., .25)), hk), -1., 1.)));
        alb = mix(vec3(.012, .005, .003), vec3(.046, .018, .009), strand); c = alb * (warm * lit * 1.3 + cool * .25 * sky + floorC * .3 + kw * .6 * keyK) + warm * pow(band, 260.) * (.05 + .5 * strand) * (lit * .5 + rimL) * .3 + vec3(1., .9, .8) * pow(bk, 200.) * strand * .05 * keyK * kw + warm * rimL * (.06 + .3 * strand);
      }
      c *= ao; c += C * stain * (.5 + .5 * soft) * (part > 4.5 || (part > 1.5 && part < 2.5) ? .05 : 1.);
      // ---- the change runs up the body with a bright hem
      float y = W.y + .5 * (vn3(B * 4.) - .5), line = real * 7.2 - .6 - y, on = smoothstep(-.02, .1, line); if (I.z > 5.5) { on = 0.; glow *= 1. - smoothstep(.55, 1., real); if (fract(I.w * 7.3 + B.x * .2) < (real - .35) * 1.7) discard; }
      vec3 col = mix(glow * 1.15, c, on) + vec3(1., .8, .5) * 1.5 * exp(-abs(line - .05) * 22.) * step(.001, real) * step(real, .999) * step(I.z, 5.5);
      gl_FragColor = vec4(col * show, 1. - show);
    }`;

  // Floor and air in one pass over the picture. The floor is a black polished stone; what the lamp throws on it is looked up
  // in the cast map, softer the farther the glass was away from the spot.
  const ROOM_FS = NOISE + CAUSTIC + `
    varying vec2 v; uniform vec3 eye, right, upv, fwd, lamp; uniform vec2 tan2; uniform mat4 castVp; uniform sampler2D m0, m1, m2, m3, mirrorT, word, chips; uniform vec4 wordAt[2]; uniform vec4 wordUv[2]; uniform vec3 wordK;
    uniform float time, level, flood, wordL, chipL, sunK, wet;
    vec4 blur(vec2 u, float r){ // r 0..3: the four maps
      return r < 1. ? mix(texture2D(m0, u), texture2D(m1, u), r) : r < 2. ? mix(texture2D(m1, u), texture2D(m2, u), r - 1.) : mix(texture2D(m2, u), texture2D(m3, u), min(r - 2., 1.)); }
    vec4 letters(vec2 p){ // rgb glass, a how much of it
      vec4 o = vec4(0.);
      for (int i = 0; i < 2; i++) { vec2 d = p - wordAt[i].xy; d = vec2(wordK.x * d.x + wordK.y * d.y, wordK.x * d.y - wordK.y * d.x) / wordAt[i].zw + .5; if (d.x > 0. && d.x < 1. && d.y > 0. && d.y < 1.) { vec2 u = mix(wordUv[i].xy, wordUv[i].zw, d); u.y = 1. - u.y; float e = .0011; vec4 t = texture2D(word, u) * .4 + (texture2D(word, u + vec2(e, e)) + texture2D(word, u - vec2(e, e)) + texture2D(word, u + vec2(e, -e)) + texture2D(word, u - vec2(e, -e))) * .15; o = t; } }
      o.a = max(o.r, max(o.g, o.b)); return o; }
    void main(){
      vec2 s = v * 2. - 1.; vec3 d = normalize(fwd + right * s.x * tan2.x + upv * s.y * tan2.y), l = normalize(lamp);
      // the air: a warm haze round the lamp, thin everywhere else
      float toward = max(dot(d, l), 0.); vec3 air = vec3(1., .62, .34) * (pow(toward, 9.) * .014 + pow(toward, 70.) * .25) * sunK + vec3(.0007, .001, .0026);
      vec3 col = air;
      if (d.y < -.0005) {
        float t = -eye.y / d.y; vec3 w = eye + d * t; vec2 p = w.xz; float far = exp(-t * .028), px = t * tan2.y * .0019 / max(-d.y, .06);
        // stone: cloudy, with fine scratches and a few pale grains. Detail fades before it gets smaller than a pixel
        float cloud = vn(p * .55) * .6 + vn(p * 1.7 + 4.) * .4, fine = mix(.5, vn(p * 42.), smoothstep(.03, .006, px)), grain = step(.972, h2(floor(p * 62.))) * smoothstep(.02, .006, px), scr = smoothstep(.035, 0., abs(vn(vec2(p.x * 2.1 + p.y * 9., p.y * .4 - p.x * .7)) - .5)) * smoothstep(.03, .008, px);
        vec2 bump = (vec2(vn(p * 7.), vn(p * 7. + 13.)) - .5) * .55 + (vec2(vn(p * 46.), vn(p * 46. + 7.)) - .5) * .5 * smoothstep(.03, .008, px);
        vec4 c = castVp * vec4(w.x, 0., w.z, 1.); vec2 u = c.xy / c.w * .5 + .5; float inside = step(0., u.x) * step(u.x, 1.) * step(0., u.y) * step(u.y, 1.);
        // how far the light travelled after the glass: the height of the glass on this ray
        float along = clamp(dot(p, -normalize(l.xz)) * l.y / length(l.xz), 0., 7.), r = .1 + along * .135; vec4 m = blur(u, r) * inside, halo = (texture2D(m3, u)) * inside;
        float rip = ripple(p * 2.1, time), cau = .62 + 1.25 * rip; vec3 light = m.rgb * cau * level + halo.rgb * .09 * level;
        vec4 ch = texture2D(chips, u) * inside; light += ch.rgb * chipL * (.7 + .8 * rip);
        vec4 L = letters(p); light += L.rgb * L.rgb * wordL * (1. - flood) * (.6 + 1.1 * rip) * 1.25;
        // the lamp lights the whole floor at the end: a warm pool with an ordinary shadow in it, and words the light comes through
        float pool = smoothstep(11.5, 1.5, length((p - vec2(-.1, 3.)) * vec2(.82, 1.))) , shade = clamp(blur(u, .5 + along * .22).a * inside * 1.05, 0., 1.);
        vec3 white = vec3(1., .74, .48) * pool * (.86 + .12 * rip); white *= mix(vec3(1.), vec3(.045, .05, .085), shade); white = mix(white, L.rgb * L.rgb * (.85 + .5 * rip) * 1.5 * (pool * .6 + .4), step(.02, wordL) * smoothstep(.02, .2, L.a) * min(wordL, 1.)); light += white * flood;
        float albedo = .36 + .3 * cloud + .16 * (fine - .5) + grain * .5 + scr * .12; vec3 base = light * albedo * 1.7;
        // gloss: towards the lamp the floor turns into a dull mirror of the light itself
        vec3 n = normalize(vec3(bump.x * .2, 1., bump.y * .2)), hv = normalize(l - d); float spec = pow(max(dot(n, hv), 0.), 26.); base += light * spec * 1.5;
        float fr = .045 + .955 * pow(1. - max(-d.y, 0.), 5.); vec2 off = bump * .011; vec3 re = vec3(0.); for (int i = 0; i < 6; i++) { float k = float(i) / 5.; re += texture2D(mirrorT, v + off + vec2((h1(float(i)) - .5) * .004, -(k * k) * .035 * (.4 + cloud))).rgb; }
        base += re / 6. * (.16 + fr * .9) * wet * (.55 + .6 * cloud); base += vec3(.0016, .002, .0042) * (.35 + .65 * cloud) * (.5 + fr) + vec3(1., .6, .32) * sunK * pow(max(dot(reflect(d, n), l), 0.), 14.) * .05;
        col = mix(air, base, far);
      }
      gl_FragColor = vec4(col, 1.);
    }`;

  // Coloured shafts: every ray of the lens is walked through the air, and asks the cast map what colour the lamp has there.
  const HAZE_FS = NOISE + `
    varying vec2 v; uniform vec3 eye, right, upv, fwd, lamp; uniform vec2 tan2; uniform mat4 castVp; uniform sampler2D m2; uniform float time, flood;
    void main(){
      vec2 s = v * 2. - 1.; vec3 d = normalize(fwd + right * s.x * tan2.x + upv * s.y * tan2.y), l = normalize(lamp); vec2 flatL = normalize(l.xz);
      float t0 = 0., t1 = 30.; if (d.y < 0.) t1 = min(t1, -eye.y / d.y); if (abs(d.y) > 1e-4) { float a = (6.2 - eye.y) / d.y; if (eye.y > 6.2) { if (d.y >= 0.) { gl_FragColor = vec4(0.); return; } t0 = max(t0, a); } else if (d.y > 0.) t1 = min(t1, a); }
      vec3 sum = vec3(0.); float dt = (t1 - t0) / 30., j = h2(gl_FragCoord.xy);
      for (int i = 0; i < 30; i++) { vec3 p = eye + d * (t0 + (float(i) + j) * dt); vec4 c = castVp * vec4(p, 1.); vec2 u = c.xy / c.w * .5 + .5; if (u.x < 0. || u.x > 1. || u.y < 0. || u.y > 1.) continue;
        float past = smoothstep(.1, .7, dot(p.xz, -flatL)); vec4 m = texture2D(m2, u); float dust = .5 + .9 * vn3(p * 1.3 + vec3(0., -time * .12, time * .08)); sum += (m.rgb * (1. - flood) + vec3(1., .7, .42) * flood * .2 * (1. - m.a * past) * smoothstep(7., 2., length(p.xz - vec2(0., 1.)))) * mix(1., past, 1. - flood) * dust * dt; }
      float ph = .45 + 1.1 * pow(max(dot(d, l), 0.), 3.); gl_FragColor = vec4(sum * mix(.07, .008, flood) * ph, 1.);
    }`;

  // Glints: glass dust after the break, motes in the beam, sparks of the change. Positions are formulas of the time.
  const DUST_VS = NOISE + `
    attribute vec4 a, b; attribute vec3 tone; uniform mat4 vp, castVp; uniform sampler2D m2; uniform float time, burst, scale, motes, real, flood; uniform vec3 eye; uniform vec2 mid; varying vec4 K;
    void main(){
      vec3 p; float s; vec3 c;
      if (b.w > .5) { // dust of the break
        float up = b.y * 5. - .6 + (a.y - 2.6) * .9; vec3 dir = normalize(vec3(a.x - mid.x, 0., a.z - mid.y) + .001); p = a.xyz + (dir * (1. + 9. * b.x * b.x) + vec3(0., up, 1.)) * (1. - exp(-burst * 1.15)) / 1.15 * 1.1; p.y -= 7.5 * burst * burst * .5 * (1. + .6 * b.z); p.y = max(p.y, .01);
        float tw = pow(.5 + .5 * sin(burst * (16. + 40. * b.z) + b.x * 60.), 8.); s = (.008 + .016 * b.z * b.z) * step(0., burst); c = tone * (.5 + 7. * tw) * mix(1., .25, step(p.y, .011)) * exp(-max(burst - 1.2, 0.) * 1.1);
      } else { // motes
        p = vec3(a.x * 5., a.y * 6.4, a.z * 6. + 2.) + .35 * sin(vec3(1.1, .7, .9) * time * (.4 + b.x) + b.xyz * 40.); vec4 q = castVp * vec4(p, 1.); vec2 u = q.xy / q.w * .5 + .5; vec4 m = texture2D(m2, u) * step(abs(u.x - .5), .5) * step(abs(u.y - .5), .5);
        s = .007 + .012 * b.y; c = (m.rgb * 2.6 * motes * step(.15, p.z) + vec3(1., .75, .5) * flood * .5 * (1. - m.a)) * (.3 + .7 * pow(.5 + .5 * sin(time * 2.4 * (1. + b.z) + b.y * 50.), 2.));
      }
      vec4 q = vp * vec4(p, 1.); gl_Position = q; float px = s * scale / max(q.w, .05); gl_PointSize = clamp(px, 1., 26.) ; K = vec4(c * min(px, 1.), 1.); if (dot(c, c) < 1e-5) gl_Position = vec4(2., 2., 2., 1.);
    }`;
  const DUST_FS = "varying vec4 K; void main(){ vec2 d = gl_PointCoord * 2. - 1.; float r = dot(d, d); if (r > 1.) discard; gl_FragColor = vec4(K.rgb * (1. - r) * (1. - r) * 1.6, 0.); }";

  const DOWN = "varying vec2 v; uniform sampler2D tex; uniform vec2 px; uniform float knee; void main(){ vec3 c = vec3(0.); float a = 0.; for (int i = 0; i < 4; i++) { vec2 o = vec2(i == 0 || i == 2 ? -1. : 1., i < 2 ? -1. : 1.); vec4 s = texture2D(tex, v + o * px); c += min(s.rgb, vec3(12.)); a += s.a; } c *= .25; float m = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * (knee > 0. ? smoothstep(knee, knee * 3., m) : 1.), a * .25); }";
  const FINAL = NOISE + `
    varying vec2 v; uniform sampler2D tex, b1, b2, b3, hazeT; uniform float expo, tick, shake, fade, aspect, haze; uniform vec2 px;
    void main(){
      vec2 d = v - .5; float r2 = dot(d * vec2(aspect, 1.), d * vec2(aspect, 1.)); vec2 ca = d * (.0012 + .012 * shake) * (.3 + r2); vec3 c = vec3(texture2D(tex, v + ca).r, texture2D(tex, v).g, texture2D(tex, v - ca).b);
      vec3 fog = (texture2D(hazeT, v).rgb * 2. + texture2D(hazeT, v + px * vec2(3., 1.)).rgb + texture2D(hazeT, v - px * vec2(3., 1.)).rgb + texture2D(hazeT, v + px * vec2(-1., 3.)).rgb + texture2D(hazeT, v - px * vec2(-1., 3.)).rgb) / 6.;
      c += fog * haze; c += texture2D(b1, v).rgb * .12 + texture2D(b2, v).rgb * .13 + texture2D(b3, v).rgb * .17;
      c *= (1. - .62 * smoothstep(.1, 1.05, r2)) * fade;
      // tone curve on the brightest channel, so jewel colours stay saturated until they are really hot
      c *= expo; float m = max(c.r, max(c.g, c.b)) + 1e-5, t = 1. - exp(-m), hot = smoothstep(1.6, 7., m); c = mix(c / m * t, 1. - exp(-c), .35 + .65 * hot); c = mix(c, vec3(t), hot * .45);
      c = pow(max(c, 0.), vec3(.4545)); c += (h2(gl_FragCoord.xy * .5 + fract(tick * vec2(.618, .381)) * 513.) - .5) * (.03 + .02 * (1. - t)); gl_FragColor = vec4(c, 1.);
    }`;

  // ================================================================ effect
  function createLastLight({ THREE, renderer, width = 1920, height = 1080, subject, freeze = 0, breakAt = 7, crackFrom = breakAt - 1, slow = [0.07, 0.2, 1.1], riseAt = [breakAt + 3, breakAt + 4.5], realAt = breakAt + 5, lamp = () => [-6, 38], toward = null, glass = {}, seed = 0x6c1a, score } = {}) {
    const X = H.createPasses({ THREE, renderer, size: 64 }), owned = [], aspect = width / height, col = new THREE.Color(), tones = {};
    const linear = (hex) => { col.set(hex); return [col.r, col.g, col.b].map((c) => Math.pow(c, 2.2)); }, css = { ...GLASS, ...glass }; Object.keys(css).forEach((k) => { tones[k] = linear(css[k]); });
    const rt = (w, h, depth = false, near = false) => { const t = new THREE.WebGLRenderTarget(Math.max(2, Math.round(w)), Math.max(2, Math.round(h)), { minFilter: near ? THREE.NearestFilter : THREE.LinearFilter, magFilter: near ? THREE.NearestFilter : THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.HalfFloatType, depthBuffer: depth, stencilBuffer: false }); owned.push(t); return t; };

    // ---------------------------------------------------------------- geometry
    const mesh = subject.mesh, cut = cutPanes(subject, seed, 0.045), nV = cut.tone.length, tri = Int32Array.from(cut.tri), bary = Float32Array.from(cut.bary), src = new Float32Array(mesh.position.length), srcN = new Float32Array(src.length);
    const bake = (t, P, N) => { // the cut mesh at second t of the subject
      subject.skin(t, src, srcN);
      for (let i = 0; i < nV; i++) { let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0; for (let k = 0; k < 3; k++) { const w = bary[i * 3 + k], j = tri[i * 3 + k] * 3; if (!w) continue; x += w * src[j]; y += w * src[j + 1]; z += w * src[j + 2]; a += w * srcN[j]; b += w * srcN[j + 1]; c += w * srcN[j + 2]; } P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; N[i * 3] = a; N[i * 3 + 1] = b; N[i * 3 + 2] = c; }
    };
    const P0 = new Float32Array(nV * 3), N0 = new Float32Array(nV * 3); bake(freeze, P0, N0);
    const toneOf = (i) => tones[cut.tone[i]] || tones.ice;
    const geometry = (n, list, fill) => { const g = new THREE.BufferGeometry(), A = { position: 3, nrm: 3, bind: 3, tone: 3, info: 4 }; Object.keys(A).forEach((k) => { const a = new THREE.BufferAttribute(new Float32Array(n * A[k]), A[k]); if (k === "position" || k === "nrm") a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); }); for (let i = 0; i < n; i++) fill(i, g.attributes); g.setIndex(new THREE.BufferAttribute(new Uint32Array(list), 1)); owned.push(g); return g; };
    const copyInfo = (i, j, a) => { a.bind.setXYZ(i, cut.bind[j * 3], cut.bind[j * 3 + 1], cut.bind[j * 3 + 2]); a.tone.setXYZ(i, ...toneOf(j)); a.info.setXYZW(i, cut.lead[j], cut.crack[j], cut.part[j], cut.grain[j]); };
    const living = geometry(nV, cut.index, (i, a) => copyInfo(i, i, a));

    // ---- shards: the pieces of the statue get a broken rim, so they are solid
    const wall = []; // [vertex a, vertex b] along every open edge of a piece
    { const seen = new Map(), key = (i) => `${cut.shard[i]}:${Math.round(P0[i * 3] * 4000)},${Math.round(P0[i * 3 + 1] * 4000)},${Math.round(P0[i * 3 + 2] * 4000)}`, name = Array.from({ length: nV }, (_, i) => key(i)), I = cut.index;
      for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const a = I[t + k], b = I[t + ((k + 1) % 3)], back = `${name[b]}|${name[a]}`; if (seen.has(back)) seen.delete(back); else seen.set(`${name[a]}|${name[b]}`, [a, b]); }
      seen.forEach((e) => { const d = Math.hypot(P0[e[0] * 3] - P0[e[1] * 3], P0[e[0] * 3 + 1] - P0[e[1] * 3 + 1], P0[e[0] * 3 + 2] - P0[e[1] * 3 + 2]); if (d > 1e-3) wall.push(e); }); }
    const pieces = cut.shards.map((s) => ({ ...s, c: [0, 0, 0], n: 0, list: [] })); cut.shard.forEach((s, i) => { const q = pieces[s]; q.n++; q.list.push(i); for (let k = 0; k < 3; k++) q.c[k] += P0[i * 3 + k]; });
    const THICK = 0.034; pieces.forEach((q) => {
      if (!q.n) { q.r = 0.05; q.pts = [[0, 0, 0]]; return; }
      q.c = q.c.map((x) => x / q.n); const rel = q.list.map((i) => [P0[i * 3] - q.c[0], P0[i * 3 + 1] - q.c[1], P0[i * 3 + 2] - q.c[2]]); q.r = Math.max(0.03, Math.max(...rel.map((p) => Math.hypot(...p)))); q.pts = [];
      [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, -0.7, 0]].forEach((d) => { let best = rel[0], m = -9; rel.forEach((p) => { const x = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (x > m) { m = x; best = p; } }); q.pts.push(best); });
    });
    const LONG = 4.2, sim = bakeShards(pieces, seed + 1, LONG, toward), nS = nV + wall.length * 4, P1 = new Float32Array(nS * 3), N1 = new Float32Array(nS * 3), of = new Int32Array(nS), rim = []; P1.set(P0); N1.set(N0); cut.shard.forEach((s, i) => { of[i] = s; });
    wall.forEach(([a, b], w) => {
      const o = nV + w * 4, e = [0, 1, 2].map((k) => P0[b * 3 + k] - P0[a * 3 + k]), n = [N0[a * 3], N0[a * 3 + 1], N0[a * 3 + 2]], m = [e[1] * n[2] - e[2] * n[1], e[2] * n[0] - e[0] * n[2], e[0] * n[1] - e[1] * n[0]], l = Math.hypot(...m) || 1;
      [[a, 0], [b, 0], [b, 1], [a, 1]].forEach(([v, d], k) => { for (let x = 0; x < 3; x++) { P1[(o + k) * 3 + x] = P0[v * 3 + x] - N0[v * 3 + x] * THICK * d; N1[(o + k) * 3 + x] = m[x] / l; } of[o + k] = cut.shard[a]; }); rim.push(o, o + 1, o + 2, o, o + 2, o + 3);
    });
    const broken = geometry(nS, cut.index.concat(rim), (i, a) => { copyInfo(i, i < nV ? i : wall[(i - nV) >> 2][[0, 1, 1, 0][(i - nV) & 3]], a); if (i >= nV) { a.info.setX(i, 0); a.info.setY(i, 0); } });
    broken.attributes.position.array.set(P1); broken.attributes.nrm.array.set(N1);

    // ---- glints
    const dust = (() => { const rnd = H.mulberry32(seed + 2), A = 2600, B = 420, n = A + B, g = new THREE.BufferGeometry(), a = new Float32Array(n * 4), b = new Float32Array(n * 4), c = new Float32Array(n * 3), names = ["ruby", "cobalt", "gold", "violet", "azure", "rose", "amber"]; for (let i = 0; i < n; i++) { const v = Math.floor(rnd() * nV) * 3; a.set(i < A ? [P0[v], P0[v + 1], P0[v + 2], 0] : [rnd() * 2 - 1, rnd(), rnd() * 2 - 1, 0], i * 4); b.set([rnd(), rnd(), rnd(), i < A ? 1 : 0], i * 4); const t = i < A ? toneOf(v / 3) : tones[names[Math.floor(rnd() * names.length)]]; c.set(t.map((x) => x * 0.6 + 0.4), i * 3); } g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute("a", new THREE.BufferAttribute(a, 4)); g.setAttribute("b", new THREE.BufferAttribute(b, 4)); g.setAttribute("tone", new THREE.BufferAttribute(c, 3)); owned.push(g); return g; })();

    // ---------------------------------------------------------------- targets and materials
    const MAP = 2048, maps = [rt(MAP, MAP, true), rt(MAP / 2, MAP / 2), rt(MAP / 4, MAP / 4), rt(MAP / 8, MAP / 8)], via = maps.map((m) => rt(m.width, m.height)), chips = rt(MAP / 2, MAP / 2), main = rt(width, height, true), mirrorRT = rt(width / 2, height / 2, true), hazeRT = rt(width / 4, height / 4), hazeVia = rt(width / 4, height / 4), bl = [4, 8, 16, 32].map((q) => rt(width / q, height / q)), blv = bl.map((t) => rt(t.width, t.height));
    const V3 = () => new THREE.Vector3(), M4 = () => new THREE.Matrix4(), vp = M4(), cast = M4(), mirrorVp = vp, solid = X.solid(), depth = { depthTest: true, depthWrite: true, side: THREE.DoubleSide }, deriv = { extensions: { derivatives: true } };
    const add = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }, veil = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
    const eye = V3(), L = V3(), right = V3(), upv = V3(), fwd = V3(), dirv = V3(), key = V3(), at = V3(), lc = new THREE.PerspectiveCamera(10, 1, 20, 90), shared = { eye, lamp: L, time: 0 };
    const gU = { ...shared, vp, mirror: 1, lit: 1, crackY: -9, glow: 1, hot: 0, leadW: 0.016, shardK: 0, clear: 1, thin: 0, castVp: cast, m2: maps[2].texture, spot: V3() };
    const glassBack = X.material(GLASS_FS, gU, { vertexShader: MESH_VS, ...solid, ...depth, side: THREE.BackSide, ...deriv }), glassFront = X.material(GLASS_FS, gU, { vertexShader: MESH_VS, ...veil, ...depth, side: THREE.FrontSide, ...deriv }), glassAll = X.material(GLASS_FS, gU, { vertexShader: MESH_VS, ...veil, ...depth, ...deriv });
    const castMat = X.material(CAST_FS, { ...shared, vp: cast, mirror: 1, gain: 1, leadW: 0.02, flesh: 0, dirv }, { vertexShader: MESH_VS, ...solid, ...depth, defines: { FAR: 1 } }), chipMat = X.material(CHIP_FS, { vp: cast, mirror: 1, gain: 1 }, { vertexShader: MESH_VS, ...add, side: THREE.DoubleSide });
    const bodyMat = X.material(BODY_FS, { ...shared, vp, mirror: 1, rise: [0, 0.35, 0], pivot: [0, 0], flip: 1, real: 0, show: 1, leadW: 0.018, stain: 0, bounce: 0, keyK: 1, dirv, key }, { vertexShader: MESH_VS, ...veil, ...depth, defines: { FLAT: 1 } });
    const room = X.material(ROOM_FS, { ...shared, right, upv, fwd, tan2: [1, 1], castVp: cast, m0: maps[0].texture, m1: maps[1].texture, m2: maps[2].texture, m3: maps[3].texture, mirrorT: mirrorRT.texture, word: null, chips: chips.texture, wordAt: null, wordUv: null, wordK: [1, 0, 0], level: 1, flood: 0, wordL: 0, chipL: 0, sunK: 1, wet: 1 }, solid);
    const spots = [new THREE.Vector4(99, 99, 1, 1), new THREE.Vector4(99, 99, 1, 1)], uvs = [new THREE.Vector4(), new THREE.Vector4()]; X.set(room, { wordAt: spots, wordUv: uvs });
    const hazeMat = X.material(HAZE_FS, { ...shared, right, upv, fwd, tan2: [1, 1], castVp: cast, m2: maps[2].texture, flood: 0 }, solid), dustMat = X.material(DUST_FS, { vp, castVp: cast, m2: maps[2].texture, time: 0, burst: -1, scale: 1000, motes: 1, real: 0, flood: 0, eye, mid: [0, 0] }, { vertexShader: DUST_VS, ...add, depthTest: true });
    const down = X.material(DOWN, { tex: null, px: [0, 0], knee: 0 }, solid), last = X.material(FINAL, { tex: main.texture, b1: bl[0].texture, b2: bl[1].texture, b3: bl[2].texture, hazeT: hazeRT.texture, expo: 1, tick: 0, shake: 0, fade: 1, aspect, haze: 1, px: [1 / hazeRT.width, 1 / hazeRT.height] }, solid);
    const group = (g, mat) => { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; return m; }, statue = group(broken, glassBack), body = group(living, bodyMat), points = new THREE.Points(dust, dustMat); points.frustumCulled = false;
    const draw = (object, material, to) => { object.material = material; X.drawObject(object, to); };

    // ---- words, drawn once
    const words = new Map(), blank = X.canvas(4, 4, () => {});
    function wordOf(w) {
      if (words.has(w.text)) return words.get(w.text);
      const S = 2048, parts = w.text.split("|").slice(0, 2), px = Math.min(...parts.map((s) => (S - 80) / wordWidth(s)), S / 2 - 90), rnd = H.mulberry32(seed + w.text.length), pal = ["cobalt", "azure", "violet", "ruby", "amber", "gold", "scarlet", "teal"].map((n) => css[n]);
      const t = X.canvas(S, S, (g) => parts.forEach((s, i) => drawWord(g, s, 40, 40 + i * S * 0.5, px, pal, rnd)));
      const o = { t, px, parts: parts.map((s, i) => { const wide = wordWidth(s), m = 0.06 * px; return { wide, rect: [(40 - m) / S, (40 + i * S * 0.5 - m) / S, (40 + wide * px + m) / S, (40 + i * S * 0.5 + px + m) / S], pad: 0.12 }; }) };
      words.set(w.text, o); return o;
    }
    if (score) score.shots.forEach((s) => s.words.forEach(wordOf));

    // ================================================================ lens
    const pick = (v, e, or) => (v === undefined ? or : Array.isArray(v) ? lerp(v[0], v[1], e) : v), EASE = { out: (u) => 1 - Math.pow(1 - u, 2.4), in: (u) => u * u, both: smooth, even: (u) => u };
    const shockAt = (t) => (t >= breakAt ? Math.exp(-(t - breakAt) * 5.5) : 0);
    function applyCamera(ctx, camera) {
      const c = ctx.shot.cam || {}, e = (EASE[c.ease || "out"])(ctx.u), from = c.from || [0, 3, 12], to = c.to || from, a = c.at || [0, 2.8, 0], b = c.atTo || a;
      const way = (p, q, by) => [0, 1, 2].map((k) => (by ? lerp(lerp(p[k], by[k], e), lerp(by[k], q[k], e), e) : lerp(p[k], q[k], e)));
      camera.position.set(...way(from, to, c.via)); at.set(...way(a, b, c.atVia));
      camera.up.set(0, 1, 0); if (c.up === "floor") camera.up.set(0, 0, 1); camera.lookAt(at);
      const kick = shockAt(ctx.t) * 0.1 + (c.shake || 0) * 0.01, t = ctx.t; camera.translateX(kick * Math.sin(t * 91)); camera.translateY(kick * Math.sin(t * 77 + 1.7));
      camera.rotateZ((pick(c.roll, e, 0) + kick * 6 * Math.sin(t * 61)) * DEG); Object.assign(camera, { fov: pick(c.fov, e, 32), aspect, near: 0.5, far: 70 }); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    }

    // ================================================================ one frame
    const shardTime = (t) => { const s = t - breakAt; if (s < 0) return -1; const [a, r, b] = slow; if (s < a) return s; if (s < b) return a + (s - a) * r; const q = s - b, pick2 = Math.min(q, 0.5); return a + (b - a) * r + pick2 * r + ((1 - r) * pick2 * pick2) / (2 * 0.5) + Math.max(0, q - 0.5); };
    let shownAt = NaN, bakedAt = NaN; const pivot = [0, 0];
    function shatter(s) { // pieces at second s of their own time; below 0 the statue is whole
      if (s === shownAt) return; shownAt = s; const A = broken.attributes.position, B = broken.attributes.nrm; A.needsUpdate = B.needsUpdate = true;
      if (s < 0) { A.array.set(P1); B.array.set(N1); return; }
      const f = clamp(s * sim.HZ, 0, sim.N - 1.001), i0 = Math.floor(f), u = f - i0, n = pieces.length, T = pieces.map((p, i) => { const a = (i0 * n + i) * 7, b = a + n * 7, d = sim.data; let sgn = 0; for (let k = 3; k < 7; k++) sgn += d[a + k] * d[b + k]; sgn = sgn < 0 ? -1 : 1; const q = [3, 4, 5, 6].map((k) => d[a + k] * (1 - u) + d[b + k] * u * sgn), m = Math.hypot(...q), [x, y, z, w] = q.map((v) => v / m); return { c: [0, 1, 2].map((k) => d[a + k] * (1 - u) + d[b + k] * u), o: p.c, m: [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)] }; });
      for (let i = 0; i < nS; i++) { const { c, o, m } = T[of[i]], x = P1[i * 3] - o[0], y = P1[i * 3 + 1] - o[1], z = P1[i * 3 + 2] - o[2], a = N1[i * 3], b = N1[i * 3 + 1], d = N1[i * 3 + 2]; A.array[i * 3] = c[0] + m[0] * x + m[1] * y + m[2] * z; A.array[i * 3 + 1] = c[1] + m[3] * x + m[4] * y + m[5] * z; A.array[i * 3 + 2] = c[2] + m[6] * x + m[7] * y + m[8] * z; B.array[i * 3] = m[0] * a + m[1] * b + m[2] * d; B.array[i * 3 + 1] = m[3] * a + m[4] * b + m[5] * d; B.array[i * 3 + 2] = m[6] * a + m[7] * b + m[8] * d; }
    }

    function render(ctx, camera, target = null) {
      const { t, shot } = ctx, own = Math.max(freeze, t), broke = t >= breakAt, sT = shardTime(t), rise = ramp(t, riseAt[0], riseAt[1]), real = ramp(t, realAt - 0.25, realAt + 0.6), flood = smooth(ramp(t, realAt - 0.05, realAt + 0.5)), rising = t >= riseAt[0] - 0.12, turned = ramp(rise, 0.1, 1);
      if (own !== bakedAt) { bake(own, living.attributes.position.array, living.attributes.nrm.array); living.attributes.position.needsUpdate = living.attributes.nrm.needsUpdate = true; bakedAt = own; pivot[0] = pivot[1] = 0; const A = living.attributes.position.array; for (let i = 0; i < nV; i++) { pivot[0] += A[i * 3] / nV; pivot[1] += A[i * 3 + 2] / nV; } }
      shatter(sT);
      // the lamp, and the lens that looks from it over the statue
      const [az, el] = lamp(t); L.set(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(az * DEG) * Math.cos(el * DEG)); dirv.copy(L).negate(); // parallel enough at 46 m
      lc.position.copy(L).multiplyScalar(4000).add(at.set(-0.2, 3.1, 0)); lc.up.set(0, 1, 0); lc.lookAt(at); lc.near = 3900; lc.far = 4100; lc.fov = (2 * Math.atan(5.0 / 4000)) / DEG; lc.updateProjectionMatrix(); lc.updateMatrixWorld(true); lc.matrixWorldInverse.copy(lc.matrixWorld).invert(); cast.multiplyMatrices(lc.projectionMatrix, lc.matrixWorldInverse);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); camera.matrixWorld.extractBasis(right, upv, fwd); fwd.negate(); eye.copy(camera.position);
      const th = Math.tan((camera.fov * DEG) / 2), tan2 = [th * aspect, th]; key.copy(right).multiplyScalar(0.95).add(at.copy(fwd).multiplyScalar(-0.5)); key.y += 0.6; key.normalize();

      X.guard(null, () => {
        const wipe = (to, a = 0) => { renderer.setRenderTarget(to); renderer.setClearColor(0, a); renderer.clear(); };
        // ---- what the lamp throws
        const lit = shot.lit ? ramp(ctx.k, shot.lit[0], shot.lit[1]) : 1; wipe(maps[0]); X.set(castMat, { time: t, flesh: +(t >= realAt) }); draw(body, castMat, maps[0]);
        for (let i = 1; i < 4; i++) { X.pass(down, maps[i], { tex: maps[i - 1].texture, px: [0.5 / maps[i - 1].width, 0.5 / maps[i - 1].height], knee: 0 }); X.blur(maps[i], maps[i], via[i], [0, 0.9, 1.1, 1.9][i]); }
        wipe(chips); if (broke && sT < 3) draw(statue, chipMat, chips);
        // ---- the floor as a mirror
        const burn = broke ? Math.exp(-(t - breakAt) * 7) : 0, crackU = ramp(t, crackFrom, breakAt), g = { time: t, lit, crackY: crackU > 0 ? -0.3 + 6.6 * Math.pow(crackU, 1.15) : -9, shardK: +broke, hot: burn * 0.9 + 0.1 * Math.pow(crackU, 3), glow: (broke ? lerp(1, 0.4, ramp(t, riseAt[0] - 1, riseAt[0])) : 1) * lerp(1, 0.2, flood), leadW: 0.0165, thin: shot.thin || 0 };
        gU.spot.set(...(shot.litFrom || [0, 5.2, 0])); [glassBack, glassFront, glassAll].forEach((m) => { X.set(m, g); });
        const statueOn = !broke || sT < LONG, bodyOn = rising, show = ramp(t, riseAt[0] - 0.12, riseAt[0] + 0.05), stain = real > 0 ? 0.55 * Math.exp(-Math.max(0, t - realAt) * 1.5) + 0.03 : 0;
        X.set(bodyMat, { time: t, rise: [rise, 0.35, turned], pivot, flip: t < realAt ? -1 : 1, real, show, stain, bounce: 0.15 + 0.85 * flood, keyK: 0.35 + 0.65 * flood });
        const solids = (to, mirror) => { [glassBack, glassFront, glassAll, bodyMat].forEach((m) => X.set(m, { mirror })); if (bodyOn) draw(body, bodyMat, to); if (statueOn) { if (!broke) { const f = mirror < 0; glassBack.side = f ? THREE.FrontSide : THREE.BackSide; glassFront.side = f ? THREE.BackSide : THREE.FrontSide; draw(statue, glassBack, to); renderer.clearDepth(); if (bodyOn) draw(body, bodyMat, to); draw(statue, glassFront, to); } else draw(statue, glassAll, to); } };
        wipe(mirrorRT); solids(mirrorRT, -1);
        // ---- floor and air
        const w = ctx.words[0]; let wordL = 0, tex = blank;
        if (w) { const o = wordOf(w), a = ramp(t, w.t0, w.t0 + 0.12), z = ramp(t, w.t1 - 0.1, w.t1), q = (w.turn || 0) * DEG, size = w.size || 2; tex = o.t; wordL = (a + 0.9 * Math.exp(-(t - w.t0) * 9) * a) * (1 - z); o.parts.forEach((p, i) => { spots[i].set(w.at[i][0], w.at[i][1], size * (p.wide + p.pad), size * (1 + p.pad)); uvs[i].set(...p.rect); }); if (o.parts.length < 2) spots[1].set(99, 99, 1, 1); X.set(room, { wordK: [Math.cos(q), Math.sin(q), 0] }); } else spots.forEach((p) => p.set(99, 99, 1, 1));
        const beat = score && t > freeze && t < riseAt[0] ? 1 + 0.16 * score.hit(t, 7) : 1, level = beat * lit * (1 - smooth(ramp(t, riseAt[0], riseAt[0] + 0.3)) * 0.86) * (1 - flood) * (shot.level === undefined ? 1 : shot.level);
        X.pass(room, main, { time: t, tan2, level: level * 1.15, flood, word: tex, wordL, chipL: broke ? 0.42 * (1 - flood) * Math.exp(-Math.max(0, sT - 1) * 0.9) : 0, wet: camera.up.z > 0.5 ? 0.35 : 1, sunK: lerp(shot.sun === undefined ? 1 : shot.sun, 0.55, flood) });
        // ---- glass, light, flesh, glints
        renderer.setRenderTarget(main); renderer.clearDepth(); solids(main, 1);
        X.set(dustMat, { time: t, burst: sT, scale: height / th, motes: broke ? 0 : lit, flood }); draw(points, dustMat, main);
        X.pass(hazeMat, hazeRT, { time: t, tan2, flood }); X.blur(hazeRT, hazeRT, hazeVia, 1.3);
        // ---- lens
        for (let i = 0; i < 3; i++) { const from = i ? bl[i - 1] : main; X.pass(down, bl[i], { tex: from.texture, px: [(i ? 0.5 : 1) / from.width, (i ? 0.5 : 1) / from.height], knee: i ? 0 : 0.8 }); X.blur(bl[i], bl[i], blv[i], 1.6 + i * 0.6); }
        X.pass(last, target, { expo: shot.expo || 1.25, tick: ctx.f, shake: shockAt(t), fade: shot.fade === undefined ? 1 : shot.fade, haze: broke && !flood ? 0 : (shot.haze === undefined ? 1 : shot.haze) * lit * (broke ? 0.8 * flood : 1) });
      });
      renderer.setRenderTarget(null);
    }

    return { render, applyCamera, pieces: pieces.length, triangles: cut.index.length / 3, dispose() { X.dispose(); owned.forEach((o) => o.dispose()); } };
  }

  // Any group of meshes as a subject: its triangles in world space at every time, and seeds strewn evenly over them.
  //   pose(t) moves the object. panes: how many. tones: names of GLASS to draw from
  H.glassSubject = function ({ THREE, object, pose, panes = 160, tones = ["cobalt", "violet", "ruby", "amber", "azure", "gold", "magenta"], seed = 11 }) {
    pose(0); object.updateMatrixWorld(true); const list = [], index = [], p = new THREE.Vector3(), m = new THREE.Matrix3(), rnd = H.mulberry32(seed); let n = 0;
    object.traverse((o) => { if (!o.isMesh || !o.visible) return; const g = o.geometry, c = g.attributes.position.count; if (g.index) for (let i = 0; i < g.index.count; i++) index.push(g.index.getX(i) + n); else for (let i = 0; i < c; i++) index.push(i + n); list.push({ o, g, at: n, c }); n += c; });
    const write = (P, N) => list.forEach(({ o, g, at, c }) => { m.getNormalMatrix(o.matrixWorld); for (let i = 0; i < c; i++) { p.fromBufferAttribute(g.attributes.position, i).applyMatrix4(o.matrixWorld).toArray(P, (at + i) * 3); p.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(m).normalize().toArray(N, (at + i) * 3); } });
    const position = new Float32Array(n * 3); write(position, new Float32Array(n * 3)); const seeds = [];
    for (let i = 0; i < panes; i++) { let best = null, far = -1; for (let k = 0; k < 12; k++) { const j = index[Math.floor(rnd() * index.length)] * 3, q = [position[j], position[j + 1], position[j + 2]], d = seeds.length ? Math.min(...seeds.map((s) => Math.hypot(s.p[0] - q[0], s.p[1] - q[1], s.p[2] - q[2]))) : 1; if (d > far) { far = d; best = q; } } seeds.push({ kind: 0, p: best, tone: tones[Math.floor(rnd() * tones.length)] }); }
    return { mesh: { position, index: new Uint32Array(index), part: new Uint8Array(n).fill(1), family: new Uint8Array(n), seeds, count: n }, skin(t, P, N) { pose(t); object.updateMatrixWorld(true); write(P, N); } };
  };

  H.createLastLight = createLastLight;
})(typeof window !== "undefined" ? window : globalThis);
