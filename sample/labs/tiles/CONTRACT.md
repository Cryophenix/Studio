# The effects contract


The one contract of every effect, in `scene/fx/` and in a lab's `effects/`.

### Files

- `<id>.js` and `<id>.json`, the id the file name; data the effect reads at load in `<id>/`; three.js of the Studio and nothing else at run time; no effect imports another.
- Tuning is data, never code: every number a person would turn is a parameter of the json.

### The json

- `id`, `family` (`geometry`, `surface`, `light`, `frame`), `group` (`stone`, `frost`, `light`, `glass`, `things`, `picture`), `label` (plain words), `order` (frame passes run by it: below 70 in linear light before tone mapping, from 70 on the displayed picture).
- `params`: `{ "<name>": { "value", "min", "max", "step", "unit", "label" } }`, or `{ "type": "colour", "value": "#rrggbb", "label" }`.
- `input`: what it reads from the geometry or the scene, in words; `appliesTo`: which materials, in words; `applies` (optional): a regular expression of the material names it acts on.
- `cost`: measured, alone, with the machine and the size of the picture; never guessed.
- Optional: `needs` (feature ids it needs on), `plugs` (`{ "<step>": "<what>" }`, the frame steps it adds to beyond its family's own), `depth: true` (a frame effect that reads depth), `trial: true` (wired, not yet chosen: off, left out of `all` and groups unless named).

### surface

`export default { uses, key(params, facts), patch(shader, params, options) }`, run in every MeshStandardMaterial's `onBeforeCompile`.

- `patch` only inserts code after a chunk include (`insertAfter` of `render/kit.js`) among `common`, `begin_vertex`, `worldpos_vertex`, `color_fragment`, `roughnessmap_fragment`, `normal_fragment_maps`, `emissivemap_fragment`, `aomap_fragment`, `lights_fragment_end`, `opaque_fragment`; never replaces one.
- Every name it adds starts with `fx_<id>_` (an id's dashes as `_`); uniforms are made from the parameters by name, so a slider changes a uniform without a recompile.
- `uses`: the shared preludes it reads (`world` gives `fxWorld`, `worldNormal` `fxWorldNormal`, `worldWidth`, `faceNormal`, `shadedNormal`, `valueNoise`, `gradientNoise`, `hash3`).
- `key` returns every parameter compiled in and every fact its code reads; `options` holds the host's facts of the material and `show`: with `show` it paints its own mask.
- It works without texture coordinates; anything it needs from the geometry is named in `input`.

### light

`export default { load?(params), attach({ scene, renderer, camera, frame, invalidate }, params) }` returning `{ update(params), detach() }`; `frame.plug(step, hooks)` adds to a step of the frame its json's `plugs` names.

### frame

`export default { create(renderer, params) }` returning `{ uniforms, glsl: { head, body }, prepare?(frame), setSize(width, height), update(params), dispose() }`: every frame effect on is joined into one full-screen pass; `body` changes `c`, the colour, and may read `fx_tap(offset)`, `fx_depth`, `fx_viewZ`, `fx_sky` (with `depth: true`); `prepare` draws its own passes first (`frame.colour` is the drawn picture).

### geometry

`export default { build(input, params, seed) }` returning `[{ name, material, positions, normals, indices, uvs? }]`: a pure function, deterministic, no DOM, no renderer, run by the bake on the layers the input names; triangles counter-clockwise from outside, single-sided.

### Rules

- Switchable at run time without a reload; cost measured alone; no comments except for maths.
