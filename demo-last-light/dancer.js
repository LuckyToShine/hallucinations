// The dancer of the Last Light demo, made from code: a body melted together out of round cones, a skirt and a ponytail
// that are simulated while the page loads, and a dance written as poses on a beat. No model, no picture, no mocap.
//
//   const dancer = H.createDancer({ keys, duration });
//   dancer.mesh           { position, index, part, seeds } in the bind pose: what createLastLight cuts into panes
//   dancer.skin(t, p, n)  writes positions and normals of second t. Same t, same numbers, in any order
//   dancer.pose(t)        { t, pos, heading, anchors } like every subject of this library
//
// keys: [{ at, ...pose }], `at` in seconds: the moment the pose is hit. Everything a key leaves out is kept from REST.
//   hips, chest, head   [lean forward, turn, tilt to the left], degrees
//   armL, armR          [out, swing forward, elbow in the picture plane, elbow forward]; out 0 hangs, 90 level, 180 up
//   legL, legR          [out, forward, knee, turnout, point]
//   turn                heading, degrees     air  metres off the floor     plant  "L" or "R", the foot that holds the floor
//   at the floor        spot [x, z]: where the planted foot stands         lead  seconds the move starts before the hit
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, DEG } = H.math;

  // ================================================================ small vectors and turns (row-major 3 x 3)
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.sqrt(dot(a, a)), unit = (a) => mul(a, 1 / (len(a) || 1)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const times = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
  const apply = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  const spin = (axis, deg) => { const [x, y, z] = axis, a = deg * DEG, c = Math.cos(a), s = Math.sin(a), k = 1 - c; return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k]; };
  const RX = (d) => spin([1, 0, 0], d), RY = (d) => spin([0, 1, 0], d), RZ = (d) => spin([0, 0, 1], d);

  // ================================================================ skeleton, 5.6 m tall, facing +z, its left side at +x
  const ARM = 40, LEG = 5, aim = (s, deg) => [s * Math.sin(deg * DEG), -Math.cos(deg * DEG), 0];
  const BONES = [["hips", -1, [0, 3.05, 0]], ["belly", 0, [0, 3.38, 0]], ["chest", 1, [0, 3.86, -0.02]], ["neck", 2, [0, 4.62, -0.03]], ["head", 3, [0, 4.92, 0.0]]];
  [["L", 1], ["R", -1]].forEach(([n, s]) => {
    const sh = [s * 0.43, 4.45, -0.02], el = add(sh, mul(aim(s, ARM), 0.92)), wr = add(el, mul(aim(s, ARM), 0.84)), hp = [s * 0.19, 2.96, 0], kn = add(hp, mul(aim(s, LEG), 1.38)), an = add(kn, mul(aim(s, LEG), 1.32));
    const i = BONES.length;
    BONES.push([`arm${n}`, 2, sh], [`elbow${n}`, i, el], [`hand${n}`, i + 1, wr], [`leg${n}`, 0, hp], [`knee${n}`, i + 3, kn], [`foot${n}`, i + 4, an]);
  });
  const ID = BONES.reduce((o, b, i) => { o[b[0]] = i; return o; }, {}), at = (n) => BONES[ID[n]][2];

  // ================================================================ the body as a distance field
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  const cone = (a, b, ra, rb) => { // round cone
    const ba = sub(b, a), l2 = dot(ba, ba), rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
    return (p) => {
      const pa = sub(p, a), y = dot(pa, ba), z = y - l2, q = [pa[0] * l2 - ba[0] * y, pa[1] * l2 - ba[1] * y, pa[2] * l2 - ba[2] * y], x2 = dot(q, q), y2 = y * y * l2, z2 = z * z * l2, k = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
      if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
      return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - ra;
    };
  };
  const egg = (c, r) => (p) => { const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2], k0 = Math.sqrt(x * x + y * y + z * z), a = x / r[0], b = y / r[1], d = z / r[2], k1 = Math.sqrt(a * a + b * b + d * d); return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1; };

  const torso = [
    [egg([0, 4.14, -0.03], [0.345, 0.44, 0.205]), 0.1], [egg([0, 3.6, -0.01], [0.222, 0.42, 0.16]), 0.16], [egg([0, 3.1, -0.02], [0.325, 0.34, 0.235]), 0.16],
    [egg([0.13, 4.13, 0.095], [0.13, 0.15, 0.105]), 0.14], [egg([-0.13, 4.13, 0.095], [0.13, 0.15, 0.105]), 0.14],
    [cone([0, 4.42, -0.05], [0, 4.98, 0.0], 0.125, 0.088), 0.12],
  ];
  [1, -1].forEach((s) => torso.push([cone([s * 0.1, 4.5, -0.05], [s * 0.41, 4.46, -0.03], 0.1, 0.108), 0.1]));
  const limbs = [1, -1].map((s) => {
    const n = s > 0 ? "L" : "R", sh = at(`arm${n}`), el = at(`elbow${n}`), wr = at(`hand${n}`), hp = at(`leg${n}`), kn = at(`knee${n}`), an = at(`foot${n}`), d = aim(s, ARM), g = aim(s, LEG), side = [-d[1] * s, d[0] * s, 0];
    const arm = [cone(sh, add(sh, mul(d, 0.34)), 0.1, 0.092), cone(add(sh, mul(d, 0.34)), el, 0.092, 0.066), cone(el, add(el, mul(d, 0.24)), 0.066, 0.076), cone(add(el, mul(d, 0.24)), wr, 0.076, 0.044)];
    // palm, four fingers a little apart, thumb
    const f = (u, v, w) => add(add(add(wr, mul(d, u)), mul([0, 0, 1], v)), mul(side, w));
    const hand = [cone(f(0.02, 0, 0), f(0.15, 0, 0), 0.042, 0.05), cone(f(0.13, -0.035, 0), f(0.15, 0.035, 0), 0.04, 0.04)];
    [[-0.052, 0.3, 0.9], [-0.018, 0.345, 0.3], [0.018, 0.335, -0.2], [0.05, 0.285, -0.8]].forEach(([v, l, t], i) => { const k = f(0.17, v, 0), m = f(0.25, v * 1.22, -0.012), e = f(l, v * 1.35, -0.045 - 0.008 * i); hand.push(cone(k, m, 0.026, 0.021), cone(m, e, 0.021, 0.014)); });
    hand.push(cone(f(0.06, 0.045, 0), f(0.15, 0.1, -0.02), 0.028, 0.022), cone(f(0.15, 0.1, -0.02), f(0.21, 0.115, -0.045), 0.022, 0.015));
    const calf = add(add(kn, mul(g, 0.42)), [0, 0, -0.035]);
    const leg = [cone(hp, add(hp, mul(g, 0.5)), 0.185, 0.17), cone(add(hp, mul(g, 0.5)), kn, 0.17, 0.108), cone(kn, calf, 0.104, 0.122), cone(calf, an, 0.122, 0.056)];
    const foot = [cone([an[0], 0.085, -0.075], an, 0.066, 0.058), cone([an[0], 0.085, -0.07], [an[0] + s * 0.012, 0.062, 0.25], 0.064, 0.056), cone(add(an, [0, -0.03, 0.02]), [an[0] + s * 0.01, 0.07, 0.24], 0.056, 0.052), cone([an[0] + s * 0.012, 0.062, 0.24], [an[0] + s * 0.004, 0.048, 0.4], 0.058, 0.036)];
    return { arm, hand, leg, foot };
  });
  const fold = (list, k) => (p) => { let d = 9; for (const f of list) d = smin(d, f(p), k); return d; };
  const LIMB = limbs.map((l) => ({ arm: fold(l.arm, 0.006), hand: fold(l.hand, 0.022), leg: fold(l.leg, 0.008), foot: fold(l.foot, 0.03) }));
  const head = (() => {
    const skin = [[egg([0, 5.2, -0.045], [0.222, 0.285, 0.262]), 0.05], [egg([0, 5.06, 0.05], [0.155, 0.235, 0.178]), 0.08], [egg([0, 4.895, 0.152], [0.062, 0.05, 0.06]), 0.08], [egg([0, 5.225, 0.12], [0.15, 0.08, 0.1]), 0.06]];
    [1, -1].forEach((s) => skin.push([egg([s * 0.095, 5.045, 0.13], [0.07, 0.06, 0.07]), 0.06]));
    const nose = cone([0, 5.165, 0.212], [0, 5.07, 0.268], 0.02, 0.027), wing = [1, -1].map((s) => egg([s * 0.026, 5.06, 0.238], [0.02, 0.018, 0.024])), up = egg([0, 4.987, 0.21], [0.06, 0.013, 0.026]), low = egg([0, 4.964, 0.208], [0.046, 0.016, 0.027]);
    const pit = [1, -1].map((s) => egg([s * 0.085, 5.145, 0.245], [0.058, 0.036, 0.05])), lid = [1, -1].map((s) => egg([s * 0.083, 5.135, 0.165], [0.05, 0.034, 0.05]));
    return (p) => {
      let d = 9; for (const [f, k] of skin) d = smin(d, f(p), k);
      for (const f of pit) d = -smin(-d, f(p), 0.05);
      for (const f of lid) d = smin(d, f(p), 0.016);
      d = smin(d, nose(p), 0.045); for (const f of wing) d = smin(d, f(p), 0.018);
      d = smin(d, up(p), 0.022); return smin(d, low(p), 0.02);
    };
  })();
  // Hair is combed back from a hairline into a knot high on the head; fine grooves follow the comb.
  const KNOT = [0, 5.47, -0.27];
  const hair = (() => {
    const cap = egg([0, 5.235, -0.065], [0.246, 0.292, 0.272]), knot = egg(KNOT, [0.115, 0.1, 0.105]), lock = [1, -1].map((s) => [cone([s * 0.205, 5.24, 0.06], [s * 0.2, 5.02, 0.085], 0.022, 0.014), cone([s * 0.2, 5.02, 0.085], [s * 0.172, 4.84, 0.1], 0.014, 0.004)]).reduce((a, b) => a.concat(b), []);
    return (p) => {
      const back = p[2] - (0.15 - 0.42 * Math.max(0, 5.31 - p[1]) + 0.9 * Math.max(0, p[1] - 5.33) - 1.9 * p[0] * p[0] * (p[1] > 5.3 ? 0.4 : -1.2)); // in front of this line is the face
      const d = sub(p, KNOT), a = Math.atan2(d[0], -d[1] * 0.8 + d[2] * 0.6), groove = 0.0045 * Math.sin(a * 46) * clamp(len(d) * 5 - 0.3);
      let v = -smin(-(cap(p) + groove), -back, 0.02); v = smin(v, knot(p), 0.05);
      for (const f of lock) v = smin(v, f(p), 0.012);
      return Math.max(v, 4.83 - p[1]);
    };
  })();
  const body = (p) => {
    let d = 9; for (const [f, k] of torso) d = smin(d, f(p), k);
    const L = LIMB[p[0] > 0 ? 0 : 1], arm = L.arm(p);
    d = smin(d, arm, 0.07); d = smin(d, L.hand(p), 0.03);
    let g = smin(LIMB[0].leg(p), LIMB[1].leg(p), 0.02); g = smin(g, L.foot(p), 0.03);
    return smin(d, g, 0.08);
  };
  const field = (p) => { const b = body(p); return p[1] > 4.7 ? smin(b, head(p), 0.05) : b; };

  // ================================================================ distance field -> mesh (surface nets, then pulled onto the surface)
  function mesh(f, lo, hi, cell) {
    const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / cell) + 1), [nx, ny, nz] = n, v = new Float32Array(nx * ny * nz), I = (x, y, z) => x + nx * (y + ny * z), P = [], ids = new Int32Array(nx * ny * nz).fill(-1), T = [];
    const here = (x, y, z) => [lo[0] + x * cell, lo[1] + y * cell, lo[2] + z * cell];
    // Far from the surface one sample answers for a whole block.
    const B = 4; for (let z = 0; z < nz; z += B) for (let y = 0; y < ny; y += B) for (let x = 0; x < nx; x += B) {
      const c = f(here(x + B / 2, y + B / 2, z + B / 2)), far = Math.abs(c) > cell * B * 1.25;
      for (let k = z; k < Math.min(nz, z + B); k++) for (let j = y; j < Math.min(ny, y + B); j++) for (let i = x; i < Math.min(nx, x + B); i++) v[I(i, j, k)] = far ? c : f(here(i, j, k));
    }
    for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
      let m = 0, e = 0; const s = [0, 0, 0], g = []; for (let c = 0; c < 8; c++) { const q = v[I(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2))]; g.push(q); if (q < 0) m |= 1 << c; }
      if (m === 0 || m === 255) continue;
      for (let a = 0; a < 8; a++) for (let d = 1; d < 8; d <<= 1) { const b = a | d; if (b === a || (m >> a & 1) === (m >> b & 1)) continue; const u = g[a] / (g[a] - g[b]); for (let i = 0; i < 3; i++) { const ai = a >> i & 1, bi = b >> i & 1; s[i] += ai + (bi - ai) * u; } e++; }
      ids[I(x, y, z)] = P.length; P.push(here(x + s[0] / e, y + s[1] / e, z + s[2] / e));
    }
    for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
      const a = v[I(x, y, z)] < 0, quad = (p, q, r, s, flip) => { const i = [p, q, r, s].map((k) => ids[k]); if (i.some((k) => k < 0)) return; if (flip) T.push(i[0], i[1], i[2], i[0], i[2], i[3]); else T.push(i[0], i[2], i[1], i[0], i[3], i[2]); };
      if (a !== v[I(x + 1, y, z)] < 0) quad(I(x, y - 1, z - 1), I(x, y, z - 1), I(x, y, z), I(x, y - 1, z), a);
      if (a !== v[I(x, y + 1, z)] < 0) quad(I(x - 1, y, z - 1), I(x - 1, y, z), I(x, y, z), I(x, y, z - 1), !a ? false : true);
      if (a !== v[I(x, y, z + 1)] < 0) quad(I(x - 1, y - 1, z), I(x, y - 1, z), I(x, y, z), I(x - 1, y, z), a);
    }
    const grad = (p, h = cell * 0.35) => unit([f([p[0] + h, p[1], p[2]]) - f([p[0] - h, p[1], p[2]]), f([p[0], p[1] + h, p[2]]) - f([p[0], p[1] - h, p[2]]), f([p[0], p[1], p[2] + h]) - f([p[0], p[1], p[2] - h])]);
    P.forEach((p, i) => { for (let k = 0; k < 2; k++) { const d = clamp(f(p), -cell * 0.4, cell * 0.4); P[i] = p = sub(p, mul(grad(p), d)); } });
    return { P, T, N: P.map((p) => grad(p)) };
  }

  // ================================================================ parts
  // part: 0 skin, 1 bodice, 2 hair, 3 shoe, 4 skirt, 5 tail, 6 halo
  const PART = { skin: 0, bodice: 1, hair: 2, shoe: 3, skirt: 4, tail: 5, halo: 6 };
  // Above 0 inside the bodice: a low heart-shaped neckline in front, a deeper one at the back, two straps.
  const bodice = (p) => {
    if (p[1] < 2.7 || Math.abs(p[0]) > 0.5) return -1;
    const x = Math.abs(p[0]), top = p[2] > -0.06 ? 4.2 + 0.1 * Math.cos(clamp((x - 0.15) / 0.17, -1, 1) * 1.45) : 3.98 + 0.5 * x, strap = 0.03 - Math.abs(x - (0.205 + 0.1 * (p[1] - 4.3)));
    return Math.max(Math.min(top - p[1], 0.36 - x + (p[1] < 4.2 ? 0.5 : 0)), p[1] > 4.1 && x < 0.36 ? strap : -1);
  };
  const shoe = (p) => (p[1] > 0.6 ? -1 : 0.2 - p[1] + (p[2] > 0.0 ? 0.03 : 0.06) - clamp(p[2] - 0.02, 0, 0.16) * 0.7);

  const RIBS = 32, ROWS = 7, TAIL = 11, SKIRT = { top: 3.3, r: 0.245, long: 1.62 };
  // Rest shape of the skirt: a bell with a hem that is longer at the back.
  const bell = (a, v) => { const l = SKIRT.long * (1 - 0.2 * Math.cos(a) + 0.05 * Math.sin(a * 2 + 0.6)), r = SKIRT.r + 0.1 * Math.sqrt(v) + 0.5 * v; return [Math.sin(a) * r * 1.02, SKIRT.top - l * v * 0.93, Math.cos(a) * r * 0.9 - 0.01]; };

  function createDancer({ keys, duration, cell = 0.027, halo = true }) {
    // ---------------------------------------------------------------- bind mesh
    const P = [], N = [], T = [], part = [], kind = [], uv = []; // kind: 0 body, 1 skirt, 2 tail, 3 halo
    const append = (m, k, partOf, uvOf) => { const o = P.length; m.P.forEach((p, i) => { P.push(p); N.push(m.N[i]); part.push(partOf(p)); kind.push(k); uv.push(uvOf ? uvOf(i) : [0, 0]); }); m.T.forEach((i) => T.push(i + o)); };
    // Keeps the side of a plane where side(p) > 0, and cuts the triangles on it, so two meshes can meet there without a gap.
    const cutAt = (m, side) => {
      const o = { P: [], N: [], T: [] }, map = new Map(), v = m.P.map(side), old = (k) => { if (!map.has(k)) { map.set(k, o.P.length); o.P.push(m.P[k]); o.N.push(m.N[k]); } return map.get(k); };
      const mid = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!map.has(k)) { const u = v[a] / (v[a] - v[b]); map.set(k, o.P.length); o.P.push(add(m.P[a], mul(sub(m.P[b], m.P[a]), u))); o.N.push(unit(add(m.N[a], mul(sub(m.N[b], m.N[a]), u)))); } return map.get(k); };
      for (let i = 0; i < m.T.length; i += 3) { const t = [m.T[i], m.T[i + 1], m.T[i + 2]], q = []; t.forEach((a, k) => { const b = t[(k + 1) % 3]; if (v[a] > 0) q.push(old(a)); if (v[a] > 0 !== v[b] > 0) q.push(mid(a, b)); }); for (let k = 2; k < q.length; k++) o.T.push(q[0], q[k - 1], q[k]); }
      return o;
    };
    const NECK = 4.74, wristCut = [1, -1].map((s) => { const n = s > 0 ? "L" : "R", d = aim(s, ARM), c = add(at(`hand${n}`), mul(d, -0.03)); return { s, d, c }; });
    const beyond = (w, p) => (p[0] * w.s > 0.5 ? dot(sub(p, w.c), w.d) : -1);
    append(cutAt(mesh(field, [-1.75, -0.06, -0.42], [1.75, 4.9, 0.56], cell), (c) => Math.min(NECK - c[1], -beyond(wristCut[0], c), -beyond(wristCut[1], c))), 0, () => PART.skin);
    append(cutAt(mesh(field, [-0.3, 4.66, -0.4], [0.3, 5.56, 0.36], cell * 0.48), (c) => c[1] - NECK), 0, () => PART.skin);
    append(mesh(hair, [-0.34, 4.76, -0.46], [0.34, 5.66, 0.3], cell * 0.5), 0, () => PART.hair);
    wristCut.forEach((w) => { const c = add(w.c, mul(w.d, 0.19)); append(cutAt(mesh(field, [c[0] - 0.27, c[1] - 0.28, -0.16], [c[0] + 0.27, c[1] + 0.28, 0.2], cell * 0.42), (q) => beyond(w, q)), 0, () => PART.skin); });
    const grid = (nu, nv, f) => { const m = { P: [], N: [], T: [], UV: [] }; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv, h = 1e-3, p = f(u, v); m.UV.push([u, v]); m.P.push(p); const a = sub(f(u + h, v), f(u - h, v)), b = sub(f(u, Math.min(1, v + h)), f(u, Math.max(0, v - h))); m.N.push(unit(cross(b, a))); if (i < nu && j < nv) { const k = j * (nu + 1) + i; m.T.push(k, k + nu + 1, k + 1, k + 1, k + nu + 1, k + nu + 2); } } return m; };
    const skirt = grid(132, 34, (u, v) => bell(u * 2 * Math.PI, v)); append(skirt, 1, () => PART.skirt, (i) => skirt.UV[i]);
    // The tail of hair: a tube that swells, then thins out to a point. Its cross-section is a soft star, so it looks like locks.
    const tailAt = (v) => [0, KNOT[1] - 0.02 - 1.72 * v, KNOT[2] - 0.1 - 0.1 * Math.sin(v * 2.6)], tailR = (v) => 0.04 + 0.125 * Math.pow(Math.sin(Math.PI * Math.pow(clamp(v * 0.97 + 0.02), 0.62)), 0.9) * (1 - 0.35 * v);
    const star = (u, v) => 1 + 0.1 * Math.sin(u * 2 * Math.PI * 5 + v * 5) + 0.05 * Math.sin(u * 2 * Math.PI * 11 - v * 9);
    const tail = grid(44, 60, (u, v) => { const a = -u * 2 * Math.PI, r = tailR(v) * star(u, v); return add(tailAt(v), [Math.sin(a) * r * 1.15, 0, Math.cos(a) * r * 0.8]); }); tail.N = tail.N.map((n) => n); append(tail, 2, () => PART.tail, (i) => tail.UV[i]);
    // The halo: a wheel of two rings of glass that stands behind the head.
    const HALO = [0, 5.2, -0.5];
    if (halo) { const ring = (r0, r1, teeth) => { const g = grid(teeth * (teeth > 20 ? 8 : 16), 8, (u, v) => { const a = u * 2 * Math.PI, tip = teeth > 20 ? 0.1 * (1 - Math.abs(((u * teeth) % 1) * 2 - 1)) * v : 0, r = lerp(r0, r1, v) + tip; return add(HALO, [Math.sin(a) * r, Math.cos(a) * r, 0]); }); append(g, 3, () => PART.halo); }; ring(0.5, 0.71, 12); ring(0.71, 0.86, 24); }

    // ---------------------------------------------------------------- weights: bones next to the nearest one, by distance
    const TIP = { head: [0, 5.5, 0], handL: add(at("handL"), mul(aim(1, ARM), 0.3)), handR: add(at("handR"), mul(aim(-1, ARM), 0.3)), footL: add(at("footL"), [0, -0.2, 0.3]), footR: add(at("footR"), [0, -0.2, 0.3]) };
    const ends = BONES.map(([n, , a]) => { const child = { hips: "belly", belly: "chest", chest: "neck", neck: "head", armL: "elbowL", elbowL: "handL", armR: "elbowR", elbowR: "handR", legL: "kneeL", kneeL: "footL", legR: "kneeR", kneeR: "footR" }[n]; return [a, child ? at(child) : TIP[n]]; });
    const radius = { hips: 0.25, belly: 0.2, chest: 0.27, neck: 0.1, head: 0.22, arm: 0.09, elbow: 0.07, hand: 0.05, leg: 0.17, knee: 0.1, foot: 0.06 }, rad = BONES.map(([n]) => radius[n.replace(/[LR]$/, "")]);
    const near = (p, [a, b]) => { const ab = sub(b, a), u = clamp(dot(sub(p, a), ab) / dot(ab, ab)); return len(sub(p, add(a, mul(ab, u)))); };
    const W = P.map((p, i) => {
      if (kind[i] === 1 || kind[i] === 2) return [[0, 1]];
      if (kind[i] === 3 || part[i] === PART.hair || p[1] > 5.0) return [[ID.head, 1]];
      const s = p[0] >= 0 ? "R" : "L", d = BONES.map(([n], b) => (n.endsWith(s) && /[LR]$/.test(n) ? 9 : near(p, ends[b]) - rad[b] * 0.55)); let m = 0; d.forEach((x, b) => { if (x < d[m]) m = b; });
      const list = []; d.forEach((x, b) => { if (b === m || BONES[b][1] === m || BONES[m][1] === b) { const w = Math.exp(-(x - d[m]) * 26); if (w > 0.02) list.push([b, w]); } });
      const sum = list.reduce((a, [, w]) => a + w, 0); return list.map(([b, w]) => [b, w / sum]);
    });

    // ---------------------------------------------------------------- the dance: poses -> springs -> bones
    const REST = { hips: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0], armL: [14, 0, 6, 10], armR: [14, 0, 6, 10], legL: [5, 0, 0, 12, 0], legR: [5, 0, 0, 12, 0], turn: 0, air: 0, spot: [0, 0], plant: "R" };
    const NAMES = ["hips", "chest", "head", "armL", "armR", "legL", "legR", "turn", "air", "spot", "plant"];
    // Stiffness by part: hips lead, then the legs and the chest, then the arms, and the head arrives last.
    const SPEED = { hips: 19, chest: 17, head: 14, armL: 14.5, armR: 14.5, legL: 20, legR: 20, turn: 15, air: 20, spot: 20, plant: 30 }, BOUNCE = { hips: 0.72, chest: 0.66, head: 0.6, armL: 0.58, armR: 0.58, legL: 0.85, legR: 0.85, turn: 0.85, air: 0.95, spot: 1, plant: 1 };
    const flat = (k) => NAMES.reduce((o, n) => o.concat(n === "plant" ? [(k.plant || REST.plant) === "R" ? 1 : 0] : k[n] === undefined ? REST[n] : n.startsWith("arm") || n.startsWith("leg") ? REST[n].map((d, i) => (k[n][i] === undefined ? d : k[n][i])) : k[n]), []);
    const chan = NAMES.reduce((o, n) => o.concat(Array(Array.isArray(REST[n]) ? REST[n].length : 1).fill(n)), []);
    const list = keys.map((k) => ({ t: k.at - (k.lead === undefined ? 0.17 : k.lead), soft: k.soft || 1, v: flat(k) }));
    const SUB = 8, FPS = 60, FR = Math.ceil(duration * FPS) + 2, NC = chan.length, track = new Float32Array(FR * NC);
    { const x = list[0].v.slice(), v = x.map(() => 0), dt = 1 / (FPS * SUB); let k = 0;
      for (let f = 0; f < FR; f++) { track.set(x, f * NC); for (let s = 0; s < SUB; s++) { const t = f / FPS + s * dt; while (k + 1 < list.length && list[k + 1].t <= t + 1e-9) k++; for (let c = 0; c < NC; c++) { const w = SPEED[chan[c]] * list[k].soft; v[c] += (w * w * (list[k].v[c] - x[c]) - 2 * BOUNCE[chan[c]] * w * v[c]) * dt; x[c] += v[c] * dt; } } } }
    const sample = (t) => { const f = clamp(t * FPS, 0, FR - 1.001), i = Math.floor(f), u = f - i, o = new Array(NC); for (let c = 0; c < NC; c++) o[c] = track[i * NC + c] * (1 - u) + track[(i + 1) * NC + c] * u; return o; };

    function bones(t) {
      const q = sample(t); let i = 0; const S = {}; NAMES.forEach((n) => { const k = Array.isArray(REST[n]) ? REST[n].length : 1; S[n] = k > 1 ? q.slice(i, i + k) : q[i]; i += k; });
      const R = new Array(BONES.length), X = new Array(BONES.length), local = {};
      const lean = (v, k) => times(times(RY(v[1] * k), RX(v[0] * k)), RZ(-v[2] * k));
      const breath = Math.sin(t * 2.1) * 0.9;
      local.hips = times(RY(S.turn), lean(S.hips, 1)); local.belly = lean(S.chest, 0.45); local.chest = times(lean(S.chest, 0.55), RX(-breath * 0.5)); local.neck = lean(S.head, 0.4); local.head = lean(S.head, 0.6);
      [["L", 1], ["R", -1]].forEach(([n, s]) => {
        const a = S[`arm${n}`], g = S[`leg${n}`], d = aim(s, ARM), ax = [d[1], -d[0], 0];
        local[`arm${n}`] = times(RY(-s * a[1]), RZ(s * (a[0] - ARM))); local[`elbow${n}`] = times(RZ(s * a[2]), spin(ax, a[3])); local[`hand${n}`] = times(RZ(-s * (4 + a[2] * 0.12)), spin(ax, -6));
        local[`leg${n}`] = times(times(RX(-g[1]), RZ(s * (g[0] - LEG))), RY(s * g[3])); local[`knee${n}`] = RX(g[2]); local[`foot${n}`] = RX(g[4]);
      });
      BONES.forEach(([n, p, b], k) => { if (p < 0) { R[k] = local[n]; X[k] = [0, 0, 0]; } else { R[k] = times(R[p], local[n]); X[k] = add(X[p], apply(R[p], sub(b, BONES[p][2]))); } });
      // The lowest point of either foot touches the floor, and the planted foot stays on its spot.
      const tip = (n, v) => add(X[ID[n]], apply(R[ID[n]], v)), low = Math.min(...["footL", "footR"].map((n) => Math.min(tip(n, [0, -0.215, 0.3])[1], tip(n, [0, -0.235, -0.08])[1], tip(n, [0, -0.215, 0.42])[1])));
      const bl = tip("footL", [0, -0.2, 0.2]), br = tip("footR", [0, -0.2, 0.2]), w = clamp(S.plant), dx = S.spot[0] - lerp(bl[0], br[0], w), dz = S.spot[1] - lerp(bl[2], br[2], w), dy = Math.max(S.air, 0) - low;
      X.forEach((x) => { x[0] += dx; x[1] += dy; x[2] += dz; });
      return { R, X, turn: S.turn, tip };
    }
    const place = (B, b, p) => add(B.X[b], apply(B.R[b], sub(p, BONES[b][2])));

    // ---------------------------------------------------------------- cloth and hair, baked once at 60 Hz with Verlet steps
    const NS = RIBS * ROWS, cloth = new Float32Array(FR * NS * 3), rope = new Float32Array(FR * TAIL * 3);
    {
      const rest = [], c = [], o = [], h = [], ho = [], hr = []; let B = bones(0);
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < RIBS; i++) rest.push(bell((i / RIBS) * 2 * Math.PI, j / (ROWS - 1)));
      rest.forEach((p) => { const q = place(B, 0, p); c.push(q.slice()); o.push(q.slice()); });
      for (let j = 0; j < TAIL; j++) { hr.push(tailAt(j / (TAIL - 1))); const q = place(B, ID.head, hr[j]); h.push(q.slice()); ho.push(q.slice()); }
      const links = [], link = (a, b, k) => links.push([a, b, len(sub(rest[a], rest[b])), k]);
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < RIBS; i++) { const a = j * RIBS + i, r = j * RIBS + ((i + 1) % RIBS), r2 = j * RIBS + ((i + 2) % RIBS); if (j + 1 < ROWS) { link(a, a + RIBS, 1); link(a, r + RIBS, 0.5); link(r, a + RIBS, 0.5); } if (j + 2 < ROWS) link(a, a + 2 * RIBS, 0.25); if (j) { link(a, r, 0.9); link(a, r2, 0.1); } }
      const tl = hr.map((p, j) => (j ? len(sub(p, hr[j - 1])) : 0)), ST = 6, dt = 1 / (FPS * ST), push = (p, a, b, r) => { const ab = sub(b, a), u = clamp(dot(sub(p, a), ab) / dot(ab, ab)), q = add(a, mul(ab, u)), d = sub(p, q), l = len(d); if (l < r && l > 1e-6) { const k = (r - l) / l; p[0] += d[0] * k; p[1] += d[1] * k; p[2] += d[2] * k; } };
      const WARM = 90; // settle first, so the film does not open on falling cloth
      for (let f = -WARM; f < FR; f++) {
        if (f >= 0) { for (let i = 0; i < NS; i++) cloth.set(c[i], (f * NS + i) * 3); for (let i = 0; i < TAIL; i++) rope.set(h[i], (f * TAIL + i) * 3); }
        for (let s = 1; s <= ST; s++) {
          B = bones(Math.max(0, (f + s / ST) / FPS)); const X = (n) => B.X[ID[n]], legs = ["L", "R"].map((n) => [X(`leg${n}`), X(`knee${n}`), X(`foot${n}`)]);
          const step = (p, q, drag, g) => { for (let k = 0; k < 3; k++) { const v = (p[k] - q[k]) * drag; q[k] = p[k]; p[k] += v - (k === 1 ? g * dt * dt : 0); } };
          for (let i = RIBS; i < NS; i++) step(c[i], o[i], 0.991, 13);
          for (let i = 0; i < RIBS; i++) { const q = place(B, 0, rest[i]); c[i][0] = q[0]; c[i][1] = q[1]; c[i][2] = q[2]; }
          for (let it = 0; it < 5; it++) {
            for (const [a, b, l, k] of links) { const d = sub(c[b], c[a]), m = len(d) || 1e-6, pin = a < RIBS ? (b < RIBS ? 0 : 1) : 0.5, e = ((m - l) / m) * k; for (let x = 0; x < 3; x++) { if (a >= RIBS) c[a][x] += d[x] * e * (1 - pin); if (b >= RIBS) c[b][x] -= d[x] * e * pin; } }
            // a petticoat: every rib likes to stand off a little, at the slant of the bell
            for (let i = RIBS; i < NS; i++) { const a = ((i % RIBS) / RIBS) * 2 * Math.PI, side = Math.sin(a), w = Math.pow(Math.abs(side), 0.7) * clamp(Math.floor(i / RIBS) / 3) * 0.9, q = place(B, 0, rest[i]), g = place(B, ID[side > 0 ? "legL" : "legR"], rest[i]), k = 0.0045; for (let x = 0; x < 3; x++) q[x] += (g[x] - q[x]) * w; for (let x = 0; x < 3; x++) c[i][x] += (q[x] - c[i][x]) * k; legs.forEach((g) => { push(c[i], g[0], g[1], 0.225); push(c[i], g[1], g[2], 0.16); }); if (c[i][1] < 0.03) c[i][1] = 0.03; }
          }
          for (let j = 2; j < TAIL; j++) step(h[j], ho[j], 0.9935, 12);
          for (let j = 0; j < 2; j++) { const q = place(B, ID.head, hr[j]); h[j] = q; ho[j] = q.slice(); }
          for (let it = 0; it < 12; it++) for (let j = 2; j < TAIL; j++) {
            const d = sub(h[j], h[j - 1]), m = len(d) || 1e-6, e = (m - tl[j]) / m, a = j === 2 ? 0 : 0.5; for (let x = 0; x < 3; x++) { h[j - 1][x] += d[x] * e * a; h[j][x] -= d[x] * e * (1 - a); }
            push(h[j], X("belly"), X("neck"), 0.33); push(h[j], X("hips"), X("belly"), 0.36); push(h[j], X("neck"), add(X("head"), apply(B.R[ID.head], [0, 0.28, 0])), 0.3); ["L", "R"].forEach((n) => push(h[j], X(`arm${n}`), X(`elbow${n}`), 0.15));
          }
        }
      }
    }
    const catmull = (a, b, c, d, u) => 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
    const blend = (table, n, t) => { const f = clamp(t * FPS, 0, FR - 1.001), i = Math.floor(f), u = f - i, out = new Float32Array(n * 3); for (let k = 0; k < n * 3; k++) out[k] = table[i * n * 3 + k] * (1 - u) + table[(i + 1) * n * 3 + k] * u; return out; };

    const nV = P.length, first = (k) => kind.indexOf(k);
    const FOLD = 0.055; // pleats between the ribs, deeper to the hem
    function skin(t, outP, outN) {
      const B = bones(t), C = blend(cloth, NS, t), Hh = blend(rope, TAIL, t);
      for (let i = 0; i < nV; i++) {
        if (kind[i] === 1 || kind[i] === 2) continue;
        let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0; const p = P[i], n = N[i];
        for (const [k, w] of W[i]) { const o = BONES[k][2], m = B.R[k], X = B.X[k], dx = p[0] - o[0], dy = p[1] - o[1], dz = p[2] - o[2]; x += w * (X[0] + m[0] * dx + m[1] * dy + m[2] * dz); y += w * (X[1] + m[3] * dx + m[4] * dy + m[5] * dz); z += w * (X[2] + m[6] * dx + m[7] * dy + m[8] * dz); a += w * (m[0] * n[0] + m[1] * n[1] + m[2] * n[2]); b += w * (m[3] * n[0] + m[4] * n[1] + m[5] * n[2]); c += w * (m[6] * n[0] + m[7] * n[1] + m[8] * n[2]); }
        const l = Math.hypot(a, b, c) || 1; outP[i * 3] = x; outP[i * 3 + 1] = y; outP[i * 3 + 2] = z; outN[i * 3] = a / l; outN[i * 3 + 1] = b / l; outN[i * 3 + 2] = c / l;
      }
      // skirt: smooth surface through the cloth points, then pleats along its normal
      const nu = 132, nv = 34, s0 = first(1), S = [], row = [];
      for (let j = 0; j < ROWS; j++) for (let i = 0; i <= nu; i++) { const u = (i / nu) * RIBS, k = Math.floor(u), f = u - k, g = (n) => j * RIBS + ((k + n + RIBS) % RIBS); row.push([0, 1, 2].map((x) => catmull(C[g(-1) * 3 + x], C[g(0) * 3 + x], C[g(1) * 3 + x], C[g(2) * 3 + x], f))); }
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const v = (j / nv) * (ROWS - 1), k = Math.min(ROWS - 2, Math.floor(v)), f = v - k, g = (n) => row[clamp(k + n, 0, ROWS - 1) * (nu + 1) + i]; S.push([0, 1, 2].map((x) => catmull(g(-1)[x], g(0)[x], g(1)[x], g(2)[x], f))); }
      const surf = (src, j, i) => src[j * (nu + 1) + ((i + nu) % nu)], normal = (src, j, i) => unit(cross(sub(surf(src, Math.min(nv, j + 1), i), surf(src, Math.max(0, j - 1), i)), sub(surf(src, j, i + 1), surf(src, j, i - 1))));
      const pleated = S.map((p, n) => { const j = Math.floor(n / (nu + 1)), i = n % (nu + 1), v = j / nv; return add(p, mul(normal(S, j, i), FOLD * v * Math.sin((i / nu) * 2 * Math.PI * 22 + 1.5 * Math.sin(v * 2.2)))); });
      for (let n = 0; n < pleated.length; n++) { const m = normal(pleated, Math.floor(n / (nu + 1)), n % (nu + 1)); for (let x = 0; x < 3; x++) { outP[(s0 + n) * 3 + x] = pleated[n][x]; outN[(s0 + n) * 3 + x] = m[x]; } }
      // tail: a tube carried along the rope, its frame turned as little as possible from ring to ring
      const mu = 44, mv = 60, t0 = first(2), ring = []; let side = apply(B.R[ID.head], [1, 0, 0]);
      const rope3 = (v) => { const q = clamp(v, 0, 1) * (TAIL - 1), k = Math.min(TAIL - 2, Math.floor(q)), f = q - k, g = (n) => clamp(k + n, 0, TAIL - 1) * 3; return [0, 1, 2].map((x) => catmull(Hh[g(-1) + x], Hh[g(0) + x], Hh[g(1) + x], Hh[g(2) + x], f)); };
      for (let j = 0; j <= mv; j++) { const v = j / mv, c = rope3(v), d = unit(sub(rope3(v + 0.02), rope3(v - 0.02))); side = unit(sub(side, mul(d, dot(side, d)))); const fwd = cross(side, d); for (let i = 0; i <= mu; i++) { const u = i / mu, a = -u * 2 * Math.PI, r = tailR(v) * star(u, v); ring.push(add(c, add(mul(side, Math.sin(a) * r * 1.15), mul(fwd, -Math.cos(a) * r * 0.8)))); } }
      for (let j = 0; j <= mv; j++) for (let i = 0; i <= mu; i++) { const g = (a, b) => ring[clamp(a, 0, mv) * (mu + 1) + ((b + mu) % mu)], m = unit(cross(sub(g(j + 1, i), g(j - 1, i)), sub(g(j, i + 1), g(j, i - 1)))), n = (t0 + j * (mu + 1) + i) * 3; for (let x = 0; x < 3; x++) { outP[n + x] = ring[j * (mu + 1) + i][x]; outN[n + x] = m[x]; } }
      return B;
    }

    // ---------------------------------------------------------------- where the anchors are
    const ANCHOR = { crown: ["head", [0, 5.55, -0.05]], head: ["head", [0, 5.2, 0]], heart: ["chest", [0.06, 4.15, 0.15]], handL: ["handL", TIP.handL], handR: ["handR", TIP.handR], wristL: ["handL", at("handL")], wristR: ["handR", at("handR")], elbowL: ["elbowL", at("elbowL")], elbowR: ["elbowR", at("elbowR")], kneeL: ["kneeL", at("kneeL")], kneeR: ["kneeR", at("kneeR")], footL: ["footL", TIP.footL], footR: ["footR", TIP.footR], hips: ["hips", at("hips")] };
    function pose(t) { const B = bones(t), anchors = {}; Object.keys(ANCHOR).forEach((n) => { anchors[n] = place(B, ID[ANCHOR[n][0]], ANCHOR[n][1]); }); return { t, pos: [anchors.hips[0], 0, anchors.hips[2]], heading: B.turn * DEG, anchors }; }

    // ---------------------------------------------------------------- where the lead runs: one seed for every pane, drawn as a mirrored design
    const seeds = [], rnd = H.mulberry32(0x1a57), seed = (k, p, tone) => seeds.push({ kind: k, p, tone }), pair = (k, p, tone) => { seed(k, p, tone); seed(k, [-p[0], p[1], p[2]], tone); };
    [1, -1].forEach((s) => {
      const n = s > 0 ? "L" : "R", ring = (a, dir, from, to, count, r, around, tone) => { const sd = [-dir[1], dir[0], 0]; for (let i = 0; i < count; i++) for (let j = 0; j < around; j++) { const w = ((j + (i % 2) * 0.5) / around) * 2 * Math.PI + 0.4, c = add(a, mul(dir, lerp(from, to, (i + 0.5) / count))); seed(0, add(c, add(mul(sd, Math.cos(w) * r * s), [0, 0, Math.sin(w) * r])), tone(i, j)); } };
      ring(at(`arm${n}`), aim(s, ARM), 0.1, 0.9, 3, 0.085, 2, (i) => ["rose", "peach", "rose"][i]);
      ring(at(`elbow${n}`), aim(s, ARM), 0.0, 0.82, 3, 0.07, 2, (i) => ["peach", "rose", "amber"][i]);
      seed(0, add(at(`hand${n}`), mul(aim(s, ARM), 0.1)), "peach"); seed(0, add(at(`hand${n}`), mul(aim(s, ARM), 0.27)), "rose");
      ring(at(`leg${n}`), aim(s, LEG), 0.1, 1.38, 4, 0.14, 3, (i, j) => ["rose", "peach", "rose", "peach"][(i + j) % 4]);
      ring(at(`knee${n}`), aim(s, LEG), 0.0, 1.28, 4, 0.1, 2, (i, j) => ["peach", "rose", "peach", "amber"][i]);
      seed(3, [at(`foot${n}`)[0], 0.1, -0.05], "ruby"); seed(3, [at(`foot${n}`)[0], 0.08, 0.14], "scarlet"); seed(3, [at(`foot${n}`)[0], 0.07, 0.34], "ruby");
    });
    // neck and shoulders, then the bodice like the petals of a closed flower
    seed(0, [0, 4.72, 0.08], "peach"); seed(0, [0, 4.72, -0.16], "rose"); pair(0, [0.17, 4.44, 0.12], "rose"); pair(0, [0.17, 4.42, -0.2], "peach");
    pair(1, [0.13, 4.17, 0.22], "cobalt"); seed(1, [0, 4.02, 0.2], "ice"); pair(1, [0.29, 4.05, 0.06], "violet"); pair(1, [0.13, 3.9, 0.17], "azure"); pair(1, [0.2, 3.7, 0.08], "cobalt"); seed(1, [0, 3.72, 0.17], "violet"); pair(1, [0.1, 3.48, 0.15], "ultra"); pair(1, [0.21, 3.44, 0], "violet");
    pair(1, [0.14, 3.95, -0.22], "cobalt"); pair(1, [0.1, 3.65, -0.17], "violet"); seed(1, [0, 4.05, -0.23], "azure"); pair(1, [0.15, 3.1, 0.2], "ultra"); pair(1, [0.16, 3.1, -0.24], "ultra");
    // the face is one pane, the hair runs back to the knot
    seed(0, [0, 5.07, 0.24], "moon");
    pair(2, [0.07, 5.5, 0.07], "gold"); pair(2, [0.17, 5.38, 0.06], "amber"); pair(2, [0.23, 5.2, 0.02], "honey"); pair(2, [0.2, 4.95, 0.09], "amber"); pair(2, [0.2, 5.22, -0.2], "gold"); pair(2, [0.1, 5.44, -0.14], "honey"); pair(2, [0.09, 5.06, -0.27], "amber"); pair(2, [0.06, 5.5, -0.3], "ruby"); seed(2, [0, 5.28, -0.33], "gold");
    // skirt: long gores in three tiers, from ultramarine at the waist to ruby and gold at the hem
    const GORES = 14; for (let i = 0; i < GORES; i++) { const a = (k) => ((i + k) / GORES) * 2 * Math.PI; seed(4, bell(a(0), 0.2), i % 2 ? "ultra" : "cobalt"); seed(4, bell(a(0.5), 0.53), i % 2 ? "violet" : "magenta"); seed(4, bell(a(0), 0.84), ["ruby", "scarlet"][i % 2]); if (i % 2 === 0) seed(4, bell(a(0.5), 1.0), "amber"); }
    for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) { const v = (i + 0.5) / 7, a = ((j + (i % 2) * 0.5) / 3) * 2 * Math.PI, r = tailR(v) * 0.8; seed(5, add(tailAt(v), [Math.sin(a) * r, (rnd() - 0.5) * 0.06, Math.cos(a) * r]), ["gold", "amber", "honey", "ember"][(i + j * 2) % 4]); }
    if (halo) { for (let i = 0; i < 12; i++) { const a = ((i + 0.5) / 12) * 2 * Math.PI; seed(6, add(HALO, [Math.sin(a) * 0.6, Math.cos(a) * 0.6, 0]), ["emerald", "azure", "teal"][i % 3]); } for (let i = 0; i < 24; i++) { const a = ((i + 0.5) / 24) * 2 * Math.PI; seed(7, add(HALO, [Math.sin(a) * 0.82, Math.cos(a) * 0.82, 0]), i % 2 ? "gold" : "ruby"); } }

    // Which seeds a vertex may belong to. Bodice and shoes are cut out of the skin along the lines where these numbers cross 0.
    const inner = first(3), ringOf = (i) => (Math.hypot(P[i][0] - HALO[0], P[i][1] - HALO[1]) < 0.7101 ? 6 : 7), family = new Uint8Array(nV);
    for (let i = 0; i < nV; i++) family[i] = part[i] === PART.hair ? 2 : part[i] === PART.skirt ? 4 : part[i] === PART.tail ? 5 : part[i] === PART.halo ? 6 : 0;
    if (halo) { const half = (12 * 16 + 1) * 9; for (let i = inner; i < nV; i++) family[i] = i - inner < half ? 6 : 7; }
    const flatten = (l, n) => { const a = new Float32Array(l.length * n); l.forEach((p, i) => a.set(p, i * n)); return a; };
    return { mesh: { position: flatten(P, 3), normal: flatten(N, 3), uv: flatten(uv, 2), index: new Uint32Array(T), part: new Uint8Array(part), family, seeds, count: nV,
      splits: [{ of: 0, family: 1, part: PART.bodice, at: Float32Array.from(P, (p, i) => (family[i] ? -1 : bodice(p))) }, { of: 0, family: 3, part: PART.shoe, at: Float32Array.from(P, (p, i) => (family[i] ? -1 : shoe(p))) }] }, skin, pose, bones, height: 5.6, duration, PART };
  }

  H.createDancer = createDancer;
})(typeof window !== "undefined" ? window : globalThis);
