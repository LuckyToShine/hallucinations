// Hallucinations: cover-stage.
// The screen of a music player, built round one big square cover. The cover is a stage: the lit subject stands in it,
// printed in the inks of that cover, throws a shadow on it and may lean out of the frame over the rest of the screen.
// Every cut swaps the cover hard, and the queue on the right moves on by one. Five covers are drawn by shaders.
//
//   const cover = H.createCoverStage({ THREE, renderer, scene, size, passes, subject, type, accent: "#ffcf3f" });
//   await cover.ready;                                                       // the font of the player
//   const score = H.createScore({ duration: 3, shots: [
//     { id: "a", start: 0, cover: "sunburst", track: { title: "First Light" }, words: [{ text: "ONE" }] },
//     { id: "b", start: 1.5, cover: "moon", track: { title: "Low Tide" } },
//   ] });
//   const ctx = score.at(t), state = subject.pose(ctx.t);
//   cover.applyCamera(ctx, state, camera); lights.update(camera, state, cover.look(ctx));
//   cover.render(ctx, state, camera, post.main);
//
// Options
//   track    { title "Untitled", artist "Unknown Artist", album "", length: seconds (default: the film), start 0 }
//   accent   "#ffcf3f"     header "Now playing"     font "Inter, system-ui, sans-serif", any CSS family
//   covers   { name: cover }, your own ones, see `COVERS` below: { sky, back: GLSL, figure: GLSL, ... }, or
//            { sky, draw(g, ctx) } to paint with a 2D context in 1000 x 1000 units
// ctx.shot
//   cover    "sunburst", "contour", "blocks", "moon", "tunnel" or an own name. Default: the next one on every cut
//   track, accent  override the options. A `start` given here counts from the cut, otherwise the clock is that of the film
//   hits     frames after the cut that kick the cover. Default: the words that come in later than the cut
//   breakout true (default) lets the subject out at the top and the sides, "all" at the bottom too, false keeps it in
//   view     { anchor, az, el (degrees, a number or [from, to]), fov, tall, x, y, roll }: `tall` metres of the subject
//            fill the cover, the anchor sits at x, y (-1..1)
// Words are the lettering of the cover: behind the subject and clipped to the frame, by default along the top.
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, smooth, DEG } = H.math, { LIB, SCREEN } = H.GLSL;

  const CARD = [60, 96, 720], MID = [CARD[0] + CARD[2] / 2, CARD[1] + CARD[2] / 2]; // x, y, side in 1080-space
  const FIT = [96, 744, 124, 300];

  // ================================================================ covers
  // back(p): the print at p, 0..1000 units, y down, screen colours.
  // figure(c, l, p): the subject. c: its lit colour, l: how bright that is. Without it the subject keeps its own colours.
  // Both may use
  //   time (seconds since the cut), beat (hits so far, eased), hit (1 on a hit, falling), accent (a colour)
  //   heart and feet (where they stand), lettering (left, top, right and bottom of the words), all in units
  //   subject(p) (its picture, multiplied by alpha), mass(p) (its blurred silhouette)
  //   aa (units per pixel), edge(d) (1 where the distance d is below 0), spin(a), dotScreen, and h1 h2 vn fbm
  // Settings of a cover, all optional
  //   sky     colour of the screen round the cover          key     [width in units, colour] of a keyline round the subject
  //   shadow  [right, down, strength, 1 = hard edge]        ground  look of the lettering, as in type.draw
  //   fit     where the lettering goes, [left, right, top, bottom] in 1080-space
  //   view, look  lens, and light for createLightRig
  const COVERS = {
    // Rays from behind a sun, screen-printed in three inks.
    sunburst: {
      sky: "#8f2f1c", key: [9, "#f7e6c4"], shadow: [16, 14, 0.5, 1], ground: { ink: [0.08, 0.11, 0.21], gap: [0.20, 0.15, 0.22], open: [0.97, 0.90, 0.77] }, fit: [100, 740, 122, 262],
      view: { anchor: "heart", az: [-26, -14], el: [-10, -7], fov: 36, tall: 5, x: 0.02, y: 0.03 }, look: { key: [-0.9, 5, 1.15], fill: 0.24, rim: 0.7 },
      back: `
        const vec3 CREAM = vec3(.968, .902, .769), RED = vec3(.851, .243, .149), GOLD = vec3(.953, .639, .169), NAVY = vec3(.075, .102, .200), TEAL = vec3(.106, .400, .443);
        vec3 back(vec2 p){
          vec2 d = p - vec2(500., 560.); float r = length(d), a = (atan(d.y, d.x) + time * .05 + beat * .13) / 6.2831853;
          float ray = (abs(fract(a * 16.) - .5) - .25) * 6.2831853 / 16. * r, thin = (abs(fract(a * 16. + .5) - .5) - .035) * 6.2831853 / 16. * r;
          vec3 c = mix(CREAM, TEAL, edge(ray)); c = mix(c, GOLD, edge(thin));
          float R = 318. + 14. * hit;
          c = mix(c, NAVY, edge(r - R - 34.)); c = mix(c, CREAM, edge(r - R - 22.)); c = mix(c, GOLD, edge(r - R));
          c = mix(c, RED, dotScreen(p, 8.6 * smoothstep(-.55, 1., d.y / R), aa, 17.) * edge(r - R)); // the sun sets into a dot screen
          float hill = p.y - 868. + 60. * cos((p.x - 500.) * .0032);
          c = mix(c, CREAM, edge(-hill - 10.)); c = mix(c, NAVY, edge(-hill)); c = mix(c, GOLD, edge(abs(hill - 34.) - 3.)); c = mix(c, RED, edge(abs(hill - 50.) - 5.));
          float rim = max(abs(p.x - 500.), abs(p.y - 500.)); c = mix(c, NAVY, edge(468. - rim)); return mix(c, CREAM, edge(474. - rim));
        }`,
      figure: `
        vec3 figure(vec3 c, float l, vec2 p){
          vec3 k = mix(NAVY, RED, dotScreen(p, 13. * smoothstep(.10, .34, l), aa, 17.)); k = mix(k, RED, step(.34, l));
          k = mix(k, GOLD, dotScreen(p + 8.5, 13. * smoothstep(.42, .62, l), aa, 17.)); return mix(k, CREAM, smoothstep(.70, .72, l));
        }`,
    },
    // A map: height lines that bend round whoever stands in it, a dashed route, a survey grid.
    contour: {
      sky: "#0f5a56", shadow: [-26, 30, 0.6, 0], ground: { ink: [0.95, 0.97, 0.88], gap: [0.40, 0.60, 0.55], open: [0.02, 0.13, 0.15] },
      view: { anchor: "head", az: [34, 22], el: [4, 0], fov: 30, tall: 2.7, x: 0.2, y: 0.12 }, look: { key: [-0.8, 6, 1.05], fill: 0.22, rim: 0.9, rimColorA: 0x8ffff0, rimColorB: 0xff9b6a },
      back: `
        const vec3 DEEP = vec3(.020, .118, .137), SEA = vec3(.035, .263, .275), LAND = vec3(.118, .435, .392), PALE = vec3(.914, .957, .851), CORAL = vec3(1., .447, .322);
        float height_(vec2 p){ vec2 q = p * .0023 + vec2(time * .035 + beat * .12, 3.); return vn(q) * .62 + vn(q * 2.1 + 5.) * .26 + vn(q * 4.3 + 1.7) * .06 + mass(p) * .34; }
        vec3 back(vec2 p){
          float h = height_(p) * 22., w = max(fwidth(h), .001), band = floor(h), n = abs(fract(h + .5) - .5) / w;
          vec3 c = mix(mix(DEEP, SEA, smoothstep(4., 11., band)), LAND, smoothstep(11., 18., band));
          float major = step(abs(mod(floor(h + .5), 5.)), .1), line = smoothstep(major > .5 ? 2.1 : 1.1, major > .5 ? 1.1 : .3, n * aa / 1.4);
          c = mix(c, PALE, line * (major > .5 ? .92 : .42));
          vec2 g = abs(mod(p, 125.) - 62.5); float cross_ = max(edge(max(g.x - 1., g.y - 8.)), edge(max(g.y - 1., g.x - 8.))); c = mix(c, PALE, cross_ * .55);
          // the route
          float y = 640. + 120. * sin(p.x * .0071 + 1.) - p.x * .22, d = abs(p.y - y) / sqrt(1. + pow(.852 * cos(p.x * .0071 + 1.) - .22, 2.));
          c = mix(c, CORAL, edge(d - 5.) * step(fract((p.x + time * 34.) / 44.), .62));
          vec2 peak = p - vec2(150., 640. + 120. * sin(.0071 * 150. + 1.) - 33.); c = mix(c, DEEP, edge(length(peak) - 25.)); c = mix(c, CORAL, edge(abs(length(peak) - 17.) - 4.5)); c = mix(c, PALE, edge(length(peak) - 6.));
          // a scale along the edge
          float rim = max(abs(p.x - 500.), abs(p.y - 500.)); vec2 s = abs(p.x - 500.) > abs(p.y - 500.) ? p.yx : p;
          return mix(c, mix(DEEP, PALE, step(.5, fract(s.x / 125.))), edge(486. - rim));
        }`,
      figure: `
        vec3 figure(vec3 c, float l, vec2 p){
          float k = l * l * (3. - 2. * l); vec3 m = mix(mix(DEEP, SEA * 1.1, smoothstep(0., .3, k)), mix(LAND * 1.5, PALE, smoothstep(.45, .85, k)), smoothstep(.25, .6, k));
          m = mix(m, c, .22); float h = l * 13., w = max(fwidth(h), .02), n = abs(fract(h + .5) - .5) / w; // the light on the body has height lines too, where it changes slowly
          return mix(m, DEEP, smoothstep(1.2, .4, n * aa / 1.4) * smoothstep(.42, .16, w * 1.4 / aa) * .55);
        }`,
    },
    // Paper cut-outs on a grid of squares. Every hit turns some of them by a quarter.
    blocks: {
      sky: "#1f4a9c", key: [11, "#f3ecdd"], shadow: [26, 30, 0.42, 1], ground: { ink: [0.07, 0.07, 0.09], gap: [0.23, 0.22, 0.26], open: [0.95, 0.92, 0.86] }, fit: [82, 402, 112, 260],
      view: { anchor: "heart", az: [22, 10], el: [2, -3], fov: 34, tall: 4.6, x: 0.34, y: 0.42 }, look: { key: [0.8, 7, 1.35], fill: 0.62, rim: 0.4 },
      back: `
        const vec3 PAPER = vec3(.953, .925, .867), RED = vec3(.871, .208, .165), BLUE = vec3(.114, .306, .667), SUN = vec3(.965, .741, .133), INK = vec3(.071, .071, .090);
        vec3 paint(float n){ return n < 1. ? PAPER : n < 2. ? RED : n < 3. ? BLUE : n < 4. ? SUN : INK; }
        vec3 back(vec2 p){
          vec2 id = floor(p / 250.); float a = h2(id + 2.3), b = h2(id + 11.1), kind = floor(h2(id + 5.7) * 7.), ground = floor(a * 5.), ink = mod(ground + 1. + floor(b * 4.), 5.), d;
          float whole = floor(beat), part = fract(beat), turn = floor(b * 4.) + whole * step(.45, h2(id + 3.)) + part * step(.45, h2(id + 3.)); // whole quarters plus the one under way
          vec2 q = spin(turn * 1.5707963) * (p - id * 250. - 125.); vec3 c = paint(ground), k = paint(ink);
          vec2 o = q + 125.; float r = length(o);
          if (kind < 1.) d = r - 250.;                                                         // quarter disc
          else if (kind < 2.) d = max(length(q - vec2(-125., 0.)) - 125., -q.x - 125.);        // half disc
          else if (kind < 3.) d = length(q) - 78.;                                             // dot
          else if (kind < 4.) d = (q.x + q.y) * .7071;                                         // triangle
          else if (kind < 5.) d = abs(mod(r, 71.43) - 35.7) - 17.9;                            // quarter rings
          else if (kind < 6.) d = abs(mod(q.y + 125., 62.5) - 31.25) - 15.6;                   // stripes
          else d = max(abs(q.x), abs(q.y)) - 62.;                                              // square
          c = mix(c, k, edge(d)); if (kind > 1.5 && kind < 2.5) c = mix(c, paint(mod(ink + 2., 5.)), edge(length(q) - 34.));
          vec4 label = vec4(floor(lettering.xy / 250.), ceil(lettering.zw / 250.)); // whole squares of paper under the words
          return lettering.z > 0. && id.x >= label.x && id.y >= label.y && id.x < label.z && id.y < label.w ? PAPER : c;
        }`,
      figure: "vec3 figure(vec3 c, float l, vec2 p){ c = mix(c, c * c * (3. - 2. * c), .7); return c * mix(vec3(.80, .84, 1.06), vec3(1.02, .985, .93), l); }",
    },
    // A moon in dots over black water, the subject against the light.
    moon: {
      sky: "#24407c", shadow: [0, 0, 0, 0], ground: { ink: [0.97, 0.93, 0.78], gap: [0.48, 0.52, 0.62], open: [0.03, 0.05, 0.13] },
      view: { anchor: "heart", az: [-12, -4], el: [-3, -3], fov: 30, tall: 7.4, x: 0, y: 0.45 }, look: { key: [2.5, 6, 1.5], keyColor: 0xfff0cc, fill: 0.10, rim: 1.5, rimColorA: 0xfff0cc, rimColorB: 0x9ec0ff },
      back: `
        const vec3 NIGHT = vec3(.016, .024, .063), BLUE = vec3(.094, .212, .494), CREAM = vec3(.973, .925, .776);
        vec3 back(vec2 p){
          float sea = feet.y - 14.; vec2 d = p - vec2(500., 392.); float R = 284. + 8. * hit, r = length(d);
          vec3 c = mix(NIGHT, BLUE * .62, dotScreen(p, 6.4 * smoothstep(140., sea, p.y) + 5. * smoothstep(R + 170., R, r), aa, 15.));
          vec2 cell = floor(p / 62.), s = (cell + .2 + .6 * vec2(h2(cell), h2(cell + 7.))) * 62. - p; float n = h2(cell + 3.);
          c = mix(c, CREAM, step(.80, n) * step(R + 60., r) * edge(abs(s.x) + abs(s.y) - 1.6 - 4. * fract(n * 31.)));
          vec2 m = d / R; float dome = sqrt(max(0., 1. - dot(m, m)));                          // seas and craters, then the dots
          float lit = .42 + .62 * dome - .50 * smoothstep(.50, .66, fbm(m * 2.1 + 4.3)) + .12 * vn(m * 13.);
          vec2 e = m * 4.6, i = floor(e), f = fract(e) - .5 - .35 * (vec2(h2(i + 1.), h2(i + 9.)) - .5); float ring = length(f) / (.12 + .22 * h2(i + 4.));
          lit += .22 * smoothstep(.22, .0, abs(ring - 1.)) - .16 * smoothstep(1., .6, ring);
          vec3 moon = mix(BLUE * .55, CREAM, dotScreen(p, 9.3 * clamp(lit, .22, 1.), aa, 13.)); c = mix(c, moon, edge(r - R));
          if (p.y > sea) {                                                                     // the light on the water, one dash per row
            float y = p.y - sea, row = floor(y / 13.), step_ = floor(time * 9.), k = h1(row * 7.3 + step_ * .37), wide = (40. + 190. * sqrt(y / max(1., 1000. - sea))) * (.45 + .75 * k);
            float x = p.x - 500. - 60. * (h1(row * 3.7 + step_ * .11) - .5); c = mix(NIGHT, BLUE * .34, step(.55, fract(y / 13.)) * step(.35, h2(vec2(floor((p.x + step_ * 6.) / 70.), row))));
            float dash = edge(abs(x) - wide) * edge(abs(fract(y / 13.) - .45) * 13. - 3.6) * step(.22, h2(vec2(floor(p.x / 34.) + row * 3., step_)));
            float dark = subject(vec2(p.x + 26. * (h1(row * 5.1 + step_) - .5), 2. * sea - p.y + 22.)).a; c = mix(c, CREAM, dash * (1. - .92 * dark));
          }
          return c;
        }`,
      figure: `
        vec3 figure(vec3 c, float l, vec2 p){
          float rim = 1. - smoothstep(.45, .85, mass(p)); vec3 k = mix(NIGHT, BLUE * .8, smoothstep(.10, .42, l)); // against the light: only the edges are lit
          return mix(k, CREAM, max(smoothstep(.62, .72, l), smoothstep(.34, .46, l) * step(.35, rim)));
        }`,
    },
    // A checkerboard pulled into a tunnel.
    tunnel: {
      sky: "#5a1420", key: [12, "#0b0709"], shadow: [0, 34, 0.55, 0], ground: { ink: [1, 0.27, 0.18], gap: [0.70, 0.08, 0.09], open: [0.05, 0.02, 0.03] },
      view: { anchor: "head", az: [-30, -18], el: [16, 12], fov: 64, tall: 3.4, x: -0.08, y: 0.22 }, look: { key: [-0.75, 6, 1.1], fill: 0.2, rim: 0.7 },
      back: `
        const vec3 INK = vec3(.043, .027, .035), PAPER = vec3(.965, .945, .918), HOT = vec3(1., .271, .176), PEACH = vec3(1., .820, .639);
        vec3 back(vec2 p){
          vec2 c = vec2(560. + 36. * sin(time * .8), 420.), d = p - c; float r = length(d), a = atan(d.y, d.x), deep = log(r / 60.);
          float bend = a + .55 * sin(deep * 1.4 - time * .5) + .22 * beat, u = deep * 3.1 - time * .55 - beat * .9 + .35 * sin(a * 3.), v_ = bend / 6.2831853 * 22.;
          // distance to the nearest edge of a square, in units, so the pattern stays sharp at every size
          float du = min(fract(u), 1. - fract(u)) * r / 3.1, dv = min(fract(v_), 1. - fract(v_)) * r * 6.2831853 / 22.;
          float odd = mod(floor(u) + floor(v_), 2.), e = clamp(min(du, dv) / aa + .5, 0., 1.); vec3 k = mix(PAPER, INK, mix(.5, odd, e));
          k *= 1. - .55 * smoothstep(300., 60., r);
          float core = 74. + 16. * hit; k = mix(k, INK, edge(r - core - 13.)); return mix(k, HOT, edge(r - core));
        }`,
      figure: `
        vec3 figure(vec3 c, float l, vec2 p){
          vec3 k = mix(INK, vec3(.45, .05, .10), smoothstep(.17, .22, l)); k = mix(k, HOT, smoothstep(.30, .34, l)); k = mix(k, PEACH, smoothstep(.56, .60, l)); return mix(k, vec3(1., .97, .92), smoothstep(.80, .84, l));
        }`,
    },
  };
  const PLAIN = "vec3 figure(vec3 c, float l, vec2 p){ return c; }", PICTURE = "vec3 back(vec2 p){ return texture2D(art, vec2(p.x, 1000. - p.y) * .001).rgb; }";

  // ================================================================ shaders
  // The cover with everything on it, on transparent black. Outside its frame only the subject is drawn, where it may leave.
  const cover = ({ back = PICTURE, figure = PLAIN }) => LIB + SCREEN + `
    uniform sampler2D hero, soft, words, art; uniform vec3 card, accent, keyInk; uniform vec4 shadow, lettering; uniform vec2 heart, feet;
    uniform float time, beat, hit, aa, man, key, leaveTop, leaveLow;
    float edge(float d){ return smoothstep(.75 * aa, -.75 * aa, d); }
    mat2 spin(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
    vec2 screen(vec2 p){ vec2 s = card.xy + p * card.z * .001; return vec2(s.x, 1080. - s.y) / 1080.; }
    vec4 subject(vec2 p){ return texture2D(hero, screen(p)) * man; }
    float mass(vec2 p){ return min(texture2D(soft, screen(p)).a, 1.) * man; }
    ${back}
    ${figure}
    void main(){
      vec2 p = (P - card.xy) / card.z * 1000., b = abs(p - 500.) - 486.; float inside = edge(length(max(b, 0.)) + min(max(b.x, b.y), 0.) - 14.);
      vec3 c = inside > 0. ? back(clamp(p, 0., 1000.)) : vec3(0.);
      vec4 t = texture2D(words, v); c = c * (1. - t.a) + t.rgb;
      vec2 q = p - shadow.xy; c *= 1. - shadow.z * (shadow.w > .5 ? min(subject(q).a, 1.) : smoothstep(.04, .9, mass(q)));
      float out_ = min(p.x > 0. && p.x < 1000. ? 1. : leaveTop, p.y < 0. ? leaveTop : p.y > 1000. ? leaveLow : 1.); // may the subject be here
      vec4 h = subject(p); float a = min(h.a, 1.), rim = a;
      if (key > 0.) for (int i = 0; i < 32; i++) { float n = float(i) * (i < 24 ? .2617994 : .7853982); rim = max(rim, min(subject(p + vec2(cos(n), sin(n)) * key * (i < 24 ? 1. : .5)).a, 1.)); }
      vec3 m = tone(h.rgb / max(h.a, .002)); m = mix(keyInk, figure(m, dot(m, vec3(.3, .55, .15)), p), key > 0. ? a : 1.);
      a = rim * mix(out_ * step(min(p.x, p.y), 1e5), 1., inside);
      gl_FragColor = vec4(c * inside * (1. - a) + m * a, inside * (1. - a) + a);
    }`;

  // The screen: sky, light and shadow of the cover, the cover that has just left, the player, the cover.
  const APP = LIB + `
    uniform sampler2D art, old, glow, soft, ui; uniform vec3 card, top, was; uniform vec2 shift; uniform float grow, gone, lift, mixed, leave;
    vec3 over(vec3 c, vec4 t){ return c * (1. - t.a) + t.rgb; }
    void main(){
      vec2 s = P, mid = card.xy + card.z * .5, d = max(abs(s - mid) - card.z * .5, 0.); float far = length(d);
      vec3 c = mix(mix(was, top, mixed) * lift, vec3(.035, .035, .042), smoothstep(-.1, .92, s.y / 1080.));
      vec2 g = mid + clamp(s - mid, -card.z * .4, card.z * .4); c += texture2D(glow, vec2(g.x, 1080. - g.y) / 1080.).rgb * exp(-far / 110.) * .26 * (1. - .7 * s.y / 1080.);
      c *= 1. - .55 * exp(-max(length(max(abs(s - mid - vec2(0., 18.)) - card.z * .5 + 30., 0.)) - 30., 0.) / 26.);
      if (gone > 0.) { // the old cover flies off to the left, every row pulled out of a few of its pixels
        float row = floor(s.y / 12.), w = 24. + 150. * h1(row * 3.3); vec2 o = vec2(s.x + gone, (row + .5) * 12.); o.x = floor(o.x / w) * w + 6.;
        vec4 t = texture2D(old, vec2(o.x, 1080. - o.y) / 1080.); c = over(c, t * step(o.x, card.x + card.z));
      }
      c = over(c, texture2D(ui, v));
      c *= 1. - .5 * leave * smoothstep(.05, .9, min(texture2D(soft, v + vec2(-14., 20.) / 1080.).a, 1.)) * step(s.y, card.y + card.z);
      vec2 q = (s - mid - shift) / grow + mid;
      gl_FragColor = vec4(over(c, texture2D(art, vec2(q.x, 1080. - q.y) / 1080.)), 1.);
    }`;

  // ================================================================ effect
  function createCoverStage({ THREE, renderer, scene, size = 1080, passes, subject, type, track, accent = "#ffcf3f", header = "Now playing", font = "Inter, system-ui, sans-serif", covers } = {}) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size }), all = { ...COVERS, ...covers }, builtIn = Object.keys(COVERS), solid = X.solid(), tmp = new THREE.Vector3();
    const rgb = (css) => new THREE.Color(css).toArray(), small = Math.round(size / 9), base = { title: "Untitled", artist: "Unknown Artist", album: "", ...track };
    const rt = { hero: X.msaa(), words: X.target(), art: X.target(), old: X.target(), soft: X.target(small), glow: X.target(small), swap: X.target(small) }, THUMB = 256, tiny = X.target(THUMB, { type: "byte" });
    // Redrawn every frame. Kept on the CPU: a canvas that moves between CPU and GPU changes its edges on the way.
    const sheet = (n, units) => {
      const c = document.createElement("canvas"); c.width = c.height = n;
      const texture = new THREE.CanvasTexture(c); texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter; texture.premultiplyAlpha = true;
      const g = c.getContext("2d", { willReadFrequently: true });
      return { texture, wipe() { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, n, n); g.scale(n / units, n / units); return g; }, dispose: () => texture.dispose() };
    };
    const ui = sheet(size, 1080), paper = sheet(Math.round((size * CARD[2]) / 1080), 1000);
    const app = X.material(APP, { art: rt.art.texture, old: rt.old.texture, glow: rt.glow.texture, soft: rt.soft.texture, ui: ui.texture, card: CARD, top: [0, 0, 0], was: [0, 0, 0], shift: [0, 0], grow: 1, gone: 0, lift: 1, mixed: 1, leave: 1 }, solid);
    // The font of the player has to be there before the first frame is drawn.
    const ready = typeof document !== "undefined" && document.fonts ? Promise.all([500, 700].map((w) => document.fonts.load(`${w} 40px ${font}`))).then(() => {}, () => {}) : Promise.resolve();

    // ---- covers
    const made = {}, nameOf = (shot) => shot.cover || builtIn[shot.i % builtIn.length];
    function defOf(shot) { const name = nameOf(shot); if (!all[name]) throw new Error(`Hallucinations: no cover "${name}"`); return all[name]; }
    function printer(name) {
      return (made[name] = made[name] || X.material(cover(all[name]), { hero: rt.hero.texture, soft: rt.soft.texture, words: rt.words.texture, art: paper.texture, card: CARD, accent: [0, 0, 0], keyInk: [0, 0, 0], shadow: [0, 0, 0, 0], lettering: [0, 0, 0, 0], heart: [500, 500], feet: [500, 880], time: 0, beat: 0, hit: 0, aa: 1, man: 0, key: 0, leaveTop: 0, leaveLow: 0 }, { ...solid, extensions: { derivatives: true } }));
    }
    const hitsOf = ({ shot, n }) => (shot.hits || shot.words.map((w) => w.f0 - shot.f0)).filter((x) => x > 0 && x < n).sort((a, b) => a - b);
    // Draws a cover into `to`. man: with the subject and the words, which have been drawn before.
    function print(ctx, to, { man = 0, state, camera, card = CARD, side = size } = {}) {
      const { shot, k } = ctx, name = nameOf(shot), def = defOf(shot), hits = hitsOf(ctx), out = shot.breakout === undefined ? true : shot.breakout;
      const beat = hits.reduce((s, x) => s + (k < x ? 0 : 1 - Math.pow(1 - clamp((k - x + 1) / 9), 3)), 0), last = hits.filter((x) => x <= k).pop(), hit = last === undefined ? 0 : Math.exp(-(k - last) / 4);
      const rects = man && type ? ctx.words.map((w) => w.fit || w.zone || def.fit || FIT) : [], ends = (i, pick, from) => (rects.length ? (pick(...rects.map((q) => q[i])) - from) / 0.72 : 0);
      if (def.draw) { def.draw(paper.wipe(), ctx); paper.texture.needsUpdate = true; }
      const spot = (p) => { const [x, y] = X.project(p, camera); return [x / 1.08, y / 1.08]; }, A = state && state.anchors; // the camera looks at the cover alone, so its frame is the frame of the cover
      const low = A && [A.footL, A.footR].map(spot).sort((a, b) => b[1] - a[1])[0];
      X.pass(printer(name), to, { card, man, time: ctx.lt, beat, hit, aa: ((1000 / card[2]) * 1080) / side, accent: rgb(shot.accent || accent), key: def.key ? def.key[0] : 0, keyInk: rgb(def.key ? def.key[1] : "#000"), shadow: def.shadow || [18, 24, 0.4, 0], lettering: [ends(0, Math.min, CARD[0]), ends(2, Math.min, CARD[1]), ends(1, Math.max, CARD[0]), ends(3, Math.max, CARD[1])],
        heart: A ? spot(A.heart) : [500, 500], feet: A ? [low[0], clamp(low[1], 700, 960)] : [500, 880], leaveTop: out ? 1 : 0, leaveLow: out === "all" ? 1 : 0 });
    }
    // The print alone, small, for the queue. It never moves, so it is drawn once per shot: two shots may share a cover
    // and still differ in accent.
    const thumbs = new WeakMap();
    function thumb(shot, score) {
      if (thumbs.has(shot)) return thumbs.get(shot);
      renderer.setRenderTarget(rt.words); renderer.setClearColor(0, 0); renderer.clear();
      print({ score, shot: { ...shot, words: [], hits: [] }, t: shot.t0, f: shot.f0, k: 0, n: 60, lt: 0, u: 0, words: [] }, tiny, { card: [0, 0, 1080], side: THUMB });
      const data = new Uint8Array(THUMB * THUMB * 4), c = document.createElement("canvas"); c.width = c.height = THUMB;
      renderer.readRenderTargetPixels(tiny, 0, 0, THUMB, THUMB, data);
      const g = c.getContext("2d", { willReadFrequently: true }), image = g.createImageData(THUMB, THUMB);
      for (let y = 0; y < THUMB; y++) image.data.set(data.subarray((THUMB - 1 - y) * THUMB * 4, (THUMB - y) * THUMB * 4), y * THUMB * 4);
      g.putImageData(image, 0, 0);
      thumbs.set(shot, c);
      return c;
    }

    // ---- camera: looks at the subject as if the cover were the whole frame
    const at = (v, e, or) => (v === undefined ? or : Array.isArray(v) ? lerp(v[0], v[1], e) : v);
    function applyCamera(ctx, state, camera) {
      const V = { anchor: "heart", fov: 34, tall: 5, x: 0, y: 0, roll: 0, ...defOf(ctx.shot).view, ...ctx.shot.view }, e = 0.65 * (1 - Math.pow(1 - ctx.u, 2.2)) + 0.35 * ctx.u; // most of the travel at the cut, never at rest
      const hits = hitsOf(ctx).filter((x) => x <= ctx.k), step = hits.reduce((s, x) => s + 0.05 * (1 - Math.exp(-(ctx.k - x + 1) / 1.6)), 0), h = (at(V.tall, e) / 2) * (1 + 0.14 * (1 - e)) * (1 - step), d = h / Math.tan((V.fov * DEG) / 2);
      const az = state.heading + clamp(at(V.az, e, 0), -75, 75) * DEG, el = at(V.el, e, 0) * DEG, p = tmp.copy(state.anchors[V.anchor]);
      camera.position.set(p.x + d * Math.sin(az) * Math.cos(el), Math.max(0.2, p.y + d * Math.sin(el)), p.z + d * Math.cos(az) * Math.cos(el));
      camera.up.set(0, 1, 0); camera.lookAt(p); camera.rotateZ(at(V.roll, e, 0) * DEG);
      camera.translateX(-V.x * h); camera.translateY(-V.y * h);
      Object.assign(camera, { fov: V.fov, aspect: 1, near: 0.1, far: 200 }); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    }
    const look = (ctx) => ({ ...defOf(ctx.shot).look });

    // ---- the player, drawn in 1080-space with y down
    const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s)) % 60).padStart(2, "0")}`;
    const box = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    function drawPlayer(ctx) {
      const { shot, k, n, f, score } = ctx, g = ui.wipe(), T = { ...base, ...shot.track }, hue = shot.accent || accent, WHITE = "#ffffff", SOFT = "rgba(255,255,255,.62)", FAINT = "rgba(255,255,255,.26)";
      const write = (s, x, y, px, weight, ink, align = "left", room = 1e4) => {
        g.font = `${weight} ${px}px ${font}`; g.fillStyle = ink; g.textAlign = align;
        const wide = g.measureText(s).width; if (wide > room) g.font = `${weight} ${Math.round(px * Math.max(0.7, room / wide - 0.01))}px ${font}`; // smaller first, cut off last
        if (g.measureText(s).width > room) { while (s && g.measureText(`${s}...`).width > room) s = s.slice(0, -1); s = `${s.trimEnd()}...`; }
        g.fillText(s, x, y);
      };
      const length = T.length || score.duration, elapsed = clamp((T.start || 0) + (shot.track && shot.track.start !== undefined ? ctx.lt : ctx.t), 0, length), u = elapsed / length;

      // header: a level meter, the headline, the place in the queue
      for (let i = 0; i < 4; i++) { const h = 6 + 20 * Math.abs(Math.sin(f * (0.11 + 0.037 * i) + i * 1.9)); g.fillStyle = hue; g.fillRect(60 + i * 8, 66 - h, 5, h); }
      write(header, 104, 65, 25, 700, WHITE); write(`${String(shot.i + 1).padStart(2, "0")} / ${String(score.shots.length).padStart(2, "0")}`, 1020, 65, 25, 500, SOFT, "right");

      // the queue: five covers, the one that plays is framed
      const first = clamp(shot.i - 2, 0, Math.max(0, score.shots.length - 5)), rows = score.shots.slice(first, first + 5);
      rows.forEach((s, i) => {
        const here = s.i === shot.i, y = 96 + i * 149, grow = here ? 5 * Math.exp(-k / 3) : 0;
        g.save(); box(g, 836 - grow, y - grow, 124 + 2 * grow, 124 + 2 * grow, 10); g.clip(); g.globalAlpha = here ? 1 : s.i < shot.i ? 0.34 : 0.62; g.drawImage(thumb(s, score), 836 - grow, y - grow, 124 + 2 * grow, 124 + 2 * grow); g.restore();
        if (here) { g.strokeStyle = hue; g.lineWidth = 5; box(g, 828 - grow, y - 8 - grow, 140 + 2 * grow, 140 + 2 * grow, 17); g.stroke(); }
        write(String(s.i + 1).padStart(2, "0"), 1020, y + 70, 24, here ? 700 : 500, here ? WHITE : FAINT, "right");
      });

      write(T.title, 58, 890, 58, 700, WHITE, "left", 620); write([T.artist, T.album].filter(Boolean).join("  /  "), 60, 930, 26, 500, SOFT, "left", 620);

      // transport. "Next" is pressed three frames before a cut and springs back on it
      const icon = (x, y, z, draw) => { g.save(); g.translate(x, y); g.scale(z, z); g.fillStyle = g.strokeStyle = WHITE; g.lineJoin = g.lineCap = "round"; draw(); g.restore(); };
      const skip = () => { g.lineWidth = 6; g.beginPath(); g.moveTo(-14, -14); g.lineTo(6, 0); g.lineTo(-14, 14); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.moveTo(17, -14); g.lineTo(17, 14); g.stroke(); };
      const last = shot.i === score.shots.length - 1, press = !last && n - k <= 3 ? 0.78 : shot.i && k < 8 ? 1 + 0.28 * Math.exp(-k / 2.2) : 1;
      icon(764, 888, 1, () => { g.scale(-1, 1); skip(); }); icon(996, 888, press, skip);
      const beat = hitsOf(ctx).filter((x) => x <= k).pop(), pulse = 1 + 0.07 * Math.exp(-(k - (beat || 0)) / 2.5);
      icon(880, 888, pulse, () => { g.fillStyle = hue; box(g, -58, -38, 116, 76, 24); g.fill(); g.fillStyle = "#0c0c10"; [-15, 5].forEach((x) => { box(g, x, -17, 10, 34, 3); g.fill(); }); });

      // the scale: a tick for every 12 px, taller near the needle
      const X0 = 60 + 960 * u;
      for (let i = 0; i <= 80; i++) {
        const x = 60 + i * 12, d = (x - X0) / 30, h = (i % 10 === 0 ? 24 : i % 5 === 0 ? 17 : 10) + 15 * Math.exp(-d * d);
        g.fillStyle = x <= X0 ? hue : FAINT; g.fillRect(x - 1.5, 998 - h, 3, h);
      }
      g.fillStyle = WHITE; g.fillRect(X0 - 2, 952, 4, 50); g.beginPath(); g.moveTo(X0 - 9, 946); g.lineTo(X0 + 9, 946); g.lineTo(X0, 958); g.fill();
      write(clock(elapsed), 60, 1038, 23, 500, SOFT); write(`-${clock(length - elapsed)}`, 1020, 1038, 23, 500, SOFT, "right");
      // shuffle, repeat
      const small_ = (x, draw) => { g.save(); g.translate(x, 1030); g.strokeStyle = SOFT; g.lineWidth = 3; g.lineCap = g.lineJoin = "round"; g.beginPath(); draw(); g.stroke(); g.restore(); };
      small_(500, () => { g.moveTo(-17, 7); g.bezierCurveTo(-2, 7, -2, -7, 13, -7); g.moveTo(-17, -7); g.bezierCurveTo(-2, -7, -2, 7, 13, 7); g.moveTo(9, -12); g.lineTo(14, -7); g.lineTo(9, -2); g.moveTo(9, 2); g.lineTo(14, 7); g.lineTo(9, 12); });
      small_(580, () => { g.moveTo(-16, 1); g.lineTo(-16, -3); g.arcTo(-16, -8, -11, -8, 5); g.lineTo(13, -8); g.moveTo(8, -13); g.lineTo(13, -8); g.lineTo(8, -3); g.moveTo(16, -1); g.lineTo(16, 3); g.arcTo(16, 8, 11, 8, 5); g.lineTo(-13, 8); g.moveTo(-8, 3); g.lineTo(-13, 8); g.lineTo(-8, 13); });
      ui.texture.needsUpdate = true;
    }

    // ================================================================ frame
    function render(ctx, state, camera, target) {
      const { shot, k, n, score } = ctx, old = shot.i ? score.shots[shot.i - 1] : null, hits = hitsOf(ctx), last = hits.filter((x) => x <= k).pop(), kick = last === undefined ? 0 : Math.exp(-(k - last) / 2.4);
      X.guard(scene, () => {
        drawPlayer(ctx);
        renderer.setClearColor(0, 0); renderer.setRenderTarget(rt.words); renderer.clear();
        const gone = old && k < 4;
        if (gone) { const m = old.f1 - old.f0; print({ ...score.at(old.t1 - 1 / H.FPS), shot: old, k: m - 1, n: m }, rt.old); }

        if (type && ctx.words.length) { const { ground = "dark", fit = FIT } = defOf(shot); type.draw({ ...ctx, words: ctx.words.map((w) => (w.fit || w.zone ? w : { ...w, fit })) }, rt.words, { ground }); }
        camera.setViewOffset(CARD[2], CARD[2], -CARD[0], -CARD[1], 1080, 1080); // the lens stays that of the cover, the picture reaches to the edge of the screen
        X.layer(scene, camera, 0, rt.hero, { shadows: true });
        camera.clearViewOffset();
        X.blur(rt.hero, rt.soft, rt.swap, 1.4); X.blur(rt.soft, rt.soft, rt.swap, 0.8);
        print(ctx, rt.art, { man: 1, state, camera });
        X.blur(rt.art, rt.glow, rt.swap, 1.6); X.blur(rt.glow, rt.glow, rt.swap, 4);

        // The cut is hard. What moves is the reaction: the new cover lands large and a little to the right.
        const pull = shot.i < score.shots.length - 1 && n - k <= 3 ? [30, 14, 5][n - k - 1] : 0;
        X.pass(app, target, { top: rgb(defOf(shot).sky || "#333344"), was: rgb(old ? defOf(old).sky || "#333344" : defOf(shot).sky || "#333344"), mixed: old ? clamp((k + 1) / 4) : 1, shift: [(old ? 44 * Math.exp(-k / 1.8) : 0) - pull, 0], grow: 1 + (old ? 0.035 * Math.exp(-k / 2.1) : 0) + 0.025 * kick - pull * 0.0006,
          gone: gone ? [190, 420, 610, 760][k] : 0, lift: 0.86 + 0.18 * Math.exp(-k / 4) + 0.12 * kick, leave: shot.breakout === false ? 0 : 1 });
      });
    }
    function dispose() { ui.dispose(); paper.dispose(); if (own) X.dispose(); }
    return { ready, applyCamera, look, render, dispose };
  }

  H.createCoverStage = createCoverStage;
})(typeof window !== "undefined" ? window : globalThis);
