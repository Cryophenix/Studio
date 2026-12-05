# The effects contract

The one contract of every effect: the Studio's in `engine/scene/fx/`, a project's in its `effects` folder, a lab's in `effects/`.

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
