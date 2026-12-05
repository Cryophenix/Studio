# Catalogue

One record per asset, `<content>/catalogue/<ID>.json` (`content` in `studio.config.mjs`; `sample/catalogue/` when the Studio runs alone). The file name is the id; nothing else names it. `asset.js` is the one reader: `files.mjs` reads the folder on disk, `listing.js` reads it in a page through the dev server, a field that does not read is taken as absent and kept in the asset's `problems`; a file that does not parse is left out and named on the props page.

## Fields

- `status`: `stand-in` (default: drawn as a grey box of `size`), `wanted` (a stand-in tagged as wanted on the props page), `model` (drawn from its GLB; needs `model.size`), `made` (built in code by a maker of `bake/made/` at bake time; needs `size`).
- `label`: the name shown on the props page and in sheets (default the id).
- `family`: where it sits in the props page's tree, lower-case words joined by `/` such as `furniture/table` (default `unsorted`); `people/...` and `nature/animal/...` are painted.
- `notes`: free words shown with the asset.
- `size`: `[length, depth, height]` in metres, the box it must fill: the stand-in's box, the room `intake` scales a model into, the box `made` makers build in.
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
- `model.crystals`: crystals grown on the model, each `{ recipe, seed, tint?, at: [x, y, z], turn?, height }` (recipes in `crystals/recipes.json`).

## From an id to its files

- Record: `<content>/catalogue/<ID>.json`.
- Model: `<content>/assets/<ID>.glb`, else the main checkout's (a worktree may lack the model files); the heavy model `intake` cuts from: `<content>/assets/source/<ID>.glb` in the main checkout.
- Composed prop: `<content>/composed/<ID>.json` (parts of other assets); for a `model` record it is baked instead of a GLB, and its parts must measure `model.size`.
- Regions: `<content>/regions/<ID>.json`, written by `studio regions <ID>`, holding the print of the model it was cut from; the asset's `regions` is that file's time, from `<out>/baked/regions.json` in a page.
- Levels of detail: `<out>/baked/models.json`, entry `models.<ID>`: `file` (`model.<ID>.glb` in `<out>/baked/`), `version`, `triangles` per level, `images` (shared `image.<hash>.<ext>` files beside it); `<out>/baked/textures.json` maps each image to its KTX2 copy.
- Small picture of the props page: `<out>/pictures/<ID>.png`; `pictures.json` keeps the key it was made from (record, composed file, model size and time), so a changed asset reads as out of date.
