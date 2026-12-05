# Labs

A lab is an isolated folder where one agent works on one look alone (frost, light, stone, water, crystal) and hands back effects in the Studio's effects contract, ready to drop into `scene/fx/`.

- `studio lab new <name> [--topic "<words>"]` makes `<content>/labs/<name>/`: `BRIEF.md` (from `brief.md` here, the topic filled in), `CONTRACT.md` (the section below, copied), `effects/` with one working example effect, `sets/`, `reference/` for the pictures to match, and `README.md` with the page's address.
- `studio lab list` lists the labs, their effects and their kept parameter sets.
- The page `/studio/lab/?lab=<name>` (hash `fx=<id>`, `b=<id or set>`, `split`): the lab's small scene (`scene.js` here, or the lab's own `scene.glb`), drawn by the Studio's own view, light and effect chains; one effect of the lab on, with a slider per parameter of its json; A/B: the current values against a kept set, the json's values or another effect of the lab, shown side by side as two still pictures (`split`) or one after the other (B held down); Keep saves the values as a named set in `sets/<effect>.json`, Make default writes them into the effect's json as each parameter's `value`.
- `scaffold.mjs`: the folder made by `lab new`, the list. `page.js`, `scene.js`: the page. `server.js`: its desk (`POST /api/lab/keep {lab, effect, name, values}`, `POST /api/lab/default {lab, effect, values}`).
- A lab's effects are adopted by the page's feature registry at load (`adoptEffect` in `render/registry.js`), so they run through the same chains as `scene/fx/`; an id the registry already has (the Studio's or the project's) is refused.
- Porting a lab's result is copying `effects/<id>.js`, `<id>.json` and `<id>/` into `scene/fx/` (a Studio effect) or into the project's `effects` folder (`studio.config.mjs`), and taking `trial` off once chosen.

## Project effects

- A project's `effects` folder holds effects in this contract, its `features` folder feature notes and its `profiles` folder profiles; `render/features.js` joins them to the Studio's, so every page (scene, props, lab), the shot path, `look --fx`, `perf --profile` and `studio fx list` know them.
- One with the id of a Studio effect or feature, or the name of a Studio profile, is refused (a problem in `fx list` and `verify`) unless its json says `"override": true`; then it is drawn in place of the Studio's. An `override` with nothing to replace is a problem too.
- `verify` checks each project note: the id is the file name, family, group, label, params shaped as below, plugs, and the `.js` beside an effect; its imports resolve.
- The agent brief for a lab is the `lab` skill (`claude/skills/lab/SKILL.md`).

## The effects contract

The one contract of every effect, in `scene/fx/` and in a lab's `effects/`.

### Files

- `<id>.js` and `<id>.json`, the id the file name; data the effect reads at load in `<id>/`; three.js of the Studio and nothing else at run time; no effect imports another.
- Tuning is data, never code: every number a person would turn is a parameter of the json.

### The json

- `id`, `family` (`geometry`, `surface`, `light`, `frame`), `group` (`stone`, `frost`, `light`, `glass`, `things`, `picture`), `label` (plain words), `order` (frame passes run by it: below 70 in linear light before tone mapping, from 70 on the displayed picture).
- `params`: `{ "<name>": { "value", "min", "max", "step", "unit", "label" } }`, or `{ "type": "colour", "value": "#rrggbb", "label" }`.
- `input`: what it reads from the geometry or the scene, in words; `appliesTo`: which materials, in words; `applies` (optional): a regular expression of the material names it acts on.
- `cost`: measured, alone, with the machine and the size of the picture; never guessed.
- Optional: `override: true` (a project effect drawn in place of the Studio's of the same id), `needs` (feature ids it needs on), `plugs` (`{ "<step>": "<what>" }`, the frame steps it adds to beyond its family's own), `depth: true` (a frame effect that reads depth), `trial: true` (wired, not yet chosen: off, left out of `all` and groups unless named).

### surface

`export default { uses, key(params, facts), patch(shader, params, options) }`, run in every MeshStandardMaterial's `onBeforeCompile`.

