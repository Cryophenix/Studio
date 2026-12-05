# Labs

A lab is an isolated folder where one agent works on one look alone (frost, light, stone, water, crystal) and hands back effects in the Studio's effects contract, ready to drop into `scene/fx/`.

- `studio lab new <name> [--topic "<words>"]` makes `<content>/labs/<name>/`: `BRIEF.md` (from `brief.md` here, the topic filled in), `CONTRACT.md` (the section below, copied), `effects/` with one working example effect, `sets/`, `reference/` for the pictures to match, and `README.md` with the page's address.
- `studio lab list` lists the labs, their effects and their kept parameter sets.
- The page `/studio/lab/?lab=<name>` (hash `fx=<id>`, `b=<id or set>`, `split`): the lab's small scene (`scene.js` here, or the lab's own `scene.glb`), drawn by the Studio's own view, light and effect chains; one effect of the lab on, with a slider per parameter of its json; A/B: the current values against a kept set, the json's values or another effect of the lab, shown side by side as two still pictures (`split`) or one after the other (B held down); Keep saves the values as a named set in `sets/<effect>.json`, Make default writes them into the effect's json as each parameter's `value`.
- `?node=<node path>` (and `?camera=`) draws that place of the content alone in place of the small scene, seen from the camera asked or the place's first camera (`../scene/README.md`), so a look is tried on a real place.
- `scaffold.mjs`: the folder made by `lab new`, the list. `page.js`, `scene.js`: the page. `server.js`: its desk (`POST /api/lab/keep {lab, effect, name, values}`, `POST /api/lab/default {lab, effect, values}`).
- A lab's effects are adopted by the page's feature registry at load (`adoptEffect` in `render/registry.js`), so they run through the same chains as `scene/fx/`; an id the registry already has (the Studio's or the project's) is refused.
- Porting a lab's result is copying `effects/<id>.js`, `<id>.json` and `<id>/` into `scene/fx/` (a Studio effect) or into the project's `effects` folder (`studio.config.mjs`), and taking `trial` off once chosen.

## What the five first labs left in the Studio

The labs themselves live outside this repo; what came in is code here.

