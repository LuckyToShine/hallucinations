// Hallucinations core: line art.
// Turns the meshes on layer 0 of a scene into one line map, the drawing that blueprint-stage, silhouette-rays and the
// inverted words of halftone-type all sample. Normals, ids, brightness and depth go into a buffer first; the lines are
// the places where those jump.
//
// A mesh is drawn when its material reacts to light (Standard, Lambert, Phong). material.userData can say otherwise:
//   lineArt: false   leave it out (glows, rings, sparks)
//   blank: true      its surface carries no inner lines, for a face or a visor that must stay empty
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const { LIB } = H.GLSL;

  const VS = `
    #include <common>
    #include <skinning_pars_vertex>
    varying vec3 vN; varying vec2 vU; varying float vZ;
    void main(){
      vU = uv;
      #include <beginnormal_vertex>
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <defaultnormal_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      #include <project_vertex>
      vN = normalize(transformedNormal); vZ = -mvPosition.z;
    }`;
  // xy: normal, z: id + brightness * .9 (.95 marks a blank surface), w: depth.
  const FS = `
    varying vec3 vN; varying vec2 vU; varying float vZ; uniform float id, cutoff, luma, blank; uniform sampler2D map;
    void main(){
      float l = luma;
      #ifdef MAP
        vec4 c = texture2D(map, vU); if (c.a < cutoff) discard; l *= dot(c.rgb, vec3(.3, .55, .15));
      #endif
      vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
      l = blank > .5 ? .95 : clamp(l, 0., 1.) * .9;
      gl_FragColor = vec4(n.xy, id + l, vZ);
    }`;
  // The line map. r: outline band, g: inner lines, b: body, a: brightness. px: one step of the line width.
  const LINE = LIB + `
    uniform sampler2D g; uniform vec2 px; uniform float wide;
    vec4 at(vec2 d){ return texture2D(g, v + d * px); }
    vec3 N(vec4 c){ return vec3(c.xy, sqrt(max(0., 1. - dot(c.xy, c.xy)))); }
    float blank(vec4 c){ return step(.925, fract(c.b)); }
    void main(){
      vec4 c = at(vec2(0.)); float m = step(.001, c.a), any = m, every = m, e = 0.;
      vec2 D[4]; D[0] = vec2(1., 0.); D[1] = vec2(0., 1.); D[2] = vec2(.72, .72); D[3] = vec2(.72, -.72);
      for (int i = 0; i < 4; i++) {
        vec4 a = at(D[i] * wide), b = at(-D[i] * wide); float ma = step(.001, a.a), mb = step(.001, b.a);
        any = max(any, max(ma, mb)); every = min(every, min(ma, mb));
        a = at(D[i]); b = at(-D[i]);
        if (m > 0. && a.a > 0. && b.a > 0.) {
          float bend = abs(1. / a.a + 1. / b.a - 2. / c.a) * c.a;
          e = max(e, smoothstep(.007, .014, bend));
          e = max(e, step(.5, abs(floor(a.b) - floor(b.b))) * .85);
          e = max(e, smoothstep(.62, .3, dot(N(a), N(b))) * .7);
          e = max(e, smoothstep(.3, .55, abs(fract(a.b) - fract(b.b))) * .6 * (1. - max(blank(a), blank(b))));
        }
      }
      gl_FragColor = vec4(any - every * m, e * m * (1. - blank(c)), m, fract(c.b) / .9 * m * (1. - blank(c)));
    }`;

  function createLineArt({ THREE, renderer, scene, size = 1080, passes }) {
    const own = !passes, X = passes || H.createPasses({ THREE, renderer, size });
    // Twice the frame, so that lines stay smooth when they are sampled.
    const g = X.target(size * 2, { near: true, depth: true }), line = X.target(size * 2, { type: "byte" });
    const lines = X.material(LINE, { g: g.texture, px: [1 / 1080, 1 / 1080], wide: 2 }, X.solid()), made = new Map();
    const first = (o) => (Array.isArray(o.material) ? o.material[0] : o.material);
    const drawn = (m) => (m.userData.lineArt === undefined ? !!(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial) : m.userData.lineArt);

    function flat(o) {
      const m = first(o), key = m.uuid + (o.isSkinnedMesh ? "s" : "");
      if (!made.has(key)) {
        const c = m.color, luma = c ? Math.pow(0.3 * c.r + 0.55 * c.g + 0.15 * c.b, 0.4545) : 0.5;
        made.set(key, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, side: m.side, skinning: !!o.isSkinnedMesh, defines: m.map ? { MAP: 1, USE_UV: 1 } : {},
          uniforms: { id: { value: 1 + ((made.size * 7) % 15) }, cutoff: { value: m.alphaTest || 0 }, luma: { value: Math.min(1, luma) }, blank: { value: m.userData.blank ? 1 : 0 }, map: { value: m.map || null } } }));
      }
      return made.get(key);
    }

    // Draws the scene as it stands now into `texture`. w: step of the inner lines, wide: step of the outline, both in
    // 1080-space pixels. only(mesh): draw some of the meshes. Call it inside passes.guard().
    function draw(camera, { w = 1, wide = 1.8, only } = {}) {
      const was = [];
      scene.traverse((o) => {
        if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !(o.layers.mask & 1)) return;
        was.push([o, o.material, o.visible]);
        if (!o.isMesh || !drawn(first(o)) || (only && !only(o))) o.visible = false; else o.material = flat(o);
      });
      // visible = false would hide the children of a mesh too, so meshes that are left out must be leaves of the scene graph.
      X.layer(scene, camera, 0, g);
      was.forEach(([o, m, shown]) => { o.material = m; o.visible = shown; });
      X.pass(lines, line, { px: [w / 1080, w / 1080], wide: wide / w });
    }
    return { draw, texture: line.texture, buffer: g.texture, dispose() { made.forEach((m) => m.dispose()); if (own) X.dispose(); } };
  }

  H.createLineArt = createLineArt;
})(typeof window !== "undefined" ? window : globalThis);
