// The hero of the Shadow First demo: a figure in a wide hat and a split coat, drawn by code. It is the pointer of a sundial.
// It keeps the contract of every subject here, { object, pose(t) -> state }, and pose(t) really can be asked for any second:
// the coat, the one thing that swings, is worked out from where the hips were a moment before t, not from the last frame.
(function () {
  const H = (window.Hallucinations = window.Hallucinations || {});
  const { clamp, lerp, smooth, DEG } = H.math;

  // Joint angles in degrees. arm: [forward, out, elbow]. leg: [forward, out, knee]. spine, head: [lean, turn, tilt], lean > 0 bows.
  // turn: degrees round the vertical. move: [x, y, z] in metres, y counted from standing. hat: 0 on the head, 1 in the right hand.
  const REST = { spine: [0, 0, 0], head: [0, 0, 0], armL: [2, 9, 10], armR: [2, 9, 10], legL: [0, 4, 0], legR: [0, 4, 0], turn: 0, move: [0, 0, 0], hat: 0 };

  const EASES = {
    smooth,
    out: (u) => 1 - Math.pow(1 - u, 3),
    in: (u) => u * u,
    even: (u) => u,
    snap: (u) => 1 + 2.3 * Math.pow(u - 1, 3) + 1.3 * Math.pow(u - 1, 2), // runs a little past the pose and comes back
  };
  const mix = (a, b, u) => (Array.isArray(a) ? a.map((x, i) => x + (b[i] - x) * u) : a + (b - a) * u);

  // poses: { name: { any fields of REST } }. track: [[seconds, pose, seconds the move takes, ease]], in order.
  H.createGnomon = function ({ THREE, poses = {}, track = [[0, "stand", 0]] }) {
    const POSES = { stand: {}, ...poses };
    const full = (name) => { if (!POSES[name]) throw new Error(`no pose "${name}"`); return { ...REST, ...POSES[name] }; };
    const keys = track.map(([t, name, dur = 0, ease = "snap"], i) => ({ t, dur, ease: EASES[ease], to: full(name), from: full(track[Math.max(0, i - 1)][1]) }));

    const object = new THREE.Group(), rig = new THREE.Group(), J = {}, A = {}; object.add(rig);
    const mat = (color, more = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide }); Object.assign(m.userData, more); return m; };
    const WHITE = mat(0xffffff), COAT = mat(0xe8e8e8), BLACK = mat(0x101010), MARK = mat(0x000000, { mark: true });

    const joint = (name, parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); J[name] = g; return g; };
    const put = (parent, geometry, material, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1] } = {}) => {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(...at); m.rotation.set(...turn.map((d) => d * DEG)); m.scale.set(...scale); m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    // A solid of revolution hanging from its joint: [[share of the length, radius], ...], top first.
    const limb = (length, profile, n = 32) => new THREE.LatheGeometry([[0, 0], ...profile, [1, 0]].reverse().map(([u, r]) => new THREE.Vector2(r, -u * length)), n);
    const ball = (r) => new THREE.SphereGeometry(r, 28, 20);

    // ---- body, 5.3 m to the crown and 5.75 with the hat, facing +z, its left side at +x
    const hips = joint("hips", rig, 0, 2.86, 0);
    put(hips, limb(0.56, [[0.02, 0.26], [0.3, 0.35], [0.62, 0.35], [0.95, 0.16]]), BLACK, { at: [0, 0.2, 0], scale: [1, 1, 0.74] });
    const spine = joint("spine", hips, 0, 0.1, 0);
    put(spine, limb(1.5, [[0.01, 0.2], [0.06, 0.4], [0.17, 0.57], [0.36, 0.5], [0.66, 0.335], [0.84, 0.36], [0.985, 0.43]]), COAT, { at: [0, 1.44, 0], scale: [1, 1, 0.64] });
    put(spine, limb(0.16, [[0.02, 0.348], [0.98, 0.352]]), BLACK, { at: [0, 0.5, 0], scale: [1, 1, 0.65] }); // belt
    put(spine, new THREE.BoxGeometry(0.15, 0.17, 0.05), WHITE, { at: [0, 0.42, 0.225] });
    [0.72, 0.9, 1.08].forEach((y, i) => put(spine, ball(0.036), BLACK, { at: [0.0, y, [0.245, 0.285, 0.318][i]] }));
    put(spine, new THREE.CylinderGeometry(0.32, 0.22, 0.3, 24, 1, true, Math.PI * 0.2, Math.PI * 1.6), BLACK, { at: [0, 1.53, -0.02], scale: [1, 1, 0.85] }); // collar, open at the throat

    const neck = joint("head", spine, 0, 1.44, 0);
    put(neck, limb(0.4, [[0.05, 0.11], [0.95, 0.14]]), BLACK, { at: [0, 0.24, 0] });
    put(neck, limb(0.82, [[0.03, 0.12], [0.18, 0.25], [0.42, 0.285], [0.7, 0.22], [0.94, 0.09]]), WHITE, { at: [0, 0.94, 0.02], scale: [0.92, 1, 1.04] });
    put(neck, new THREE.BoxGeometry(0.052, 0.5, 0.06), MARK, { at: [0, 0.52, 0.272], turn: [6, 0, 0] }); // one upright line for a face: the hand of a dial
    const hat = new THREE.Group(); object.add(hat); // placed in the world on every pose
    put(hat, new THREE.LatheGeometry([[0, 0], [0.29, 0], [0.53, -0.045], [0.565, -0.02], [0.53, 0.01], [0.3, 0.05], [0.285, 0.34], [0.25, 0.395], [0, 0.43]].map((p) => new THREE.Vector2(...p)), 44), COAT);
    put(hat, limb(0.11, [[0.02, 0.303], [0.98, 0.313]]), BLACK, { at: [0, 0.15, 0] });
    const onHead = new THREE.Object3D(), inHand = new THREE.Object3D();
    onHead.position.set(0, 0.74, 0); onHead.rotation.set(-5 * DEG, 0, -5 * DEG); neck.add(onHead);

    // Side view of a heeled boot, toe to the right.
    const boot = new THREE.Shape([[-0.17, -0.165], [-0.02, -0.165], [0.02, -0.11], [0.15, -0.13], [0.43, -0.165], [0.49, -0.13], [0.42, -0.06], [0.22, 0.0], [0.1, 0.09], [-0.13, 0.09]].map((p) => new THREE.Vector2(...p)));
    const shoe = new THREE.ExtrudeGeometry(boot, { depth: 0.17, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 2 }).translate(0, 0, -0.085).rotateY(-Math.PI / 2);

    [["L", 1], ["R", -1]].forEach(([n, s]) => {
      const sh = joint(`arm${n}`, spine, s * 0.6, 1.16, 0);
      put(sh, ball(0.19), COAT);
      put(sh, limb(1.02, [[0.04, 0.16], [0.2, 0.18], [0.7, 0.13], [0.97, 0.11]]), COAT, { at: [0, 0, 0] });
      const el = joint(`elbow${n}`, sh, 0, -1.0, 0);
      put(el, ball(0.115), COAT);
      put(el, limb(0.74, [[0.04, 0.11], [0.3, 0.13], [0.85, 0.17], [0.97, 0.18]]), COAT, { at: [0, 0, 0] });
      put(el, limb(0.13, [[0.02, 0.19], [0.98, 0.195]]), BLACK, { at: [0, -0.62, 0] }); // cuff
      const hand = joint(`hand${n}`, el, 0, -0.86, 0);
      put(hand, limb(0.24, [[0.05, 0.075], [0.45, 0.1], [0.95, 0.08]]), BLACK, { at: [0, 0.1, 0], scale: [0.55, 1, 1] });
      [[-0.066, 0.25, -7], [-0.022, 0.29, -2], [0.022, 0.28, 2], [0.066, 0.23, 8]].forEach(([z, l, a]) => put(hand, limb(l, [[0.04, 0.024], [0.9, 0.019]], 8), BLACK, { at: [0, -0.1, z], turn: [-a, 0, 0] }));
      put(hand, limb(0.2, [[0.04, 0.028], [0.9, 0.02]], 8), BLACK, { at: [0, 0.02, 0.07], turn: [-42, 0, 0] });

      const hp = joint(`leg${n}`, hips, s * 0.22, -0.1, 0);
      put(hp, ball(0.19), BLACK);
      put(hp, limb(1.42, [[0.02, 0.18], [0.2, 0.215], [0.7, 0.14], [0.97, 0.11]]), BLACK, { at: [0, 0, 0] });
      const kn = joint(`knee${n}`, hp, 0, -1.38, 0);
      put(kn, ball(0.125), BLACK);
      put(kn, limb(1.2, [[0.03, 0.115], [0.24, 0.155], [0.76, 0.09], [0.97, 0.085]]), WHITE, { at: [0, 0, 0] }); // tall pale boot
      put(kn, limb(0.1, [[0.02, 0.17], [0.98, 0.165]]), BLACK, { at: [0, -0.16, 0] });
      const foot = joint(`foot${n}`, kn, 0, -1.2, 0);
      put(foot, shoe, WHITE);
      put(foot, new THREE.BoxGeometry(0.21, 0.035, 0.34), BLACK, { at: [0, -0.16, 0.3] });
    });
    inHand.position.set(0, -0.34, 0.06); inHand.rotation.set(-90 * DEG, 0, 0); J.handR.add(inHand);

    // ---- the coat: two panels that start at the belt and hang open at the front and split at the back
    const ROWS = 9, COLS = 7, LONG = 1.95, coats = [[34, 172], [188, 326]].map(([a, b]) => {
      const g = new THREE.BufferGeometry(), index = [];
      for (let j = 0; j < ROWS - 1; j++) for (let i = 0; i < COLS - 1; i++) { const k = j * COLS + i; index.push(k, k + COLS, k + 1, k + 1, k + COLS, k + COLS + 1); }
      g.setIndex(index); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ROWS * COLS * 3), 3)); g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(ROWS * COLS * 3), 3));
      const m = new THREE.Mesh(g, COAT); m.frustumCulled = false; object.add(m);
      return { g, angles: Array.from({ length: COLS }, (_, i) => lerp(a, b, i / (COLS - 1)) * DEG) };
    });

    const state = { t: -1, pos: new THREE.Vector3(), heading: 0, anchors: {} };
    [["crown", neck, 0, 0.94, 0.02], ["head", neck, 0, 0.52, 0.05], ["heart", spine, 0.08, 0.98, 0.3], ["handL", J.handL, 0, -0.1, 0], ["handR", J.handR, 0, -0.1, 0], ["wristL", J.handL, 0, 0.1, 0], ["wristR", J.handR, 0, 0.1, 0],
      ["elbowL", J.elbowL, 0, 0, 0], ["elbowR", J.elbowR, 0, 0, 0], ["kneeL", J.kneeL, 0, 0, 0], ["kneeR", J.kneeR, 0, 0, 0],
      ["footL", J.footL, 0, -0.1, 0.12], ["footR", J.footR, 0, -0.1, 0.12]].forEach(([n, parent, x, y, z]) => { A[n] = new THREE.Object3D(); A[n].position.set(x, y, z); parent.add(A[n]); state.anchors[n] = new THREE.Vector3(); });
    const touch = ["L", "R"].map((n) => [-0.17, 0.45].map((z) => { const o = new THREE.Object3D(); o.position.set(0, -0.18, z); J[`foot${n}`].add(o); return o; })).flat(); // heel and toe

    const e = new THREE.Euler(), w = new THREE.Vector3(), q = new THREE.Quaternion(), past = Array.from({ length: ROWS }, () => new THREE.Matrix4());
    const turnTo = (g, x, y, z) => g.quaternion.setFromEuler(e.set(x * DEG, y * DEG, z * DEG));

    function bones(t) {
      let i = keys.length - 1; while (i > 0 && keys[i].t > t + 1e-6) i--;
      const k = keys[i], u = k.dur > 0 ? k.ease(clamp((t - k.t) / k.dur)) : 1, P = {};
      Object.keys(REST).forEach((n) => { P[n] = mix(k.from[n], k.to[n], u); });
      rig.position.set(P.move[0], 0, P.move[2]); rig.rotation.set(0, P.turn * DEG, 0);
      turnTo(J.spine, ...P.spine); turnTo(J.head, ...P.head);
      [["L", 1], ["R", -1]].forEach(([n, s]) => {
        const arm = P[`arm${n}`], leg = P[`leg${n}`];
        turnTo(J[`arm${n}`], -arm[0], 0, s * arm[1]); turnTo(J[`elbow${n}`], -arm[2], 0, 0);
        turnTo(J[`leg${n}`], -leg[0], 0, s * leg[1]); turnTo(J[`knee${n}`], leg[2], 0, 0);
        const level = leg[0] - leg[2]; turnTo(J[`foot${n}`], clamp(level, -52, 24), 0, -s * clamp(leg[1], -8, 30));
      });
      rig.updateMatrixWorld(true);
      // Whatever the legs do, the lowest heel or toe stands on the floor; move[1] lifts it off.
      const floor = Math.min(...touch.map((o) => o.getWorldPosition(w).y));
      rig.position.y = Math.max(0, P.move[1]) - floor; rig.updateMatrixWorld(true);
      return P;
    }

    const at = new THREE.Vector3(), now = new THREE.Vector3(), old = new THREE.Vector3(), radial = new THREE.Vector3(), step = new THREE.Vector3();
    function hang() {
      coats.forEach(({ g, angles }) => {
        const p = g.attributes.position;
        angles.forEach((a, i) => {
          const sx = Math.sin(a), cz = Math.cos(a);
          now.set(sx * 0.37, 0.12, cz * 0.28).applyMatrix4(past[0]); at.copy(now); p.setXYZ(i, at.x, at.y, at.z);
          for (let j = 1; j < ROWS; j++) { // every row follows where the belt was a little earlier
            const d = j / (ROWS - 1);
            old.set(sx * 0.37, 0.12, cz * 0.28).applyMatrix4(past[j]);
            radial.set(sx, 0, cz).transformDirection(past[j]); radial.y *= 0.5;
            step.set(0, -1, 0).addScaledVector(radial, 0.16 + 0.1 * d + 0.05 * Math.sin(a * 5)).addScaledVector(w.copy(old).sub(now), 1.5);
            step.normalize().multiplyScalar(LONG / (ROWS - 1));
            at.add(step); if (at.y < 0.06) at.y = 0.06;
            p.setXYZ(j * COLS + i, at.x, at.y, at.z);
          }
        });
        p.needsUpdate = true; g.computeVertexNormals(); g.attributes.normal.needsUpdate = true;
      });
    }

    function pose(t) {
      for (let j = ROWS - 1; j > 0; j--) { bones(t - j * 0.021); past[j].copy(J.hips.matrixWorld); }
      const P = bones(t); past[0].copy(J.hips.matrixWorld);
      hang();
      // The hat changes hands on an arc.
      onHead.matrixWorld.decompose(hat.position, hat.quaternion, w);
      if (P.hat > 0) { const u = clamp(P.hat); inHand.matrixWorld.decompose(at, q, w); hat.position.lerp(at, u); hat.quaternion.slerp(q, u); hat.position.y += Math.sin(u * Math.PI) * 0.5; }
      object.updateMatrixWorld(true);
      state.t = t; state.pos.set(rig.position.x, Math.max(0, P.move[1]), rig.position.z); state.heading = P.turn * DEG;
      Object.keys(A).forEach((n) => A[n].getWorldPosition(state.anchors[n]));
      return state;
    }
    pose(0);
    return { object, pose, height: 5.75 };
  };
})();
