# Catalogue

One record per asset, `<content>/catalogue/<ID>.json` (`content` in `studio.config.mjs`; `sample/catalogue/` when the Studio runs alone). The file name is the id; nothing else names it. `asset.js` is the one reader: `files.mjs` reads the folder on disk, `listing.js` reads it in a page through the dev server, a field that does not read is taken as absent and kept in the asset's `problems`; a file that does not parse is left out and named on the props page.

## Fields

- `status`: `stand-in` (default: drawn as a grey box of `size`), `wanted` (a stand-in tagged as wanted on the props page), `model` (drawn from its GLB; needs `model.size`), `made` (built in code at bake time by the maker `maker` names; needs `size`), `code` (built by the prop source; the record only adds `label`, `family`, `notes`, `review`, `view`).
- `maker`: for `status: made` only, and needed there: the file name without `.js` of its maker module, in the project's `makers` folder or `bake/made/` (one name in both is refused).
- `view`: `{ yaw, pitch, distance?, target? }` in degrees and metres, the asset's own camera on the props page (Own); the distance and point looked at default to the fitted front view.
- `variant`: `{ of: "<ID>", swap: { "<part>": "<ID>/<part>" }, colour: { "<part>": "#rrggbb" } }`: drawn as the model of `of` with those parts swapped for another asset's parts (placed as in that asset) and recoloured; a part is named by its material or node name, case ignored, like `look`. Written by `studio props variant` or the page's Save variant, with `status: model` and the sizes of `of`; it has no file and no levels of its own.
- `label`: the name shown on the props page and in sheets (default the id).
- `family`: where it sits in the props page's tree, lower-case words joined by `/` such as `furniture/table` (default `unsorted`); `people/...` and `nature/animal/...` are painted.
- `notes`: free words shown with the asset.
- `size`: `[length, depth, height]` in metres, the box it must fill: the stand-in's box, the room `intake` scales a model into, the box `made` makers build in.
- `ground`: `"water"` draws the asset on a sheet of the Studio's water on the props page and in `prop-shot`.
- `scaleTo`: `"size"` draws the model scaled evenly so its height is the height of `size`, for a model kept at another height that the game scales when it places it; done when the model loads (`models/model.js` `fitted` in a page, `bake/nodes.mjs` for the node GLBs), so the props page, `prop-shot`, `prop-pictures`, scenes and `bake <node path>` all draw it so, and a scene prop's `scale` multiplies the scaled model. Absent, the model is drawn as delivered.
- `review`: `created` (default), `pending` or `accepted`, set by `props-pass`.
- `look`: one word for every part (`ice`, `glass`, `bronze`, `foliage`, `blossom`, `cloth`, `crystal`, `flame`, `glow`, the materials of `models/looks.js`; or `painted`: drawn with its own textures, no regions), or `{ "<material or node name>": word, "*": word }` per part, matched without case, material name first; `ice` also keeps the bake from reordering its triangles.
- `gilt`: `false` when its warm colours are wood, fur or cloth, not gold leaf (default true).
- `request`: what was asked for the model; `request.triangles` is the triangle budget `intake` cuts the heavy model to; `request.from` and `request.crop` name a concept picture when `concept` is absent.
- `concept`: `{ image, crop }`: the asset's isolated concept picture (a path from the content folder, written by `intake --concept`) and the crop `[x, y, width, height]` in pixels; shown on the props page and used by `regions`.
- `model.size`: `[length, depth, height]` in metres of the model as placed, written by `intake`.
- `model.front`: `+X` (default) or `+Z`, the axis the model faces, written by `intake` (`+Z` when it fits its box better turned).
- `model.scale`: the scale `intake` gave the model's top node, written for reference.
- `model.triangles`: the light model's triangles, written by `intake`.
- `model.fit`: `{ height }`: `intake` scales the model to this height in metres instead of into `size`.
- `model.turn`: degrees `intake` turns the model about the vertical before fitting; given, `intake` no longer tries `+Z`.
- `model.tripo`: the Tripo model id, written by `intake --tripo`.
- `model.tops`: the flat surfaces things can stand on, each `[x0, z0, x1, z1, height]` in the model's own metres (plan box on its x and z, height on its y), written by a project tool that measures the baked model; read for the project, the Studio draws nothing from it.
- `model.crystals`: crystals grown on the model, each `{ recipe, seed, tint?, at: [x, y, z], turn?, height }` (recipes in `crystals/recipes.json`).

