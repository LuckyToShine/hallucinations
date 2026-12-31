// Hallucinations core: picture plumbing, camera, lights and the final pass.
// Built for three.js r128 as a global THREE, which is always handed in, never looked up.
// Layout is in 1080-space: pixels of a 1080 x 1080 frame with y down, whatever the canvas size is, so dots, lines and
// smears look the same in a 540 draft and in the final render.
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { clamp, lerp, DEG } = H.math;

  // ================================================================ shader snippets
  const GLSL = {
    // Full-screen quad. v runs 0..1, y up.
    VS: "varying vec2 v; void main(){ v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }",
    // P: pixel in 1080-space, y down. h1, h2: hashes. vn, fbm: value noise. tone: linear light to screen.
    LIB: `
      varying vec2 v;
      #define P vec2(v.x * 1080., 1080. - v.y * 1080.)
      float h1(float n){ return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
      float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float vn(vec2 p){ vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + 1.), f.x), f.y); }
      float fbm(vec2 p){ return vn(p) * .5 + vn(p * 2.03 + 7.1) * .27 + vn(p * 4.1 + 3.7) * .15 + vn(p * 8.3 + 1.3) * .08; }
      vec3 tone(vec3 c){ return pow(1. - exp(-max(c, 0.) * 1.5), vec3(.4545)); }`,
    // The 45-degree dot screen of the whole library: p = pixel in 1080-space, r = dot radius, cell = pitch, aa = 1080 / canvas side. 1 on a dot.
    SCREEN: `
      float dotScreen(vec2 p, float r, float aa, float cell){
        vec2 k = vec2(p.x + p.y, p.x - p.y) / cell;
        return smoothstep(r + .6 * aa, r - .6 * aa, length(fract(k + .5) - .5) * cell * .70710678);
      }`,
    BLUR: `varying vec2 v; uniform sampler2D tex; uniform vec2 dir;
      void main(){
        vec4 c = texture2D(tex, v) * .1964;
        c += (texture2D(tex, v + dir * 1.411) + texture2D(tex, v - dir * 1.411)) * .2969;
        c += (texture2D(tex, v + dir * 3.294) + texture2D(tex, v - dir * 3.294)) * .0945;
        c += (texture2D(tex, v + dir * 5.176) + texture2D(tex, v - dir * 5.176)) * .0104;
        gl_FragColor = c;
      }`,
    COPY: "varying vec2 v; uniform sampler2D tex; uniform float k; void main(){ gl_FragColor = texture2D(tex, v) * k; }",
  };

  // ================================================================ passes
  // One quad, one scene: everything an effect needs to run full-screen shaders.
  function createPasses({ THREE, renderer, size = 1080 }) {
    const view = new THREE.Scene(), eye = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), owned = [], tmp = new THREE.Vector3();
    quad.frustumCulled = false; view.add(quad);

    const value = (x) => (Array.isArray(x) ? new THREE[`Vector${x.length}`](...x) : x);
    // Colours arrive multiplied by alpha, so light can be added without covering anything.
    const over = () => ({ transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    const solid = () => ({ transparent: false, blending: THREE.NoBlending });
    function material(fragmentShader, uniforms = {}, options = {}) {
      const u = {};
      Object.keys(uniforms).forEach((k) => { u[k] = { value: value(uniforms[k]) }; });
      const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: GLSL.VS, fragmentShader, depthTest: false, depthWrite: false, ...over(), ...options });
      owned.push(m);
      return m;
    }
    function set(m, u) {
      Object.keys(u).forEach((k) => {
        const slot = m.uniforms[k];
        if (!slot) throw new Error(`Hallucinations: unknown uniform "${k}"`);
        if (Array.isArray(u[k]) && slot.value && slot.value.set) slot.value.set(...u[k]); else slot.value = u[k];
      });
      return m;
    }

    const LINEAR = () => ({ minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, stencilBuffer: false });
    const keep = (t) => { owned.push(t); return t; };
    // n: side in pixels. type: "half" (default), "float", "byte". near: nearest texel. depth: with a depth buffer.
    function target(n = size, { type = "half", near = false, depth = false } = {}) {
      const f = near ? THREE.NearestFilter : THREE.LinearFilter;
      return keep(new THREE.WebGLRenderTarget(n, n, { ...LINEAR(), minFilter: f, magFilter: f, depthBuffer: depth, type: { half: THREE.HalfFloatType, float: THREE.FloatType, byte: THREE.UnsignedByteType }[type] }));
    }
    // Multisampled, with depth: for drawing meshes.
    function msaa(n = size, samples = 4) {
      const o = { ...LINEAR(), type: THREE.HalfFloatType };
      const t = renderer.capabilities.isWebGL2 && THREE.WebGLMultisampleRenderTarget ? new THREE.WebGLMultisampleRenderTarget(n, n, o) : new THREE.WebGLRenderTarget(n, n, o);
      t.samples = samples;
      return keep(t);
    }
    // A picture drawn once with the 2D canvas. draw(ctx, w, h) starts in black with white ink.
    function canvas(w, h, draw, { mip = false } = {}) {
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.fillStyle = g.strokeStyle = "#fff";
      draw(g, w, h);
      const t = new THREE.CanvasTexture(c);
      t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
      return keep(t);
    }

    function pass(m, to, u, clear) {
      if (u) set(m, u);
      quad.material = m; renderer.setRenderTarget(to); if (clear) renderer.clear();
      renderer.render(view, eye);
    }
    // Draws one mesh or Points whose vertex shader already works in clip space.
    function drawObject(object, to) {
      const parent = object.parent, shown = object.visible;
      quad.visible = false; view.add(object); object.visible = true;
      renderer.setRenderTarget(to); renderer.render(view, eye);
      object.visible = shown; quad.visible = true; view.remove(object); if (parent) parent.add(object);
    }
    const blurMat = material(GLSL.BLUR, { tex: null, dir: [0, 0] }, solid()), copyMat = material(GLSL.COPY, { tex: null, k: 1 }, solid());
    // from -> to by way of via (same size as to). r: radius in texels of to.
    function blur(from, to, via, r) {
      pass(blurMat, via, { tex: from.texture, dir: [r / to.width, 0] }); pass(blurMat, to, { tex: via.texture, dir: [0, r / to.height] });
    }
    const copy = (from, to, k = 1) => pass(copyMat, to, { tex: from.texture || from, k });

    // One layer of a scene into a target, on transparent black.
    function layer(scene, camera, n, to, { clear = true, shadows = false } = {}) {
      const mask = camera.layers.mask, sh = renderer.shadowMap.autoUpdate;
      camera.layers.set(n); renderer.shadowMap.autoUpdate = shadows;
      renderer.setRenderTarget(to); renderer.setClearColor(0, 0); if (clear) renderer.clear();
      renderer.render(scene, camera);
      camera.layers.mask = mask; renderer.shadowMap.autoUpdate = sh;
    }

    // Runs fn without auto clear, scene background or shadow surprises, then puts the renderer back.
    const col = new THREE.Color();
    function guard(scene, fn) {
      const was = { rt: renderer.getRenderTarget(), auto: renderer.autoClear, sh: renderer.shadowMap.autoUpdate, bg: scene && scene.background, col: renderer.getClearColor(col).getHex(), a: renderer.getClearAlpha() };
      renderer.autoClear = false; if (scene) scene.background = null;
      try { fn(); } finally {
        renderer.setClearColor(was.col, was.a); renderer.autoClear = was.auto; renderer.shadowMap.autoUpdate = was.sh;
        if (scene) scene.background = was.bg;
        renderer.setRenderTarget(was.rt);
      }
    }

    // World point -> [x, y] in 1080-space.
    const project = (p, camera) => { tmp.copy(p).project(camera); return [(tmp.x * 0.5 + 0.5) * 1080, (0.5 - tmp.y * 0.5) * 1080]; };
    return { THREE, renderer, size, side: 1080 / size, over, solid, material, set, target, msaa, canvas, pass, drawObject, blur, copy, layer, guard, project, dispose() { owned.forEach((x) => x.dispose()); } };
  }

  // ================================================================ camera
  // Turns the camera round a subject until it is no more than `limit` degrees off the way the subject faces.
  function clampAzimuth(THREE, camera, pos, heading, limit) {
    const lim = limit * DEG, a = Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z) - heading, rel = Math.atan2(Math.sin(a), Math.cos(a)), fix = clamp(rel, -lim, lim) - rel;
    if (!fix) return;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), fix);
    camera.position.set(camera.position.x - pos.x, camera.position.y, camera.position.z - pos.z).applyQuaternion(q);
    camera.position.x += pos.x; camera.position.z += pos.z; camera.quaternion.premultiply(q);
  }

  // One move per shot, solved from the time alone. Every value is a number or [start, end]:
  //   az, el, roll  degrees; az 0 looks at the front of the subject and is clamped to +-maxAzimuth of its heading
  //   fov           degrees
  //   h             half the height of the frame in metres at the subject, so its size does not depend on fov
  //   y             height of the point the lens looks at
  //   x             where the axis of the subject lands across the frame, -1..1
  //   follow        share of the travel of the subject the camera rides along with
  //   run           0 = settles early (default), 1 = even speed to the cut
  //   shake         strength of the kick on every word and on `kicks`: [seconds], 0 = none
  function createCameraRig({ THREE, maxAzimuth = 75 }) {
    const at = new THREE.Vector3();
    const pick = (v, e, or) => (v === undefined ? or : Array.isArray(v) ? lerp(v[0], v[1], e) : v);
    function apply(ctx, camera, state, move = {}) {
      const e = lerp(1 - Math.pow(1 - ctx.u, 2.2), ctx.u, move.run || 0), t = ctx.t, follow = move.follow === undefined ? 1 : move.follow;
      let kick = 0;
      ctx.shot.words.map((w) => w.t0).concat(move.kicks || []).forEach((x) => { if (t >= x - 1e-4) kick = Math.max(kick, Math.exp(-(t - x) * 13)); });
      kick *= move.shake === undefined ? 1 : move.shake;
      const fov = pick(move.fov, e, 40), h = pick(move.h, e, 3.4) * (1 + 0.05 * kick), d = h / Math.tan((fov * DEG) / 2);
      const az = state.heading + pick(move.az, e, 0) * DEG, el = pick(move.el, e, 0) * DEG;
      at.set(state.pos.x * follow, pick(move.y, e, 3) + state.pos.y * follow, state.pos.z * follow);
      camera.position.set(at.x + d * Math.sin(az) * Math.cos(el), Math.max(0.15, at.y + d * Math.sin(el)), at.z + d * Math.cos(az) * Math.cos(el));
      camera.up.set(0, 1, 0); camera.lookAt(at);
      camera.translateX(-pick(move.x, e, 0) * h + 0.05 * kick * Math.sin(t * 171)); camera.translateY(0.06 * kick * Math.sin(t * 133 + 1.7));
      camera.rotateZ((pick(move.roll, e, 0) + kick * 0.7 * Math.sin(t * 97)) * DEG);
      clampAzimuth(THREE, camera, state.pos, state.heading, maxAzimuth);
      camera.fov = fov; camera.aspect = 1; camera.near = 0.1; camera.far = 200;
      camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    }
    return { apply };
  }

  // ================================================================ lights
  // A key, a sky fill and two rims that ride with the camera, so the front of the subject is lit at every angle.
  function createLightRig({ THREE, scene, shadow = 1024 }) {
    const aim = new THREE.Object3D(), hemi = new THREE.HemisphereLight(0xe9ecff, 0x3a3440), key = new THREE.DirectionalLight(), rimA = new THREE.DirectionalLight(), rimB = new THREE.DirectionalLight();
    key.castShadow = shadow > 0;
    key.shadow.mapSize.set(shadow || 1, shadow || 1); key.shadow.bias = -0.0008; key.shadow.normalBias = 0.03; key.shadow.radius = 2;
    Object.assign(key.shadow.camera, { near: 1, far: 34, left: -5.5, right: 5.5, top: 5.5, bottom: -5.5 });
    [key, rimA, rimB].forEach((l) => { l.target = aim; });
    [hemi, key, rimA, rimB, aim].forEach((l) => { l.layers.enableAll(); scene.add(l); });
    // look.key: [radians off the lens axis, metres up, level]. look.y: height the lights aim at.
    function update(camera, state, look = {}) {
      const y = (look.y === undefined ? 3.4 : look.y) + state.pos.y, c = state.pos, az = Math.atan2(camera.position.x - c.x, camera.position.z - c.z), k = look.key || [0.7, 7, 0.95];
      const put = (l, a, r, up) => l.position.set(c.x + Math.sin(az + a) * r, y + up, c.z + Math.cos(az + a) * r);
      aim.position.set(c.x, y, c.z); aim.updateMatrixWorld();
      put(key, k[0], 11, k[1]); put(rimA, 2.6, 9, 4); put(rimB, -2.5, 9, 3);
      key.color.set(look.keyColor === undefined ? 0xffffff : look.keyColor); key.intensity = k[2];
      hemi.intensity = look.fill === undefined ? 0.3 : look.fill;
      rimA.color.set(look.rimColorA === undefined ? 0xffffff : look.rimColorA); rimB.color.set(look.rimColorB === undefined ? 0xffffff : look.rimColorB);
      rimA.intensity = look.rim === undefined ? 0.8 : look.rim; rimB.intensity = rimA.intensity * 0.85;
    }
    return { hemi, key, rimA, rimB, aim, update };
  }

  // ================================================================ final pass
  // Frames on which a "flash" cut splits the picture into pure black and white: the cut and the frame after it.
  // Two flashes are never closer than `gap` seconds, which keeps a film under three full-frame flips a second.
  function planFlashes(score, gap = 0.34) {
    const out = {}; let last = -1e9;
    score.shots.forEach((s) => { if (s.cut === "flash" && s.f0 - last >= gap * H.FPS) { out[s.f0] = out[s.f0 + 1] = 1; last = s.f0; } });
    return out;
  }

  // Draw into post.main, then call post.finish(). Two kinds of picture:
  //   finished  what the effects of this library hand over: screen colours, 0..1. Only edges, scanlines and flash are added.
  //   linear    your own scene in linear HDR light (finished: false). It also gets bloom and the tone curve
  //             c = 1 - exp(-c * exposure), then gamma 2.2. The curve never clips, so blacks stay black and nothing is dithered.
  function createPost({ THREE, renderer, size = 1080, passes }) {
    const own = !passes, X = passes || createPasses({ THREE, renderer, size }), main = X.msaa(size);
    const pyr = [4, 8, 16].map((q) => X.target(Math.ceil(size / q)));
    const TAP = "varying vec2 v; uniform sampler2D t; uniform vec2 px; vec3 s(vec2 d){ return min(texture2D(t, v + d * px).rgb, vec3(4.)); }";
    const bright = X.material(TAP + "void main(){ vec3 c = (s(vec2(-1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.)) + s(vec2(1.))) * .25; gl_FragColor = vec4(c * smoothstep(1.05, 2.2, max(c.r, max(c.g, c.b))), 1.); }", { t: null, px: [0, 0] }, X.solid());
    const down = X.material(TAP + "void main(){ gl_FragColor = vec4(s(vec2(0.)) * .5 + (s(vec2(-1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.)) + s(vec2(1.))) * .125, 1.); }", { t: null, px: [0, 0] }, X.solid());
    const up = X.material(TAP + "void main(){ gl_FragColor = vec4((s(vec2(-1., 0.)) + s(vec2(1., 0.)) + s(vec2(0., -1.)) + s(vec2(0., 1.))) / 12. + (s(vec2(-.5)) + s(vec2(.5, -.5)) + s(vec2(-.5, .5)) + s(vec2(.5))) / 6., 1.); }", { t: null, px: [0, 0] }, { blendDst: THREE.OneFactor });
    const FINAL = GLSL.LIB + `
      uniform sampler2D t, b; uniform float px, exposure, bloom, scan, tick, thr, inv, cut, hitK; uniform vec3 hit;
      const vec3 LUM = vec3(.3, .55, .15);
      float Y(vec3 c){ float l = dot(c, LUM); return l / (l + .5); }
      vec3 at(vec2 d){ return texture2D(t, v + d * px).rgb; }
      // Edge filter: blurs along an edge, only where the four diagonal neighbours disagree.
      vec3 smoothed(){
        vec3 m = at(vec2(0.)); float a = Y(at(vec2(-1., 1.))), c1 = Y(at(vec2(1.))), c = Y(at(vec2(-1.))), d = Y(at(vec2(1., -1.))), e = Y(m);
        float mn = min(e, min(min(a, c1), min(c, d))), mx = max(e, max(max(a, c1), max(c, d)));
        if (mx - mn < max(.03, mx * .1)) return m;
        vec2 g = vec2(c + d - a - c1, a + c - c1 - d); g = clamp(g / (min(abs(g.x), abs(g.y)) + max((a + c1 + c + d) * .03, .008)), -8., 8.);
        vec3 A = (at(-g * .1667) + at(g * .1667)) * .5, B = A * .5 + (at(-g * .5) + at(g * .5)) * .25; float y = Y(B);
        return y < mn || y > mx ? A : B;
      }
      void main(){
        #ifdef CRISP
          vec3 c = at(vec2(0.));
        #else
          vec3 c = smoothed();
        #endif
        #ifdef LINEAR
          vec3 h = texture2D(b, v).rgb * bloom; float hm = max(h.r, max(h.g, h.b));
          c += h * hm / (hm + .05) * (1. - .88 * smoothstep(.12, .9, max(c.r, max(c.g, c.b)))); // the halo fades where the picture is already lit
          c = pow(1. - exp(-max(c, 0.) * exposure), vec3(.4545));
        #endif
        float raw = dot(c, LUM); vec2 p = P;
        c *= 1. + scan * (cos((1080. - p.y) * 2.0943951) * .5 + .05 + .4 * smoothstep(.93, 1., fract((1080. - p.y) / 1080. + tick / 190.)));
        c = mix(c, raw < .5 ? hit * raw * 2. : mix(hit, vec3(1.), raw * 2. - 1.), hitK);
        c = mix(c, vec3(smoothstep(cut - .02, cut + .02, raw)), thr);
        c = mix(c, 1. - vec3(smoothstep(cut - .17, cut + .18, raw)), inv);
        gl_FragColor = vec4(c, 1.);
      }`;
    const u = { t: main.texture, b: pyr[0].texture, px: 1 / size, exposure: 1.5, bloom: 0, scan: 0, tick: 0, thr: 0, inv: 0, cut: 0.42, hit: [0, 0, 0], hitK: 0 };
    const made = {};
    const final = (crisp, linear) => { const id = `${+crisp}${+linear}`; return (made[id] = made[id] || X.material(FINAL, u, { ...X.solid(), defines: { ...(crisp && { CRISP: 1 }), ...(linear && { LINEAR: 1 }) } })); };
    const step = (m, from, to, k) => X.pass(m, to, { t: from.texture, px: [k / from.width, k / from.height] });

    //   flash     0..1, black-and-white threshold at `cut`    invert  the same, as a negative
    //   hit       [r, g, b] duotone over the whole frame      scan    scanline depth
    //   crisp     true leaves the edges alone: for pictures made of dots or hard pixels
    function finish({ to = null, finished = true, crisp = false, exposure = 1.5, bloom = 0.6, scan = 0, flash = 0, invert = 0, cut = 0.42, hit = null, f = 0 } = {}) {
      X.guard(null, () => {
        if (!finished && bloom > 0) { step(bright, main, pyr[0], 1); step(down, pyr[0], pyr[1], 1); step(down, pyr[1], pyr[2], 1); step(up, pyr[2], pyr[1], 2); step(up, pyr[1], pyr[0], 2); }
        X.pass(final(crisp, !finished), to, { t: main.texture, b: pyr[0].texture, exposure, bloom: finished ? 0 : bloom, scan, tick: f, thr: flash, inv: invert, cut, hit: hit || [0, 0, 0], hitK: hit ? 1 : 0 });
      });
      renderer.setRenderTarget(null);
    }
    return { main, finish, dispose() { if (own) X.dispose(); } };
  }

  H.GLSL = GLSL;
  H.createPasses = createPasses;
  H.clampAzimuth = clampAzimuth;
  H.createCameraRig = createCameraRig;
  H.createLightRig = createLightRig;
  H.planFlashes = planFlashes;
  H.createPost = createPost;
})(typeof window !== "undefined" ? window : globalThis);