- Water: `../scene/water.js` grew from lab A (the pool floor drawn under the surface, traced caustics, a rim distance field, ripple rings, `clear`; about 0.8 ms), switched by the `water` feature (`../render/features/water.json`: `colour`, `speed`, `flow`), with Studio hooks lab A had not (`bed`, `rimWater`, flowing in real time, frozen in shots). Lab B (sharp wave layers, an analytic sky, a sun sparkle, a shallow floor; about 1.2 to 1.5 ms) is not here. Both labs exported `waterMaterial({ foam, clear })` and `flowWater(ms)`, so trying B is replacing the body of `scene/water.js` with B's module while keeping its exports and its `patchMaterial`, `drawn` and `feature` calls; A against B stays the user's choice.
- Frost: `snow-roof`, `frost-walls`, `frost-ground`, `snow-sparkle` (`../scene/fx/`) are the lab's surface effects; its snow caps became `ledge-caps`, which finds upturned faces itself instead of a hand-made list of ledges. Left out: icicles under eaves and drifts at wall feet, which need lists of eaves and wall feet a project's bake would have to write.
- Light: `sun`, `sky-clouds`, `cloud-sea`, `fill-light`, `ambient-occlusion`, `haze`, `glow`, `grade`, `sharpen` (`../scene/fx/`). Left out: lamp light (its lamps came from one project's props), a baked sky occlusion (a volume rebaked with every geometry change), lit windows as an effect (`panes`, `../scene/panes.js`, draws rooms behind panes instead); the lab's colour table was fitted to one project and is gone (`grade` makes the identity table in code).
- Stone: `gold-leaf` (`../scene/fx/`), and `tile-variation`, still on trial, the generic part of the lab's slab variation (a world grid, or a place mesh's `slabSeed`). Its parallax depth (about 10 ms) became `relief-depth`, on trial, on the relief map of a slot's material set. Left out: bevelled slabs (7 to 8 ms for 350 slabs), marble blocks and veins (project textures), and the window interiors, which `panes` covers.
- Crystal: `../crystals/` (`grow.js`, `look.js`, `looks.json`, `recipes.json`, `part.js`, `grown.mjs`) and the `crystals` feature are the lab's generator and material, grown further since. Left out of the lab's own list of what was missing: thick white rime, leaf-shaped blades, stronger cracks and glitter.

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
- Optional: `override: true` (a project effect drawn in place of the Studio's of the same id; without a `.js` beside it, the Studio's code runs with this json), `needs` (feature ids it needs on), `plugs` (`{ "<step>": "<what>" }`, the frame steps it adds to beyond its family's own), `depth: true` (a frame effect that reads depth), `trial: true` (wired, not yet chosen: off, left out of `all` and groups unless named).

### surface

`export default { uses, load?(params, { data }), key(params, facts), patch(shader, params, options) }`, run in every MeshStandardMaterial's `onBeforeCompile`.

- `data` in its json: the names of the place data it reads (lamps, doorways); `load` gets `data(name)` (as a light effect's `attach` does) and runs again each time a page loads place data, then every material is compiled again, so `key` and `patch` may use what `load` read (the sample's `doorway-tint` compiles one entry per doorway). The `shaders` step of `verify` runs `load` of such an effect with the places' data read from disk before it tries the patch.

- `patch` only inserts code after a chunk include (`insertAfter` of `render/kit.js`) among `common`, `begin_vertex`, `worldpos_vertex`, `color_fragment`, `roughnessmap_fragment`, `normal_fragment_maps`, `emissivemap_fragment`, `aomap_fragment`, `lights_fragment_end`, `opaque_fragment`; never replaces one.
- Every name it adds starts with `fx_<id>_` (an id's dashes as `_`); uniforms are made from the parameters by name, so a slider changes a uniform without a recompile.
- `uses`: the shared preludes it reads (`world` gives `fxWorld`, `worldNormal` `fxWorldNormal`, `worldWidth`, `faceNormal`, `shadedNormal`, `valueNoise`, `gradientNoise`, `hash3`).
- `slots` in its json (optional): the surface slots (`render/README.md`) it acts on alone; the fact `slot` names a material's slot.
- The fact `layer` names the layer of a place's own geometry (`floor`, `walls`; `scene/README.md`), `place` its node path and `level` the place's level (0 when none is set; a grime line along a wall's foot reads it); `applies` is tested against `layer`, else `model` for a model, else `massing`. The fact `set` names the material set its slot is drawn with, `relief` says the set has a relief map and `blocks` that the slot is `cut` (`fxSlotBlock` then names the stone drawn, which `tile-variation` takes for its slab); what a slot's shader then offers an effect (`fxSlotUv`, `fxSlotRelief`, ...) is in `render/README.md`. The fact `living` is set on a model whose catalogue family is under `nature/vegetation`, `nature/animal` or `people` (`living` of `catalogue/asset.js`, given by `models/load.js`); `frost-walls` skips it.
- Each per-point attribute a place mesh carries is the fact `<name>: true`; an effect reads it by declaring `attribute <type> <name>;` in the vertex `common` only when its fact is true (the one name not starting with `fx_<id>_`), passing it on in a varying of its own (`tile-variation` reads `slabSeed` so).
- `key` returns every parameter compiled in and every fact its code reads; `options` holds the host's facts of the material and `show`: with `show` it paints its own mask.
- It works without texture coordinates; anything it needs from the geometry is named in `input`.

### light

`export default { load?(params, { data }), attach({ scene, renderer, camera, frame, invalidate, data }, params) }` returning `{ update(params), detach() }`; `frame.plug(step, hooks)` adds to a step of the frame its json's `plugs` names.

- `data(name)`: the place data of that name of every loaded place, `[{ path, value }]` (`placeData` of the project's places module, `scene/README.md`); an effect whose json lists the names it reads in `data` is attached again when a page loads place data, since it may be attached before.

### frame

`export default { create(renderer, params) }` returning `{ uniforms, glsl: { head, body }, prepare?(frame), setSize(width, height), update(params), dispose() }`: every frame effect on is joined into one full-screen pass; `body` changes `c`, the colour, and may read `fx_tap(offset)`, `fx_depth`, `fx_viewZ`, `fx_sky` (with `depth: true`); `prepare` draws its own passes first (`frame.colour` is the drawn picture).

### geometry

`export default { build({ meshes, up, seed, name, data, level }, params) }` returning `[{ name, material: { colour, roughness, metalness }, positions, normals, indices, uvs?, colours?, attributes? }]` (`attributes` as a place mesh's, `_<name>` in the GLB): a pure function, deterministic, no DOM, no renderer, run in Node by the bake; triangles counter-clockwise from outside, single-sided.

- `meshes`: the baked meshes it acts on, `[{ positions, normals, indices, material, layer?, colours, attributes, prop? }]` (`material` the material's name, `layer` a place mesh's layer, `colours` linear r, g, b per point or null, `attributes` the per-point attributes a mesh carries, `{ <name>: { values, width } }`, else `{}`): the finest level of a model in its own metres, one mesh per part; or a place in world placement (plan x, level, y as x, y, z), one mesh per drawn mesh of its place geometry, the same for `bake <path>` and `bake` (what the page draws). `normals` may be null for place geometry given without. `up` is `[0, 1, 0]`; `seed` comes from the asset id or node path; `name` is that id or path; `data` is the place's data (`placeData`), `{}` for a model; `level` the place's level (0 when none is set, and for a model).
- `props` in its json: on a place it also gets the place's own props (not those under its child places), one mesh per part of each prop's model in world placement: `true` the finest model, `"coarsest"` the coarsest level the bake made (the finest when none is coarser; a baked model's textures are read from the files beside it, where a textured model once came out as no triangles), `"boxes"` the stand-in box of the asset's catalogue size, 12 triangles (on 15,000 props beside a 2-million-triangle place, `ledge-caps` peaked at 1.8 GB in 4 s with boxes, 3.5 GB in 16 s with whole models); each prop is a copied mesh, not shared geometry with a transform, so every effect keeps reading plain world positions; each with `prop: { asset, path }` (the asset id and the prop's node path); props built in code by the prop source, skinned ones, and those whose asset `geometry.json` already runs the same effect on (`assets`, `families`) are left out. Without it, no prop is read.
- Anything it needs beyond the meshes and the data (ledges, eaves, wall feet, slabs) it finds in them, with helpers in its own `<id>/` folder: a place mesh's `material` is the name its places module gave, so an effect finds a layer by its material names (`court-floor`).
- What it builds on a place is drawn like place geometry: each mesh's `name` may be a slot part (`*/<name>`), so slots and swaps (a `cut` too) draw it, and its attributes are set under their own names (`places.json` lists them per effect) and given to surface effects as facts with `place` and `level` (a bevelled slab carrying `slabSeed` is varied and cut like the flat floor it replaces).
- `hides` in its json (optional): the layers of a place's geometry it replaces (a bevelled floor replacing the flat one); the page hides those meshes of the places whose own geometry it was baked on while it is drawn.
- Where it runs is the project's choice, never the effect's: `<content>/geometry.json`, `{ "<id>": { "assets"?: [globs], "families"?: [globs], "places"?: [node path globs] } }`; an item of `places` may be `{ "glob", "props": true | "coarsest" | "boxes" | false }`, the props of the places it takes over the effect's own `props` (the first item that takes a place decides: on the scratch content, one place of 3,000 props on `"boxes"` while the others keep whole models took the places step from 3.6 s to 1.0 s). `bake` writes `fx.<id>.<asset>.glb` beside the model in `<out>/baked/` and lists it under the model's `effects` in `models.json`; `bake <node path>` writes `<path>.<id>.glb` beside the place's GLB and names it in the tree file's `effects`; `bake` writes a place's own as `place.<id>.<path>.glb` in `<out>/baked/`, listed in `places.json`. The page adds the model's geometry, placed like the model, and a place's, when the effect is on, and fetches it only then.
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
