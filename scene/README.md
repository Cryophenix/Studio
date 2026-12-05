# The drawing engine

What every page draws with: the view, the sun and sky, the materials, glass and water, and the effects.

- `stage.js`: the one view under every page (renderer, profile light, shadows, frame, redraw loop) and the orbit controls.
- `sunlight.js`, `skymap.js`: the sun and its shadows, the sky picture and sun disc.
- `glass.js`, `glassprobes.js`, `panes.js`, `water.js`: glass, rooms behind panes and water (the tiling material sets are drawn by `../models/regionLook.js`).
- `baked.js`, `placemesh.js`: the baked layer format and its three.js meshes (the catalogue's stand-ins are drawn through it).
- `fx/`: the effects; `surfacechain.js`, `framechain.js`, `fxgeometry.js` run their three families (`fxgeometry.js` adds the geometry `bake` made for each placed model, `bake/geometry.mjs`).
- `nodes.js`: the one reader of scene files (`scene/2`), their check, node paths and isolation, in the browser and in Node; `disk.mjs` reads them from the content folder in Node; `loader.js` builds a node path's places as three.js groups on a page; `convert.mjs` turns a `scene/1` file into `scene/2` once (`studio scene convert`).
- `places.js`: the one reader of the project's places module (place geometry and place data, below), in the browser and in Node; `places.mjs` loads the module in Node and checks every place's geometry (`scene check`, `verify`).

## Scene files: `scene/2`

`<content>/scenes/<scene>.json` is `{ "format": "scene/2", "nodes": [...] }`: a tree of nodes, props its leaves. Plan metres, x east and y south.

- `id`: a word without `/`, unique among its siblings; the root's is the file's name.
- `name`: the words shown (default: the id with its first letter raised and `-` as spaces).
- `kind`: `prop` for a placed asset; any other word (`scene`, `area`, `building`, `room`, `group`) is free, the Studio reads only the parent link and the box.
- `parent`: the parent's node path, the chain of ids from the root (`yard/court`); only the root has none.
- `box`: `[x0, y0, x1, y1]`, the plan box of a place; the root's box is the scene's ground.
- `level`: the height of a place's floor, or of a prop's foot; a prop takes the level of its nearest place that sets one; with none set the node loader leaves it unset (a terrain module can tell) and the Studio draws it at 0.
- `seed`: a whole number given to the prop source when the prop's asset is one of its seeded kinds.
- `sees`: node paths of the places seen from this one; isolating a node loads them too.
- `asset`: a prop's catalogue id; its box comes from its catalogue record. `<ID>~<variant>` places a piece of a `made` asset: the bake calls the record's maker with the whole string, and the page draws that piece.
- `at`: a prop's plan point `[x, y]`.
- `turn`: a prop's turn in degrees.
- `scale`: a prop's size factor, one number, or three along the asset's own `[length, depth, height]` (its catalogue `size` order), applied before the turn.
- `open`: on a place, the metres of ground beyond its box, inside its parent's box, that its isolation draws: a room that opens to the outside keeps its pad of ground around it when loaded alone.
- `stand`: on a place, the plan point `[x, y]` where the character pages stand a character (below); it must be inside the place's box (`scene check`).
- `file`: a place whose subtree lives in a file of its own, named from this file's folder (`yard/store.json`).
- `note`: one plain line of what the place is.
- `terrain`, `light`: scene-wide, on the root node only.
- `paths`: on any place, in any file of the tree: `[{ line: [[x, y, h?]...], width?, level?, area? }]`, walked lanes (`area` `walk`, the default) or beds (`area` `bed`); a line that ends where it starts (four points or more) is a filled outline, else a lane of its `width`; `level` defaults to the place's own `level`, else 0. A loaded place hands the terrain module the root's paths and those of every place it loads.
- `glows`, `spots`: on the place they stand in (the root when none); a loaded place gathers those of every place it loads.
- `glb`: written by `studio bake <path>` in the tree file only: the merged GLB of the node's own props and place geometry.

- A node's path is its parent's path, `/`, its id: `yard/court/table-pedestal-1`. Pages take it as `?node=`, tools as a word.
- Every Studio page reads `?node=` and `?camera=` through `address.js` (`askedNode`, `placeAddress`: the place, where a character stands in it, the camera asked) and, on a page, `addressed.js` (`openAddressedPlace`, `placeStage`: the place loaded alone, moved so its stand point is the page's origin). `live/` walks the place; `props/` lists its assets; `lab/` draws it in place of the test scene, seen from `?camera=` or the place's first camera; the character and motion pages (`model-lab/`, `rig-bench/`, `rig-bench/live/`, `motion-bench/`, `motion/graph/`, `posing/`) put it around the character through `stage()` and `placeView()` of `rig-bench/stage.js`, and `?camera=` replaces their own framing (not on `posing/`, whose camera follows the video).
- A character stands on the place's `stand` point when it names one, else on the spot nearest the box's centre, on a 0.25 m grid kept 1 m (at most a quarter of the box) inside the box, that is 0.4 m clear of every prop's footprint under the place (`standPoint` in `address.js`; a code-built prop counts as a point), else at the centre; always on the place's level.
- A sub-file reads like a scene file whose top node has no parent and the pointing node's id; the others name full paths. The pointing node keeps `kind` and should keep `box`, so a map and an isolation know the place without reading the file; a field set in both must agree.
- A prop node may carry more fields (such as `feature`); they are handed on as they are to the project's terrain module.
- Isolating a node loads the node, every node under it, and the nodes it `sees` with every node under them; it reads only the sub-files on that way and builds only their props. The root's isolation is the whole scene.
- A project's terrain module gets `loadDiorama(place, { invalidate })`: the root node's fields, `box` and `path` of the loaded place, and `props`, `glows`, `spots` of the loaded places (each prop with its level resolved, `turn` filled and `scale` as three numbers); its `box` takes in the `open` ground of the loaded places.
- `?batch` on the scene page merges, per place, the props of assets placed more than once in the loaded isolation into one mesh per material; those meshes keep no levels of detail, and an asset placed once keeps its levels.
- A prop whose asset is a kind of the prop source is built by it on the page, one object per prop, and moves when it asks to.
- `studio scene load` names a model that is only a Git LFS pointer, here and in the main checkout, as not fetched; a worktree's pointer falls back to the main checkout's model, as the bake does.
- `studio bake <path>` writes `<out>/nodes/<path>.glb` per place with props or place geometry (its own props merged by material, its place geometry after them, one primitive per mesh, as the asset files deliver their materials, made pieces and composed props as the bake made them; skinned assets are left out and named) and `<out>/nodes/<path>.tree.json`, the subtree with sub-files read in, each place naming its `glb` from the tree file's folder; the GLBs need the meshopt decoder.
- The merged GLBs carry the materials the asset files deliver: region looks and surface effects are not applied.

## Place geometry

A place may have meshes of its own beside its props: its building (floor, walls, glass). A project gives them through one module, `places` in `studio.config.mjs`, imported by the pages as `virtual:studio-place-geometry` and by the tools in Node; it loads in both, so it touches no DOM and no Node module at its top (it may import Studio code, such as `baked.js` to decode a packed layer file).

- `placeGeometry(node, { path, level, read })`: `node` the place's node as written, `path` its node path, `level` its level (0 when none is set), `read(file, { start, length }?)` the bytes of a file from the project's root, or of that byte range, as a `Uint8Array` (a fetch, with a Range header for a range, on a page; a file read in Node; it may be awaited). Returns `null` or a list of meshes, each `{ name, layer, material?, look?, solid?, drawn?, feature?, positions, indices, normals?, uvs?, colours?, attributes? }`:
  - `name`: the material's name; a slot part `*/<name>` of `<content>/slots.json` names it, so slots and swaps draw it.
  - `layer`: the word effects find it by (`floor`, `walls`, `glass`); a surface effect's fact `layer` and its `applies` read it.
  - `material`: `{ colour, roughness, metalness }`, as a geometry effect's meshes give theirs.
  - `look`: one of the Studio's place looks of `placemesh.js`, the same the catalogue's stand-ins are drawn with: `ground` and `floor` (drawn just in front of what lies on them, no shadow), `solid`, `glass` (both sides, glazed, not seen through), `clear` (see-through glass), `windows` (see-through glass of street windows), these three pane all over (a catalogue stand-in's glass is pane only where its colour is blue, the rest a gilt frame), `panes` (a made-up room behind each pane, reading the `surfaceUv` attribute), `water` (the Studio's water), `crowd`. Without one, the plain material, and a slot's set when its name is a slot part.
  - `solid`: false for what a person walks through and nothing stands on (a crowd, panes seen from outside); default true. Probes read only solid meshes.
  - `drawn`: false for a stand-in only the probes read (collision for a thin rail): pages and bakes leave it out; default true.
  - `feature`: a feature id (`people` for a crowd): the page builds the mesh only when that feature is drawn, so `look --without people` and profiles leave it out; a feature that names no note is a `scene check` problem.
  - `positions`, `normals` (made from the triangles when left out), `uvs`, `indices`: world placement, plan x, height, plan y as three.js x, y, z; triangles counter-clockwise from outside.
  - `colours`: linear r, g, b per point, drawn as vertex colours times the material's colour (`COLOR_0` in GLBs).
  - `attributes`: `{ <name>: { values, width } }`, more numbers per point (a slab seed, a pane size), set on the page's geometry under that name and given to surface effects as the fact `<name>: true`; `_<name>` in GLBs.
- `reach` (optional, an exported number): the metres a place's own geometry may run past its box (and its `open` ground) without a warning, for a module that widens each room's geometry a little on purpose so its doorway reveals come with it.
- `placeBox(node, { path, level, read })` (optional): `null` or `[x0, y0, x1, y1]`, the plan box of the place's own geometry; when the module has it, `scene check` and `verify` test the box with it and never ask for the triangles (a module error inside `placeGeometry` is then found by the bake and the pages only).
- A Node run asks the module for each place's geometry, data and box once (`scene/places.mjs`), so `verify`'s scenes, loader and bake steps share one read, and records the files the module read for each place; the bake tells a place changed by those files' content, not by hashing its geometry.
- `placeData(node, { path, level, read })` (optional): `null` or `{ <name>: <value> }`, data a project's bake wrote beside the place (lamps, room boxes) for its effects: a geometry effect gets the place's data as `data`, a light or surface effect reads every loaded place's through `data(name)` (`lab/README.md`).
- Every reader asks through `places.js`: the node loader for each place of an isolation (the scene page, `look`, `perf`), `scene load` (meshes, triangles, layers and data names per place), `scene check` and `verify` (a module error is a problem, geometry outside the place's box, its `open` ground and the module's `reach` a warning), `bake <path>` (merged into the place's GLB, geometry effects run on it), `bake` (the place's own geometry effects for the page, below), `probe floating` (solid meshes hold props up), `probe clash` (a prop's box that solid geometry reaches into), `probe reach` (solid triangles between knee and chest height block). `sees` and cameras do not change.
- The node loader asks for a whole place: it has no notion of what is in view, so `placeGeometry` gets no box. A loader that streams a large place would need the view's box per frame, a budget of bytes in flight, and meshes it can drop again; `read`'s range form is what the module would fetch cells with.
- On a page each mesh is one three.js mesh named `<path>:<layer>`, with `userData` `{ node, layer, solid, look?, feature? }`, in a group `<path>:layers` of the place's group; meshes of one place, layer, name and material share their material.
- `bake` runs each geometry effect whose `places` globs of `geometry.json` take a place on that place's own geometry and data (and its props, for an effect whose json names `props`), into `<out>/baked/place.<id>.<path with _>.glb`, listed in `<out>/baked/places.json` (`{ places: { <path>: { effects: { <id>: { file, key, inputs } } } } }`); `key` is made only of what is cheap to read: the effect's code and parameters, the code that runs it (`bake/geometry.mjs`, `export/glb.mjs`, `bake/places.mjs`, `bake/nodes.mjs`, `scene/places.js`, `scene/nodes.js`), the places module and what it imports, the place's node, its props with the content of their model (the print `models.json` keeps) and record files and their baked version, and the content of every file the places module read for the place (`inputs`, so a rebake that writes the same bytes keeps the effects), so a warm bake with nothing changed reads no place geometry (on a 2-million-triangle place with 3,000 props the warm bake step went from 0.8 s to 0.0 s); the page draws it with the place when the effect is on, and hides the place's layers the effect's json names in `hides` while it is drawn. `bake <path>` keeps every layer in the node GLB: `hides` is the page's.

## Streaming: what the node loader does, and what it does not

- Done, loading by node: `loadPlace` (`loader.js`) builds one isolation (`isolationOf` in `nodes.js`: the node, its subtree, the places it `sees` and theirs), reading only the sub-files on that way; a page keeps that isolation for its life, and `live/` reopens itself with another `?node=` for a camera of a place it did not load.
- Done, batching: `?batch` merges an asset placed more than once in a place into one mesh per material, without levels of detail.
- Done, culling by cell: the copies of a model in a place are one instanced mesh per 40 m plan cell (`CULLING_CELL`, `models/placing.js`), so three.js's view culling skips whole cells out of view; nothing else is culled.
- Done, detail by distance: `bake` makes each model's levels (`bake/lod.json`, the content's `lod.json`); `models/levels.js` picks, whenever the camera moves, the level of each model's cell from its size on screen at the distance to the cell's box (`errorPixels`, `cardPixels` for cards, with hysteresis) and hides it below `hiddenBelow` unless it is taller than `keptTallerThan`. Place geometry from the places module and batched meshes have one level only.
- Not done, hiding rooms: `sees` decides only which places load; once loaded, every place is drawn whatever room the camera stands in (no room-to-room visibility).
- Not done, unloading: nothing loaded is freed while the page lives, and there is no budget of memory or of bytes in flight.
- Not done, loading as the camera moves: a place outside the isolation is never fetched by the page, and a place's own geometry is asked for whole (Place geometry, above).

## What a game reads (it imports no Studio code)

- `<out>/nodes/<scene>.tree.json`: `{ format: "scene/2", nodes }`, every node of the scene with sub-files read in; a node's path is `parent` + `/` + `id` (the top node has no `parent`, its path is its id); places carry `kind`, `box`, `level`, `sees`, `glb`; props keep `asset`, `at`, `level`, `turn`, `scale`.
- `glb` is a path from the tree file's folder to one GLB in world placement (plan x, level, y as three.js x, y, z), one primitive per material, holding only that place's own props and geometry (its materials keep the place meshes' names): load a node's GLB and those of the places under it.
- Loading by node: find the node by its path, take it and the places it `sees`, load every `glb` at or under them; a game that ignores the tree loads every GLB of the folder.
- Skinned props (characters) are not in the GLBs: a game places them from the prop nodes itself.

## Effects

- An effect is `fx/<id>.js` and `fx/<id>.json` (families geometry, surface, light, frame); data it reads at load sits in `fx/<id>/`; the contract is written once in `lab/README.md`. A project adds its own through `effects` in `studio.config.mjs`. Looks are made in isolated labs first (`studio lab new`), then ported.
- With no surface effect on, every shader is byte for byte what the project's own patches make; with no frame effect on, the scene draws straight to the screen.
- Every patch of a three.js shader goes through `patched` (`render/kit.js`), which throws when the text it replaces is gone, so a three.js upgrade cannot drop a patch silently.
- Every renderer is made with `reversedDepthBuffer: true`: depth 0 is far, so a shader that reads depth tests the sky with `fx_isSky` (`framechain.js`) or `USE_REVERSED_DEPTH_BUFFER`, never against 1.0; three.js flips depth tests, polygon offsets, depth clears and shadows itself, but its CSS2DRenderer does not, so `stage.js` places the tags with a copy of the camera in forward depth (else tags behind the camera show). The frame effects' depth texture is float, where reversed depth gains precision; the window's own depth buffer stays 24-bit.
- A surface effect's `key` must hold every parameter compiled in and every fact its code reads, or a switch will not recompile what changed.
- Every effect on costs two full-screen passes (the joined one and sharpen).
- Water costs about 0.8 ms a frame on the Intel GPU.
- `glow` `most` caps the light one pixel gives the glow (64 lets everything through; about 4 keeps a small polished highlight from blooming into a ball); `gold-leaf` `fade` (0 off) stops leaves differing as they shrink to two pixels, and `trimLeaves` is how much the bake's gilt leaves differ (1 as before).
- `frost-ground` clears the snow on the walked `paths` of every scene file (sub-files too) and keeps it on beds (`bedCover`); on a surface with an occlusion map the snow lies in its joints, not on the rounded edges its normal map tilts.
- `ledge-caps` is the Studio's geometry effect: caps of snow or dust on the ledges of a model, or of a place and its props (`props: true`; a project's override may ask `"coarsest"` or `"boxes"`, `../lab/README.md`), run where `<content>/geometry.json` says; a ledge is the faces turned up that join across edges bending less than `bend`, capped as one piece when its area reaches `smallest` and no face of it tilts more than `curve` from its mean, so a curved lid gets no cap rather than shards; caps are snow or dust, a pale material of their own (`colour`), not the slot of what they lie on (a geometry effect that wants a slot names its mesh as a slot part, as the sample's `kerb` does).
- `tile-variation` (on trial) is the generic part of the stone lab's slab variation: a slab is the points sharing a `slabSeed`, else the stone a `cut` slot draws, else a square of a world grid; its cloudy tone fades with distance and `drift` adds a large-scale tone and warmth drift.
- `relief-depth` (on trial) sinks the joints of a slot whose material set has a relief map (`render/README.md`), by steps along the eye's ray through the height; it draws no self-shadow.
- A surface effect that hashes a value carried from the vertices rounds it first: the graphics card does not hand back a per-piece constant bit for bit across a triangle.
- A shader takes `dFdx`/`fwidth`, and the values it takes them of, outside any branch: slopes taken inside a branch are undefined at triangle edges, and shots stop being repeatable.
- `grade` draws its by-hand grade by default (a mild contrast and tint); its colour table is the identity made in code (`fx/grade/table.js`) unless the project's effects folder holds `grade/table.png` (8 by 4 slices of 32x32). A project that wants its own table drawn puts that file there and writes `grade.json` in its effects folder with `"override": true` and `table` at 1; no `grade.js` is needed, the Studio's code runs.

## Models

- A model's level is the coarsest whose measured error (`errors` in `baked/models.json`) stays under `errorPixels` of `bake/lod.json` (with the project's `<content>/lod.json` overrides) on screen, or `cardPixels` for models with leaf cards; a made piece matches `ids` by its asset id and, on a page, not by family.
- The view and the arriving models wait at most 5 s for shaders (`compiledWithin` in `render/frame.js`), then draw and warn.
- After a jump to a view, `jumped()` must run so walking history (levels, sun shadow box) is forgotten.
- Materials are world-aligned from plan metres.
- A model's parts keep a fixed matrix (`matrixAutoUpdate` off) and always recompute their world matrix when asked: since r185 three.js skips that for such objects when only the parent moved, so boxes taken from a moved model came out at its old place.