- `patch` only inserts code after a chunk include (`insertAfter` of `render/kit.js`) among `common`, `begin_vertex`, `worldpos_vertex`, `color_fragment`, `roughnessmap_fragment`, `normal_fragment_maps`, `emissivemap_fragment`, `aomap_fragment`, `lights_fragment_end`, `opaque_fragment`; never replaces one.
- Every name it adds starts with `fx_<id>_` (an id's dashes as `_`); uniforms are made from the parameters by name, so a slider changes a uniform without a recompile.
- `uses`: the shared preludes it reads (`world` gives `fxWorld`, `worldNormal` `fxWorldNormal`, `worldWidth`, `faceNormal`, `shadedNormal`, `valueNoise`, `gradientNoise`, `hash3`).
- `slots` in its json (optional): the surface slots (`render/README.md`) it acts on alone; the fact `slot` names a material's slot.
- The fact `layer` names the layer of a place's own geometry (`floor`, `walls`; `scene/README.md`) and `place` its node path; `applies` is tested against `layer`, else `model` for a model, else `massing`. The fact `set` names the material set its slot is drawn with.
- Each per-point attribute a place mesh carries is the fact `<name>: true`; an effect reads it by declaring `attribute <type> <name>;` in the vertex `common` only when its fact is true (the one name not starting with `fx_<id>_`), passing it on in a varying of its own (`tile-variation` reads `slabSeed` so).
- `key` returns every parameter compiled in and every fact its code reads; `options` holds the host's facts of the material and `show`: with `show` it paints its own mask.
- It works without texture coordinates; anything it needs from the geometry is named in `input`.

### light

`export default { load?(params), attach({ scene, renderer, camera, frame, invalidate, data }, params) }` returning `{ update(params), detach() }`; `frame.plug(step, hooks)` adds to a step of the frame its json's `plugs` names.

- `data(name)`: the place data of that name of every loaded place, `[{ path, value }]` (`placeData` of the project's places module, `scene/README.md`); an effect whose json lists the names it reads in `data` is attached again when a page loads place data, since it may be attached before.

### frame

`export default { create(renderer, params) }` returning `{ uniforms, glsl: { head, body }, prepare?(frame), setSize(width, height), update(params), dispose() }`: every frame effect on is joined into one full-screen pass; `body` changes `c`, the colour, and may read `fx_tap(offset)`, `fx_depth`, `fx_viewZ`, `fx_sky` (with `depth: true`); `prepare` draws its own passes first (`frame.colour` is the drawn picture).

### geometry

`export default { build({ meshes, up, seed, name, data }, params) }` returning `[{ name, material: { colour, roughness, metalness }, positions, normals, indices }]`: a pure function, deterministic, no DOM, no renderer, run in Node by the bake; triangles counter-clockwise from outside, single-sided.

- `meshes`: the baked meshes it acts on, `[{ positions, normals, indices, material, attributes }]` (`material` the material's name, `attributes` the per-point attributes a place mesh carries, `{ <name>: { values, width } }`, else `{}`), with drawn place meshes only, the finest level of a model in its own metres, or a place in world placement (plan x, level, y as x, y, z): for `bake <path>` the place's props merged by material, then one mesh per mesh of its place geometry; for `bake` (what the page draws) its place geometry alone. `normals` may be null for place geometry given without. `up` is `[0, 1, 0]`; `seed` comes from the asset id or node path; `name` is that id or path; `data` is the place's data (`placeData`), `{}` for a model.
- Anything it needs beyond the meshes and the data (ledges, eaves, wall feet, slabs) it finds in them, with helpers in its own `<id>/` folder: a place mesh's `material` is the name its places module gave, so an effect finds a layer by its material names (`court-floor`).
- `hides` in its json (optional): the layers of a place's geometry it replaces (a bevelled floor replacing the flat one); the page hides those meshes of the places whose own geometry it was baked on while it is drawn.
- Where it runs is the project's choice, never the effect's: `<content>/geometry.json`, `{ "<id>": { "assets"?: [globs], "families"?: [globs], "places"?: [node path globs] } }`. `bake` writes `fx.<id>.<asset>.glb` beside the model in `<out>/baked/` and lists it under the model's `effects` in `models.json`; `bake <node path>` writes `<path>.<id>.glb` beside the place's GLB and names it in the tree file's `effects`; `bake` writes a place's own as `place.<id>.<path>.glb` in `<out>/baked/`, listed in `places.json`. The page adds the model's geometry, placed like the model, and a place's, when the effect is on, and fetches it only then.
- Its params are read at bake time: a change rebakes, and the sliders of a page do not move it.

### Rules

- Switchable at run time without a reload; cost measured alone; no comments except for maths.

## Where the labs' own contract differed

The labs' `CONTRACT.md` was this contract's first version; the Studio's wins and the scaffold writes this one.

- surface: `uses` and the shared preludes are the Studio's (a lab wrote its own world position and noise); `key(params)` became `key(params, facts)`; the chunks are a fixed list.
- frame: a lab effect drew its own pass (`render(renderer, input, output)`); the Studio joins every frame effect into one pass (`glsl: { head, body }`, `prepare` for its own passes).
- light: `attach` also gets `frame` (to plug into steps of the frame) and `invalidate`; an optional `load`.
- json: `group` is required, `trial`, `plugs`, `depth`, `applies`, `appliesTo` are the Studio's; a lab's `materials` became `appliesTo`.
- geometry: a lab's `build(input, params, seed)` read lines a project bake found (ledges, eaves); the Studio's gets the baked meshes and finds them itself; the page of a lab runs only surface, light and frame effects.
