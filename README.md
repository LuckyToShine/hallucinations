# Hallucinations

Visual effects in Three.js for videos made with HyperFrames, which renders HTML to video: poster cutouts, HUD cut-ins, a transformation staged as a system crash, animated album covers, blueprint echoes, god rays, halftone type, a flame dissolve, and four short films built on one idea each: light that outlives its statue, a shadow that moves first, a figure printed as a receipt and ink that folds into creatures. They are plain scripts without a build step. Every frame is computed from the time alone, so a preview and a render show the same picture. The figures in the demos, the covers and the lettering are drawn by code, and the repository contains no models, pictures, fonts or sound files.

## Quick start

You need Node.js 22.19 or newer. Rendering also needs FFmpeg.

```sh
git clone https://github.com/LuckyToShine/hallucinations
cd hallucinations
npm install
npm run preview       # opens the demo in the HyperFrames studio
npm run render:demo   # writes renders/demo-540.mp4
```

The demo is 540 x 540 at 60 frames per second and lasts 25.5 seconds. For a sharp 1080 x 1080 version, which redraws every frame at that size:

```sh
npm run render:demo -- --resolution square --output ../renders/demo-1080.mp4
```

[`demo/demo.js`](demo/demo.js) uses the first eleven effects below in one score. The last four each have a demo of their own, see [The four film demos](#the-four-film-demos).

## Effects

Each file in `src/effects/` starts with a comment that lists all options and shot fields.

| Effect | File | Factory | What it looks like | Main shot fields |
| --- | --- | --- | --- | --- |
| Swiss vector | `swiss-vector.js` | `createSwissVector` | The subject as a cutout in three flat inks on poster plates, and a tear that rips one picture into the next | `plate`, `hits`, `cuts`, `view`, `variant` |
| HUD cut-in | `hud-cutin.js` | `createHudCutin` | A targeting display that cuts to details of the subject, a pixel sweep that changes its outfit, two giant letters | `hud`, `targets`, `sweep`, `letters` |
| Nova panic | `nova-panic.js` | `createNovaPanic` | Signal red and star blue: a corridor of giant words, a nova, starry limbs with rings of text, hollow squares, closing hexagons and a figure that cracks open | `nova`, `targets`, `ignite`, `from`, `turn` |
| Cover stage | `cover-stage.js` | `createCoverStage` | A music player whose album cover is a 3D scene the subject can step out of | `cover`, `track`, `accent`, `breakout`, `view` |
| Blueprint stage | `blueprint-stage.js` | `createBlueprintStage` | Echoes of past poses on paper or cobalt that snap to a glowing blueprint, before engraved backdrops | `ground`, `snapAt`, `backdrop`, `echo`, `fan`, `rings` |
| Pixel stretch | `blueprint-stage.js` | `createPixelStretch` | Hard bars pulled out of the picture over the last two frames before a cut | `bridge` |
| Silhouette rays | `silhouette-rays.js` | `createSilhouetteRays` | A black figure in front of huge burning letters that throw rays, and a chalk close-up that bursts into dust | `rays`, `flareAt`, `look`, `shatterAt` |
| Halftone type | `halftone-type.js` | `createHalftoneType` | Pixel lettering filled with dots, opened by a blinking box | word fields, see below |
| Inverted words | `halftone-type.js` | `createInvertedWords` | Giant words that turn the picture over inside their letters | `giant` on a word |
| Watermark | `halftone-type.js` | `createWatermark` | A faint line of dots that picks black or white ink from the picture under it | none |
| Flame dissolve | `flame-dissolve.js` | `createFlameDissolve` | Inky fire that eats a finished picture down to black | `burn` |
| Last light | `last-light.js` | `createLastLight` | A stained-glass statue whose light dances on a black floor, goes on dancing when the glass shatters, then stands up as the real figure | `cam`, `lit`, `words`, `haze` |
| Shadow first | `shadow-first.js` | `createShadowFirst` | A sulfur-yellow sundial where the shadow makes every move before the body does, until the two trade places | `lead`, `sun`, `part`, `peel`, `view`, `clock` |
| Final receipt | `final-receipt.js` | `createFinalReceipt` | A figure burned line by line into a thermal receipt that lists the scene, becomes the road it runs on and is torn in half | `receipt`, `run`, `burn`, `print`, `tear`, `view` |
| Rorschach | `rorschach.js` | `createRorschach` | Wet ink on a page that folds through its spine and opens as a new creature each time, and the last one opens its eyes | `open`, `shut`, `hinge`, `flaps`, `eyes`, `cam` |

## The four film demos

These are 16:9, at 60 frames per second.

| Demo | Folder | Length | Size |
| --- | --- | --- | --- |
| Last Light | `demo-last-light/` | 15 s | 1920 x 1080 |
| Shadow First | `demo-shadow-first/` | 11 s | 1280 x 720 |
| Final Receipt | `demo-final-receipt/` | 12.5 s | 1920 x 1080 |
| Rorschach | `demo-rorschach/` | 10.5 s | 1920 x 1080 |

`npm install` fills each folder with the scripts it loads. After a change in `src/`, run `npm run setup` again. To preview or render one, work inside its folder:

```sh
cd demo-rorschach
npx hyperframes@0.10.68 preview
npx hyperframes@0.10.68 render --fps 60 --output ../renders/rorschach.mp4
```

The other three work the same way. Add `--resolution landscape` to render Shadow First at 1920 x 1080.

The films are silent when rendered. Final Receipt has a soundtrack that a script calculates, and FFmpeg adds it to the finished video. From the repository root, after rendering `renders/final-receipt.mp4`:

```sh
node demo-final-receipt/sound.mjs renders/final-receipt.wav
ffmpeg -i renders/final-receipt.mp4 -i renders/final-receipt.wav -c:v copy -c:a aac -b:a 192k renders/final-receipt-sound.mp4
```

## Use one effect in your own composition

HyperFrames only serves files inside the project folder. Copy `src/` into your project as `lib/`, and put `three.min.js` (r128) and `gsap.min.js` in `vendor/`. After `npm install` both are in this repository's `demo/vendor/`.

Load the scripts in this order: Three.js, GSAP, the four core files, then the effects you use. Everything ends up on one global, `Hallucinations`.

This `index.html` is a complete composition with one effect and a knot as its subject:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Knot</title>
    <style>
      html, body { margin: 0; background: #000; }
      #root { position: relative; width: 540px; height: 540px; overflow: hidden; background: #000; }
      #stage { display: block; width: 100%; height: 100%; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="3" data-width="540" data-height="540" data-fps="60">
      <canvas id="stage"></canvas>
    </div>
    <script src="./vendor/three.min.js"></script>
    <script src="./vendor/gsap.min.js"></script>
    <script src="./lib/core/clock.js"></script>
    <script src="./lib/core/pixel-type.js"></script>
    <script src="./lib/core/camera-fx.js"></script>
    <script src="./lib/core/line-art.js"></script>
    <script src="./lib/effects/silhouette-rays.js"></script>
    <script>
      const H = Hallucinations, DURATION = 3;
      const size = Math.round(540 * devicePixelRatio); // 540, or 1080 with --resolution square
      const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("stage"), preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(size, size, false);
      const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);

      // The subject: anything about 5.6 m tall that can say where it is at time t.
      const object = new THREE.Mesh(new THREE.TorusKnotGeometry(0.9, 0.28, 160, 24), new THREE.MeshStandardMaterial());
      object.position.y = 2.8;
      scene.add(object);
      const at = (y) => new THREE.Vector3(0, y, 0);
      const anchors = { crown: at(4.6), head: at(4), heart: at(2.8), handL: at(2.8), handR: at(2.8), wristL: at(2.8), wristR: at(2.8), footL: at(1), footR: at(1) };
      const state = { t: 0, pos: new THREE.Vector3(), heading: 0, anchors };
      const subject = {
        object,
        pose(t) { state.t = t; object.rotation.set(t * 0.4, t * 0.9, 0); object.updateMatrixWorld(true); return state; },
      };

      // The score: shots, and the words inside them.
      const score = H.createScore({
        duration: DURATION,
        shots: [
          { id: "one", start: 0, rays: "noir", move: { az: [10, -6], h: 3.4, y: 2.9 }, words: [{ text: "KNOT" }] },
          { id: "two", start: 1.5, rays: "white", move: { az: [-6, 8], h: 2.8, y: 2.9 }, words: [{ text: "LOOP", in: 1.6 }] },
        ],
      });

      const passes = H.createPasses({ THREE, renderer, size });
      const post = H.createPost({ THREE, renderer, size, passes });
      const rig = H.createCameraRig({ THREE });
      const rays = H.createSilhouetteRays({ THREE, renderer, scene, size, passes, subject, score });

      function renderAt(time) {
        const ctx = score.at(time), pose = subject.pose(ctx.t);
        rig.apply(ctx, camera, pose, ctx.shot.move);
        rays.render(ctx, pose, camera, post.main);
        post.finish({ f: ctx.f });
      }

      // HyperFrames seeks this timeline. It only carries the time.
      const clock = { t: 0 }, timeline = gsap.timeline({ paused: true });
      timeline.to(clock, { t: DURATION, duration: DURATION, ease: "none", onUpdate: () => renderAt(clock.t) });
      window.__timelines = window.__timelines || {};
      window.__timelines.main = timeline;
      window.addEventListener("hf-seek", (e) => renderAt(e.detail.time));
      renderAt(0);
    </script>
  </body>
</html>
```

`npx hyperframes@0.10.68 preview` in that folder plays it.

An effect draws its finished picture into the target you pass, here `post.main`, and `post.finish()` puts it on the canvas. The four film effects are the exception: they have their own targets and last pass and draw straight to the canvas, without `createPost`. To combine effects, keep one of each and choose by shot. Some have their own lens or light. Call those between `rig.apply` and `render`:

```js
if (fx.applyCamera) fx.applyCamera(ctx, state, camera);
if (fx.look) lights.update(camera, state, fx.look(ctx)); // lights = H.createLightRig({ THREE, scene })
```

The cover stage and nova panic set type in Inter, a font HyperFrames supplies. Name it in your CSS, as `demo/index.html` does, and wait for `cover.ready` and `nova.ready` before the first frame. If your setup is asynchronous, register it as `window.__hf.buildReady.anyName = promise` and HyperFrames will wait for it. The end of `demo.js` shows both.

## The subject

Most effects draw something you bring: a loaded model, a rig, or a group of meshes.

```js
const subject = {
  object,                // THREE.Object3D, already added to the scene, on layer 0
  pose(t) { return state; }, // moves the object to second t and returns where it is
  setVariant(name) {},   // optional: "base" or "alt", for the effects that change its outfit
};

const state = {
  t, pos, heading,       // seconds, Vector3 on the floor, radians around the vertical axis
  anchors: { crown, head, heart, handL, handR, wristL, wristR, footL, footR }, // world Vector3s
};
```

Three of the film effects ask for more or for something else, and their header comments say what. `createLastLight` needs a skinned triangle mesh, which `H.glassSubject(object, pose)` can make from a group of meshes. `createRorschach` takes a flat silhouette of bones and a curve. `createFinalReceipt` has optional extras for wings and footsteps.

- It faces +z, stands on y = 0 and is about 5.6 units tall. Put a model of another size in a scaled group.
- `pose(t)` must give the same result for the same `t`, in any order. Echo effects call it several times per frame.
- It may return the same state object every time.
- The anchors `kneeL`, `kneeR`, `elbowL` and `elbowR` are optional. Nova panic uses them to line up its text rings with a limb.
- Set `material.userData.blank = true` on a surface that should stay free of drawn lines, such as a visor, and `material.userData.lineArt = false` on glows and sparks.

[`demo/mannequin.js`](demo/mannequin.js) is a full example with poses and two outfits.

## Shots and words

`H.createScore({ duration, bpm, shots })` holds the timing. A shot lasts until the next one starts, and a word lasts until its `out` time or the end of the shot. Every other field you write is passed on to the effects.

```js
{ id: "intro", start: 0, plate: "disc", words: [
  { text: "HELLO", in: 0.5, out: 1.5, look: "press", fit: [60, 1020, 760, 980] },
  { text: "SIDE", in: 1, zone: [40, 420, 80, 520], yaw: 24 },
] }
```

Places are `[left, right, top, bottom]` in a 1080 x 1080 frame with y pointing down, whatever size you render. The film effects place their own words on the floor or the page instead, with the fields in their header comments.

| Word field | Meaning |
| --- | --- |
| `look` | `white`, `black`, `press`, `crimson`, `hot`, `ice`, `topline`, `card`, or your own `{ ink, gap, open, halo, cell, dot }` |
| `fit` | Largest level setting inside this rectangle |
| `zone`, `yaw`, `pitch`, `roll`, `persp` | The same for a word tilted in 3D, angles in degrees |
| `at` | Where it sits in the space left over, `[0.5, 0.5]` is the middle |
| `lines` | `"TWO\|LINES"`, set in two lines |
| `stretch`, `size`, `tall`, `within` | Fill the rectangle exactly, fix the size, stretch the letters, size the word as part of a longer line |
| `optical`, `gaps`, `bold` | Letter spacing and weight, in font pixels |
| `cell`, `dot` | Pitch and radius of the dot screen |
| `box`, `rundown` | Frames of the opening box, and of the exit that switches the word off like an old tube |
| `giant` | Rectangle for `createInvertedWords` |
| `rows` | Rectangles on the wall behind the subject, for `createSilhouetteRays` |

Pass a `type` object to an effect and it prints the words of the moment in the right layer. Without one it draws no words, except for `createSilhouetteRays`, `createNovaPanic` and the four film effects, which build them into the scene.

## Your own letters

The built-in face is an original 5 x 7 pixel design. Replace any glyph with a grid of up to 12 x 17 cells, written from top to bottom. The last row sits just below the baseline. The built-in capitals leave one empty column on each side and fill the 14 rows above the baseline, like the one below. Set your glyphs before you create the effects, because they keep the shapes they have drawn.

```js
H.Type.setGlyphs({
  I: [
    ".##########.", ".##########.",
    ".....##.....", ".....##.....", ".....##.....", ".....##.....", ".....##.....",
    ".....##.....", ".....##.....", ".....##.....", ".....##.....", ".....##.....",
    ".##########.", ".##########.",
    "............",
  ],
});
```

`H.Type.reset()` brings the original letters back.

## Rules that keep renders repeatable

HyperFrames may draw frames in any order and in several browsers at once.

- Compute everything from `ctx = score.at(time)`. Steps are counted in frames of a fixed 60 per second.
- Keep nothing from one frame for the next. Bake simulations while building.
- Do not use `Math.random`, clocks, timers or `requestAnimationFrame`. `H.mulberry32(seed)` gives seeded random numbers for building.
- Load files before the first frame, never while drawing.

`npm run audit` searches the source for these and `npm run check` also runs the HyperFrames checks on the main demo in `demo/`.

## Versions and licence

Written for and tested with Three.js r128, as a global script. Later releases changed colour handling and removed parts of the API used here, so they are not supported.

The code in this repository is under the [MIT licence](LICENSE). It does not include Three.js ([MIT](https://github.com/mrdoob/three.js/blob/r128/LICENSE)) or GSAP ([standard licence](https://gsap.com/standard-license)). npm downloads both when you install.