## The prop source

A project whose props are built in code names one module as `props` in `studio.config.mjs`. It imports `three` (the Studio's in every page) and nothing of the Studio, and loads in Node too, where the tools read its kinds.

- `kinds()`: `[{ kind, id, label?, family?, seeded?, tags?, ground?, stage? }]`. Each kind is an asset of the catalogue under its `id` with no record needed; `family` is a lower-case path, `tags` words the page's chips filter by, `ground: "water"` draws it on a sheet of the Studio's water instead of the plain floor (props page and `prop-shot`), `stage: { fx?: [words], profile? }` the scene settings it needs to be seen (a mist bank needs the mist): the props page reopens with them in its address (`profile`, `fx`, and `staged` naming the keys it set, dropped again for the next asset without a stage) and `prop-shot` asks for them, for that kind only (`catalogue/stage.js`). A record of the same id, `status: code`, adds review, notes and a view.
- `build(kind, { seed, params })`: a three.js object at once, foot at the origin, metres, Y up. Its root's `userData` may carry `facts` (words shown under Facts), `view` (like the record's `view`) and `update(dt, time)`, called every frame while it is shown.
- `proposals()` (optional, async): `[{ kind, file, error, build(options) }]`, a proposal built beside the current kind; `kind` null or unknown is shown as a proposal with nothing to compare to.
- `sourceFile(kind)` (optional, async): the file shown as the asset's source.
- A seeded kind is shown at seed 1 and the eight after it; a scene prop of that asset takes `seed`.
- What applies to files only is skipped with one line: levels of detail (`bake`), the merged node GLBs (`bake <node path>` keeps their nodes in the tree file), `regions`.

## Makers

A maker builds a `made` asset at bake time, in Node, into a GLB with levels of detail (`bake/made/lanterns.js`, `banners.js`; a project's in its `makers` folder, the sample's `sample/makers/signposts.js`). It may import Studio and project code; other modules of the folder are its helpers. When to take a maker or the prop source: the main README.

- `defaultPiece(id, size)`: the piece drawn for the asset's id, `<ID>~<variant>`.
- `pieceLevels(piece)`: for `<ID>~<variant>` (the default piece or one a scene places), `{ levels: [{ position, normal, index, groups: [{ material, start, count }], grain?, occlusion? }...], errors, regions: { <material>: <region word or { material, colour?, ... }> }, ownLight? }`, the finest level first, `errors` per level against the model's diagonal.
- The bake writes each piece as `model.<piece>.glb` in `<out>/baked/`, listed under the piece and, for the default, under the asset's id; it remakes a piece when the maker's code or what it imports changes.

## Proposals

A proposal of a model is `<content>/proposals/<ID>.glb`, drawn as delivered beside the current asset; `studio props accept <ID>` moves it over `assets/<ID>.glb`, `studio props drop <ID>` deletes it. A code proposal is the prop source's, settled in the project's own files.

## From an id to its files

- Record: `<content>/catalogue/<ID>.json`.
- Model: `<content>/assets/<ID>.glb`, else the main checkout's (a worktree may lack the model files); the heavy model `intake` cuts from: `<content>/assets/source/<ID>.glb` in the main checkout.
- Composed prop: `<content>/composed/<ID>.json` (parts of other assets); for a `model` record it is baked instead of a GLB, and its parts must measure `model.size`.
- The occlusion shade of a composed prop or a lantern is cast by rays on its finest level only and carried to its coarser levels from the nearest finest point of the same material facing the same way (on the scratch content of 300 composed props, the levels step went from 23.4 s to 7.6 s on one core; their coarser levels came closer to the finest in pictures).
- Regions: `<content>/regions/<ID>.json`, written by `studio regions <ID>`, holding the print of the model it was cut from; the asset's `regions` is that file's time, from `<out>/baked/regions.json` in a page.
- Levels of detail: `<out>/baked/models.json`, entry `models.<ID>`: `file` (`model.<ID>.glb` in `<out>/baked/`), `version`, `triangles` per level, `images` (shared `image.<hash>.<ext>` files beside it); `<out>/baked/textures.json` maps each image to its KTX2 copy.
- Small picture of the props page: `<out>/pictures/<ID>.png`; `pictures.json` keeps the key it was made from (record, composed file, model size and time), so a changed asset reads as out of date.
