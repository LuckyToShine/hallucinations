// The figure of the Final Receipt film: the mannequin of the main demo with a pair of wings, a hovering pose for the burn,
// a run cycle solved from the distance covered, and a leap. Nothing here keeps a clock: pose(t) is the same for the same t.
(function () {
  const H = (window.Hallucinations = window.Hallucinations || {});
  const { clamp, lerp, ramp, smooth, hash, DEG } = H.math;

  // ================================================================ the run
  // One cycle is two steps and covers CYCLE metres. The ball of the standing foot moves back exactly as fast as the road, so it
  // never slides; the knee follows from two-bone IK. Everything is in metres of a 5.6 m figure, in the plane it runs in.
  const CYCLE = 7.6, STANCE = 0.28, THIGH = 1.38, SHIN = 1.2, BALL = [0.3, -0.165];
  const ankleOver = (ball, lift, pitch) => { const c = Math.cos(pitch), s = Math.sin(pitch); return [ball - (BALL[1] * s + BALL[0] * c), lift - (BALL[1] * c - BALL[0] * s)]; };
  function standing(p) { // p 0 is the strike, STANCE the push-off
    const u = p / STANCE, pitch = (-9 * (1 - ramp(u, 0, 0.25)) + 60 * Math.pow(ramp(u, 0.38, 1), 1.5)) * DEG;
    return [...ankleOver(1.04 - CYCLE * p, 0, pitch), pitch / DEG];
  }
  // Swing: [share of the swing, forward, up, pitch]. The heel snaps up behind, the knee drives through, the foot reaches out.
  const OFF = standing(STANCE), HIT = standing(0);
  const SWING = [[0, ...OFF], [0.14, -1.62, 0.86, 84], [0.34, -1.3, 1.56, 88], [0.56, 0.1, 1.42, 52], [0.76, 1.24, 1.16, 14], [0.9, 1.42, 0.62, -6], [1, ...HIT]];
  function foot(phase) {
    const p = phase - Math.floor(phase);
    if (p < STANCE) return standing(p);
    const q = (p - STANCE) / (1 - STANCE); let i = 0; while (i < SWING.length - 2 && SWING[i + 1][0] < q) i++;
    const a = SWING[i], b = SWING[i + 1], d = b[0] - a[0], u = (q - a[0]) / d, before = SWING[i - 1], after = SWING[i + 2], speed = -CYCLE * (1 - STANCE);
    return [1, 2, 3].map((k) => {
      const ends = k === 1 ? speed : 0, ma = before ? (b[k] - before[k]) / (b[0] - before[0]) : ends, mb = after ? (after[k] - a[k]) / (after[0] - a[0]) : ends, u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * d * ma + (3 * u2 - 2 * u3) * b[k] + (u3 - u2) * d * mb;
    });
  }
  // Angles of a leg that puts the ankle at [forward, up], from a hip `high` above the road.
  function reach([z, y], high) {
    const drop = high - y, d = clamp(Math.hypot(z, drop), 0.6, THIGH + SHIN - 0.004), k = Math.acos(clamp((d * d - THIGH * THIGH - SHIN * SHIN) / (2 * THIGH * SHIN), -1, 1));
    return [Math.atan2(z, drop) + Math.atan2(SHIN * Math.sin(k), THIGH + SHIN * Math.cos(k)), k];
  }
  // Joint angles in degrees for a distance in metres. arm: [forward, out, elbow], leg: [thigh, out, knee, sole pitch].
  function running(distance) {
    const p = distance / CYCLE, high = 2.5 - 0.15 * Math.cos(4 * Math.PI * (p - STANCE / 2)), lean = 7;
    const swing = (x) => Math.cos(2 * Math.PI * (x - 0.9)), P = { high, lean };
    [["L", 0], ["R", 0.5]].forEach(([n, o]) => { const f = foot(p + o), [a, k] = reach(f, high); P[`leg${n}`] = [a / DEG, 2.5, k / DEG, f[2]]; });
    [["L", 0.5], ["R", 0]].forEach(([n, o]) => { const s = swing(p + o); P[`arm${n}`] = [4 + 56 * s, 13 - 5 * s, 96 + 20 * s]; });
    const s = swing(p);
    P.yaw = -9 * s; P.roll = 3.5 * Math.sin(2 * Math.PI * (p - 0.02)); P.spine = [15, 19 * s, -P.roll]; P.head = [-17 + 2.5 * Math.cos(4 * Math.PI * p), -10 * s, 0];
    return P;
  }
  const LEAP = { high: 2.62, lean: 4, yaw: 0, roll: 0, spine: [-7, 12, 0], head: [-9, -6, 0], legL: [88, 6, 14, 60], legR: [-62, 8, 24, 74], armL: [-62, 40, 20], armR: [138, 24, 18] };

  // ================================================================ the wings
  // A feather lies along +y from its quill, with a ridge down the middle so that it catches light on one side only.
  function feather(THREE, length, width) {
    const at = [], index = [], N = 10;
    for (let i = 0; i <= N; i++) {
      const u = i / N, w = width * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + 0.9 * u) ** 0.72), 0.62) * (u === 1 ? 0 : 1), bend = -0.1 * length * u * u;
      at.push(-w * 0.42, u * length, bend, 0, u * length + w * 0.1, bend + 0.16 * w + 0.008, w * 0.58, u * length - w * 0.1, bend);
      if (i) { const k = i * 3; index.push(k - 3, k - 2, k, k, k - 2, k + 1, k - 2, k - 1, k + 1, k + 1, k - 1, k + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(at), 3)); g.setIndex(index);
    const flat = g.toNonIndexed(), rim = flat.clone(), P = rim.attributes.position, N2 = []; flat.computeVertexNormals();
    // The outline of something flat: the same blade a little behind it, whose normals point out of its edge instead of out of its face.
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i); P.setZ(i, P.getZ(i) - 0.03); N2.push(...(y > length * 0.97 ? [0, 1, 0] : Math.abs(x) < 1e-5 ? [0, 0, 0] : [Math.sign(x), 0.1, 0])); }
    rim.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(N2), 3)); flat.userData.rim = rim;
    return flat;
  }

  //   distance  function(t): metres run on the road at t, or null while the figure hovers
  //   leap      [take-off, landing, height] in seconds and metres
  //   glance    [start, end] in seconds: a look back over the shoulder
  H.createReceiptHero = function ({ THREE, distance = () => null, leap = [1e9, 1e9 + 1, 0], glance = [1e9, 1e9 + 1] }) {
    const body = H.createMannequin({ THREE }), { object } = body, groups = (g) => g.children.filter((c) => c.isGroup);
    // The mannequin does not name its joints, but it always builds them in the same order.
    const hips = object.children[0], [spine, legL, legR, ...coat] = groups(hips), [neck, armL, armR] = groups(spine), chain = (g) => { const b = groups(g)[0]; return [g, b, groups(b)[0]]; };
    const arms = { L: chain(armL), R: chain(armR) }, legs = { L: chain(legL), R: chain(legR) };
    body.setVariant("alt");

    const ivory = new THREE.MeshStandardMaterial({ color: 0xf1ead9, roughness: 0.6, side: THREE.DoubleSide }), slate = new THREE.MeshStandardMaterial({ color: 0x3a3f50, roughness: 0.5, side: THREE.DoubleSide }), wings = {};
    [["L", 1], ["R", -1]].forEach(([n, s]) => {
      const root = new THREE.Group(), fan = []; root.position.set(s * 0.2, 1.0, -0.3); spine.add(root);
      const bone = [[0, 0], [1.1, 0.75], [1.75, 2.0], [1.95, 2.85]].map(([x, y]) => new THREE.Vector3(s * x, y, -0.1 * x)), curve = new THREE.CatmullRomCurve3(bone);
      const arm = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.085, 8), ivory); arm.castShadow = true; root.add(arm);
      const add = (count, from, to, a0, a1, l0, l1, w, z, mat, flex) => {
        for (let i = 0; i < count; i++) {
          const u = i / (count - 1), g = new THREE.Group(), m = new THREE.Mesh(feather(THREE, lerp(l0, l1, Math.sin(u * Math.PI * 0.5)), w), mat); // a: degrees from straight up, outwards
          g.position.copy(curve.getPoint(lerp(from, to, u))); g.position.z += z + i * 0.006; m.castShadow = true; g.add(m); root.add(g); fan.push({ g, a: lerp(a0, a1, u), u, flex });
        }
      };
      add(11, 0.1, 0.72, 168, 104, 1.5, 2.5, 0.5, -0.1, ivory, 5); // secondaries
      add(12, 0.7, 1, 98, -12, 2.7, 2.35, 0.44, -0.14, ivory, 7); //  primaries
      add(12, 0.1, 0.98, 156, 6, 0.85, 1.3, 0.38, 0.02, slate, 4); // a dark band over the quills
      add(11, 0.06, 0.96, 148, 20, 0.55, 0.75, 0.32, 0.1, ivory, 3);
      wings[n] = { root, fan, s };
    });

    const A = {}, state = { t: -1, pos: new THREE.Vector3(), heading: 0, anchors: {}, running: false };
    [["crown", neck, 0, 0.92, 0], ["head", neck, 0, 0.52, 0.05], ["heart", spine, 0.08, 0.92, 0.3], ["handL", arms.L[2], 0, -0.1, 0], ["handR", arms.R[2], 0, -0.1, 0], ["wristL", arms.L[2], 0, 0.1, 0], ["wristR", arms.R[2], 0, 0.1, 0],
      ["footL", legs.L[2], 0, -0.1, 0.12], ["footR", legs.R[2], 0, -0.1, 0.12], ["wingL", spine, 0.26, 1.06, -0.34], ["wingR", spine, -0.26, 1.06, -0.34]].forEach(([n, g, x, y, z]) => { A[n] = new THREE.Object3D(); A[n].position.set(x, y, z); g.add(A[n]); state.anchors[n] = new THREE.Vector3(); });

    const e = new THREE.Euler(0, 0, 0, "YXZ"), turn = (g, x, y, z) => g.quaternion.setFromEuler(e.set(x * DEG, y * DEG, z * DEG));
    const mix = (a, b, u) => Object.keys(a).reduce((o, k) => { o[k] = Array.isArray(a[k]) ? a[k].map((x, i) => lerp(x, b[k][i], u)) : lerp(a[k], b[k], u); return o; }, {});

    function set(P) { // legs give their angles in the plane of the run, so the lean of the hips is taken out again
      hips.position.y = P.high + 0.1; turn(hips, P.lean, P.yaw, P.roll); turn(spine, ...P.spine); turn(neck, ...P.head);
      [["L", 1], ["R", -1]].forEach(([n, s]) => {
        const a = P[`arm${n}`], l = P[`leg${n}`];
        turn(arms[n][0], -a[0], 0, s * a[1]); turn(arms[n][1], -a[2], 0, 0); turn(arms[n][2], 0, 0, 0);
        turn(legs[n][0], -l[0] - P.lean, -P.yaw, s * l[1] - P.roll); turn(legs[n][1], l[2], 0, 0); turn(legs[n][2], l[0] - l[2] + l[3], 0, 0);
      });
    }

    function pose(t) {
      const d = distance(t), run = d !== null && d !== undefined; let up = 0;
      if (run) {
        const [a, b, high] = leap, u = clamp((t - a) / (b - a)), fly = smooth(ramp(t, a, a + 0.2)) * (1 - smooth(ramp(t, b - 0.14, b))), look = smooth(ramp(t, glance[0], glance[0] + 0.18)) * (1 - smooth(ramp(t, glance[1] - 0.2, glance[1])));
        const P = mix(running(d), LEAP, fly); up = high * 4 * u * (1 - u);
        P.head[1] += 74 * look; P.spine[1] += 16 * look; P.head[0] += 6 * look;
        set(P); object.position.set(0, up, 0);
      } else { // hangs in the air, sees the line coming, and lifts its face to it
        const w = (k, o = 0) => Math.sin(t * k + o), see = smooth(ramp(t, 0.1, 0.62)), shiver = ramp(t, 0.7, 1.2) * Math.sin(t * 47) * 1.6, kick = smooth(ramp(t, 1.15, 1.45)) * (1 - 0.5 * smooth(ramp(t, 1.5, 1.9)));
        set({
          high: 2.9 + 0.05 * w(2.4), lean: -4, yaw: 0, roll: 1.5 * w(1.7), spine: [lerp(4, -15, see) + shiver, 3 * w(1.9), 0], head: [lerp(26, -32, see), 4 * w(1.3) + shiver, 5 * (1 - see)],
          armL: [lerp(4, -16, see) + shiver, 44 + 5 * w(2.1) + 8 * see, 22 + 12 * kick], armR: [lerp(8, -12, see), 40 + 5 * w(2.3, 1) + 8 * see + shiver, 26 + 16 * kick],
          legL: [lerp(4, 30, kick) + 3 * w(2.6), 3, lerp(12, 66, kick), 58], legR: [-6 + 4 * w(2.2, 2) - 10 * kick, 4, 20 + 5 * w(2.9) + 8 * kick, 62],
        });
        object.position.set(0, 0.32, 0);
      }
      coat.forEach((g, i) => { g.visible = !run; g.children[0].rotation.x = -(5 + 7 * Math.sin(t * 3.1 + i * 1.4) + 5 * Math.sin(t * 5.3 + i * 2.2)) * DEG; });
      Object.keys(wings).forEach((n) => {
        const { root, fan, s } = wings[n]; root.visible = !run; if (run) return;
        const beat = (lag) => Math.sin((t - lag) * 4.4 - 0.5);
        turn(root, 10, s * (8 + 5 * beat(0)), s * (1 - 3.5 * beat(0)));
        fan.forEach(({ g, a, u, flex }, i) => turn(g, -7 * beat(0.1 + u * 0.16), 0, -s * (a + flex * beat(0.08 + u * 0.22) + 1.6 * Math.sin(t * 9 + i * 1.9) + (hash(i + 3) - 0.5) * 4)));
      });
      object.rotation.set(0, 0, 0); object.updateWorldMatrix(true, true);
      state.t = t; state.pos.set(0, up, 0); state.running = run; state.phase = run ? d / CYCLE : 0; state.air = up;
      Object.keys(A).forEach((n) => A[n].getWorldPosition(state.anchors[n]));
      return state;
    }
    pose(0);
    // Where the feet come down: step n is on the road at this distance, `side` metres off its middle (+ is the left foot).
    const steps = (d) => [0, 1, 2, 3].map((back) => { const n = Math.floor((d / CYCLE) * 2) - back; return { at: (n / 2) * CYCLE + 1.04, side: n % 2 ? -0.28 : 0.28, age: d - (n / 2) * CYCLE }; });
    return { object, pose, steps, setVariant: body.setVariant, height: 5.6 };
  };
  H.receiptRun = { CYCLE, STANCE, foot, reach, running };
})();
