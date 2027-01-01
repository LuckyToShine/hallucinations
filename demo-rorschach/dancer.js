// The subject of the Rorschach demo: one dancer with a long veil, drawn as bones and a closed curve instead of a mesh.
// Everything lives on one half of the sheet: x runs from the spine (0) to the outer edge (1), y from -0.72 to 0.72.
// pose(t) -> { bones: [[x0, y0, r0, x1, y1, r1, blend]], veil: [[x, y] x 48], hub: [x, y], spots: [[x, y, r, strength] x 2] }
(function () {
  const H = (window.Hallucinations = window.Hallucinations || {});
  const { clamp } = H.math;

  // Joints of a pose, in half-sheets. s: size of the body, 1 = one half-sheet from crown to toe.
  // handA, handB: [direction in degrees, spread of the fingers, length]. hair: where the knot of hair ends.
  const POSES = {
    // Standing on her toes beside the spine, arms up, before anything has been folded.
    stand: {
      s: 1.05, head: [0.455, 0.47], neck: [0.45, 0.385], chest: [0.44, 0.27], waist: [0.45, 0.14], hip: [0.465, 0.03],
      shA: [0.385, 0.32], elA: [0.27, 0.45], haA: [0.235, 0.6], handA: [100, 22, 0.075], shB: [0.5, 0.32], elB: [0.645, 0.41], haB: [0.78, 0.55], handB: [50, 22, 0.075],
      knA: [0.43, -0.22], anA: [0.45, -0.47], toA: [0.455, -0.57], knB: [0.6, -0.16], anB: [0.57, -0.38], toB: [0.545, -0.48], hair: [0.49, 0.53],
      veil: [[0.79, 0.57], [0.84, 0.36], [0.78, 0.12], [0.86, -0.1], [0.78, -0.27], [0.66, -0.2], [0.55, -0.04], [0.5, 0.1], [0.5, 0.27], [0.64, 0.4]], hub: [0.5, 0.3], spots: [[0.7, 0.2, 0.05, 0], [0.7, -0.1, 0.03, 0]],
    },
    // Wings: an arm is the front edge of the forewing, a leg is the tail. The other arm is the feeler, the other leg the abdomen.
    moth: {
      s: 0.92, head: [0.045, 0.33], neck: [0.04, 0.27], chest: [0.035, 0.18], waist: [0.03, 0.06], hip: [0.035, -0.03],
      shA: [0.03, 0.24], elA: [0.1, 0.44], haA: [0.23, 0.57], handA: [20, 26, 0.09], shB: [0.07, 0.22], elB: [0.34, 0.37], haB: [0.66, 0.5], handB: [22, 14, 0.07],
      knA: [0.025, -0.2], anA: [0.02, -0.36], toA: [0.012, -0.46], knB: [0.22, -0.2], anB: [0.36, -0.43], toB: [0.44, -0.58], hair: [0.03, 0.38],
      veil: [[0.06, 0.24], [0.34, 0.42], [0.7, 0.545], [0.8, 0.5], [0.76, 0.3], [0.66, 0.1], [0.5, 0.0], [0.56, -0.12], [0.54, -0.28], [0.45, -0.4], [0.46, -0.6], [0.36, -0.46], [0.2, -0.3], [0.06, -0.1]], hub: [0.03, 0.12], spots: [[0.53, 0.29, 0.062, 1], [0.37, -0.2, 0.042, 1]],
    },
    // Curled up on herself she is the hollow of an eye. One foot is half of the nose, the fingers run between the teeth,
    // and the veil over her is the bone.
    skull: {
      s: 0.76, head: [0.14, 0.175], neck: [0.205, 0.225], chest: [0.275, 0.2], waist: [0.335, 0.1], hip: [0.315, -0.005],
      shA: [0.245, 0.195], elA: [0.215, 0.085], haA: [0.155, 0.02], handA: [215, 16, 0.03], shB: [0.3, 0.185], elB: [0.385, -0.1], haB: [0.15, -0.235], handB: [270, 0, 0], tipsB: [[0.036, -0.4], [0.096, -0.425], [0.158, -0.425], [0.216, -0.395]],
      knA: [0.145, 0.065], anA: [0.2, -0.06], toA: [0.13, -0.07], knB: [0.2, -0.06], anB: [0.05, -0.1], toB: [0.07, -0.195], foot: 0.2, hair: [0.095, 0.15],
      veil: [[-0.12, 0.61], [0.12, 0.61], [0.3, 0.56], [0.43, 0.44], [0.49, 0.28], [0.475, 0.13], [0.43, 0.03], [0.45, -0.06], [0.4, -0.17], [0.31, -0.24], [0.3, -0.36], [0.26, -0.51], [0.13, -0.6], [-0.1, -0.6], [-0.3, 0]], hub: [0.21, 0.06], spots: [[0.225, 0.075, 0.17, -2.2], [0.05, -0.16, 0.085, -1.6]], wash: 0.42,
    },
    // Leaning out from the spine, hands on the fold, so that the fold gives her a partner. Her skirt has room for something.
    dancers: {
      s: 1.02, head: [0.4, 0.5], neck: [0.345, 0.43], chest: [0.295, 0.33], waist: [0.25, 0.215], hip: [0.255, 0.105],
      shA: [0.275, 0.375], elA: [0.14, 0.315], haA: [0.018, 0.4], handA: [120, 10, 0.05], shB: [0.325, 0.37], elB: [0.47, 0.42], haB: [0.6, 0.55], handB: [55, 24, 0.075],
      knA: [0.155, -0.14], anA: [0.1, -0.41], toA: [0.055, -0.53], knB: [0.5, 0.05], anB: [0.7, 0.2], toB: [0.8, 0.28], hair: [0.48, 0.515],
      veil: [[0.23, 0.22], [0.34, 0.17], [0.5, 0.11], [0.66, 0.02], [0.72, -0.14], [0.62, -0.28], [0.52, -0.27], [0.43, -0.39], [0.31, -0.35], [0.22, -0.4], [0.14, -0.28], [0.14, -0.05]], hub: [0.24, 0.2], spots: [[0.4, -0.1, 0.05, 0], [0.4, -0.2, 0.03, 0]], wash: 1,
    },
    // The same step a beat later: further back, the free leg higher.
    sway: {
      s: 1.02, head: [0.47, 0.45], neck: [0.41, 0.39], chest: [0.335, 0.31], waist: [0.265, 0.21], hip: [0.25, 0.1],
      shA: [0.32, 0.355], elA: [0.17, 0.33], haA: [0.018, 0.36], handA: [170, 10, 0.05], shB: [0.36, 0.34], elB: [0.54, 0.35], haB: [0.7, 0.44], handB: [35, 24, 0.075],
      knA: [0.14, -0.14], anA: [0.09, -0.41], toA: [0.045, -0.53], knB: [0.5, 0.1], anB: [0.69, 0.02], toB: [0.79, -0.02], hair: [0.54, 0.43],
      veil: [[0.23, 0.22], [0.34, 0.17], [0.52, 0.16], [0.7, 0.12], [0.8, -0.04], [0.74, -0.2], [0.62, -0.25], [0.52, -0.38], [0.38, -0.37], [0.27, -0.44], [0.15, -0.31], [0.13, -0.05]], hub: [0.24, 0.2], spots: [[0.4, -0.1, 0.05, 0], [0.4, -0.2, 0.03, 0]], wash: 1,
    },
  };

  const mix = (a, b, u) => (Array.isArray(a) ? a.map((x, i) => mix(x, b[i], u)) : a + (b - a) * u);
  // A closed Catmull-Rom curve through the points, as n points.
  function curve(p, n = 48) {
    const out = [], m = p.length;
    for (let i = 0; i < n; i++) {
      const s = (i / n) * m, k = Math.floor(s), f = s - k, q = (j) => p[(k + j + m) % m], [a, b, c, d] = [q(-1), q(0), q(1), q(2)];
      out.push([0, 1].map((x) => 0.5 * (2 * b[x] + (c[x] - a[x]) * f + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * f * f + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * f * f * f)));
    }
    return out;
  }
  // Ends of the four fingers of a hand.
  const fan = (ha, [dir, spread, len]) => [0, 1, 2, 3].map((i) => { const a = ((dir + (i - 1.5) * spread * 0.66) * Math.PI) / 180, l = len * (1 - 0.16 * Math.abs(i - 1.4)); return [ha[0] + Math.cos(a) * l, ha[1] + Math.sin(a) * l]; });
  function build(P) {
    const k = P.s * 0.2, bones = [], add = (a, ra, b, rb, blend = 0.022) => bones.push([a[0], a[1], ra * k, b[0], b[1], rb * k, blend * P.s]);
    add(P.head, 0.27, mix(P.head, P.neck, 0.35), 0.22); add(P.head, 0.2, P.hair, 0.13); add(mix(P.head, P.neck, 0.5), 0.13, P.chest, 0.2, 0.015);
    add(P.shA, 0.15, P.shB, 0.15, 0.03); add(P.chest, 0.27, P.waist, 0.19, 0.03); add(P.waist, 0.19, P.hip, 0.29, 0.03);
    ["A", "B"].forEach((n) => {
      const ha = P[`ha${n}`];
      add(P[`sh${n}`], 0.15, P[`el${n}`], 0.1); add(P[`el${n}`], 0.1, ha, 0.06);
      (n === "B" ? P.tipsB : fan(ha, P.handA)).forEach((tip) => add(ha, 0.055, tip, 0.03, 0.006));
      add(P.hip, 0.26, P[`kn${n}`], 0.15, 0.03); add(P[`kn${n}`], 0.15, P[`an${n}`], 0.07); add(P[`an${n}`], 0.075, P[`to${n}`], n === "B" ? P.foot : 0.035, 0.012);
    });
    return bones;
  }

  // track: [[seconds, pose, seconds the move takes]], like the mannequin. sway: how much she breathes.
  H.createInkDancer = function ({ track = [[0, "stand", 0]], sway = 1 } = {}) {
    const ready = {}; Object.keys(POSES).forEach((n) => { const P = POSES[n]; ready[n] = { foot: 0.035, wash: 1, ...P, tipsB: P.tipsB || fan(P.haB, P.handB), veil: curve(P.veil) }; });
    const flat = (n) => ready[n];
    function pose(t) {
      let P = flat(track[0][1]);
      track.forEach(([at, name, take]) => {
        if (t < at) return;
        const u = take > 0 ? clamp((t - at) / take) : 1, e = u * u * (3 - 2 * u), Q = flat(name);
        if (e >= 1) P = Q; else if (e > 0) { const R = {}; Object.keys(P).forEach((k) => { R[k] = mix(P[k], Q[k], e); }); P = R; }
      });
      const w = Math.sin(t * 5.1) * 0.006 * sway, move = (p, k) => [p[0] + w * k * (p[0] > 0.02 ? 1 : 0), p[1] + Math.sin(t * 3.7 + p[0] * 4) * 0.004 * sway * k];
      const Q = { ...P }; ["haB", "toB", "elB", "hair"].forEach((n) => { Q[n] = move(P[n], 1); });
      return { bones: build(Q), veil: P.veil.map((p, i) => [p[0] + Math.sin(t * 4.3 + i * 0.6) * 0.004 * sway * clamp(p[0] * 9), p[1] + Math.cos(t * 3.9 + i * 0.5) * 0.004 * sway]), hub: P.hub, spots: P.spots, wash: P.wash };
    }
    return { pose, names: Object.keys(POSES) };
  };
})();
