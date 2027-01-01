// The dance of the Last Light demo, 120 beats per minute. `at` is the moment a pose is hit; the springs in dancer.js do the rest.
// Up to FREEZE the dancer whirls into the pose the glass is made of. The statue keeps that instant, skirt and hair in mid-air,
// and the light on the floor starts again from it.
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const V = [152, 0, 34, 6], low = [14, 4, 8, 12];
  H.LAST_LIGHT_FREEZE = 2.56;
  H.LAST_LIGHT_DURATION = 15;
  H.LAST_LIGHT_KEYS = [
    { at: 0, turn: -380, armL: [70, 30, 20, 20], armR: [70, 30, 20, 20], legL: [20, 30, 90, 60, 50], legR: [3, 0, 0, 30, 46] },
    { at: 1.95, soft: 0.62, turn: -120, armL: [96, 20, 20, 20], armR: [80, 20, 20, 20], legL: [30, 20, 90, 60, 50], legR: [3, 0, 0, 30, 46] },
    // the pose of the statue
    { at: 2.4, soft: 0.8, turn: 0, hips: [0, 0, 5], chest: [-8, 4, -12], head: [-10, 16, -14], armL: V, armR: [98, 6, 16, 8], legL: [56, -14, 82, 64, 52], legR: [3, 0, 0, 26, 50] },
    // the light lets go of the pose: first the hand, then the head, then everything
    { at: 2.75, hips: [0, 0, 5], chest: [-8, 4, -12], head: [-6, -14, 16], armL: [140, 0, 78, 6], armR: [98, 6, 16, 8], legL: [56, -14, 82, 64, 52], legR: [3, 0, 0, 26, 50] },
    { at: 3.0, hips: [0, 0, 5], chest: [-8, 4, -14], head: [-4, -6, -18], armL: [158, 0, -34, 6], armR: [98, 6, 16, 8], legL: [56, -14, 82, 64, 52], legR: [3, 0, 0, 26, 50] },
    { at: 3.25, hips: [0, 0, 6], chest: [-8, 0, 10], head: [0, 0, 18], armL: [146, 0, 62, 4], armR: [60, 0, -40, 4], legL: [40, -6, 60, 60, 52], legR: [3, 0, 0, 26, 50] },
    { at: 3.5, hips: [0, 0, -10], chest: [0, 0, -16], head: [0, 0, -14], armL: [96, 0, 6, 4], armR: [150, 0, 34, 4], legL: [44, 0, 4, 30, 30], legR: [6, 10, 42, 50, 6] },
    { at: 4.0, hips: [0, 0, 0], chest: [-10, 0, 0], head: [-12, 0, 0], armL: [142, 0, 8, 2], armR: [142, 0, 8, 2], legL: [34, 0, 0, 30, 30], legR: [30, 0, 0, 30, 30] },
    { at: 4.5, hips: [0, 0, 9], chest: [-4, 0, -18], head: [0, 0, 20], armL: [52, 0, -108, 0], armR: [168, 0, 10, 0], legL: [58, 10, 118, 74, 52], legR: [2, 0, 0, 20, 40] },
    { at: 4.9, turn: 90, hips: [0, 0, 0], chest: [0, 0, 0], armL: [70, 60, 0, 90], armR: [70, 60, 0, 90], legL: [30, 20, 100, 70, 52], legR: [2, 0, 0, 20, 52] },
    { at: 5.15, turn: 300, armL: [60, 70, 0, 96], armR: [60, 70, 0, 96], legL: [30, 20, 104, 70, 52], legR: [2, 0, 0, 20, 52] },
    { at: 5.5, turn: 360, hips: [0, 0, 22], chest: [0, 0, -2], head: [0, 0, -14], armL: [112, 0, 4, 2], armR: [84, 0, 4, 2], legL: [118, 8, 2, 40, 52], legR: [2, 0, 0, 20, 30] },
    // it pulls at its feet
    { at: 6.0, turn: 360, hips: [0, 0, -14], chest: [6, 0, -30], head: [0, 0, -20], armL: [128, 0, -16, 2], armR: [66, 0, -12, 2], legL: [40, 0, 50, 50, 10], legR: [10, 0, 0, 30, 6] },
    { at: 6.25, turn: 360, hips: [0, 0, 0], chest: [20, 0, 8], head: [20, 0, 6], armL: [60, 20, 0, 50], armR: [60, 20, 0, 50], legL: [26, 10, 50, 50, 0], legR: [26, 10, 50, 50, 0] },
    { at: 6.5, turn: 360, hips: [0, 0, 16], chest: [4, 0, 32], head: [0, 0, 22], armL: [60, 0, -12, 2], armR: [132, 0, -16, 2], legL: [14, 0, 0, 30, 6], legR: [24, 0, 20, 40, 10] },
    { at: 6.85, turn: 360, hips: [14, 0, 0], chest: [40, 0, 0], head: [30, 0, 0], armL: [58, 50, 0, 110], armR: [58, 50, 0, 110], legL: [34, 34, 92, 50, 0], legR: [34, 34, 92, 50, 0] },
    // the break: a leap with everything open
    { at: 7.16, lead: 0.16, turn: 360, air: 1.5, hips: [0, 0, 0], chest: [-16, 0, 0], head: [-18, 0, 0], armL: [136, 0, 10, 0], armR: [136, 0, 10, 0], legL: [72, 0, 6, 50, 56], legR: [72, 0, 6, 50, 56], spot: [-1.7, 0] },
    { at: 7.6, lead: 0.22, turn: 360, hips: [0, 0, -6], chest: [0, 0, 14], head: [0, 0, 10], armL: [88, 0, 0, 4], armR: [124, 0, 16, 4], legL: [42, 0, 0, 30, 30], legR: [26, 20, 70, 60, 0], spot: [-0.9, 0] },
    { at: 8.0, turn: 360, hips: [0, 0, 8], chest: [-6, 0, -20], head: [-6, 0, 16], armL: [160, 0, 20, 2], armR: [44, 0, -96, 2], legL: [52, 0, 110, 74, 52], legR: [2, 0, 0, 20, 40], spot: [-0.9, 0] },
    { at: 8.5, turn: 360, hips: [0, 0, 20], chest: [0, 0, 6], head: [0, 0, -18], armL: [100, 0, 6, 2], armR: [150, 0, 26, 2], legL: [104, 0, 2, 40, 54], legR: [3, 0, 0, 20, 36], spot: [-0.9, 0.2] },
    { at: 8.85, turn: 500, armL: [76, 50, 0, 80], armR: [76, 50, 0, 80], legL: [34, 20, 100, 70, 52], legR: [2, 0, 0, 20, 52], spot: [-0.5, 0.1] },
    { at: 9.1, turn: 720, armL: [70, 60, 0, 90], armR: [70, 60, 0, 90], legL: [30, 20, 104, 70, 52], legR: [2, 0, 0, 20, 52], spot: [-0.2, 0] },
    { at: 9.5, turn: 720, hips: [0, 0, 5], chest: [-12, 0, -14], head: [-14, 0, -12], armL: [156, 0, 30, 4], armR: [102, 0, 12, 4], legL: [60, -10, 76, 64, 52], legR: [3, 0, 0, 24, 46], spot: [0, 0] },
    // it lies still at last, full length on the floor; the effect peels it up from the feet while the arms come down
    { at: 10.1, soft: 0.5, turn: 720, chest: [-4, 0, 0], head: [0, 0, 0], armL: [58, 0, 6, 4], armR: [58, 0, 6, 4], legL: [7, 0, 0, 16, 10], legR: [7, 0, 0, 16, 10], spot: [-0.2, 0] },
    { at: 11.1, soft: 0.4, turn: 720, chest: [-12, 0, 0], head: [-14, 0, 0], armL: [84, -20, 8, 4], armR: [84, -20, 8, 4], legL: [7, 0, 0, 16, 10], legR: [7, 0, 0, 16, 10], spot: [-0.2, 0] },
    { at: 11.8, soft: 0.5, turn: 720, chest: [10, 0, 0], head: [26, 0, 0], armL: [30, 6, 4, 16], armR: [30, 6, 4, 16], legL: [6, 0, 4, 16, 0], legR: [5, 0, 4, 16, 0], spot: [-0.2, 0] },
    // she is standing there
    // she is standing there, and looks at her hand
    { at: 12.25, lead: 0.3, soft: 0.5, turn: 720, hips: [0, 0, -4], chest: [-2, -6, 3], head: [13, -12, -9], armL: [15, 2, 6, 14], armR: [42, 28, -146, 22], legL: [9, 7, 10, 24, 2], legR: [4, 0, 0, 14, 0], spot: [-0.2, 0] },
    // then she lifts it to the lamp. This time the floor does what she does
    { at: 13.5, lead: 0.5, soft: 0.34, turn: 716, hips: [0, 0, 6], chest: [-9, 2, -12], head: [-16, 12, -13], armL: [34, -8, 10, 10], armR: [30, -4, 8, 10], legL: [25, 2, 2, 34, 44], legR: [3, 0, 0, 16, 0], spot: [-0.2, 0] },
    { at: 13.8, lead: 0.5, soft: 0.4, turn: 716, hips: [0, 0, 6], chest: [-9, 2, -12], head: [-16, 14, -14], armL: [156, 0, 24, 8], armR: [46, -4, 10, 8], legL: [25, 2, 2, 34, 44], legR: [3, 0, 0, 16, 0], spot: [-0.2, 0] },
  ];
})(typeof window !== "undefined" ? window : globalThis);
