// Hallucinations effect: flame dissolve.
// Fire eats a finished picture and burns out to pure black. With a word or a mask the fire catches in its letters first,
// climbs through them, eats outwards from their edges, and the letters are the last thing to go out. The fire is ink, not
// smoke: marbled threads, hard licking edges, a few embers. It is computed in the shader, there is no sprite sheet.
//
// H.createFlameDissolve({ THREE, renderer, size = 1080, passes, colors = "blue", seed = 1 })
//   .apply(target, { u, f, dir, colors, word, rect, mask, seed })
//       u      0..1. 0 changes nothing, 1 is exact black
//       f      frame number; it moves the flames, so the same f and u always give the same fire
//       dir    "up" (default) | "down" | "left" | "right": the way the fire travels
//              "out": away from the letters, or from the middle of the frame when there is no mask
//       colors "blue" | "ember" | [four colours [r, g, b], from cold to hot]
//       word   catches first; rect: [left, right, top, bottom] in 1080-space, the letters are stretched to it
//       mask   the same with a texture of your own that covers the frame: white catches first
//   .render(ctx, target)   apply() timed by the shot. ctx.shot.burn: { from: 0, frames, ...options of apply }
//       from   first frame of the fire, counted from the start of the shot
//       frames length; default: to the end of the shot. Its last frame and all after it are black
//
//   const fire = H.createFlameDissolve({ THREE, renderer, size, passes });
//   // shot: { id: "end", start: 5, burn: { from: 40, frames: 26, word: "END", rect: [48, 1032, 256, 976] } }
//   effect.render(ctx, state, camera, post.main);
//   fire.render(ctx, post.main);              // on every frame: it does nothing outside the burn
//   post.finish();
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, ramp } = H.math;
  const { LIB } = H.GLSL;

  const RAMPS = {
    blue: [[0.012, 0.03, 0.3], [0.02, 0.2, 0.98], [0.1, 0.74, 1], [0.9, 1, 1]],
    ember: [[0.2, 0.008, 0.012], [0.86, 0.09, 0.015], [1, 0.5, 0.05], [1, 0.95, 0.74]],
  };
  const WAYS = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0], out: [0, 1] };

  const FIRE = LIB + `
    uniform sampler2D pic, ink, far; uniform vec2 ax, reach; uniform vec4 at; uniform float f, seed, masked, radial; uniform vec3 c1, c2, c3, c4;
    // at: how far fire (x: outside, y: in the letters) and black (z, w) have come, 0..1. reach: where the letters begin and end along the way.
    vec3 heat(float h){
      vec3 c = mix(vec3(0.), c1, smoothstep(0., .16, h)); c = mix(c, c2, smoothstep(.12, .36, h)); c = mix(c, c3, smoothstep(.34, .62, h)); return mix(c, c4, smoothstep(.62, .98, h)); }
    float ridge(float x){ return 1. - abs(2. * x - 1.); }
    // Tongues: noise drawn out along the way of the fire and running with it. About -.5 .. .5.
    float tongues(vec2 q, float t, float n){
      float bend = fbm(vec2(q.x * 5. + n, q.y * 3. - t * 2.)) * 1.6;
      return fbm(vec2(q.x * 8. + bend + n * 3., q.y * 2.4 - t * 4.2)) * .75 + ridge(fbm(vec2(q.x * 19. + bend * 2. - n, q.y * 5. - t * 8.))) * .4 - .62; }
    void main(){
      vec2 side = vec2(ax.y, -ax.x), p = v - .5, q = vec2(dot(p, side), dot(p, ax)); float t = f * .078;
      // Two sizes of curl bend everything: the first sways the sheet of fire, the second frays its edges.
      vec2 a = vec2(fbm(vec2(q.x * 6. + seed, q.y * 4. - t * 3.)), fbm(vec2(q.x * 6. + 9., q.y * 4. - t * 3. + seed))) - .5;
      vec2 b = vec2(fbm(vec2(q.x * 21. + a.x * 9., q.y * 13. - t * 7.)), fbm(vec2(q.x * 21. + 5., q.y * 13. - t * 7. + a.y * 9.))) - .5;
      vec2 s = q + a * vec2(.030, .045) + b * vec2(.012, .022), w = .5 + s.x * side + s.y * ax;
      float m = masked * smoothstep(.4, .6, texture2D(ink, w).r), along = s.y / (abs(ax.x) + abs(ax.y)) + .5;
      float way = masked > .5 ? mix(texture2D(far, w).r, along, radial > .5 ? 0. : .3) : radial > .5 ? length(s) * 1.42 : along;
      way = mix(way, clamp((along - reach.x) / (reach.y - reach.x), 0., 1.), m);
      // Level sets: positive where the front has passed, larger the longer ago.
      float wide = mix(.30, .17, max(m, masked * .25)), lick = tongues(s, t, seed), gnaw = tongues(s + 3.7, t * .7, seed + 4.);
      float on_ = mix(-wide, 1. + wide, mix(at.x, at.y, m)) - way + lick * wide * 1.6, out_ = mix(-wide, 1. + wide, mix(at.z, at.w, m)) - way + gnaw * wide * 1.6;
      float burning = smoothstep(0., .006, on_), black = smoothstep(-.003, .003, out_), age = clamp(on_ * 1.8, 0., 1.), dying = smoothstep(-.20, 0., out_);

      // Inside the fire: threads that run with it, marbled by bending one noise with another.
      vec2 g = vec2(q.x * 9. + a.x * 1.8, q.y * 2.2 - t * 4.2); vec2 bent = vec2(fbm(g + seed), fbm(g + 5.2)) - .5;
      float slow = fbm(g + bent * vec2(1.3, .3)), fine = fbm(vec2(q.x * 28. + a.x * 4. + bent.x * 5., q.y * 4.6 - t * 9.)), body = slow * .6 + fine * .4;
      float vein = ridge(fbm(vec2(q.x * 6. + slow * 2.2, q.y * 1.5 - t * 5.)));
      float h = (.30 + .44 * smoothstep(0., .30, age)) * (.10 + 1.05 * smoothstep(.28, .72, body) + .5 * smoothstep(.74, .97, vein)) * (1. - .16 * smoothstep(.6, 1., age));
      h += .55 * exp(-on_ * 55.) * smoothstep(.35, .65, fine) + .22 * m;                       // the front itself is hot, and so are the letters
      h -= dying * dying * (.25 + 1.9 * smoothstep(.62, .30, body));                             // starved: holes open in it before the black arrives
      h += .8 * exp(-abs(out_) * 70.) * smoothstep(.45, .7, fine);
      h = clamp(h, 0., 1.) * burning;

      // Light and hot air run ahead of the front; behind it the picture chars.
      float near = smoothstep(-.22, 0., on_) * (1. - burning); vec2 shake = near * b.x * .02 * ax;
      vec3 c = texture2D(pic, v + shake).rgb, tint = mix(c3, vec3(1.), .5);
      c = mix(c * (1. + .22 * near) + c2 * near * near * .14, c * tint * exp(-age * mix(9., 3., m)) * (1. - dying), burning);
      // Embers fly ahead of the fire.
      vec2 e = vec2(q.x * 34. + a.x * 3., q.y * 15. - f * .62), id = floor(e); e.y += h1(id.x + seed) * 9.; id = floor(e);
      float spark = step(.94, h2(id + 3. + seed)) * smoothstep(.20, .08, length((fract(e) - .5) * vec2(1., .42))) * smoothstep(-.30, -.05, on_) * (1. - dying);
      c = 1. - (1. - clamp(c, 0., 1.)) * (1. - heat(h)) * (1. - mix(c3, c4, .3) * spark);
      gl_FragColor = vec4(c * (1. - black), 1.);
    }`;

  const N = 270; // side of the distance field: one cell is 4 pixels in 1080-space

  function createFlameDissolve({ THREE, renderer, size = 1080, passes, colors = "blue", seed = 1 }) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size }), was = X.target(), blank = X.canvas(4, 4, () => {}), masks = new Map();
    const fire = X.material(FIRE, { pic: was.texture, ink: blank, far: blank, ax: [0, 1], reach: [0, 1], at: [0, 0, 0, 0], f: 0, seed: 1, masked: 0, radial: 0, c1: [0, 0, 0], c2: [0, 0, 0], c3: [0, 0, 0], c4: [0, 0, 0] }, X.solid());
    let small, via;

    function letters(word, [x0, x1, y0, y1]) {
      const b = H.Type.bits(word), w = (x1 - x0) / b.w, h = (y1 - y0) / b.h;
      return X.canvas(1080, 1080, (g) => b.cell.forEach((on, i) => { if (on) g.fillRect(x0 + (i % b.w) * w, y1 - (Math.floor(i / b.w) + 1) * h, w + 0.5, h + 0.5); }));
    }
    // How far every point is from the mask, 0..1 of the farthest one, and where the mask lies in the frame.
    function field(ink) {
      small = small || X.target(N, { type: "byte" }); via = via || X.target(N);
      X.copy(ink, small);
      const px = new Uint8Array(N * N * 4), far = new Float32Array(N * N).fill(1e6), D = Math.SQRT2, box = [1, 0, 1, 0]; let most = 1;
      renderer.readRenderTargetPixels(small, 0, 0, N, N, px);
      for (let i = 0; i < far.length; i++) if (px[i * 4] > 127) { const x = (i % N) / N, y = Math.floor(i / N) / N; far[i] = 0; box[0] = Math.min(box[0], x); box[1] = Math.max(box[1], x); box[2] = Math.min(box[2], y); box[3] = Math.max(box[3], y); }
      const step = (o, x, y, d) => { if (x >= 0 && x < N && y >= 0 && y < N) far[o] = Math.min(far[o], far[y * N + x] + d); };
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = y * N + x; step(o, x - 1, y, 1); step(o, x, y - 1, 1); step(o, x - 1, y - 1, D); step(o, x + 1, y - 1, D); }
      for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) { const o = y * N + x; step(o, x + 1, y, 1); step(o, x, y + 1, 1); step(o, x + 1, y + 1, D); step(o, x - 1, y + 1, D); }
      far.forEach((d) => { if (d < 1e6) most = Math.max(most, d); });
      far.forEach((d, i) => { px.fill(Math.min(255, (d / most) * 255), i * 4, i * 4 + 4); });
      const raw = new THREE.DataTexture(px, N, N, THREE.RGBAFormat), out = X.target(N); raw.needsUpdate = true;
      X.copy(raw, out); X.blur(out, out, via, 1); // eight bits are steps; blurred they are a slope again
      raw.dispose();
      return { ink, far: out.texture, box };
    }
    function maskOf({ mask, word, rect = [60, 1020, 300, 780] }) {
      const key = mask || (word ? `${word} ${rect}` : ""); if (!key) return null;
      if (!masks.has(key)) masks.set(key, field(mask || letters(word, rect)));
      return masks.get(key);
    }

    function apply(target, { u = 0, f = 0, dir = "up", colors: inks = colors, seed: s = seed, ...source } = {}) {
      if (u <= 0) return;
      const C = Array.isArray(inks) ? inks : RAMPS[inks], ax = WAYS[dir];
      if (!C || !ax) throw new Error(`Hallucinations: unknown ${C ? "direction" : "colours"} "${C ? dir : inks}"`);
      X.guard(null, () => {
        if (u >= 1) { X.copy(blank, target); return; } // a clear alone would not reach the texture of a multisampled target
        const M = maskOf(source), early = (x) => 1 - Math.pow(1 - x, 1.5), [x0, x1, y0, y1] = M ? M.box : [0, 1, 0, 1];
        const reach = ax[0] ? (ax[0] > 0 ? [x0, x1] : [1 - x1, 1 - x0]) : ax[1] > 0 ? [y0, y1] : [1 - y1, 1 - y0];
        // The letters burn from the first frame to the last; the frame round them catches later and is out before them.
        const at = [early(ramp(u, M ? 0.14 : 0, 0.6)), early(ramp(u, 0, 0.36)), ramp(u, M ? 0.42 : 0.4, M ? 0.86 : 1), ramp(u, 0.6, 1)];
        X.copy(target, was);
        X.pass(fire, target, { ink: M ? M.ink : blank, far: M ? M.far : blank, ax, reach: [reach[0], Math.max(reach[0] + 0.05, reach[1])], at, f, seed: s, masked: +!!M, radial: +(dir === "out"), c1: C[0], c2: C[1], c3: C[2], c4: C[3] });
      });
    }
    function render(ctx, target) {
      const { from = 0, frames, ...options } = ctx.shot.burn || {}, n = ctx.k - from;
      if (!ctx.shot.burn || n < 0) return;
      apply(target, { f: ctx.f, ...options, u: clamp((n + 1) / (frames || ctx.n - from)) });
    }
    return { apply, render, dispose() { if (own) X.dispose(); } };
  }

  H.createFlameDissolve = createFlameDissolve;
})(typeof window !== "undefined" ? window : globalThis);
