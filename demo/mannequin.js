// The hero of the demo: a jointed mannequin built from code, so the repository ships no model.
// It also shows what an effect expects of a subject: { object, pose(t) -> state, setVariant(name) }.
(function () {
  const H = (window.Hallucinations = window.Hallucinations || {});
  const { clamp, smooth, DEG } = H.math;

  // Joint angles in degrees. arm: [forward, out, elbow]. leg: [forward, out, knee]. spine, head: [lean, turn, tilt], lean > 0 bows.
  // turn: degrees round the vertical, move: [x, y, z] in metres, y counted from standing on the floor.
  const REST = { spine: [0, 0, 0], head: [0, 0, 0], armL: [4, 9, 12], armR: [4, 9, 12], legL: [0, 4, 0], legR: [0, 4, 0], turn: 0, move: [0, 0, 0] };
  const POSES = {
    stand: {},
    proud: { spine: [-7, 0, 0], head: [-6, 0, 0], armL: [-14, 26, 22], armR: [-14, 26, 22], legL: [0, 9, 0], legR: [0, 9, 0] },
    command: { spine: [-6, -8, 0], head: [-3, 14, 0], armL: [6, 88, 4], armR: [-16, 22, 30], legL: [4, 10, 4], legR: [-6, 9, 0] },
    windup: { spine: [12, -34, 0], head: [-6, 30, 0], armL: [62, 14, 58], armR: [-52, 28, 104], legL: [46, 6, 58], legR: [-24, 8, 26] },
    punch: { spine: [20, 30, 0], head: [-14, -28, 0], armL: [-46, 24, 66], armR: [92, 2, 2], legL: [70, 6, 66], legR: [-38, 6, 10], move: [0, 0, 1.6] },
    kick: { spine: [-24, 0, 6], head: [14, 0, 0], armL: [14, 62, 24], armR: [-26, 54, 36], legL: [-4, 4, 6], legR: [104, 4, 4] },
    wide: { spine: [-9, 0, 0], head: [-10, 0, 0], armL: [4, 96, 6], armR: [4, 96, 6], legL: [0, 12, 0], legR: [0, 12, 0] },
    raise: { spine: [-10, 6, 0], head: [-16, 0, 0], armL: [2, 158, 8], armR: [-10, 24, 26], legL: [2, 8, 0], legR: [-8, 10, 6] },
    arch: { spine: [-30, 0, 0], head: [-26, 0, 0], armL: [-34, 66, 18], armR: [-34, 66, 18], legL: [-20, 8, 40], legR: [-34, 8, 62], move: [0, 1.1, 0] },
    bow: { spine: [14, 0, 0], head: [30, 0, 0], armL: [2, 12, 10], armR: [2, 12, 10], legL: [0, 6, 0], legR: [0, 6, 0] },
    strike: { spine: [16, 36, 0], head: [-10, -32, 0], armL: [-56, 26, 92], armR: [110, 0, 0], legL: [80, 4, 74], legR: [-50, 6, 4], move: [0, 0, 1.9] },
    lift: { spine: [-12, 0, 0], head: [12, 0, 0], armL: [-12, 44, 34], armR: [-12, 44, 34], legL: [0, 5, 0], legR: [88, 6, 92] },
    stomp: { spine: [12, 0, 0], head: [16, 0, 0], armL: [-34, 34, 18], armR: [-34, 34, 18], legL: [-14, 6, 10], legR: [30, 6, 26] },
  };
  const full = (name) => { if (!POSES[name]) throw new Error(`no pose "${name}"`); return { ...REST, ...POSES[name] }; };
  const mix = (a, b, u) => (Array.isArray(a) ? a.map((x, i) => x + (b[i] - x) * u) : a + (b - a) * u);

  // track: [[seconds, pose, seconds the move takes]], in order. The pose before the first entry is the first one.
  H.createMannequin = function ({ THREE, track = [[0, "stand", 0]] }) {
    const object = new THREE.Group(), base = [], alt = [], J = {}, A = {};
    const mat = (color, roughness, metalness = 0, more = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide }); Object.assign(m.userData, more); return m; };
    const SHELL = mat(0xc9ccd4, 0.5), JOINT = mat(0x2a2d36, 0.55, 0.3), VISOR = mat(0x07080c, 0.25, 0.4, { blank: true }), PLATE = mat(0x343a4b, 0.38, 0.55), TRIM = mat(0xe9e4d6, 0.45, 0.2), CLOTH = mat(0x191b23, 0.85);

    const joint = (name, parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); J[name] = g; return g; };
    const put = (parent, geometry, material, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1], set } = {}) => {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(...at); m.rotation.set(...turn.map((d) => d * DEG)); m.scale.set(...scale); m.castShadow = m.receiveShadow = true;
      parent.add(m); if (set) set.push(m);
      return m;
    };
    // A limb hangs from its joint: [[share of the length, radius], ...] turned round its axis. Bottom first, or the normals point inwards.
    const limb = (length, profile) => new THREE.LatheGeometry([[0, 0], ...profile, [1, 0]].reverse().map(([u, r]) => new THREE.Vector2(r, -u * length)), 28);
    const ball = (r) => new THREE.SphereGeometry(r, 28, 20);

    // Side view of a platform boot, toe to the right, pushed out to its width.
    const side = new THREE.Shape([[-0.2, -0.165], [-0.02, -0.165], [0.03, -0.1], [0.13, -0.1], [0.18, -0.165], [0.45, -0.165], [0.47, -0.1], [0.4, -0.05], [0.22, 0.01], [0.08, 0.05], [-0.16, 0.05]].map((p) => new THREE.Vector2(...p)));
    const sole = new THREE.ExtrudeGeometry(side, { depth: 0.25, bevelEnabled: false }).translate(0, 0, -0.125).rotateY(-Math.PI / 2);

    // ---- body, 5.6 m tall, facing +z, its left side at +x
    const hips = joint("hips", object, 0, 2.86, 0);
    put(hips, limb(0.52, [[0.02, 0.24], [0.3, 0.36], [0.62, 0.35], [0.95, 0.14]]), SHELL, { at: [0, 0.2, 0], scale: [1, 1, 0.72] });
    const spine = joint("spine", hips, 0, 0.16, 0);
    put(spine, ball(0.235), JOINT, { at: [0, 0.14, 0], scale: [1, 1.15, 0.72] });
    put(spine, limb(1.18, [[0.02, 0.18], [0.1, 0.42], [0.26, 0.54], [0.5, 0.47], [0.82, 0.3], [0.98, 0.2]]), SHELL, { at: [0, 1.4, 0], scale: [1, 1, 0.62] });
    const neck = joint("head", spine, 0, 1.42, 0);
    put(neck, limb(0.36, [[0.05, 0.11], [0.95, 0.15]]), JOINT, { at: [0, 0.24, 0] });
    put(neck, limb(0.78, [[0.03, 0.12], [0.18, 0.25], [0.42, 0.29], [0.7, 0.23], [0.94, 0.11]]), SHELL, { at: [0, 0.92, 0.02], scale: [0.94, 1, 1.05] });
    put(neck, ball(1), VISOR, { at: [0, 0.53, 0.2], scale: [0.185, 0.235, 0.135] });

    [["L", 1], ["R", -1]].forEach(([n, s]) => {
      const sh = joint(`arm${n}`, spine, s * 0.62, 1.16, 0);
      put(sh, ball(0.17), JOINT);
      put(sh, limb(0.98, [[0.04, 0.13], [0.2, 0.165], [0.7, 0.115], [0.97, 0.08]]), SHELL, { at: [0, -0.02, 0] });
      const el = joint(`elbow${n}`, sh, 0, -1.02, 0);
      put(el, ball(0.105), JOINT);
      put(el, limb(0.86, [[0.04, 0.09], [0.24, 0.125], [0.8, 0.07], [0.97, 0.06]]), SHELL, { at: [0, -0.03, 0] });
      const hand = joint(`hand${n}`, el, 0, -0.96, 0);
      put(hand, limb(0.34, [[0.05, 0.06], [0.4, 0.105], [0.95, 0.05]]), JOINT, { at: [0, 0.08, 0], scale: [0.62, 1, 1] });

      const hp = joint(`leg${n}`, hips, s * 0.24, -0.1, 0);
      put(hp, ball(0.18), JOINT);
      put(hp, limb(1.32, [[0.03, 0.17], [0.2, 0.215], [0.7, 0.145], [0.97, 0.1]]), SHELL, { at: [0, -0.04, 0] });
      const kn = joint(`knee${n}`, hp, 0, -1.38, 0);
      put(kn, ball(0.125), JOINT);
      put(kn, limb(1.14, [[0.03, 0.11], [0.26, 0.155], [0.76, 0.085], [0.97, 0.07]]), SHELL, { at: [0, -0.03, 0] });
      const foot = joint(`foot${n}`, kn, 0, -1.2, 0);
      put(foot, ball(0.095), JOINT);
      put(foot, ball(1), SHELL, { at: [0, -0.09, 0.15], scale: [0.115, 0.075, 0.29], set: base });

      // the second outfit: pauldrons, gauntlets, high platform boots
      put(sh, new THREE.ConeGeometry(0.36, 0.62, 5, 1), PLATE, { at: [s * 0.13, 0.1, 0], turn: [0, 18, -s * 62], scale: [1, 1, 0.8], set: alt });
      put(el, new THREE.CylinderGeometry(0.2, 0.11, 0.6, 7, 1, true), PLATE, { at: [0, -0.42, 0], set: alt });
      put(el, new THREE.TorusGeometry(0.2, 0.026, 8, 28), TRIM, { at: [0, -0.12, 0], turn: [90, 0, 0], set: alt });
      put(kn, new THREE.CylinderGeometry(0.21, 0.125, 0.98, 7, 1, true), PLATE, { at: [0, -0.6, 0], set: alt });
      put(kn, new THREE.TorusGeometry(0.21, 0.026, 8, 28), TRIM, { at: [0, -0.12, 0], turn: [90, 0, 0], set: alt });
      put(foot, sole, PLATE, { set: alt });
    });
    // a fin over the helmet, a collar and a coat of long blades
    put(neck, new THREE.TorusGeometry(0.3, 0.075, 4, 24, Math.PI * 0.95), TRIM, { at: [0, 0.62, -0.05], turn: [0, 90, 0], scale: [1.05, 1.2, 0.42], set: alt });
    put(spine, new THREE.CylinderGeometry(0.44, 0.24, 0.32, 9, 1, true, Math.PI * 0.28, Math.PI * 1.44), PLATE, { at: [0, 1.52, 0], set: alt });
    put(hips, new THREE.TorusGeometry(0.36, 0.045, 8, 32), TRIM, { at: [0, 0.16, 0], turn: [90, 0, 0], scale: [1, 0.74, 1], set: alt });
    const blades = [];
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Group(), a = (42 + (276 * i) / 8) * DEG; // open at the front
      g.position.set(Math.sin(a) * 0.36, 0.1, Math.cos(a) * 0.27); g.rotation.y = a; hips.add(g); blades.push(g);
      put(g, new THREE.CylinderGeometry(0.17, 0.31, 1.7, 4, 1, true, -0.62, 1.24), i % 2 ? CLOTH : PLATE, { at: [0, -0.85, -0.12], set: alt });
    }

    const state = { t: -1, pos: new THREE.Vector3(), heading: 0, anchors: {} };
    [["crown", neck, 0, 0.92, 0.02], ["head", neck, 0, 0.52, 0.05], ["heart", spine, 0.08, 0.92, 0.3], ["handL", J.handL, 0, -0.1, 0], ["handR", J.handR, 0, -0.1, 0], ["wristL", J.handL, 0, 0.1, 0], ["wristR", J.handR, 0, 0.1, 0],
      ["elbowL", J.elbowL, 0, 0, 0], ["elbowR", J.elbowR, 0, 0, 0], ["kneeL", J.kneeL, 0, 0, 0], ["kneeR", J.kneeR, 0, 0, 0],
      ["footL", J.footL, 0, -0.1, 0.12], ["footR", J.footR, 0, -0.1, 0.12]].forEach(([n, parent, x, y, z]) => { A[n] = new THREE.Object3D(); A[n].position.set(x, y, z); parent.add(A[n]); state.anchors[n] = new THREE.Vector3(); });

    const e = new THREE.Euler();
    const turnTo = (g, x, y, z) => g.quaternion.setFromEuler(e.set(x * DEG, y * DEG, z * DEG));
    // The body at time t. Always the same for the same t: call it as often as you like, in any order.
    function pose(t) {
      let i = track.length - 1; while (i > 0 && track[i][0] > t + 1e-6) i--;
      const [t0, name, dur] = track[i], to = full(name), from = full(track[Math.max(0, i - 1)][1]), u = dur > 0 ? clamp((t - t0) / dur) : 1, k = smooth(1 - Math.pow(1 - u, 1.8)), P = {};
      Object.keys(REST).forEach((n) => { P[n] = mix(from[n], to[n], k); });
      const air = P.move[1];
      object.position.set(P.move[0], 0, P.move[2]); object.rotation.set(0, P.turn * DEG, 0);
      turnTo(J.spine, ...P.spine); turnTo(J.head, ...P.head);
      [["L", 1], ["R", -1]].forEach(([n, s]) => {
        const arm = P[`arm${n}`], leg = P[`leg${n}`];
        turnTo(J[`arm${n}`], -arm[0], 0, s * arm[1]); turnTo(J[`elbow${n}`], -arm[2], 0, 0);
        turnTo(J[`leg${n}`], -leg[0], 0, s * leg[1]); turnTo(J[`knee${n}`], leg[2], 0, 0); turnTo(J[`foot${n}`], leg[0] - leg[2] > 60 ? 20 : leg[0] - leg[2], 0, 0);
      });
      const lean = (P.legL[0] + P.legR[0]) * 0.18; blades.forEach((b, n) => { b.children[0].rotation.x = -(6 + Math.abs(lean) + 5 * Math.sin(t * 2.6 + n * 1.3)) * DEG; });
      object.updateMatrixWorld(true);
      // Whatever the legs do, the lower foot stands on the floor.
      const floor = Math.min(A.footL.getWorldPosition(state.pos).y, A.footR.getWorldPosition(state.pos).y);
      object.position.y = air + 0.16 - floor; object.updateMatrixWorld(true);
      state.t = t; state.pos.set(object.position.x, air, object.position.z); state.heading = P.turn * DEG;
      Object.keys(A).forEach((n) => A[n].getWorldPosition(state.anchors[n]));
      return state;
    }
    function setVariant(name) { base.forEach((m) => { m.visible = name === "base"; }); alt.forEach((m) => { m.visible = name !== "base"; }); }
    setVariant("alt"); pose(0);
    return { object, pose, setVariant, height: 5.6 };
  };
})();
