// Hallucinations core: time.
// Every effect in this library is a pure function of timeline time. Nothing here reads a wall clock or keeps
// state between frames, so frames can be drawn in any order and always come out the same.
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});

  // Effects step on a fixed 60 fps grid, whatever frame rate the video is rendered at.
  const FPS = 60;

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, u) => a + (b - a) * u;
  const ramp = (v, a, b) => clamp((v - a) / (b - a));
  const smooth = (u) => u * u * (3 - 2 * u);
  const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const frame = (t) => Math.round(t * FPS);
  const snap = (t) => frame(t) / FPS;

  // Seeded random numbers in [0, 1). Call it once while building a scene, never while drawing a frame.
  function mulberry32(seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  // A score is the timing sheet of a film: shots, the words inside them, and the beats of the music.
  //   duration  length in seconds
  //   bpm, beat0  beat grid; or pass onsets: [seconds] for hits measured by hand
  //   shots  [{ id, start, cut, words: [{ text, in, out, ... }], ... }], in order; every extra field is kept
  //          cut: "clean" (default) or "flash". Word times are absolute seconds; without `out` a word lasts to the cut
  function createScore({ duration, bpm = 0, beat0 = 0, onsets, shots = [] }) {
    const beats = onsets ? onsets.map(snap) : [];
    if (!onsets && bpm > 0) for (let k = Math.ceil((-beat0 * bpm) / 60); beat0 + (k * 60) / bpm < duration; k++) beats.push(snap(beat0 + (k * 60) / bpm));

    const list = shots.map((s, i) => {
      const t0 = snap(s.start), t1 = snap(i + 1 < shots.length ? shots[i + 1].start : duration);
      if (t1 <= t0) throw new Error(`Hallucinations: shot "${s.id}" ends before it starts`);
      const words = (s.words || []).map((w) => {
        const a = snap(w.in === undefined ? t0 : w.in), b = snap(w.out === undefined ? t1 : w.out);
        return { ...w, t0: a, t1: b, f0: frame(a), f1: frame(b) };
      });
      return { cut: "clean", ...s, i, t0, t1, f0: frame(t0), f1: frame(t1), words };
    });
    const last = Math.max(0, frame(duration) - 1);

    const score = {
      duration, beats, shots: list, frames: last + 1,
      shot: (id) => list.find((s) => s.id === id),
      shotAt(t) { const f = frame(t); let i = list.length - 1; while (i > 0 && list[i].f0 > f) i--; return list[i]; },
      beatsIn: (a, b) => beats.filter((x) => x >= a && x < b),
      // 1 on a beat, falling off at rate k per second.
      hit: (t, k = 11) => beats.reduce((s, b) => (t >= b - 1e-6 && t - b < 1 ? s + Math.exp(-(t - b) * k) : s), 0),
      // Everything an effect needs to know about one moment.
      at(time) {
        const f = clamp(frame(time), 0, last), t = f / FPS, shot = score.shotAt(t);
        return {
          t, f, shot, score,
          k: f - shot.f0, n: shot.f1 - shot.f0,                // frame inside the shot, length of the shot in frames
          lt: t - shot.t0, u: clamp((f - shot.f0) / (shot.f1 - shot.f0)), // seconds inside the shot, progress 0..1
          words: shot.words.filter((w) => f >= w.f0 && f < w.f1),
        };
      },
    };
    return score;
  }

  H.FPS = FPS;
  H.math = { clamp, lerp, ramp, smooth, hash, frame, snap, DEG: Math.PI / 180 };
  H.mulberry32 = mulberry32;
  H.createScore = createScore;
})(typeof window !== "undefined" ? window : globalThis);
