# The effects contract

The one contract of every effect: the Studio's in `engine/scene/fx/`, a project's in its `effects` folder, a lab's in `effects/`. A timed effect (a blow, a spell: it starts, plays and ends) has its own shape, the last section.

## Files

- `<id>.js` and `<id>.json`, the id being the file name. Data the effect reads at load goes in `<id>/`.
- Three.js of the Studio and nothing else at run time. No effect imports another.
- Tuning is data, never code: every number a person would turn is a parameter in the json.
- Switchable at run time without a reload. No comments in code, except for maths.

## The json

- `id`, `family` (`geometry`, `surface`, `light`, `frame`), `group` (`stone`, `frost`, `light`, `glass`, `things`, `picture`), `label` (plain words), `order` (frame passes run by it: below 70 in linear light, from 70 on the displayed picture).
- `params`: `{ "<name>": { "value", "min", "max", "step", "unit", "label" } }`, or `{ "type": "colour", "value": "#rrggbb", "label" }`.
- `input`: what it reads from the geometry or the scene, in words. `appliesTo`: which materials, in words. `applies` (optional): a regular expression of the material names it acts on.
- `cost`: measured alone, with the machine and the picture's size; never guessed.
- Optional: `override: true` (a project effect drawn in place of the Studio's of the same id), `needs` (feature ids it needs on), `plugs` (`{ "<step>": "<what>" }`, frame steps it adds to), `depth: true` (a frame effect that reads depth), `trial: true` (wired, not yet chosen).

## surface

`export default { uses, load?(params, { data }), key(params, facts), patch(shader, params, options) }`, run in every MeshStandardMaterial's `onBeforeCompile`.

- `patch` only inserts code after a chunk include (`insertAfter` of `engine/render/kit.js`), never replaces one.
- The chunks: `common`, `begin_vertex`, `worldpos_vertex`, `color_fragment`, `roughnessmap_fragment`, `normal_fragment_maps`, `emissivemap_fragment`, `aomap_fragment`, `lights_fragment_end`, `opaque_fragment`.
- Every name it adds starts with `fx_<id>_` (dashes as `_`). Uniforms are made from the parameters by name, so a slider changes a uniform without a recompile.
- `uses`: the shared preludes it reads (`world`, `worldNormal`, `worldWidth`, `faceNormal`, `shadedNormal`, `valueNoise`, `gradientNoise`, `hash3`).
- `key` returns every parameter compiled in and every fact its code reads. `options` holds the material's facts, and `show`: with it the effect paints its own mask.
- Facts: `layer` (a place mesh's layer), `place` and `level`, `slot`, `set`, `relief`, `blocks`, `living` (people, animals, plants), and `<name>: true` for each per-point attribute a place mesh carries. `applies` is tested against `layer`, else `model`, else `massing`.
- To read a per-point attribute, declare `attribute <type> <name>;` in the vertex `common` only when its fact is true, and pass it on in a varying of your own.
- `slots` (optional): the surface slots it acts on alone. A slot drawn with `map`, `shuffle`, `cut` or a relief offers `fxSlotUv`, `fxSlotUvDx`, `fxSlotUvDy`, `fxSlotTile`, `fxSlotColour`, `fxSlotSample(picture, uv)`, and `fxSlotRelief` with a relief.
- `data` (optional): the names of the place data it reads. `load` gets `data(name)` and runs again each time a page loads place data; every material is then compiled again.
- It works without texture coordinates; anything it needs from the geometry is named in `input`.

## light

`export default { load?(params, { data }), attach({ scene, renderer, camera, frame, invalidate, data }, params) }` returning `{ update(params), detach() }`.

- `frame.plug(step, hooks)` adds to a frame step its json's `plugs` names.
- `data(name)`: that place data of every loaded place, `[{ path, value }]`. An effect whose json lists `data` is attached again when a page loads place data.

## frame

`export default { create(renderer, params) }` returning `{ uniforms, glsl: { head, body }, prepare?(frame), setSize(width, height), update(params), dispose() }`.

- Every frame effect on is joined into one full-screen pass. `body` changes `c`, the colour, and may read `fx_tap(offset)`, and with `depth: true` `fx_depth`, `fx_viewZ`, `fx_sky`.
- `prepare` draws its own passes first; `frame.colour` is the picture drawn so far.

## geometry

`export default { build({ meshes, up, seed, name, data, level }, params) }` returning `[{ name, material: { colour, roughness, metalness }, positions, normals, indices, uvs?, colours?, attributes? }]`.

- A pure, deterministic function with no DOM and no renderer, run in Node by the bake. Triangles counter-clockwise from outside, single-sided.
- `meshes`: `[{ positions, normals, indices, material, layer?, colours, attributes, prop? }]`: a model's finest level in its own metres, or a place's drawn meshes in world placement (plan x, level, y as x, y, z). `normals` may be null for place geometry.
- `seed` comes from the asset id or node path, `name` is that id or path, `data` the place's data (`{}` for a model), `level` the place's level.
- `props` (optional): on a place it also gets the place's own props, each a copied mesh in world placement with `prop: { asset, path }`. `true` the finest model, `"coarsest"` the coarsest baked level, `"boxes"` the record's box (far less memory).
- It finds what it needs (ledges, eaves, slabs) in the meshes, by material names, with helpers in its own `<id>/` folder.
- A built mesh's `name` may be a slot part (`*/<name>`), so slots and swaps draw it. `hides` (optional): the place layers it replaces while drawn.
- Where it runs is the project's choice, never the effect's: `<content>/geometry.json`. Its params are read at bake time: a change rebakes, and page sliders do not move it.

## timed

`<id>.js` in the project's `timed.effects` folder: `export default { label, stage?, settings, ranges?, create(host) }`, `create` returning `{ start(inputs), step(dt), clear(), facts?(), dispose?() }`. Its helpers and settings files go in `<id>/`. It is no feature and has no json.

- It imports `three` and its own files: nothing of a game, nothing of the Studio. Everything else is handed by the host.
- `create(host)` runs once and makes everything it will ever draw: pools, materials, warm-up. `start(inputs)` plays one more; many may live at once. `step(dt)` moves every live one on by `dt` seconds. `clear()` ends them all and leaves nothing drawn. `facts()` returns plain counts for budgets.
- What it shows depends only on the steps it was given and on `host.random()`: never on the wall clock, never on `Math.random`. From zero, with the same seed and the same steps, it draws the same picture. `verify` plays it twice without a renderer (`host.renderer` is null there) and compares its counts.
- `host`: `scene` (a group of its own: what it adds there is removed and freed with it), `camera`, `renderer`, `ground` (`{ y, kind }`), `time` (seconds since the host was reset), `random()`, `frame`, `base`, `cue(type, data?)` (a named moment a game or a budget listens to).
- `host.frame`, the values every shader of the base shares: `uTime`, `uDelta`, `uResolution`, `uCameraNear`, `uCameraFar`, `uSceneDepth` (the scene's depth without the effects, packed as three.js `RGBADepthPacking` at the size of the picture and given by `host.depth(texture)`; without one, a stand-in at the far plane, and nothing fades), `uLightDir` (towards the sun).
- `host.base`, the shared code (`engine/timed/base/index.js`): particles (`ParticleShape`, `RateEmitter`), decals (`DecalType`), bursts (`BurstMode`), `createRibbonStrip`, `noiseGLSL`, `commonGLSL`, `ObjectPool`, maths (`Easing`, `clamp`, `lerp`, `envelope`, `randRange` ...), colour (`getColor`, `makeColor`), layers.
- The host owns one of each shared system: `host.particles.get(name, options)`, `host.decals`, `host.bursts`, and `host.emit(system, count, params)`, which also hides a particle system once its last particle is dead. `host.reserve('decals' | 'bursts', type, most)` fills a pool ahead.
- `host.warm(object)` draws a hidden object's program once, on the first frame; `host.warmMaterial(material, geometry?)` does it for a material alone. `host.flash(colour, distance, decay?)` returns `{ position, color, intensity }`: the host lights the scene with the strongest few.
- `inputs.points`: `{ <name>: { position, direction, speed } }`, kept current by the host before each step: `bladeTip`, `bladeBase`, `rightHand`, `leftHand`, `chest`, `head`, `feet`, `targetChest`, `targetHead`, `targetFeet`.
- `inputs.place` (the caster's feet), `inputs.heading` (radians as three.js `rotation.y`: 0 faces +z, a quarter turn faces +x), `inputs.radius` (metres to the target). `inputs.track(name, seconds)`, when the host knows the motion ahead (the stage does, a game may not): a point at any time of the effect.
- `settings`: plain values in a tree (numbers, booleans, `#rrggbb` colours), read by the effect as it runs. `ranges`: `{ '<path.to.setting>': { min, max, step, label } }`, each optional, for sliders and sweeps. A host that changes a setting makes the effect again.
- `settings.beats`: `{ <name>: seconds }`. `settings.freezes`: `[{ at, seconds }]`. `settings.shakes`: `[{ at, seconds, strength }]`. `settings.flashes`: `[{ at, seconds, strength }]`. `settings.dims`: `[{ at, seconds, amount }]`. `at` is a time or a beat's name. The host applies them (`engine/timed/timeline.js`): a freeze holds the clips of the caster and the target, a shake moves the camera, a flash adds `strength` to the picture's exposure and fades out, a dim takes the share `amount` off the scene's light and background so a glow reads on a bright ground. The effect does none of them, and its own light is never dimmed.
- `stage`: what the neutral stage plays it with: the caster's `clip`, the `length` in seconds (default: the clip's, else 2), the `range` in metres to the target (default 1.4), `react: { clip, at }` the clip the target plays from that time or beat on (before it, it stands; its points stay where it stands).
- A game takes its own copy: `export code engine/timed/host.js --to <folder>` copies the host, the base and their notices, and the game imports nothing of the Studio at run time. It makes one host (`createHost({ scene, camera, renderer, ground })`), adds each effect (`add(id, entry)`), and calls `advance(dt)` then `present()` each frame; `reset(seed)` clears everything. The base is MIT code of another project: the game lists it as the Studio's `ATTRIBUTION.md` does.
