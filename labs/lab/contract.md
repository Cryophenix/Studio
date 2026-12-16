# The effects contract

The one contract of every effect: the Studio's in `engine/scene/fx/`, a project's in its `effects` folder, a lab's in `effects/`. A VFX (a blow, a spell: it starts, plays and ends) has its own shape, the last section.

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

## vfx

`<id>.js` in the project's `vfx.effects` folder: `export default { label, stage?, settings, ranges?, create(host) }`, `create` returning `{ start(inputs), step(dt), clear(), facts?(), dispose?() }`. Its helpers and settings files go in `<id>/`. It is no feature and has no json.

- It imports `three` and its own files: nothing of a game, nothing of the Studio. Everything else is handed by the host.
- `create(host)` runs once and makes everything it will ever draw: pools, materials, warm-up. `start(inputs)` plays one more; many may live at once. `step(dt)` moves every live one on by `dt` seconds. `clear()` ends them all and leaves nothing drawn. `facts()` returns plain counts for budgets.
- What it shows depends only on the steps it was given and on `host.random()`: never on the wall clock, never on `Math.random`. From zero, with the same seed and the same steps, it draws the same picture. `verify` plays it twice without a renderer (`host.renderer` is null there) and compares its counts.
- `host`: `scene` (a group of its own: what it adds there is removed and freed with it), `camera`, `renderer`, `ground` (`{ y, kind }`), `time` (seconds since the host was reset), `random()`, `frame`, `base`, `cue(type, data?)` (a named moment a game or a budget listens to).
- `host.frame`, the values every shader of the base shares: `uTime`, `uDelta`, `uResolution`, `uCameraNear`, `uCameraFar`, `uSceneDepth` (the scene's depth without the effects, packed as three.js `RGBADepthPacking` at the size of the picture and given by `host.depth(texture)`; without one, a stand-in at the far plane, and nothing fades), `uLightDir` (towards the sun).
- `host.base`, the shared code (`engine/vfx/base/index.js`): particles (`ParticleShape`, `RateEmitter`), decals (`DecalType`), bursts (`BurstMode`), `createRibbonStrip`, `noiseGLSL`, `commonGLSL`, `ObjectPool`, maths (`Easing`, `clamp`, `lerp`, `envelope`, `randRange` ...), colour (`getColor`, `makeColor`), layers.
- The host owns one of each shared system: `host.particles.get(name, options)`, `host.decals`, `host.bursts`, and `host.emit(system, count, params)`, which also hides a particle system once its last particle is dead. `host.reserve('decals' | 'bursts', type, most)` fills a pool ahead.
- `host.warm(object)` draws a hidden object's program once, on the first frame; `host.warmMaterial(material, geometry?)` does it for a material alone. `host.flash(colour, distance, decay?)` returns `{ position, color, intensity }`: the host lights the scene with the strongest few.
- `inputs.points`: `{ <name>: { position, direction, speed } }`, kept current by the host before each step: `bladeTip`, `bladeBase`, `rightHand`, `leftHand`, `chest`, `head`, `feet`, `targetChest`, `targetHead`, `targetFeet`.
- `inputs.place` (the caster's feet), `inputs.heading` (radians as three.js `rotation.y`: 0 faces +z, a quarter turn faces +x), `inputs.radius` (metres to the target). `inputs.track(name, seconds)`, when the host knows the motion ahead (the stage does, a game may not): a point at any time of the effect.
- `settings`: plain values in a tree (numbers, booleans, `#rrggbb` colours), read by the effect as it runs. `ranges`: `{ '<path.to.setting>': { min, max, step, label } }`, each optional, for sliders and sweeps. A host that changes a setting makes the effect again.
- `settings.beats`: `{ <name>: seconds }`. `settings.freezes`: `[{ at, seconds }]`. `settings.shakes`: `[{ at, seconds, strength }]`. `settings.flashes`: `[{ at, seconds, strength }]`. `settings.dims`: `[{ at, seconds, amount }]`. `at` is a time or a beat's name. The host applies them (`engine/vfx/timeline.js`): a freeze holds the clips of the caster and the target (freezes that overlap hold once, for as long as they cover together), a shake moves the camera, a flash adds `strength` to the picture's exposure and fades out, a dim takes the share `amount` off the scene's light and background so a glow reads on a bright ground. The effect does none of them, and its own light is never dimmed.
- `stage`: what the neutral stage plays it with. It takes `clip` (the caster's), `length` in seconds (default: the clip's, else 2), `range` in metres to the target (default 1.4), `react: { clip, at, from, last: { clip, from } }` (the clip the target plays from that time or beat on, before which it stands; `from` is the second of the clip it starts at; `last` is what it plays for the last cast of a run, a single cast included), `repeat`, `scene` and `hands`, and refuses any other key. The target's points stay where it stands, unless `scene` keys its body.
- `stage.hands: 'empty'`: what the caster holds is drawn neither in the picture nor in the shadow, and `bladeTip` and `bladeBase` are the right hand.
- A game takes its own copy: `export code engine/vfx/host.js --to <folder>` copies the host, the base and their notices, and the game imports nothing of the Studio at run time. It makes one host (`createHost({ scene, camera, renderer, ground })`), adds each effect (`add(id, entry)`), and calls `advance(dt)` then `present()` each frame; `reset(seed)` clears everything. The base is MIT code of another project: the game lists it as the Studio's `ATTRIBUTION.md` does.

### A repeated spell: `stage.repeat`

`repeat: { every, release, lead }`, all three, with `stage.clip`.

- `release`: the second of the clip at which the spell leaves the hand (`spell-cast`: 1.14). `every`: seconds from one release to the next, 0.1 or more. `lead`: seconds from the start of the play to the first release, from 0 to `release`; the clip starts at `release - lead`. With `spell-cast`, a `lead` under 0.7 starts with the arm already on its way.
- "Times" (on the page, `times=4` in its address, `--times 4` on a strip) is 1 to 8. `create` runs once; `start(inputs)` runs once per cast, at `k * every` seconds, and earlier casts stay alive.
- An effect's own time starts at 0 in each `start`, and it releases at its own time `lead`. Beats, freezes, shakes, flashes, dims and `react.at` are written in that time and happen again for each cast. A freeze, shake, flash or dim written `last: true` happens only in the last cast, a single cast included.
- `inputs.turn` is `{ index, count }`. `inputs.hand` is `'rightHand'` or `'leftHand'`, the hand that throws this cast: take the release point from `inputs.points[inputs.hand]` and keep a copy of it. All casts share `inputs.points`; `inputs.track` reads in the cast's own time. A game's host may give neither: read `inputs.hand ?? 'rightHand'`.
- Under 0.7 s between releases the caster alternates hands: every other cast mirrors the upper body, the legs stay. From 0.7 s it is the same hand each time. Under 0.25 s the arms read as a blur.
- Every freeze holds the target. It holds the caster only when it ends early enough to catch up before the next release.
- `length` is one cast's (without it, the clip from `release - lead` on); the play lasts `length + (times - 1) * every`.
- An effect without `repeat` plays once, and "times" is greyed out.

### Its own camera and motion: `stage.scene`

`scene: { poses, bodies: { a, b }, shots, sway }`, each part optional: the format of the game's keyed pieces, so that a spell moves into the game as written. `sway: true` lets the hair, tail and coat of the keyed bodies trail their motion, starting again at each shot; without it they stay as bound. `a` is the caster, `b` the target. It needs `stage.length`. Frames are 60 to a second, from 0 to `length * 60 - 1`.

- Places are lab metres, those of a figure 1.78 m to the top of its head; the stage scales them to its figures. In the world `[x, y, z]`: x from caster to target, y up, z towards the close camera. In a pose: x to the figure's left, y up, z ahead.
- `poses`: `{ <name>: { hips: { height, forward, side, pitch, yaw, roll }, spine: { pitch, yaw, roll }, head: { pitch, yaw, roll }, handL: { at, elbow, turn }, handR: { at, elbow, turn, grip }, footL: { at, knee, turn }, footR: { at, knee, turn }, blade: { aim } } }`. `elbow`: `down`, `back`, `out`, `up`. `knee`: `front`, `out`, `in`. `turn`: `[pitch, yaw, roll]` in degrees. `grip`: 0 to 1. What a pose leaves out is as standing.
- `bodies.a`, `bodies.b`: keys in frame order, `{ f, pose, at, yaw, pitch, roll, ease, arc, hide, weapon }`. The first has `at`. `yaw` 0 faces +x and 180 faces -x (`a` starts at 0, `b` at 180); `pitch` and `roll` turn the whole body about its hips. A key keeps what it leaves out. `ease` (`linear`, `in`, `out`, `inout`, `step`) and `arc` (the height of a hop, in metres) belong to the move that arrives at the key. What a figure holds shows from a key with `weapon: true`.
- A keyed body ignores its clip (`stage.clip` for `a`, `react` for `b`), and the effect's points, `place`, `heading` and `radius` follow it. A figure without keys plays as before.
- `shots`: `[{ f, join, frames, colour, out: { frames, colour }, keys: [{ f, eye, aim, lens, roll, ease }], shake: [{ f, frames, strength }] }]`. `join` is `cut` or `fade` (from `colour`, over `frames`); `out` fades to a colour at the shot's end. `eye` and `aim` are `[x, y, z]` or `{ who, point, add }`, `point` one of `head`, `chest`, `hips`, `handL`, `handR`, `footL`, `footR`, `ground`, `bladeTip`, `bladeBase`. `lens` is the vertical field of view and `roll` a tilt, in degrees. The game's `mix` and `blur` are refused.
- Shots are seen in the `own` view (Own on the page, key 3; `view=own`, `--view own`), the default of an effect that has them; `battle` and `close` still work. `settings.shakes` move all three.
- Freezes hold neither keyed bodies nor shots: key the hold.
- Bodies and camera are placed when a picture is drawn, not at each step. In `step`, take places from `inputs.points` and `inputs.track`, never from a bone, and project to the screen in a mesh's `onBeforeRender`: a bone or `host.camera` read in `step` is one picture late and fails `vfx strip --twice`.
- With `repeat`, only `shots`: the repeat moves the bodies. Their frames may run past `length`, to the end of the eighth cast.

### The finished picture and the sky

- `host.screen({ uniforms, glsl })`: a full-screen pass after bloom and tone. `glsl` declares its own uniforms and defines `vec4 screen(vec2 uv)`, the pixel at `uv`. It is given `uPicture` (the finished picture, to read anywhere), `uStrength`, `uTime` and `uResolution`. It returns `{ uniforms, set(strength) }`. Strength starts at 0, at which nothing is drawn; the shader mixes by `uStrength` itself. Several may be live and run in the order they were made. Make them in `create`: they are freed with the effect and go to 0 on a reset. Without a renderer it does nothing, and so in a game's host until the game hands `createHost` its `screens`.
- On a graphics card the smoothed edges push a varying a little past its range: `pow(1.0 - vUv.x, k)` then breaks one pixel, and bloom turns the whole picture black. So does `1.0 - abs(snoise(p))`, which passes zero by a hair. Clamp what goes into `pow` and `sqrt`, and judge on the card (`--gpu`): software does not show it.
- The stage's two figures are the groups named `caster` and `target` in the scene that holds `host.scene`.
- A whole sky is a mesh of up to 200 m radius in `host.scene` with `side: BackSide`, `depthWrite: false` and a `renderOrder` below 0: the scene draws over it. `dims` do not reach a shader's own colour: fade it yourself.
