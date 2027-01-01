// Hallucinations: final-receipt.
// A figure is burned line by line into a thermal receipt that itemizes the scene, and then has to run on its own bill. Paper,
// thermal black and ember on till green. Six scenes that follow each other well:
//   burn    the figure hangs in the air in front of a sky of barcodes. A hot print line comes down through it: below the line it is
//           solid, above it there is only paper with its picture, scanned at the very moment the line went through
//   items   the print head up close: dots, rows, heat banding, a feed that slips, and one line of the bill after the other
//   road    the paper has become a road. The figure, now a thermal print itself, runs on it while the road burns up behind it
//   loop    the same road stands up into a loop
//   total   the last two lines are printed in front of its feet, as large as they get
//   stub    the picture of the shot before it is torn in two and turns into print. Between the halves hangs the customer copy
// Everything is 16:9 or any other shape: this effect has its own targets and its own final pass, so it does not use H.createPost.
//
//   const receipt = H.createFinalReceipt({ THREE, renderer, scene, width, height, passes, subject, score, feed: [[0, "figure"], [2.5, "feet"]] });
//   const ctx = score.at(t), state = subject.pose(ctx.t);
//   receipt.applyCamera(ctx, state, camera); receipt.render(ctx, state, camera, null);      // null is the canvas
//
// Options
//   width, height   size of the canvas in pixels. passes: made with size: height
//   score, subject  the whole film, because the scan of the figure is made while building. The subject hangs at the origin while
//                   receipt.distance(ctx) is null and runs towards +z while it is a number. subject.steps(distance), optional,
//                   says where its feet press the paper. Anchors wingL and wingR, optional, trail two strips of paper on the road
//   colors          { field "#12b06c" sky, bars "#0b8a55", deep "#043d2b", paper "#f6f0e2", ink "#17141d", ember "#ff6a1a", stripe "#ff3d8b" }
//   bill, road, stub   lists of printed lines, top first. A line is one of
//                   { text, size: [across, down], align 0..1, invert, after }   size in dots per font pixel, after: blank rows
//                   { rule: "dash" | "solid" | "double" }, { bars: rows }, { space: rows }, { figure: true }
//                   id names a line for `feed`, at puts it at a row (bill, stub) or at a distance in metres (road)
//                   The bill and the stub are 384 dots wide, the road 192 double dots
//   feed            [[seconds, row or id, rows more], ...]: how far the bill is printed. "figure" and "feet" are the ends of the picture
// ctx.shot
//   receipt  "burn" (default), "items", "road", "loop", "total" or "stub"
//   run      road, loop, total: [metres at the cut, metres per second at the cut, metres per second at the end]. 0 is the foot of
//            the loop, which is 58 m long
//   burn     road, loop: [start, end] metres between the heels and the fire, leave it out for none
//   print    total: [[seconds into the shot, metres], ...]: how far the ink has come
//   view     { az, el, roll, fov (degrees), h (half the height of the frame in metres), x, y (metres, where the lens looks), on }
//            Every value is a number or [start, end]. on: "line" follows the print line, "figure" (default) stays with the figure
//   kicks    [frames after the cut] at which the camera is hit
//   tear     stub: frames the tear takes, by default 9
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, ramp, smooth, hash, DEG } = H.math, { LIB, VS } = H.GLSL;

  const DOT = 1 / 64, HALF = 3.42, COLS = 384; // metres per dot, half the width of the paper in metres, dots across
  const TOP = 9.2, FIGURE = 608, LOOP = 9, DRIFT = 8.4, ROAD0 = -20; // height where the picture starts, its rows, radius and side step of the loop, distance of row 0 of the road
  const GAP = { space: 10 };

  const BILL = [
    { text: "FALLEN GOODS", size: [2, 4], align: 0.5, after: 14 }, { text: "OPEN UNTIL YOU ARE NOT", size: [1, 2], align: 0.5, after: 12 }, { text: "TILL 03  CLERK: NOBODY", size: [1, 1], align: 0.5, after: 10 }, { rule: "dash" },
    { figure: true, id: "figure" },
    { rule: "double", after: 20 },
    { text: "1 PROMISE", size: [3, 4], after: 12 }, { text: "VOID", size: [3, 3], align: 1, invert: true, after: 16, id: "one" }, { rule: "dash", after: 18 },
    { text: "2 WINGS", size: [3, 4], after: 12 }, { text: "NO REFUND", size: [3, 3], align: 1, invert: true, after: 16, id: "two" }, { rule: "dash", after: 18 },
    { text: "1 HEART", size: [3, 4], after: 12 }, { text: "OPEN BOX", size: [3, 3], align: 1, invert: true, after: 16, id: "three" }, { rule: "dash", after: 18 },
    { bars: 90, after: 200 },
  ];
  const item = (a, b) => [{ text: a, size: [2, 4], after: 12 }, { text: b, size: [2, 3], align: 1, invert: true, after: 14 }, { rule: "dash", after: 16 }];
  const ROAD = [
    ...item("1 SHADOW", "INCLUDED"), ...item("9 LIVES", "8 USED"), ...item("3 WISHES", "EXPIRED"), { bars: 60, after: 16 }, ...item("1 SOUL", "AS IS"), ...item("7 SINS", "BUY 6"), ...item("1 EXIT", "SOLD OUT"), { bars: 60, after: 16 },
    ...item("206 BONE", "BY WGHT"), ...item("1 NAME", "WORN"), ...item("2 KNEES", "NO STAIR"), ...item("1 HOME", "RETURNED"), { bars: 60, after: 16 }, ...item("4 ACES", "MISSING"), ...item("1 SHADOW", "INCLUDED"), ...item("9 LIVES", "8 USED"),
    { text: "1 EXIT", size: [2, 4], after: 12, at: 72 }, { text: "SOLD OUT", size: [2, 3], align: 1, invert: true, after: 14 }, { rule: "dash", after: 16 }, { bars: 50, after: 16 }, ...item("1 SHADOW", "INCLUDED"),
    { rule: "double", after: 14 }, { text: "SUBTOTAL", size: [2, 4], after: 12 }, { text: "TOO MUCH", size: [2, 4], align: 1, invert: true, after: 14 },
    { rule: "double", at: 97.6, after: 20 }, { text: "TOTAL", size: [3, 5], align: 0.5, after: 24 }, { text: "YOU", size: [5, 7], align: 0.5, id: "you" },
  ];
  const STUB = [
    { space: 26 }, { figure: true, id: "figure" }, { rule: "double", after: 16 }, { text: "TOTAL YOU", size: [3, 4], align: 0.5, after: 14, id: "total" }, { text: "PAID IN FULL", size: [2, 2], align: 0.5, invert: true, after: 16, id: "paid" },
    { text: "THANK YOU FOR FALLING", size: [1, 2], align: 0.5, after: 18, id: "thanks" }, { bars: 46, id: "bars" },
  ];

  // ================================================================ shaders
  const COMMON = LIB.replace("varying vec2 v;", "").replace(/#define P .*/, "") + `
    float bayer2(vec2 a){ a = floor(a); return fract(a.x * .5 + a.y * a.y * .75); }
    float bayer(vec2 a){ return bayer2(a * .25) * .0625 + bayer2(a * .5) * .25 + bayer2(a) + .0078; }`;

  // The sky: a barcode all the way round, so large that only a few bars fit in the frame.
  const SKY = COMMON + `
    varying vec2 v; uniform sampler2D code; uniform mat4 inv; uniform vec3 eye, field, bars, deep, ember; uniform float turn, heat, haze; uniform vec2 hot; uniform float aspect;
    void main(){
      vec4 w = inv * vec4(v * 2. - 1., 1., 1.); vec3 d = normalize(w.xyz / w.w - eye);
      float az = .5 - atan(d.x, d.z) / 6.2831853 + turn, e = d.y;
      float b = texture2D(code, vec2(az * 3., .7)).r, near = texture2D(code, vec2(az * 1. + .31, .7)).r;
      float foot = smoothstep(-.42, -.40, e), num = e < -.43 && e > -.60 ? texture2D(code, vec2(az * 3., (e + .60) / .17 * .25)).r : 0.;
      vec3 c = mix(field, bars, clamp(b * foot * .85 + num * .8, 0., 1.)); c = mix(c, bars * .86, near * foot * .5);
      c = mix(c, deep, smoothstep(.15, 1.25, length((v - .5) * vec2(aspect, 1.))) * haze);
      vec2 q = (v - hot) * vec2(aspect, 1.); float hk = heat * (.55 * exp(-abs(q.y) * 10.) * exp(-abs(q.x) * 1.1) + .22 * exp(-dot(q, q) * 2.5)); c = mix(c, ember * 1.05, clamp(hk, 0., 1.));
      gl_FragColor = vec4(c, 1.);
    }`;

  // Paper. A strip that follows a line in space: s metres along it, x metres across, n the side with the print.
  const PAPER_VS = `
    attribute vec3 along, face; attribute vec2 at; uniform float time, amp, cup, halfW; uniform vec3 calm; uniform vec4 dent[3];
    varying vec2 sx; varying vec3 vN, vT, vW;
    float lift(float s, float x){
      float a = amp * smoothstep(calm.y, calm.z, abs(s - calm.x)), h = a * (.62 * sin(s * .55 - time * 4.2) + .3 * sin(s * 1.3 + time * 2.7 + x * .5) + .16 * x * sin(s * .8 - time * 3.1));
      h += cup * x * x / (halfW * halfW);
      for (int i = 0; i < 3; i++) { vec2 d = vec2(s, x) - dent[i].xy; h -= dent[i].z * exp(-dot(d, d) / dent[i].w); }
      return h;
    }
    void main(){
      float s = at.x, x = at.y * halfW, e = .06, h = lift(s, x); vec3 side = cross(face, along);
      vec3 n = normalize(face - along * (lift(s + e, x) - lift(s - e, x)) / (2. * e) - side * (lift(s, x + e) - lift(s, x - e)) / (2. * e));
      vec4 w = modelMatrix * vec4(position + side * x + face * h, 1.);
      sx = vec2(s, x); vN = mat3(modelMatrix) * n; vT = mat3(modelMatrix) * along; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const PAPER_FS = COMMON + `
    varying vec2 sx; varying vec3 vN, vT, vW;
    uniform sampler2D near, far, shade; uniform vec4 sheet; uniform vec3 paper, ink, ember, stripe, sun, field, haze; uniform mat4 shadeM;
    uniform float halfW, row0, line, glow, fire, smear, dark, pinkAt, tick, dots, micro; uniform vec2 ends;
    float bit(vec2 c){ vec2 t = floor(c / sheet.w) + .5; return t.x < 0. || t.x > sheet.z ? 0. : texture2D(near, vec2((t.x + sheet.x * .125) / sheet.x, 1. - t.y / sheet.y)).r; }
    float soft(vec2 c, float b){ vec2 t = c / sheet.w; return t.x < 0. || t.x > sheet.z ? 0. : texture2D(far, vec2((t.x + sheet.x * .125) / sheet.x, 1. - t.y / sheet.y), b).r; }
    float saw(float x, float n){ return abs(fract(x * n) - .5) * 2.; }
    void main(){
      float s = sx.x, x = sx.y, teeth = saw(x, 4.2) * .11 + .03 * vn(vec2(x * 9., 3.));
      if (s < ends.x + teeth || s > ends.y - teeth) discard;
      vec2 c = vec2((x / halfW * 3.42 + 3.) * dots, (s - row0) * dots), fw = fwidth(c); float w = max(fw.x, fw.y);
      float row = floor(c.y), feed = floor(c.y / 24.), slip = h1(feed * 1.37);
      if (c.y > line) discard;
      vec3 V = normalize(cameraPosition - vW), N = normalize(vN); float front = step(0., dot(N, V)); vec3 n = front > .5 ? N : -N;

      // ---- print: one dot per element of the head, one row per step of the feed
      vec2 j = c + vec2((h1(feed * 3.1) - .5) * .9, 0.); // the paper walks a little sideways
      float soften = smoothstep(.34, .9, w), d1 = bit(j);
      vec2 q = abs(fract(j) - .5) * vec2(1.04, .94); float r = pow(pow(q.x, 3.2) + pow(q.y, 3.2), .3125), aa = clamp(w * .7, .02, .5);
      float dot1 = d1 * smoothstep(.525 + aa, .525 - aa, r);
      float flat1 = soft(j, 0.);
      if (smear > 0.) { flat1 = 0.; for (int i = 0; i < 5; i++) flat1 += soft(j + vec2(0., (float(i) - 2.) * .25 * smear * dots), 0.) * .2; soften = max(soften, step(.6, w)); }
      float m = mix(dot1, flat1 * .93, soften);
      float heat = soft(j - vec2(0., 7.), 2.5), load = h1(row * 1.71), band = .5 + .5 * sin(row * .3927 + slip * 2.); // rows come out uneven, and the gear shows every 16
      float density = .80 + .16 * heat - .16 * load * (1. - soften) - .13 * band;
      float col1 = floor(j.x); density *= (1. - .72 * step(abs(col1 - 131.), .5) - .3 * step(abs(col1 - 290.), .5)) * (1. - .25 * vn(vec2(j.x * .05, row * .012)));
      density *= 1. - .85 * step(slip, .17) * (1. - smoothstep(.5, 1.3, mod(c.y, 24.))) * (1. - soften); // a slipped step leaves a white hairline
      float ghost = .035 * soft(j - vec2(0., 13.), 4.);

      vec3 P = paper * (.985 + .03 * vn(vec2(x * 21., s * 21.))) - .012 * band * (1. - soften);
      float edge = abs(x) / halfW * 3.42, pk = smoothstep(pinkAt, pinkAt + 1.5, s) * smoothstep(3.0, 3.06, edge + .05 * vn(vec2(s * 3., 7.)) + .03 * sin(s * 11.)) * (.82 + .18 * load);
      P = mix(P, stripe, pk);
      float since = line - c.y; // rows since this one was hot
      vec3 K = mix(vec3(.24, .19, .30), ink, clamp(density, 0., 1.)) ;
      K = mix(K, ember * 1.9, glow * exp(-since * .055)); P += ember * glow * (.55 * exp(-since * .09) + .22 * exp(-since * .018));
      vec3 C = mix(P, K, clamp(m * (.35 + .65 * smoothstep(-.1, .55, density)) + ghost, 0., 1.) * dark);
      if (front < .5) C = mix(paper * .93, field, .10) * (1. - .09 * flat1) ; // the back is blank, and the print shows through

      // ---- light: a sun, a soft gloss, and the shadow of the figure, which is printed too
      float lam = dot(n, sun); C *= .83 + .21 * smoothstep(-.6, .95, lam) + .04 * front;
      C += .16 * pow(max(dot(n, normalize(sun + V)), 0.), 38.) * vec3(1., 1., .96);
      if (front > .5 && micro < .5) {
        vec4 z = shadeM * vec4(vW, 1.); vec2 uv = z.xy * .5 + .5;
        if (abs(z.x) < .98 && abs(z.y) < .98 && abs(z.z) < 1.) {
          float a = texture2D(shade, uv).a, on = smoothstep(bayer(floor(c / 2.)) - .08, bayer(floor(c / 2.)) + .08, a * .74); on = mix(on, a * .74, smoothstep(.5, 1.1, w * .5)) * step(.03, a);
          C = mix(C, ink, on * .88);
        }
      }

      // ---- fire: thermal paper turns black before it burns
      if (fire > -900.) {
        float n1 = fbm(vec2(x * 1.3, s * 1.3 + 4.)) - .5, n2 = vn(vec2(x * 7., s * 7.)) - .5, f = s - fire + n1 * 1.5 + n2 * .22;
        if (f < 0.) discard;
        float char1 = smoothstep(2.9, .35, f + .35 * n2); char1 = mix(char1, step(bayer(floor(c / 2.)), char1 * 1.02), .75 * (1. - smoothstep(.5, 1.1, w * .5)));
        C = mix(C, ink * .8, char1); C += ember * (3.1 * exp(-f * 17.) + .75 * exp(-f * 2.6) * (.6 + .4 * vn(vec2(x * 5., s * 5. - tick * .2))));
      }
      float away = length(vW - cameraPosition); C = mix(C, haze, smoothstep(34., 120., away) * .82);
      gl_FragColor = vec4(C, 1.);
    }`;

  // The figure keeps its own materials. These lines are added to the end of them.
  const SOLID_TAIL = `
    vec3 C = pow(max(gl_FragColor.rgb, 0.), vec3(.4545)); float below = rCut - rW.y;
    C += rEmber * (1.9 * exp(-below * 16.) + .62 * exp(-below * 2.1) * (.35 + .65 * max(normal.y, 0.)));
    if (rCap > .5 && !gl_FrontFacing) C = mix(C, rEmber * (1.25 + 1.2 * exp(-below * 5.)), exp(-below * 1.5) * rHeat);
    if (rPrint > .5) { // a thermal print of itself
      float lum = dot(C, vec3(.3, .55, .15)), rim = pow(1. - abs(normal.z), 2.) * max(dot(normal, rFire.xyz), 0.) * rFire.w;
      float b = bayer((gl_FragCoord.xy - rAnchor) / rCell), on = step(b, smoothstep(.16, .78, lum));
      C = mix(rInk, rPaper * (.9 + .12 * lum), on); C = mix(C, rEmber * 1.5, step(b, rim * 1.5));
    }
    gl_FragColor = vec4(C, 1.);`;
  const HULL_VS = "uniform vec2 px; varying vec3 rW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); rW = w.xyz; vec4 p = projectionMatrix * viewMatrix * w; vec2 n = (projectionMatrix * viewMatrix * vec4(mat3(modelMatrix) * normal, 0.)).xy; float l = length(n); if (l > 1e-5) p.xy += n / l * px * p.w; gl_Position = p; }";
  const HULL_FS = "uniform float rCut; uniform vec3 rInk; varying vec3 rW; void main(){ if (rW.y > rCut) discard; gl_FragColor = vec4(rInk, 1.); }";

  const HEAD_VS = "varying vec3 w, n; varying vec2 u; void main(){ vec4 q = modelMatrix * vec4(position, 1.); w = q.xyz; n = mat3(modelMatrix) * normal; u = uv; gl_Position = projectionMatrix * viewMatrix * q; }";
  const HEAD_FS = COMMON + `
    varying vec3 w, n; varying vec2 u; uniform vec3 ember, stripe, field; uniform float level, lamp;
    void main(){
      vec3 V = normalize(cameraPosition - w), N = normalize(n); float up = max(N.y, 0.), d = level - w.y;
      vec3 c = vec3(.085, .082, .105) * (.55 + .8 * max(dot(N, normalize(vec3(-.4, .7, .6))), 0.)) + field * .22 * pow(1. - max(dot(N, V), 0.), 3.);
      c += vec3(.05) * step(.5, N.z) * (smoothstep(.02, .0, abs(d - .42)) + smoothstep(.02, 0., abs(d - 1.12)));
      c += ember * (.55 * up * exp(-abs(w.z) * 3.4) + .16 * exp(-d * 6.)) * (1. - smoothstep(2.7, 3.9, abs(w.x)));
      if (w.z > .79 && w.z < .81 && d < .23) c = mix(vec3(.50, .54, .56), vec3(.93, .96, .97), smoothstep(.2, -.05, d)) * (.72 + .28 * sin(w.x * 1.7 + 1.)) + ember * .22 * exp(-d * 9.);
      vec2 b = vec2(w.x + 3.72, d - .24); float k = step(max(abs(b.x), abs(b.y)), .07); if (N.z > .5) c = mix(c, stripe * (.35 + 1.5 * lamp), k);
      for (int i = 0; i < 9; i++) { vec2 g = vec2(w.x - 2.9 - float(i) * .12, d - .24); if (N.z > .5) c *= 1. - .7 * step(abs(g.x), .025) * step(abs(g.y), .1); }
      gl_FragColor = vec4(c, 1.);
    }`;
  // The row of heating elements: each one glows while its dot is printed.
  const ELEMENTS = COMMON + `
    varying vec3 w, n; varying vec2 u; uniform sampler2D near; uniform vec4 sheet; uniform vec3 ember; uniform float line, wide;
    void main(){
      float x = u.x * 384., row = floor(line) + 1.5, b = texture2D(near, vec2((floor(x) + .5 + 64.) / sheet.x, 1. - row / sheet.y)).r, e = abs(fract(x) - .5), aa = clamp(fwidth(x), .0, .5);
      float y = abs(u.y - .5) * 2., core = smoothstep(.16, .08, y), cell = mix(smoothstep(.5, .36, e), 1., smoothstep(.2, .5, aa));
      float ends = smoothstep(0., .01, u.x) * smoothstep(1., .99, u.x);
      vec3 c = ember * (core * cell * (1.2 + 2.4 * b) + (1. - y) * (1. - y) * .5) * ends;
      gl_FragColor = vec4(c, max(core, (1. - y) * (1. - y) * .5) * ends);
    }`;
  const SPARK_VS = "attribute vec4 tint; varying vec4 c; varying vec2 q; attribute vec2 corner; void main(){ c = tint; q = corner; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }";
  const SPARK_FS = "varying vec4 c; varying vec2 q; void main(){ if (c.a <= 0.) discard; gl_FragColor = c; }";

  // The last pass. With `torn` there is a second picture: the shot before, which is ripped, printed and pulled apart.
  const FINAL = COMMON + `
    varying vec2 v; uniform sampler2D tex, glow, torn; uniform vec2 res; uniform float bloom, tick, open, ripped, spread; uniform vec3 paper, ink, ember;
    vec3 roll(vec3 c){ float m = max(c.r, max(c.g, c.b)); return m > 1. ? c / m + (1. - c / m) * (1. - exp(-(m - 1.) * .3)) * vec3(1., 1., .5) : max(c, 0.); }
    float zig(float s){ return (abs(fract(s / 30.) - .5) - .25) * 30. + (vn(vec2(s * .012, 1.)) - .5) * 70. + (vn(vec2(s * .11, 5.)) - .5) * 9.; }
    vec3 print(vec2 p){
      vec2 u = vec2(p.x / (1080. * res.x / res.y), 1. - p.y / 1080.); vec3 c = roll(texture2D(torn, u).rgb); float g = dot(c, vec3(.34, .5, .16)), s = 4.;
      vec2 k = p / s, f = fract(k) - .5; float b = bayer(floor(k)), dot1 = (1. - step(b * .9 + .05, smoothstep(.50, .84, g))) * smoothstep(.72, .6, length(f)); // one bit, four pixels
      return mix(paper * (.97 + .03 * vn(p * .3)), ink * (1. + .6 * h1(floor(k.y))), dot1);
    }
    void main(){
      vec2 p = vec2(v.x * 1080. * res.x / res.y, 1080. - v.y * 1080.); vec3 c = texture2D(tex, v).rgb; vec3 b = texture2D(glow, v).rgb;
      float halo = clamp(max(b.r, b.g) * 1.3, 0., 1.); c = roll(c * (1. - .75 * halo) + b * bloom);
      if (open >= 0.) {
        vec2 mid = vec2(540. * res.x / res.y, 540.), A = normalize(vec2(-.27, 1.)), B = vec2(A.y, -A.x); float shade = 1.; vec4 over = vec4(0.);
        for (int i = 0; i < 2; i++) {
          float side = i == 0 ? -1. : 1.; vec2 d = p - mid; float s = dot(d, A) + 620., o = max(0., ripped - s) * open + spread;
          vec2 q = p - B * side * o + A * side * spread * .10; d = q - mid; s = dot(d, A) + 620.; float e = (dot(d, B) - zig(s)) * side, cut = step(s, ripped), lip = 7. + 10. * vn(vec2(s * .09, side * 9.)); // e > 0: inside this half
          float core = i == 0 ? lip : 2.;
          if (cut < .5) { if (e > 0.) over = vec4(roll(texture2D(torn, vec2(q.x / (2. * mid.x), 1. - q.y / 1080.)).rgb), 1.); continue; }
          if (e > 0.) { vec3 k = print(q); float burnt = exp(-max(ripped - s, 0.) * .02); k += ember * burnt * .5; k *= 1. - .22 * exp(-e / 26.) + .10 * exp(-pow((e - 46.) / 22., 2.)); over = vec4(k, 1.); }
          else if (e > -core) over = vec4(paper * (1.02 - .12 * vn(q * .5)), 1.);
          else shade *= 1. - .5 * exp(-(-e - core) / 34.) * step(.5, spread + o);
        }
        c = mix(c * shade, over.rgb, over.a);
      }
      vec2 z = (v - .5) * vec2(res.x / res.y, 1.); c *= 1. - .16 * smoothstep(.5, 1.15, length(z));
      c += (h2(floor(p) + fract(tick * .618) * 917.) - .5) * .022;
      gl_FragColor = vec4(c, 1.);
    }`;
  const BRIGHT = "varying vec2 v; uniform sampler2D tex; uniform vec2 px; void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) { vec2 o = vec2(i == 0 || i == 2 ? -1. : 1., i < 2 ? -1. : 1.); c += min(texture2D(tex, v + o * px).rgb, vec3(4.)); } c *= .25; float m = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(1.02, 1.7, m), 1.); }";
  const SUM = "varying vec2 v; uniform sampler2D a, b; void main(){ gl_FragColor = vec4(texture2D(a, v).rgb * .6 + texture2D(b, v).rgb * .75, 1.); }";

  // ================================================================ run
  // Metres on the road at a moment of a shot, or null off the road.
  function distance({ shot, lt }) { if (!shot.run) return null; const [s, a, b = a] = shot.run, n = shot.t1 - shot.t0; return s + a * lt + ((b - a) * lt * lt) / (2 * n); }

  // ================================================================ effect
  function createFinalReceipt({ THREE, renderer, scene, width, height, passes, subject, score, colors, bill = BILL, road = ROAD, stub = STUB, feed = [[0, "figure"], [2.5, "feet"]] } = {}) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size: height }), aspect = width / height, owned = [], keep = (x) => { owned.push(x); return x; };
    const css = { field: "#12b06c", bars: "#0b8a55", deep: "#043d2b", paper: "#f6f0e2", ink: "#17141d", ember: "#ff6a1a", stripe: "#ff3d8b", ...colors };
    const C = Object.keys(css).reduce((o, k) => { o[k] = new THREE.Color(css[k]).toArray(); return o; }, {}), ember = [C.ember[0], C.ember[1], C.ember[2]];
    const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

    // ---- print
    const INK = 1, sheetOf = (cols, rows, wide, pitch, draw) => {
      const c = document.createElement("canvas"); c.width = cols; c.height = rows; const g = c.getContext("2d", { willReadFrequently: true });
      g.fillStyle = "#000"; g.fillRect(0, 0, cols, rows); g.fillStyle = "#fff"; draw(g, cols / 8);
      const make = (mip) => { const t = keep(new THREE.CanvasTexture(c)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter; t.magFilter = mip ? THREE.LinearFilter : THREE.NearestFilter; if (mip) t.anisotropy = 8; return t; };
      return { near: make(false), far: make(true), info: [cols, rows, wide, pitch] };
    };
    function letters(g, text, x, y, [kx, ky]) {
      [...text].forEach((ch, n) => { const a = H.Type.glyph(ch); for (let j = 0; j < H.Type.ROWS; j++) for (let i = 0; i < H.Type.ADV; i++) if (a.on(i, j)) g.fillRect(x + (n * H.Type.ADV + i - 1) * kx, y + (14 - j) * ky, kx, ky); });
    }
    // Sets lines under each other and gives back the row after every line that has an id.
    function typeset(g, x0, list, wide, unit, rowOf, picture) {
      const marks = {}; let y = 0;
      list.forEach((l) => {
        if (l.at !== undefined) y = rowOf(l.at);
        if (l.figure) { marks.figure = y; if (picture) g.drawImage(picture, 0, 0, picture.width, l.rows || picture.height, x0, y, picture.width, l.rows || picture.height); y += l.rows || FIGURE; marks.feet = y; return; }
        if (l.space) y += l.space;
        if (l.rule) { const h = Math.max(1, Math.round(3 * unit)); for (let x = 0; x < wide; x += 1) if (l.rule !== "dash" || x % Math.round(12 * unit) < 8 * unit) g.fillRect(x0 + x, y, 1, h); if (l.rule === "double") g.fillRect(x0, y + h * 2, wide, h); y += h * 3; }
        if (l.bars) { let x = Math.round(wide * 0.06), i = 0; while (x < wide * 0.94) { const w = Math.round((1 + Math.floor(hash(i * 1.9 + 2) * 4)) * 2 * unit); if (i % 2 === 0) g.fillRect(x0 + x, y, w, l.bars); x += w; i++; } y += l.bars; }
        if (l.text) {
          const [kx, ky] = l.size || [1, 1], pad = l.invert ? 2 * kx : 0, w = ([...l.text].length * 12 - 2) * kx + pad * 2, x = x0 + Math.round((wide - w) * (l.align || 0)), cap = 14 * ky + (l.invert ? 4 * ky : 0);
          if (l.invert) { g.fillRect(x, y, w, cap); g.fillStyle = "#000"; }
          letters(g, l.text, x + pad, y + (l.invert ? 2 * ky : 0), [kx, ky]); g.fillStyle = "#fff"; y += cap;
        }
        if (l.id) marks[l.id] = y;
        y += l.after || 0;
      });
      marks.end = y;
      return marks;
    }
    const blank = { fillRect() {}, drawImage() {} }, plan = typeset(blank, 0, bill, COLS, 1, (r) => r);
    const where = (r) => (typeof r === "string" ? plan[r] : r), FEED = feed.map(([t, r, more = 0]) => [t, where(r) + more]);
    // Rows printed at a time. The feed works in gulps of eight rows.
    function rowsAt(t) {
      let i = 0; while (i < FEED.length - 1 && FEED[i + 1][0] <= t) i++;
      const a = FEED[i], b = FEED[i + 1]; if (!b) return a[1]; if (t <= a[0]) return a[1];
      const u = (t - a[0]) / (b[0] - a[0]), r = lerp(a[1], b[1], u), g = r / 8, k = Math.floor(g); return Math.min(b[1], (k + smooth(clamp((g - k) * 1.9))) * 8);
    }
    const even = (t) => { let s = 0; for (let i = -6; i <= 6; i++) s += rowsAt(t + i * 0.022); return s / 13; }; // for the camera
    const heightOf = (row) => TOP - (row - plan.figure) * DOT;

    // ---- strips of paper
    function strip(points, across = 14) { // points: [[position, face]], evenly spaced
      const pos = [], al = [], fa = [], at = [], index = [], t = V3(), n = V3(); let s = 0;
      points.forEach(([p, f], i) => {
        const a = points[Math.max(0, i - 1)][0], b = points[Math.min(points.length - 1, i + 1)][0]; if (i) s += p.distanceTo(points[i - 1][0]);
        t.copy(b).sub(a).normalize(); n.copy(f).addScaledVector(t, -f.dot(t)).normalize();
        for (let j = 0; j <= across; j++) { pos.push(p.x, p.y, p.z); al.push(t.x, t.y, t.z); fa.push(n.x, n.y, n.z); at.push(s, (j / across) * 2 - 1); if (i && j) { const k = i * (across + 1) + j; index.push(k - across - 2, k - across - 1, k - 1, k - 1, k - across - 1, k); } }
      });
      const g = keep(new THREE.BufferGeometry()); [["position", pos, 3], ["along", al, 3], ["face", fa, 3], ["at", at, 2]].forEach(([k, a, m]) => g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a), m)));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1)); g.userData = { length: s, points };
      return g;
    }
    const sun = V3(-0.42, 0.78, 0.5).normalize();
    function paperOf(geometry, sheet, more) {
      const u = { near: sheet.near, far: sheet.far, sheet: sheet.info, shade: null, shadeM: new THREE.Matrix4(), paper: C.paper, ink: C.ink, ember, stripe: C.stripe, sun, field: C.field, haze: C.field, halfW: HALF, row0: 0, line: 1e6, glow: 0, fire: -1000, smear: 0, dark: 1, pinkAt: 1e6, tick: 0, dots: 1 / DOT, micro: 0, ends: [-1e6, 1e6], time: 0, amp: 0, cup: 0.1, calm: [0, 0, 1], dent: null, ...more };
      const m = X.material(PAPER_FS, u, { ...X.solid(), vertexShader: PAPER_VS, depthTest: true, depthWrite: true, side: THREE.DoubleSide, extensions: { derivatives: true } });
      m.uniforms.dent.value = [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, 1)); m.uniforms.sun.value = sun;
      const mesh = new THREE.Mesh(geometry, m); mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh);
      return mesh;
    }

    // ---- the figure
    const shared = { rCut: { value: 1e6 }, rHeat: { value: 0 }, rPrint: { value: 0 }, rEmber: { value: ember }, rInk: { value: C.ink }, rPaper: { value: C.paper }, rAnchor: { value: new THREE.Vector2() }, rCell: { value: 3 }, rFire: { value: new THREE.Vector4() } };
    const hull = X.material(HULL_FS, { px: [0, 0] }, { ...X.solid(), vertexShader: HULL_VS, depthTest: true, depthWrite: true, side: THREE.BackSide }); hull.uniforms.rCut = shared.rCut; hull.uniforms.rInk = shared.rInk;
    const hullFlat = hull.clone(); hullFlat.side = THREE.DoubleSide; hullFlat.uniforms = hull.uniforms; keep(hullFlat);
    const mount = new THREE.Group(); mount.matrixAutoUpdate = false; scene.add(mount); mount.add(subject.object);
    const hulls = [], seen = new Set();
    subject.object.traverse((o) => { if (o.isMesh) hulls.push(o); });
    hulls.splice(0).forEach((o) => {
      const rim = o.geometry.userData.rim, h = new THREE.Mesh(rim || o.geometry, rim ? hullFlat : hull); h.frustumCulled = false; o.add(h); hulls.push(h); o.frustumCulled = false;
      if (seen.has(o.material)) return; seen.add(o.material);
      const cap = { value: rim ? 0 : 1 };
      o.material.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, shared, { rCap: cap });
        s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 rW;").replace("#include <project_vertex>", "#include <project_vertex>\nrW = (modelMatrix * vec4(transformed, 1.)).xyz;");
        s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 rW; uniform float rCut, rHeat, rPrint, rCap, rCell; uniform vec3 rEmber, rInk, rPaper; uniform vec2 rAnchor; uniform vec4 rFire;
          float bayer2(vec2 a){ a = floor(a); return fract(a.x * .5 + a.y * a.y * .75); } float bayer(vec2 a){ return bayer2(a * .25) * .0625 + bayer2(a * .5) * .25 + bayer2(a) + .0078; }`)
          .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (rW.y > rCut) discard;").replace("#include <dithering_fragment>", SOLID_TAIL);
      };
      o.material.needsUpdate = true;
    });
    const fill = new THREE.HemisphereLight(0xf4fff6, 0x2f6b4c, 0.42), key = new THREE.DirectionalLight(0xfffaf0, 0.95), rimA = new THREE.DirectionalLight(0xd8ffe8, 0.75), rimB = new THREE.DirectionalLight(0xd8ffe8, 0.5), aim = new THREE.Object3D();
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0009; key.shadow.normalBias = 0.03; Object.assign(key.shadow.camera, { near: 1, far: 40, left: -7, right: 7, top: 7, bottom: -7 });
    [key, rimA, rimB].forEach((l) => { l.target = aim; }); [fill, key, rimA, rimB, aim].forEach((l) => scene.add(l));
    const q1 = V3(), q2 = V3(), q3 = V3(), m4 = new THREE.Matrix4();
    // The lights ride with the camera, `up` is where the figure has its head.
    function light(camera, at, up) {
      q1.copy(camera.position).sub(at).normalize(); q2.crossVectors(up, q1).normalize();
      const put = (l, side, high, front) => l.position.copy(at).addScaledVector(q2, side).addScaledVector(up, high).addScaledVector(q1, front);
      aim.position.copy(at); put(key, -9, 10, 9); put(rimA, 9, 5, -7); put(rimB, -9, 3, -8); aim.updateMatrixWorld(); fill.position.copy(up);
    }

    // ---- targets and passes
    const gl2 = renderer.capabilities.isWebGL2 && THREE.WebGLMultisampleRenderTarget;
    const target = (w, h, { ms = false, depth = false, type = THREE.HalfFloatType } = {}) => { const t = keep(new THREE[ms && gl2 ? "WebGLMultisampleRenderTarget" : "WebGLRenderTarget"](w, h, { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: depth, stencilBuffer: false })); if (ms && gl2) t.samples = 4; return t; };
    const part = (k) => [Math.ceil(width / k), Math.ceil(height / k)], main = target(width, height, { ms: true, depth: true }), still = target(width, height, { ms: true, depth: true });
    const glowA = [target(...part(4)), target(...part(4))], glowB = [target(...part(12)), target(...part(12))], shade = [target(256, 256, { depth: true, type: THREE.UnsignedByteType }), target(256, 256, { type: THREE.UnsignedByteType })];
    const code = sheetOf(2048, 512, 2048, 1, (g) => { let x = 0, i = 0; while (x < 2040) { const w = 7 + Math.floor(hash(i + 0.5) * 4) * 9; if (i % 2) g.fillRect(x, 0, Math.min(w, 2044 - x), 400); x += w; i++; } for (let n = 0; n < 12; n++) letters(g, String(Math.floor(hash(n + 40) * 10)), n * 170 + 40, 404, [7, 7]); }).far;
    const sky = X.material(SKY, { code, inv: new THREE.Matrix4(), eye: [0, 0, 0], field: C.field, bars: C.bars, deep: C.deep, ember, turn: 0, heat: 0, haze: 1, hot: [0, 0], aspect }, X.solid());
    const bright = X.material(BRIGHT, { tex: null, px: [1 / width, 1 / height] }, X.solid()), sum = X.material(SUM, { a: null, b: null }, X.solid());
    const last = X.material(FINAL, { tex: null, glow: null, torn: null, res: [width, height], bloom: 0.9, tick: 0, open: -1, ripped: 0, spread: 0, paper: C.paper, ink: C.ink, ember }, X.solid());
    const flat = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));

    // ================================================================ the scan
    // Every eight rows of the picture are taken at the moment the print line passes them, then turned into dots the way
    // receipt printers do it, by handing the error of each dot on to its neighbours.
    const WIDE = 896, cover = new Float32Array(WIDE * FIGURE);
    const picture = (() => {
      const t = target(WIDE, FIGURE, { depth: true, type: THREE.UnsignedByteType }), cam = new THREE.OrthographicCamera(-WIDE * DOT / 2, WIDE * DOT / 2, TOP, TOP - FIGURE * DOT, 0.1, 60), px = new Uint8Array(WIDE * FIGURE * 4);
      cam.position.set(0, 0, 30); cam.updateMatrixWorld(); mount.matrix.identity(); mount.matrixWorldNeedsUpdate = true; hull.uniforms.px.value.set(3 / WIDE, 3 / FIGURE); shared.rCut.value = 1e6; shared.rPrint.value = 0; light({ position: V3(0, 5, 20) }, V3(0, 4.5, 0), V3(0, 1, 0));
      const others = scene.children.filter((o) => !o.isLight && o !== mount && o !== aim).map((o) => [o, o.visible]); others.forEach(([o]) => { o.visible = false; });
      let time = 0; const end = FEED[FEED.length - 1][0] + 1;
      X.guard(scene, () => {
        renderer.shadowMap.autoUpdate = true; renderer.setRenderTarget(t); renderer.setClearColor(0, 0); renderer.clear(); t.scissorTest = true;
        for (let r = 0; r < FIGURE; r += 8) {
          while (time < end && rowsAt(time) < plan.figure + r + 4) time += 1 / 120;
          subject.pose(time); t.scissor.set(0, FIGURE - r - 8, WIDE, 8); renderer.setRenderTarget(t); renderer.render(scene, cam);
        }
        renderer.readRenderTargetPixels(t, 0, 0, WIDE, FIGURE, px);
      });
      others.forEach(([o, v]) => { o.visible = v; });
      const c = document.createElement("canvas"); c.width = COLS; c.height = FIGURE; const g = c.getContext("2d"), img = g.createImageData(COLS, FIGURE), tone = new Float32Array((COLS + 4) * (FIGURE + 3));
      for (let y = 0; y < FIGURE; y++) for (let x = 0; x < WIDE; x++) {
        const i = ((FIGURE - 1 - y) * WIDE + x) * 4, a = px[i + 3] / 255; cover[y * WIDE + x] = a;
        const k = x - (WIDE - COLS) / 2; if (k < 0 || k >= COLS) continue;
        // behind the figure: a dark cloud with rays, so that white feathers stand out
        const dx = (k - COLS / 2) * DOT, dy = TOP - y * DOT - 5.4, r = Math.hypot(dx * 1.15, dy), ray = 0.5 + 0.5 * Math.sin(Math.atan2(dx, dy) * 36), back = lerp(0.1 + 0.16 * ray, 1, smooth(ramp(r, 1.9, 5.2)));
        const l = (px[i] * 0.3 + px[i + 1] * 0.55 + px[i + 2] * 0.15) / 255; tone[y * (COLS + 4) + k + 1] = lerp(back, smooth(clamp((l - 0.06) * 1.12)), a);
      }
      for (let y = 0; y < FIGURE; y++) for (let x = 0; x < COLS; x++) {
        const w = COLS + 4, i = y * w + x + 1, on = tone[i] > 0.5 ? 1 : 0, e = (tone[i] - on) / 8; [1, 2, w - 1, w, w + 1, 2 * w].forEach((o) => { tone[i + o] += e; });
        const k = (y * COLS + x) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = on ? 0 : 255; img.data[k + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      return c;
    })();
    const covered = (x, y) => { const i = Math.round(x / DOT + WIDE / 2), j = Math.round((TOP - y) / DOT); return i >= 0 && i < WIDE && j >= 0 && j < FIGURE && cover[j * WIDE + i] > 0.5; };

    // ================================================================ the papers
    const billSheet = sheetOf(512, 2048, COLS, 1, (g, x0) => typeset(g, x0, bill, COLS, 1, (r) => r, picture));
    const roadSheet = sheetOf(256, 4096, COLS / 2, 2, (g, x0) => typeset(g, x0, road, COLS / 2, 0.5, (m) => Math.round(((m - ROAD0) / DOT) / 2)));
    let stubPlan; const stubSheet = sheetOf(512, 1024, COLS, 1, (g, x0) => { stubPlan = typeset(g, x0, stub.map((l) => (l.figure ? { rows: 400, ...l } : l)), COLS, 1, (r) => r, picture); });

    const LEAD = 5.2, hang = (() => { // straight down, with a curl at the top where the roll still remembers its shape
      const a = [], step = 0.045; let y = heightOf(-22), z = 0, turn = 0; const up = [];
      for (let s = 0; s < LEAD; s += step) { up.push([V3(0, y, z), V3(0, -Math.sin(turn), Math.cos(turn))]); turn += step * (0.1 + 0.34 * s); y += Math.cos(turn) * step; z += Math.sin(turn) * step; }
      up.reverse().forEach((p) => a.push(p)); for (let s = step; s < 27; s += step) a.push([V3(0, heightOf(-22) - s, 0), V3(0, 0, 1)]);
      return paperOf(strip(a), billSheet, { row0: (up.length - 1) * step + 22 * DOT, cup: 0.16 });
    })();
    const way = (() => {
      const a = [], step = 0.11, turn = 2 * Math.PI, long = Math.hypot(LOOP * turn, DRIFT);
      for (let z = -74; z < 0; z += step) { const far = Math.max(0, -z - 26); a.push([V3(0.014 * far * far, 0.02 * far * far, z), V3(0, 1, 0)]); }
      const n = Math.round(long / step); for (let i = 0; i < n; i++) { const o = (i / n) * turn; a.push([V3(-DRIFT * (o - Math.sin(o)) / turn, LOOP - LOOP * Math.cos(o), LOOP * Math.sin(o)), V3(0, Math.cos(o), -Math.sin(o))]); }
      for (let z = 0; z < 96; z += step) { const far = Math.max(0, z - 62); a.push([V3(-DRIFT + 0.02 * far * far, 0.012 * far * far, z), V3(0, 1, 0)]); }
      const g = strip(a); let s0 = 0; for (let i = 1; i < a.length && a[i][0].z <= 0 && i < 74 / step + 1; i++) s0 += a[i][0].distanceTo(a[i - 1][0]);
      g.userData.zero = s0; g.userData.end = s0 + (() => { let s = 0; const k = Math.round(74 / step); for (let i = k + 1; i <= k + n; i++) s += a[i][0].distanceTo(a[i - 1][0]); return s; })();
      return paperOf(g, roadSheet, { row0: s0 + ROAD0, cup: 0.13 });
    })();
    // Two more coils of the same bill far away: it never ends.
    const coils = [[-46, 18, 30, 15, 1, 0.4], [52, 6, 66, 21, -1, 2.1]].map(([x, y, z, r, dir, o]) => {
      const a = []; for (let i = 0; i < 1500; i++) { const u = i / 1500, k = (u * 5 * 2 * Math.PI + o) * dir, R = r * (1 + 0.16 * Math.sin(u * 9)); a.push([V3(x + Math.cos(k) * R, y + (u - 0.5) * 74, z + Math.sin(k) * R), V3(Math.cos(k), 0.25, Math.sin(k))]); }
      return paperOf(strip(a, 6), roadSheet, { amp: 0.5, cup: 0.2, calm: [-999, 0, 1] });
    });
    const copy = (() => {
      const a = [], step = 0.045, long = 1024 * DOT; for (let s = 0; s < long; s += step) { const u = s / long, b = Math.max(0, s - 11.2); a.push([V3(0, -s + 0.25 * b * b, 0.55 * Math.sin(u * 5.2 + 0.4) + 0.5 * b * b), V3(0, 0, 1)]); }
      return paperOf(strip(a), stubSheet, { cup: 0.34, pinkAt: 6.9 });
    })();
    // Two strips where the wings were.
    const TAIL = 34, tails = [0, 1].map((i) => { const a = []; for (let k = 0; k <= TAIL; k++) a.push([V3(0, 0, k * 0.14), V3(0, 1, 0)]); const m = paperOf(strip(a, 2), roadSheet, { halfW: 0.24, cup: 0.02, dots: 64, micro: 1, row0: -3 - i * 9 }); ["position", "along", "face"].forEach((n) => m.geometry.attributes[n].setUsage(THREE.DynamicDrawUsage)); return m; });

    // ---- print head
    const head = new THREE.Group(); head.visible = false; scene.add(head);
    const headMat = X.material(HEAD_FS, { ember, stripe: C.stripe, field: C.field, level: 0, lamp: 0 }, { ...X.solid(), vertexShader: HEAD_VS, depthTest: true, depthWrite: true, side: THREE.DoubleSide });
    const put = (g, x, y, z) => { const m = new THREE.Mesh(keep(g), headMat); m.position.set(x, y, z); m.frustumCulled = false; head.add(m); return m; };
    put(new THREE.BoxGeometry(9.4, 2.4, 0.62), 0, -1.22, 0.47); put(new THREE.BoxGeometry(9.4, 2.4, 0.8), 0, -1.18, -0.56);
    { const sh = new THREE.Shape(); sh.moveTo(-3.7, -0.16); for (let i = 0; i <= 46; i++) sh.lineTo(-3.7 + (i * 7.4) / 46, i % 2 ? 0.11 : 0); sh.lineTo(3.7, -0.16); put(new THREE.ShapeGeometry(sh), 0, -0.05, 0.8); }
    const elements = new THREE.Mesh(keep(new THREE.PlaneGeometry(COLS * DOT, 0.34)), X.material(ELEMENTS, { near: billSheet.near, sheet: billSheet.info, ember, line: 0, wide: 1 }, { vertexShader: HEAD_VS, depthTest: true, extensions: { derivatives: true } }));
    elements.frustumCulled = false; elements.visible = false; elements.renderOrder = 5; scene.add(elements);

    // ---- sparks and ash, all worked out from the time
    const MANY = 900, sparks = (() => {
      const g = keep(new THREE.BufferGeometry()), corner = [], index = []; for (let i = 0; i < MANY; i++) { corner.push(-1, -1, 1, -1, 1, 1, -1, 1); index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); }
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MANY * 12), 3)); g.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(MANY * 16), 4)); g.setAttribute("corner", new THREE.BufferAttribute(new Float32Array(corner), 2)); g.setIndex(index);
      const m = new THREE.Mesh(g, X.material(SPARK_FS, {}, { vertexShader: SPARK_VS, depthTest: true, side: THREE.DoubleSide })); m.frustumCulled = false; m.renderOrder = 6; m.visible = false; scene.add(m);
      return m;
    })();

    // ================================================================ where things are
    const frameAt = (() => { // the road at a distance
      const { points, zero } = way.geometry.userData, sAt = [0]; for (let i = 1; i < points.length; i++) sAt.push(sAt[i - 1] + points[i][0].distanceTo(points[i - 1][0]));
      return (s, out = { p: V3(), t: V3(), n: V3(), b: V3() }) => {
        const S = clamp(s + zero, 0, sAt[sAt.length - 1] - 0.01); let a = 0, b = sAt.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (sAt[m] <= S) a = m; else b = m; }
        const u = (S - sAt[a]) / (sAt[b] - sAt[a]); out.p.copy(points[a][0]).lerp(points[b][0], u); out.n.copy(points[a][1]).lerp(points[b][1], u);
        const i = Math.max(0, a - 2), j = Math.min(points.length - 1, b + 2); out.t.copy(points[j][0]).sub(points[i][0]).normalize(); out.n.addScaledVector(out.t, -out.n.dot(out.t)).normalize(); out.b.crossVectors(out.n, out.t);
        return out;
      };
    })();
    const zeroOf = way.geometry.userData.zero, mode = (shot) => shot.receipt || "burn", onRoad = (shot) => !!shot.run;
    const along = (list, t) => { let i = 0; while (i < list.length - 1 && list[i + 1][0] <= t) i++; const a = list[i], b = list[i + 1]; return b ? lerp(a[1], b[1], clamp((t - a[0]) / (b[0] - a[0]))) : a[1]; };
    const fireAt = (ctx, lt = ctx.lt) => (ctx.shot.burn ? distance({ shot: ctx.shot, lt }) - lerp(ctx.shot.burn[0], ctx.shot.burn[1], clamp(lt / (ctx.shot.t1 - ctx.shot.t0))) : -1e3);

    // ================================================================ camera
    const F = frameAt(0), look = V3(), dir = V3(), up = V3();
    function applyCamera(ctx, state, camera) {
      const { shot } = ctx, v = shot.view || {}, ease = lerp(1 - Math.pow(1 - ctx.u, 2.4), ctx.u, v.even === undefined ? 0.5 : v.even), pick = (k, or) => (v[k] === undefined ? or : Array.isArray(v[k]) ? lerp(v[k][0], v[k][1], ease) : v[k]);
      let kick = 0; (shot.kicks || []).forEach((f) => { if (ctx.k >= f) kick = Math.max(kick, Math.exp(-(ctx.k - f) / 5)); });
      const fov = pick("fov", 34), h = pick("h", 5) * (1 + 0.035 * kick), d = h / Math.tan((fov * DEG) / 2), az = pick("az", 0) * DEG, el = pick("el", 0) * DEG, x = pick("x", 0), y = pick("y", 0);
      if (onRoad(shot)) {
        frameAt(distance(ctx), F);
        if (mode(shot) === "loop") { // from inside the loop, a little to the side of it
          look.copy(F.p).addScaledVector(F.n, y); dir.set(x, LOOP + pick("rise", 0), pick("z", 0)); camera.position.copy(dir); up.set(0, 1, 0).lerp(F.n, pick("lean", 0)).normalize();
        } else {
          look.copy(F.p).addScaledVector(F.b, x).addScaledVector(F.n, y).addScaledVector(F.t, pick("z", 0)); dir.copy(F.t).multiplyScalar(Math.cos(az) * Math.cos(el)).addScaledVector(F.b, Math.sin(az) * Math.cos(el)).addScaledVector(F.n, Math.sin(el));
          camera.position.copy(look).addScaledVector(dir, d); up.copy(F.n); if (el > 75 * DEG) up.copy(F.t).negate();
        }
      } else {
        look.set(x, y + (v.on === "line" ? heightOf(even(ctx.t)) : 0), 0); camera.position.set(look.x + d * Math.sin(az) * Math.cos(el), look.y + d * Math.sin(el), d * Math.cos(az) * Math.cos(el)); up.set(0, 1, 0);
      }
      const t = ctx.t, j = 0.0016 * d; camera.position.addScaledVector(up, j * (Math.sin(t * 2.3) + 0.6 * Math.sin(t * 5.1 + 1))); camera.up.copy(up); camera.lookAt(look);
      camera.translateX(j * (Math.sin(t * 1.9 + 2) + 0.5 * Math.sin(t * 6.3)) + 0.02 * h * kick * Math.sin(ctx.k * 2.1)); camera.translateY(0.024 * h * kick * Math.cos(ctx.k * 2.6));
      camera.rotateZ((pick("roll", 0) + kick * 0.5 * Math.sin(ctx.k * 1.7)) * DEG);
      Object.assign(camera, { fov, aspect, near: 0.15, far: 400 }); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    }

    // ================================================================ one frame
    const fv = new THREE.Vector4(), corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]], right = V3(), over = V3(), at = V3(), G = frameAt(0);
    function strew(ctx, camera) {
      const pos = sparks.geometry.attributes.position.array, tint = sparks.geometry.attributes.tint.array, kind = mode(ctx.shot), onFire = onRoad(ctx.shot) && ctx.shot.burn, unit = camera.position.distanceTo(look) * Math.tan((camera.fov * DEG) / 2) / 540;
      const printing = kind === "burn" || kind === "items" || (kind === "total" && ctx.shot.print);
      camera.updateMatrixWorld(); const e = camera.matrixWorld.elements;
      for (let i = 0; i < MANY; i++) {
        const life = 0.45 + 0.95 * hash(i * 1.31), n = Math.floor((ctx.t - hash(i * 2.7) * life) / life), born = hash(i * 2.7) * life + n * life, age = ctx.t - born, r = (k) => hash(i * 7.13 + n * 3.77 + k * 11.9), u = age / life; let on = 0, glow = 1, size = 1;
        if (printing && born >= ctx.shot.t0 - 1.2) {
          if (kind === "burn") { const y = heightOf(rowsAt(born)), x = (r(1) - 0.5) * 13.6; on = covered(x, y - 0.06) ? 1 : 0; at.set(x + (r(2) - 0.5) * 2.6 * age + 0.3 * Math.sin(age * 9 + i), y + age * (1.1 + 3.4 * r(3)) - 1.1 * age * age, 0.25 + (r(4) - 0.35) * 3.2 * age); }
          else if (kind === "items") { on = r(6) < 0.28 && Math.abs(rowsAt(born + 0.02) - rowsAt(born)) > 0.4 ? 1 : 0; at.set((r(1) - 0.5) * 6, heightOf(rowsAt(born)) + age * (0.6 + 2 * r(3)) - 2 * age * age, 0.1 + age * (0.5 + 1.6 * r(4))); }
          else { const lt = born - ctx.shot.t0; frameAt(along(ctx.shot.print, lt), G); on = lt >= 0 && r(6) < 0.45 && along(ctx.shot.print, lt + 0.03) - along(ctx.shot.print, lt) > 0.01 ? 1 : 0; at.copy(G.p).addScaledVector(G.b, (r(1) - 0.5) * 6).addScaledVector(G.n, 0.05 + age * (1.2 + 3 * r(3)) - 3 * age * age).addScaledVector(G.t, (r(4) - 0.5) * 3 * age); }
        } else if (onFire) { const lt = born - ctx.shot.t0; frameAt(fireAt(ctx, lt) + (r(5) - 0.7) * 0.9, G); on = 1; at.copy(G.p).addScaledVector(G.b, (r(1) - 0.5) * 6.8 + (r(2) - 0.5) * 2 * age).addScaledVector(G.n, age * (1.6 + 5.2 * r(3)) - 1.4 * age * age).addScaledVector(G.t, age * (2 + 9 * r(4))); }
        const ash = r(8) < 0.3; size = unit * (ash ? 3.2 + 6 * r(9) : 1.5 + 3.4 * r(9) * r(9)) * (1 - 0.5 * u) * on; glow = ash ? Math.max(0, 1 - u * 5) : Math.pow(1 - u, 1.6);
        const turn = r(10) * 6 + age * (r(11) - 0.5) * 16, c = Math.cos(turn) * size, s = Math.sin(turn) * size, flip = ash ? Math.cos(age * 13 * r(12) + i) : 1;
        right.set(e[0], e[1], e[2]); over.set(e[4], e[5], e[6]);
        corners.forEach(([a, b], k) => { const p = (i * 4 + k) * 3, q = (i * 4 + k) * 4, X1 = a * c - b * flip * s, Y1 = a * s + b * flip * c; for (let m = 0; m < 3; m++) pos[p + m] = at.getComponent(m) + right.getComponent(m) * X1 + over.getComponent(m) * Y1;
          for (let m = 0; m < 3; m++) tint[q + m] = (ash ? C.ink[m] * (1 - u) + C.ink[m] * 0.4 : 0) + ember[m] * glow * (ash ? 1.6 : 2.5); tint[q + 3] = on ? (ash ? 1 : 1) : 0; });
      }
      sparks.geometry.attributes.position.needsUpdate = sparks.geometry.attributes.tint.needsUpdate = true; sparks.visible = printing || !!onFire;
    }
    // The strips stream back from the shoulders, each part a little later than the one before.
    function stream(state, d, t) {
      tails.forEach((m, i) => {
        const a = state.anchors[i ? "wingR" : "wingL"]; m.visible = !!a && d !== null; if (!m.visible) return;
        const { position, along: al, face } = m.geometry.attributes, side = i ? -1 : 1, P = [];
        for (let k = 0; k <= TAIL; k++) { const l = k * 0.14, g = l / (TAIL * 0.14), w = Math.sin(l * 2.3 - t * 15 + i * 1.9), w2 = Math.sin(l * 1.3 - t * 9 + i * 4); P.push(a.clone().addScaledVector(F.t, -l * (0.95 - 0.1 * g)).addScaledVector(F.n, 0.34 * g ** 0.6 * w + 0.55 * g + 0.25 * g * w2).addScaledVector(F.b, side * (0.55 * g + 0.3 * g * w2))); }
        for (let k = 0; k <= TAIL; k++) {
          const g = k / TAIL, t1 = P[Math.min(TAIL, k + 1)].clone().sub(P[Math.max(0, k - 1)]).normalize(), n = F.n.clone().multiplyScalar(Math.cos(g * 2.4 + 0.5)).addScaledVector(F.b, side * Math.sin(g * 2.4 + 0.5)); n.addScaledVector(t1, -n.dot(t1)).normalize();
          for (let j = 0; j < 3; j++) { const q = k * 3 + j; position.setXYZ(q, P[k].x, P[k].y, P[k].z); al.setXYZ(q, t1.x, t1.y, t1.z); face.setXYZ(q, n.x, n.y, n.z); }
        }
        position.needsUpdate = al.needsUpdate = face.needsUpdate = true;
      });
    }
    function cast(d) { // the figure seen from above, as the shadow it throws on its own road
      const off = [fill, key, rimA, rimB], eye = cast.eye || (cast.eye = new THREE.OrthographicCamera(-4.2, 4.2, 4.2, -4.2, 0.1, 24));
      eye.position.copy(F.p).addScaledVector(F.n, 12).addScaledVector(F.b, -5).addScaledVector(F.t, 3.4); eye.up.copy(F.t); q3.copy(F.p).addScaledVector(F.b, 0.9).addScaledVector(F.t, -0.6); eye.lookAt(q3); eye.updateMatrixWorld(true); eye.updateProjectionMatrix();
      const hidden = scene.children.filter((o) => o !== mount && !o.isLight && o.visible); hidden.forEach((o) => { o.visible = false; }); hulls.forEach((h) => { h.visible = false; }); scene.overrideMaterial = flat;
      renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(shade[0]); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, eye);
      scene.overrideMaterial = null; hidden.forEach((o) => { o.visible = true; }); hulls.forEach((h) => { h.visible = true; }); X.blur(shade[0], shade[0], shade[1], 0.8);
      way.material.uniforms.shade.value = shade[0].texture; way.material.uniforms.shadeM.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      return off;
    }

    function draw(ctx, state, camera, to) { // the scene of one shot
      const { shot, t, f } = ctx, kind = mode(shot), d = distance(ctx), W = (m, u) => X.set(m.material, u), isBill = kind === "burn" || kind === "items";
      const line = rowsAt(t), level = heightOf(line), hot = smooth(ramp(Math.abs(rowsAt(t + 0.03) - rowsAt(t - 0.03)), 0, 3));
      hang.visible = elements.visible = isBill; head.visible = kind === "items"; way.visible = d !== null; coils.forEach((m) => { m.visible = d !== null; }); copy.visible = kind === "stub"; mount.visible = kind !== "stub" && kind !== "items"; tails.forEach((m) => { m.visible = false; });
      shared.rPrint.value = d !== null ? 1 : 0; shared.rCut.value = kind === "burn" ? level : 1e6; shared.rHeat.value = 1; shared.rCell.value = (3.1 * height) / 1080; hull.uniforms.px.value.set(((d !== null ? 3.4 : 2.4) * 2) / (1080 * aspect), ((d !== null ? 3.4 : 2.4) * 2) / 1080);
      if (isBill) {
        mount.matrix.identity(); light(camera, q3.set(0, 4.5, 0), q2.set(0, 1, 0).clone());
        W(hang, { line, glow: 0.35 + 0.65 * hot, time: t, tick: f, amp: kind === "burn" ? 0.1 : 0.05, calm: [line * DOT + hang.material.uniforms.row0.value, 0.6, 6] });
        elements.position.set(0, level, 0.03); X.set(elements.material, { line }); head.position.y = level; X.set(headMat, { level, lamp: score.hit(t, 7) });
      }
      if (d !== null) {
        frameAt(d, F); m4.makeBasis(F.b, F.n, F.t); m4.setPosition(F.p); mount.matrix.copy(m4); mount.matrixWorldNeedsUpdate = true; mount.updateMatrixWorld(true); subject.pose(t); // once more, so that the anchors are on the road
        light(camera, q3.copy(F.p).addScaledVector(F.n, 3), F.n.clone());
        const fire = fireAt(ctx), smear = Math.min(0.16, Math.abs(distance({ shot, lt: ctx.lt + 1 / 60 }) - d) * 0.3), dents = way.material.uniforms.dent.value, steps = subject.steps ? subject.steps(d) : [];
        dents.forEach((w, i) => { const s = steps[i]; if (!s) { w.set(0, 0, 0, 1); return; } const a = s.age; w.set(s.at + zeroOf, s.side, a >= 0 ? 0.13 * smooth(ramp(a, -0.1, 0.5)) * Math.exp(-Math.max(0, a - 1.6) * 0.55) * Math.cos(Math.max(0, a - 2) * 0.9) : 0, 0.8); });
        const ink = shot.print ? (along(shot.print, ctx.lt) - ROAD0) / DOT : 1e6;
        W(way, { time: t, tick: f, amp: 0.42, calm: [d + zeroOf, 5, 26], fire: fire > -900 ? fire + zeroOf : -1000, smear, line: 1e6, glow: 0, pinkAt: zeroOf + 84 });
        way.material.uniforms.line.value = ink; way.material.uniforms.glow.value = shot.print ? 1 : 0;
        coils.forEach((m) => W(m, { time: t * 0.6 }));
        const c = X.project(state.anchors.heart, camera); shared.rAnchor.value.set((c[0] / 1080) * width, height - (c[1] / 1080) * height);
        q1.copy(F.t).negate().transformDirection(camera.matrixWorldInverse); shared.rFire.value.set(q1.x, q1.y, q1.z, shot.burn ? clamp(1.5 - (d - fire) * 0.12) : 0);
        stream(state, d, t); tails.forEach((m) => W(m, { time: t })); cast(d);
      }
      if (kind === "stub") {
        const a = ctx.lt, fall = 1 - Math.pow(1 - ramp(a, 0, 0.6), 3), sway = Math.exp(-a * 2.2) * Math.cos(a * 7.2); copy.position.set(0, lerp(17, 0, fall) + 0.5 * Math.exp(-a * 5) * Math.sin(a * 14), 0); copy.rotation.set(0.05 + 0.25 * sway, -0.2 + 0.28 * sway, 0.05 + 0.06 * sway); copy.updateMatrixWorld();
        W(copy, { time: t, amp: 0.09, calm: [-4, 2, 9], line: (stubPlan.end + 42) , glow: 0, ends: [0, (stubPlan.end + 40) * DOT] });
      }
      strew(ctx, camera);
      const hotAt = isBill ? X.project(q3.set(0, level, 0), camera) : [0, 0];
      X.set(sky, { eye: camera.position.toArray(), turn: isBill ? 0.02 + t * 0.002 : kind === "stub" ? 0.1 + t * 0.004 : 0.2, heat: isBill ? 0.55 * (0.5 + 0.5 * hot) : 0, hot: [hotAt[0] / 1080, 1 - hotAt[1] / 1080], haze: kind === "burn" ? 1 : 0.8 }); sky.uniforms.inv.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      X.guard(scene, () => {
        renderer.setRenderTarget(to); renderer.setClearColor(0, 1); renderer.clear(); X.pass(sky, to); renderer.shadowMap.autoUpdate = mount.visible; renderer.setRenderTarget(to); renderer.render(scene, camera);
      });
    }

    const eye = new THREE.PerspectiveCamera(); let kept = false;
    function render(ctx, state, camera, to = null) {
      const { shot } = ctx, rip = mode(shot) === "stub" && shot.i > 0, n = shot.tear || 9;
      if (rip && !kept) { const was = score.at(score.shots[shot.i - 1].t1 - 1 / 60), s = subject.pose(was.t); applyCamera(was, s, eye); draw(was, s, eye, still); kept = true; state = subject.pose(ctx.t); } // the last frame of the shot before, the same whenever it is made
      draw(ctx, state, camera, main);
      const u = clamp(ctx.k / n), after = Math.max(0, ctx.k - n) / 60;
      X.guard(null, () => {
        X.pass(bright, glowA[0], { tex: main.texture }); X.blur(glowA[0], glowA[0], glowA[1], 1); X.copy(glowA[0], glowB[0]); X.blur(glowB[0], glowB[0], glowB[1], 1); X.blur(glowB[0], glowB[0], glowB[1], 1.7); X.pass(sum, glowA[1], { a: glowA[0].texture, b: glowB[0].texture });
        X.pass(last, to, { tex: main.texture, glow: glowA[1].texture, torn: still.texture, tick: ctx.f, open: rip ? lerp(0.05, 0.075, u) : -1, ripped: rip ? 1400 * Math.pow(u, 1.25) : 0, spread: rip ? 430 * (1 - Math.exp(-after * 6.5)) + 16 * after : 0 });
      });
      renderer.setRenderTarget(null);
    }
    return { render, applyCamera, distance, rowsAt, marks: { bill: plan, stub: stubPlan, loop: way.geometry.userData.end - zeroOf }, ready: Promise.resolve(), dispose() { owned.forEach((x) => x.dispose()); if (own) X.dispose(); } };
  }

  H.receiptDistance = distance;
  H.createFinalReceipt = createFinalReceipt;
})(typeof window !== "undefined" ? window : globalThis);
