# Studio

An art pipeline and its viewers on three.js in the browser: a catalogue of props and their models, scenes walked on foot with named cameras, and tools that shoot, measure and take in models with no person at the screen.

A project holds it as a git submodule at `studio/` and points it at its content with `studio.config.mjs`. Run alone, the Studio works on its own `sample/`, a worked example of every contract below.

Every tool is `node studio/bin/studio.mjs <verb>`: with no verb it lists the verbs, and `<verb> --help` prints the flags. This README holds only what the code and the help cannot tell.

## Set up a project

1. In your project's folder: `git submodule add https://github.com/Cryophenix/Studio.git studio`, then `pnpm --dir studio install`. Add `.studio/` to `.gitignore`.
2. Make the manifest, `studio.config.mjs`. It tells the Studio where your files are:

   ```js
   export default {
     content: 'content',
   };
   ```

3. Describe a first prop in `content/catalogue/CRATE.json`. The size is in metres; it is a grey box until it has a model:

   ```json
   { "label": "Wooden crate", "family": "storage/crate", "size": [1, 1, 1] }
   ```

4. Put it in a place, `content/scenes/yard.json`:

   ```json
   { "format": "scene/2", "nodes": [
     { "id": "yard", "name": "Yard", "kind": "scene", "box": [0, 0, 10, 10], "note": "A small yard" },
     { "id": "crate-1", "kind": "prop", "parent": "yard", "asset": "CRATE", "at": [5, 5] }
   ] }
   ```

5. `git add .`, then `node studio/bin/studio.mjs verify`: the last line must be `verify: ok`. `node studio/bin/studio.mjs dev` starts the pages.

Add a line to the manifest only when you need it:

| You want | Add |
| --- | --- |
| A page of your own | `pages: { map: { folder: 'pages/map', title: 'Map' } }` |
| Props made by code | `makers: 'makers'` |
| Walls and floors made by code | `places: 'places.js'` |
| Your own sun and sky | `daylight: 'daylight.json'`, with only the values you change |
| A command run before `verify` | `prepare: ['node bake.mjs']` |
| Your own checks in `verify` | `verify: ['node checks.mjs']` |

`sample/` is a full example. Every key is under "Project config" below.

## Install and run

- `pnpm install` in the Studio folder (`pnpm --dir studio install` from a project). The Studio has its own lockfile and its own three.js, and is never a member of the project's pnpm workspace.
- `dev` runs the project's `prepare` commands and `bake` before it serves, in the same window (`--no-bake` skips both). A model changed while it serves is baked in the background; the scene page shows it at the next reload by hand.
- The scene page stands alone: no shell around it, no Vite client in it (`pages/scene/server.js` sends its HTML as written), so nothing but its reader reloads it. Opening an address never loads the page a second time; only a click on a camera of a place that is not open does (`pages/scene/steering.js`). Import no CSS and use no `import.meta.hot` in what it loads: either brings the client back. It says in `#status` which step it is at, and in the panel `#trouble` what failed and why. Engine code reports a failure there with `problem(what, error)` of `engine/shared/problems.js`.
- A fresh checkout has nothing baked: run `verify` or `dev` before the first shot, or models draw as delivered, game shots stall and triangle counts read too high. In an agent worktree `worktree-ready <ref>` does it; run it again after every merge.
- Materials need Python 3 with numpy, scipy and pillow (`STUDIO_PYTHON` names another Python). Sounds need ffmpeg, and numpy and scipy for `process`, `loop` and `synth`. Studies need ffmpeg 5.1 or newer on PATH.
- The board and wiki panels for VS Code: in `vscode/`, `pnpm dlx @vscode/vsce package --no-dependencies --allow-missing-repository --skip-license`, then `code --install-extension <the .vsix> --force`, then reload the window.
- The panels read `board` and `wiki` from `studio.config.mjs` once, when the window opens.
- A link `vscode://local.studio-board-wiki/wiki?page=<page>` or `vscode://local.studio-board-wiki/board?card=<number>` opens the panel in the VS Code window used last.

### Windows and WSL

- A Windows repo reached from WSL: run `verify` with Windows node, and `look`, `perf`, `prop-shot` with WSL node and the Linux Chrome.
- One `node_modules` serves both sides through `supportedArchitectures` in `pnpm-workspace.yaml`; a project's own workspace needs the same setting. Native addons built by install scripts are not cross-built: install those on each side.
- Under WSL the graphics card is reached through Mesa d3d12, whose first adapter is the integrated one: set `shots.adapter`.
- A Windows Chrome run from WSL listens on the Windows 127.0.0.1 only, which WSL reaches in mirrored networking and not in NAT networking (the default). In NAT networking, run the tools from Windows.
- With a Windows browser, set `DOWNLOADS` to the Windows downloads folder as WSL sees it, for `take-download`.

## Project config: `studio.config.mjs`

At the project's root. Every key is optional; paths are from the project's root. `config.mjs` alone reads it and lists its keys at its top; `verify` refuses unknown keys.

- `port`: the port `dev` serves on, 5173 without it. Give each project its own: two projects open at once, WSL and Windows together, share the ports of 127.0.0.1. `dev` never moves to another port by itself, since a link to the first one would open the other project.
- `content`: the content folder, laid out like `sample/`. `out`: every generated file, never committed.
- `board` (a folder, or `{ cards, out, later }`), `wiki`, `inbox`: the board, the wiki, and the notes sent from the browser.
- `pages`: the project's own pages (below). `desks`: dev-server pieces, each a module whose default export makes a Vite plugin; `dev` and the shot service load them.
- `terrain`: the module that draws a scene's `terrain` grid, imported as `virtual:studio-terrain`; it exports `loadDiorama(place, { invalidate })` and `showMapLayers(diorama, address)`.
- `arena`: the module of the project's arenas, the landscapes the pages can put behind a model or an effect, imported as `virtual:studio-arena`; it exports `ARENAS` (`[{ id, name }]`, the first one shown by default) and `openArena(renderer, id)`, a promise of `{ scene, set, sun, exposure, dressing, standAt(height, across), tick(seconds), dim(left), heightAt(x, z), close() }`: `scene` holds the sky, light and fog words, `set` the one group a page adopts, with the middle of its ground at the origin (`standAt` puts the highest ground within `across` metres of it at a height), `dressing` the meshes a depth pass leaves out.
- `props`, `places`, `makers`, `geometry`: the project's own of each (contracts below; `geometry` is the folder of its geometry makers).
- `daylight`: a JSON laid over `engine/world/daylight.json`, the sun, sky, haze and film of the scene page.
- `light`: the Node module that says what light stands in the world's cells, read by `studio world`. `lightPrint({ path, kind, box, size })` is a print of all that can change the light of that cell, or null when it knows none; `lightIn`, given the same, returns `(x, height, y, into)`, which adds the light at a point with `addSides` and `addLamp` of `pipeline/world/light.mjs`, in the units of a surface's outgoing light (irradiance over pi), without the sun's own.
- `prepare`: commands `verify` and `dev` run before every other step, to bake what the scenes and the effects are made from; when one fails, `verify` stops there. One written `{ run, ready }` may print the line `ready` once all but the light is made: the other steps then begin beside it, only the light and the mirrors of the packs wait for its end, and its failure is told last. `verify`: the project's own checks, run last (`verify --help`); one that reads nothing the Studio's bake writes is `{ run, beside: true }` and runs at the same time as it. `forbid`: extended regular expressions (`git grep -E`) that must never match a tracked file. `never`: page files no tool opens.
- `shots`: `{ gpu, chrome, adapter }`: draw on the graphics card by default; which Chrome (`'windows'` for the Windows Chrome seen from WSL, or a path; `CHROME_PATH` wins); the card Mesa picks under WSL (such as `NVIDIA`).
- `tripo`: `{ pbr, maxCredits, floor }`, the limits the `tripo-operator` agent obeys.
- `bench`: the rig bench folder and the entries the benches and the Study page open by default. `study`: the studies folder, and the outside tools pose keys use (SAM 3D Body, the motion tools).
- `models`: `{ title }`, the Models page's name in the menu.
- `<content>/kit/gallery/drawings.js`, optional, gives the Models page its Compare to drawing option (`&drawing=clip`, or the id of a drawing). Its default export holds `drawingsOf(character)` and `stand(source, character)`. A drawing is `{ id, title, picture }` with `pose` when it belongs to the clip whose lowercase name is its `id`, or `group`, `side` and `face` when it is a view. `measures`, optional, is a list of `{ name, points }`: lines of the drawing, straight or traced, in shares of its width and height, drawn over both pictures. `show(drawing, aspect)` returns the `{ object, camera, target }` that match it, and `play(seconds)` when the drawing was given a `clip` to move to.
- `plan`: `{ rows }`, a module whose default export is `{ <table id>: [<row id>, ...] }`; `plan check` fails when a table's rows differ from its list. The plan itself is `<content>/plan.json`, what is left to make: `{ tables: [{ id, title, columns: [{ id, title, open, model, rough }], rows: [{ id, title, group, cells: { <column id>: { status, file, note, clips, picture } } }] }] }`, one row per line. A `status` is `pending` (nothing made: no `file`, no `clips`), `proposed` (its `file` waits for the user) or `done` (the user accepted it); only the user's word makes a cell `done`. `open` is the address a cell opens, with `{row}` and `{file}` filled: from the dev server's root when it starts with `/`, else a Studio page (`models/?item={row}`); a pending cell opens nothing, unless its column has `rough: true`: its page shows a rough version before the work is made. The Overview shows the plan as a grid, `plan` prints it. The cells of a `model: true` column are the Models page's list, one tab per table, in place of every GLB: one with no `file` shows its `picture`, else a figure (column `body`) or a plain diamond; `clips` is the GLB its motions come from; `?file=<path>` still opens any GLB.
- `vfx`: `effects`, the project's VFX folder; `archive`, a second folder of effects the project keeps but no longer uses, which the page lists only once a collection holding them is picked and which `budget.json` leaves out; the stage's two figures (`caster`, `target`: GLBs on the Studio skeleton), the `weapon` in the caster's right hand (a GLB in the frame of that bone, for a caster whose file holds none), their clips and stance; `picture: { tone: 'aces' | 'neutral' | 'none', exposure, bloom: { strength, radius, threshold }, soft }`, the game's own tone and bloom, `soft: false` when the game has no depth pass.

### Project pages (`pages`)

- An entry is `'<folder>'`, `{ folder, ... }`, or `{ link, group, title, note }` for a sidebar entry that opens an address.
- A page with a `title` is in the sidebar under its `group`: `Library` or `Motion` puts it first in the Studio's own group of that name, `lab: true` under Labs. `icon` is one of `ICONS` in `pages/shell/frame.js`.
- A Studio page is one any 3D project could use; a lab answers one question and is then deleted.
- Whatever changes what a page shows goes in its one Settings menu, `settingsMenu(sections)` of `pages/shell/settings.js`; the top bar keeps navigation, transport and what is used all the time. `settings=open` in the address opens the menu for a picture.
- A folder of `<content>/labs/` holding `lab.json` (`{ title, note?, start }`) is an isolated lab: `dev` runs `start` in its folder on a free `PORT` when its entry is opened, and stops it when unseen. `start: "studio"` is `lab serve`.
- `interface`: selectors hidden in `look` pictures; `true` keeps the whole interface. `notes: false` keeps the note tool off a page whose keyboard is taken. `mounted: true`: the folder reaches its code through the desks, so verify's import check skips it.
- `ready`: a signal, or a list that must all hold (default `window.drawnFrames || window.propsReady`). A bare word is `window.<word>`, `body.<class>` a class on the body, `gone <selector>` nothing shown by that selector, anything else an expression of the page.
- `failed`: a signal, or `{ when, why }` with `why` a selector whose text says why the shot stopped. `query`: the base query before every view's. `views`: `{ <name>: '<query>' }`. `size`: `'<width>x<height>'`.
- `hooks`, each an expression of the page in place of its default: `bench` (`window.studioBench`, `{ <pass>: ms }`), `state` (`window.studioState`, `{ save(), restore(saved) }`), `spend` (`window.studioSpend`, `{ <effect>: { ms?, draws?, triangles? } }`), `time` (`window.studioTime(hour)`), `uncap` (`window.studioUncap`, lifts the frame cap for `perf`), `moves` (`{ <name>: { keys } | { call } }`, else `window.studioMoves[<name>](seconds)`), `frame` (steps page time before each `--frames` picture; no default).

## Layout

- Five folders group the code by role: `engine/` (what every page and tool draws and loads with), `made/` (props made in code), `pipeline/` (what transforms or checks content), `pages/` (the standard pages), `labs/` (temporary pages, each with an interface of its own).
- `GLOSSARY.md` holds the agreed words, `ATTRIBUTION.md` the third-party code and its licences.

## The contracts of a project's files

### Catalogue records

`<content>/catalogue/<ID>.json`, read and checked by `engine/catalogue/asset.js` alone: a field that does not read is listed in the asset's problems.

- `status`: `stand-in` (default: a grey box of `size`), `wanted`, `model` (drawn from `assets/<ID>.glb`), `made` (built at bake time by the maker named in `maker`), `code` (built by the prop source).
- `look`: one word for every part, or `{ "<material or node name>": word, "*": word }`; the words are the looks of `engine/models/looks.js`, or `painted`: drawn with its own textures, no region file.
- `model` is written by `intake`, except `fit`, `turn`, `tops` (for the project; the Studio draws nothing from it) and `crystals`.

### Scene files and cameras

`<content>/scenes/<scene>.json` is `{ "format": "scene/2", "nodes": [...] }`, read and checked by `engine/scene/nodes.js` (`scene check`, run by `verify`). Cameras are in `<content>/views/<scene>.json`.

- Plan metres, x east, y south. Plan (x, y, level) is three.js (x, level, y).
- A node's path is the ids from the root joined by `/` (`yard/court/table-1`). Pages take it as `?node=`, tools as a word.
- Isolating a node loads it, everything under it, and the nodes it `sees` with everything under them.
- A prop takes the level of its nearest place that sets one. Prop fields the format does not name go to the terrain module as they are.
- A node's `file` holds its subtree, with a top node that has no parent. The pointing node keeps `kind` and `box`, so a map knows the place without reading the file.
- A camera's `z` is the eye's height, while the third number of a `look` address is the feet's level. Every camera has a one-line `note`.

### Place geometry: the `places` module

A place may have meshes of its own beside its props (floor, walls, glass). The module is imported by pages as `virtual:studio-place-geometry` and loaded in Node, so it touches no DOM and no Node module at its top. `engine/scene/places.js` reads it and checks every mesh.

- `placeGeometry(node, { path, level, read })` returns `null` or meshes; `read(file, { start, length }?)` gives a project file's bytes. Optional exports: `placeData` (data the project's bake wrote, read by the geometry makers), `placeBox` (the box checks test without the triangles), `reach` (metres the geometry may pass its box without a warning).
- `placeOpenings` (optional) returns the doorways and windows one sees through, `[{ between: [<place path>, <place path> or null for outside], line: [x0, y0, x1, y1], foot, top }]`, with `line: null` where nothing stands between two places. `createSight(...).from([x, y, height])` (`engine/scene/visible.js`) is the map of the places in sight of a point to the metres of the last opening they are seen through; without any opening a place sees what its `sees` names. A closed place has a `box` and a `level`; every other one is outside.
- Positions are in world placement (plan x, height, plan y as x, y, z), triangles counter-clockwise from outside. `colours` are linear r, g, b per point.
- `solid: false`: walked through, nothing stands on it. `drawn: false`: only the probes read it. Of `attributes` the scene page reads `slabSeed`.
- The scene page opens packed places only ("The world's pack" below).

### The prop source: the `props` module

Props built in code at view time. The module imports `three` and nothing of the Studio, and loads in Node too.

- `kinds()`: `[{ kind, id, label?, family?, seeded?, tags?, ground? }]`. Each kind is an asset under `id` with no record needed.
- `build(kind, { seed, params })`: a three.js object, foot at the origin, metres, Y up. Its root's `userData` may carry `facts`, `view` and `update(dt, time)`, called every frame on the page's clock.
- Optional: `proposals()` (`[{ kind, file, error, build }]`) and `sourceFile(kind)`.
- It is never baked: no levels of detail, not in node GLBs, no regions. A page never disposes what it built, since it may share geometry between props.
- A maker is for a fixed piece a game ships; the prop source is for what varies by seed or moves.

### Makers: the `makers` folder

A maker builds a `made` asset at bake time, in Node, into a GLB with levels of detail. It may import Studio and project code. The Studio's are in `pipeline/bake/made/`; one name in both folders is refused.

- `defaultPiece(id, size)`: the piece drawn for the asset's id, `<ID>~<variant>`.
- `pieceLevels(piece)`: `{ levels: [{ position, normal, index, groups: [{ material, start, count }], uv?, cut?, grain?, occlusion? }], errors, regions, ownLight? }`, the finest level first.
- `uv`: Float32Array, two values a vertex, **metres**: u along the part's length (a wood's grain, a cloth's row), v across or around it, down the picture. A round part puts its seam at the back or the underside by doubling the vertices there. `NaN, NaN` for a vertex, or no `uv`, has the bake derive it: each face is laid flat along the largest component of its normal in `grain` (metres in the part's own space, the first value along its length), or in `position` without grain, and vertices are doubled where that changes.
- `cut`: Uint32Array, one number a vertex, the same for all the vertices of one part, in every level. Each number takes its own offset in the picture, and its own mirroring unless the region word is `oneWay`; the offset comes from the asset, the region's name and the number, so it is the same at every bake. No `cut`: the model is one part.
- With `Mesh` of `made/composed/mesh.js`: `mesh.begin(seed?)` starts a part, `mesh.vert(material, p, n, grain, uv)` takes the `uv`, `mesh.place(part, matrix, { seed })` gives a placed copy its own cut, `mesh.finish()` returns `uv` and `cut`. `made/composed/unroll.js` has the lengths, girths and seams.
- `regions`: `{ "<name>": { material, set?, colour?, roughness?, finish?, figure?, grained?, slide?, glow? } }`. `set` names a material of the content folder; the region's `colour` tints it, whatever the word. Naming the word's default set, with no colour, changes nothing.
- A region's `slide`, `"along"` or `"none"`, wins over its set's note (below): `"none"` keeps the picture where the maker laid it, so a figure stays centred on a seat, and all copies look the same.
- A region's `glow: { colour: '#rrggbb', strength }` (strength 1 when absent) is light it gives by itself, added to the light it receives, in place of its word's. In such a region the vertices' `occlusion`, 0 to 1, scales the glow and no longer the light around it, and the picture of its set tints it. The film curve turns one colour paler as it brightens: an amber at strength 3 is pale yellow where `occlusion` is 1 and amber where it is 0.2.- Each copy in a scene is shifted by its place, in the shader (`COPY_HEAD` of `engine/models/regionLook.js`).
- A project's banners come from `bannerMaker({ assets, designs })` of `pipeline/bake/made/banners.js`.

### Geometry makers, slots, lab effects

- `labs/lab/contract.md` holds three contracts: the effects of a lab, which the lab page alone draws; the geometry makers; the VFX.
- `<content>/geometry.json` says where the bake runs each geometry maker (`pipeline/bake/geometry.mjs`); `<content>/lod.json` is applied after `pipeline/bake/lod.json`.
- `<content>/slots.json` is `{ "<slot>": { parts, set?, tile?, map?, shuffle?, cut?, colour?, roughness?, finish?, figure?, light? } }`: the materials of places and models a material set is laid on, and how; `engine/render/slots.js` checks it.
- A project's own drawing gives its materials slots with `dressSlots(object, '*')` of `engine/models/slots.js`.
- A material: `<name>.png` (colour, sRGB), `<name>_normal.png` (OpenGL, green up), `<name>_orm.png` (red occlusion, green roughness, blue 0), `<name>.json` (`tile`: the metres its width covers, its height follows from the picture's shape, so coordinates in plain metres fit every set; `veins`: the power the darks of the colour are raised to on props and pieces, 1 without it, `source`: how to make the maps again).
- `slide` in a material's note: how a prop's cuts and copies may move its picture. Absent: shifted and mirrored both ways; `"along"`, for bands running along u: along u only; `"none"`, for one drawn sheet: not at all. What is held stays where the maker laid it, in a grown copy of a scene too; only `mesh.place` with a matrix that grows still scales it. It asks for coordinates of the maker's own.
- A set that props tint is near neutral in colour: the picture is divided by its mean, then the region's colour multiplies it. Under the `damask` finish the blue of its `_orm` is the figure.
- `<content>/words.json` chooses the project's sets: `{ "<region word or finish>": "<material>" }`. The order is the region's own `set`, its finish, its word, then the word's default in `engine/models/regionWords.js`; a name with no material yet falls to the next one, and the bake lists it. A chosen set replaces the kit's noise and keeps a finish's sheen, and the colour and roughness of the word and the finish.
- The three-axis projection is left to what has no coordinates: outside models cut into regions, and slots of outside models.
- A GLB whose `asset.generator` ends in `pieces` (`made/pieces/`) has its texture coordinates in metres over `TILE`: it keeps them and each copy is shifted by its place.

### Collections

- The contract is `collection --help`; a file is `{ "<id>": { title, note?, items?, match?, in? } }`. `in` names the collection this one sits in: picking that one shows both. A model file also belongs by its name without `.glb`, so a prop id covers its model.
- `collectionsOf(kind)` of `engine/shared/collections.js` is the pages' collection select and menu, for a project page too. Pages change collections through `api/props/collections`, which the shot service serves read only.

### Characters and clips

- One humanoid skeleton: `pipeline/rig/skeleton.json` is the contract, `rig check` its test, run by `verify` on every character of the content.
- An outside rig is converted once, at intake, through a family map of `pipeline/rig/maps/` (fields in `pipeline/rig/contract.js`).
- A socket's +Y runs along what it holds, grip to tip.
- A kit part (a head piece, a boot) is a mesh skinned to the skeleton and under half its height: it is judged by the skeleton's height and not set on the ground. A head is modelled in place on its body, a hand-held part in the frame of the bone that holds it, so one file serves every body.

### Sounds

- In `<content>/sound/`; `candidates/` is for listening and is not committed. The formats are read in `pipeline/intake/audio/`.
- `manifest.json` is what a game reads: `{ "<id>": { files, made, loop?: { start, end }, from? } }`. A looped file ends at `loop.end` and plays on from `loop.start`.
- A Freesound recording in `sources/` keeps its id in its file name, which credits it.

### What a game reads

A game reads files, and either imports `engine/` from its pinned submodule or owns copies made by `export code`; it never imports the Studio's pages or tools.

- `bake <node path>` writes `<out>/nodes/<path>.glb` per place (its props merged by material, then its place geometry, in world placement) and `<out>/nodes/<scene>.tree.json` (`scene/2`, sub-files read in, each place naming its `glb`). Load a node's GLB and those of the places under it and of the places it `sees`.
- The GLBs carry the asset files' materials: no region looks. Skinned props are left out: a game places characters from the prop nodes itself.
- GLBs from the bake and `bake prop` need the meshopt decoder in the game's loader (`GLTFLoader.setMeshoptDecoder`).
- `export code` turns virtual modules into plain modules in `<folder>/studio-virtual/`, so the copies build with plain Vite. A computed `import.meta.glob` pattern cannot be followed: give its files by hand.
- `export ue` writes metres and Y up (Unreal converts), one node and one mesh with no transform, one primitive per material, stable names, 32-bit floats and indices with no compression extension (its importer reads neither), normals always, at most 4 UV sets, normal maps OpenGL (Unreal flips green).
- An `export ue` builder module: `export default async function build({ out, args })` returns a three.js `Object3D`. The root's `name` names the GLB and its `userData` goes into `<name>.json`. Skinned meshes are refused.

### Board and wiki

- A wiki's optional `wiki.json` keys are read at the end of `tools/wiki.py`, and `panel` by `vscode/media/wiki.js` only.

## What the code cannot tell

### Shots and the shot service

- Only the orchestrator starts the shot service: the first `look`, `perf` or `prop-shot` in the main checkout does. A worktree never starts it, except a private one on its own port (`SHOT_SERVICE_PORT`).
- A worktree inside the main checkout is served by the main checkout's `config.mjs`: a branch that adds a `virtual:studio-` module or a config key cannot shoot the page that needs it until it is merged. Prove it from a copy of the branch's Studio as `studio/` in a git folder outside the checkout, with `STUDIO_PROJECT`.
- The service restarts by itself when the Studio's tool code changed and it is idle, except one started from another Studio checkout: `shots serve --stop`, then any `look`.
- The service serves no desk: the Models page reads the report `rig report --save` wrote, the Study page is read only, and saving from the lab and motion graph pages needs `dev`.
- A shot depends only on its address, since `look` and `prop-shot` drive the page's clock: `same --within 0` is the test for "unchanged". Shoot reference pictures before touching code.
- Under the driven clock timers stay real and workers keep their own clock: a page that counts frames or adds up `dt` since it opened still varies with how long it took to load. `perf` keeps the real clock.
- The driven clock plays every `<video>` as if it started with the page; a `<video data-own-time>` is left to its page.
- A playing page never settles: shoot the rig bench's `live/` page with `paused&at=`.
- Chrome draws in software (SwiftShader) by default, and pictures depend on Chrome's flags to the pixel: a flag changed in `tools/chrome.mjs` moves every reference shot.
- In software frame times mean nothing, only counts. For times use `--gpu` (`shots gpu --gpu` says whether the renderer names the card), or a real browser with `?stats=1` and the window in front (a covered window is throttled).
- `perf` times compare only between runs on the same machine; counts hold anywhere. Compare A and B in one run (`perf --ab`), never against a number from earlier.
- While pages draw on the card, the service reads its heat through `nvidia-smi`. From 75 C it draws one page at a time until the card is under 70 C, and past 80 C it stops itself. A machine without `nvidia-smi` is not watched.
- The service keeps one loaded page per checkout and path, so a scene look and a motion strip of one checkout keep each their own, and closes a page nobody asked for in 15 minutes: six of the scene page at most, since a kept map holds about 1.5 GB of memory, or twelve of a page job. A kept page draws nothing between pictures.
- A checkout's project pages come from a page server of its own, which never pre-bundles packages: its scan of every page held 0.8 GB per server for good. A page there cannot import a package that ships only CommonJS.
- A `page:` view is loaded for every job unless `look --keep` is given: then the page stays open and the next job on the same address, size and files shoots with no load, and any edited file loads it again. A kept page is never reset between jobs, so `--keep` is only for steps that leave nothing behind, such as a jump to a frame.
- Past four pages drawing at once the pictures come only a little sooner: at 640x360 about 30 a second with four pages and 40 with ten, but then ten agents asking at once all wait as long as the last one.
- A picture is taken through the devtools (`Page.captureScreenshot`), in half the time of Playwright's screenshot; a style added at load hides the text caret, as Playwright did.
- A code edit reaches a kept page as a Vite hot update, sent just before the next picture: a part the page accepts is swapped, and anything else loads the page afresh. A swapped page keeps what its other modules held, so shoot the pictures a card is judged on with `look --fresh`.
- The scene page is resized in place; any other kept page loads again at a new size.
- When the service stops, every client waiting on it fails at once with the reason, and the log gives the time of each line.
- `studio mcp` is the Studio's MCP server (tools `look`, `cameras`, `measure`, `queue`), started by Claude Code from the project's `.mcp.json`. Each tool takes `root`, the caller's checkout, runs that checkout's own `look` or `perf` (`look` takes the steps as a list) and returns the sheet as a small JPEG within the answer's 25,000-token limit; the full PNG path comes with it, and a sheet it named (`mcp-<stamp>`) is deleted by its first `look` 30 minutes later. Its packages wait out the project's seven-day release rule.

### Pages and the dev server

- A Studio page reaches project files only through `engine/shared/project.js` (`projectUrl`, `outUrl`) or the `api/props/` routes, which the dev server, the shot service and a game's own dev server all answer.
- One three.js per page: Studio pages resolve `three` from the Studio. A project page that imports no Studio code keeps the project's own three; one that imports Studio code gets the Studio's.
- A game's own dev server that imports Studio code sets `resolve.dedupe: ['three']` and adds `projectModules()` of `config.mjs`, which serve the project's folders and modules.
- A game's exported copy of a Studio file whose hash still matches `studio-export.json` loads as the Studio's own module, so the two share state. A copy the game changed loads as the game's.
- Vite rewrites `new URL('<literal>', import.meta.url)` as a bundled asset: for a server route or a generated file, build the URL from `const HERE = import.meta.url`. A template `new URL` with `${}` makes Vite request every file the pattern matches.
- In the dev server a list of a project's files is one virtual module, so a page pays one request and not one a file.
- No page imports the note tool (N): the dev server adds it to every page it serves, so a game's build never sees it; the shot service does not add it.
- The shell keeps visited pages alive and asleep: a sleeping page gets no animation frame and no `setInterval`, but its `setTimeout` still runs, so a loop on `setTimeout` keeps working in the background.
- A page kept by the shell reports its own loading with `loadingStep`, and takes another query without a load by answering `onVisit` (`engine/shared/steps.js`). One that answers neither is loaded again for another query.
- An edit nobody accepts reloads only the pages that use the file (`pages/shell/server.js`). Never answer a Vite event with a promise that does not end: its client handles messages one by one, and every later update waits behind it.
- Side panels hold only what is acted on; explanations are tooltips.

### Drawing

- This part is about the pages that draw with three.js (props, models, labs); the scene page is under "The world's pack".
- Every patch of a three.js shader goes through `patched` (`engine/render/kit.js`), which throws when the text it replaces is gone, so a three.js upgrade cannot drop a patch silently. A later patch of a chunk lands before the earlier ones: `glowing` of `engine/models/regionLook.js` is patched ahead of the set, so that it reads the colour the picture gave.
- Every renderer uses `reversedDepthBuffer: true`: depth 0 is far. Test the sky with `USE_REVERSED_DEPTH_BUFFER`, never against 1.0. CSS2DRenderer does not flip, so `engine/scene/stage.js` places tags with a forward-depth copy of the camera.
- A lab effect's `key` must hold every parameter compiled in and every fact its code reads, or a slider will not recompile what changed.
- `buildAhead` (`engine/render/builtahead.js`) runs a page's own draw with `renderer.render` compiling instead of drawing, so that draw must not mark anything as painted. A page skips its drawing while `building`; `hold` is for a loop the page does not own.
- Take `dFdx` and `fwidth` outside any branch, or shots stop repeating. Round a value carried from the vertices before hashing it: the card does not keep it bit for bit across a triangle.
- A model's parts keep `matrixAutoUpdate` off and always recompute their world matrix when asked: since r185 three.js skips that when only the parent moved.

### The world's pack

`engine/world/format.js` writes and reads it, without three.js; `pipeline/world/` makes it. A place is one `index.json` and packs beside it, each read whole before anything is drawn (`engine/world/reading.js`); `shared.json` above them holds the material rows and sets of every place, `readWorld` joins any number of places into one world.

- Once its packs are read the page asks the server for nothing more of the place, so a bake or a stopped server cannot break an open one. The Embassies are 253 MB, 3 s from the disk of the same machine; HTTP ranges read less (56 MB for the Hall) but took 1,200 requests and 12 s, and Chrome's cache refused one in 800 of them. What the first picture needs is built in a loop of its own and not in animation frames, which a covered window gets once a second.
- `index`: `packs` (file names); `cells: [{ path, kind: room, shell, ground or far, box: [x0, height0, y0, x1, height1, y1], openings: [{ to, quad: [x0, y0, x1, y1, foot, top] }], levels, sets: [numbers], models: [numbers], pieces: { range, count }, names, solid, light?: { range, box, size: [across, high, deep] }, mirror?: { range, low, high, eye, round } }]`; an opening may have a `box` in place of its `quad` (a way seen from any side, such as a glass roof); `models: [{ id, box, sets, levels, solid, parts? }]`, the blocks of a large cell after the props (`parts` counts the finer blocks that follow in its pieces, drawn in its place close by); `materials`: rows of numbers in the order of `MATERIAL_COLUMNS`; `sets: [{ id, shape, mean: { colour, orm }, pictures: { colour, normal, orm } }]`.
- A range is `[pack, first byte, bytes]`. A level is a range and the metres its shape may be off, finest first; a picture's sizes are a range, a width and a height, smallest first.
- A mesh holds positions in metres (plan x, height, plan y), one material row, a normal, occlusion, uvs in metres along the surface and an sRGB colour for each vertex, and its triangles by program (`PROGRAMS`). The uvs of floor slabs are already cut and turned, and a face without its own uvs is laid by its widest side.
- In a material row `set` is a place in `sets` or -1, `tint` and `figure` are linear, `finish` and `slide` are places in `FINISHES` and `SLIDES`. `shuffle` 1 slides each band of the picture by its own hash; `rows` and `columns` above 0 pick a block of the picture for each block of a wall, every other row moved by `stagger`.
- An opening's `to` is a place in `cells`, or -1 for the open air: every shell and ground cell. Its `quad` is null where nothing stands between the two.
- The scene page draws packs only: a place without a pack does not open. `?with=<place>,<place>` opens neighbours beside the one `node` names. A place whose box is more than 60 m from the eye stands as its cells of kind `far`, a few coarse blocks; its own cells are built from 90 m on and let go past 100 m. What the eye sees comes first with 128-pixel pictures and coarse levels, then its full detail, then what is around the eye; `perf --arrival` measures it, `perf --tour` the whole place. While it loads the page draws again only once the card is done with the last frame, and water moves only when all is loaded, so a slow card loads instead of drawing.
- `?shot` holds the full tier, or the one `tier` names, and draws nothing before every level its view can take is loaded and what other views left is gone, so a picture depends on its address and not on the views before it. `look` prints how much coarser a view was drawn to stay within the tier's triangles.
- The bake packs every place of every scene and `studio world <place>` packs one, into `<out>/world/`, only what changed: a place of 140 cells and 24,000 pieces takes 40 s on four cores, unchanged 7 s. All places share one pool of threads, and the cells of at most three are held at a time, for the memory. A place is a node of kind `place`, or the first node down the tree that holds props or geometry itself; `places.json` lists them. The scene page opens the place its node stands in, or every place under it. Models, materials and pictures are shared by every place there, and the number of a material row or set never changes.
- A picture's sizes are JPEG files 128, 512 and 1024 high (PNG for the colour of a cut-out set), stretched to the set's shape. A piece is a placed model: `turn` in degrees as the scene tree writes it, `scale` as length, height, depth, `node` its number in the cell's names.
- Coarse levels: a lattice whose holes would close is left out, what lies on another material is lifted by the level's error, far panes are drawn with the walls in the colour one sees through the near ones, a corner whose normal turns away from its coarse triangle takes the triangle's, a prop's level counts as error how far its outline moved, and plants keep fewer, larger leaves (Cook et al. 2007), spread evenly (Morton order, van der Corput) and held within the plant's outline; the clear part of a cut-out picture takes the colours around it (push and pull, Gortler et al. 1996).
- The blocks of kind `far` hold no pictures: each triangle has the colour of the part of the picture it shows. A plant under 3 m is a few small shapes in the mean colour of its blossoms, a pane behind a metal lattice is solid in the mixed colour of both, other clear panes and water stay as they are, and a triangle that no direction around the place sees is left out.
- `engine/world/` draws it in raw WebGL2. Meshes the card lets go of are built again from the packs in memory. The card's memory for light is as large as the bricks around the eye need, and for meshes as large as the tier's `vertices`, taken at once. `tiers.js` holds three tiers (Light, Middle, Full), picked by the card's name; `governor.js` then moves scale, detail and effects by steps to hold 60 frames a second. Every tier smooths edges with four samples, which the governor gives up last but one. A model changes level by its distance: it may be `errorPixels` wrong, a plant `plantError`, whose errors count thinned leaves and say more than one sees. The tier's `triangles` and `draws` are a safety net above what these need, since a budget that is met makes the whole scene change with every turn of the head: past it all grows coarser with a fifth to spare, and finer again only 4 m further on. Over the tier's `draws`, models share levels first, then all grows coarser, and only then the kinds that cover least of the picture are left out. In Light no plant is more than `plantPixels` wrong, since a flower falls apart beyond: the rest grows coarser instead, then the plants that cover least go, and the governor's detail stops at `trianglesLeast`. `?tier=weak|middle|strong` fixes one, as the choice under Settings does.
- Every frame of the scene page goes through the cap of `engine/render/pace.js`: 60 a second unless Settings says otherwise, 30 for water when the eye stands still, none when nothing moves. A laptop whose 240 Hz screen was drawn without it switched itself off twice. The guard (`engine/render/guard.json`) lowers the cap after ten minutes near it, and pauses the drawing when frames hang: the page then offers to draw on or to open in a lighter tier.
- `<content>/tours/<place, / as _>.json` holds a place's tour: stops `{ x, y, level, heading, pitch, seconds, jump? }`, written into the index; `?tour=1` or its button runs it, then gives a line to copy.
- A light volume holds for each point the light's colour (RGB9E5) and `way`, its main direction as three signed bytes and the share that comes from it; x runs first, then height, then plan y. The colour is the light a surface gets averaged over all the ways it can face. A volume is cut into bricks of 8 points a side, 0.25 m apart in a room, 0.5 m in a shell and 1 m on the ground, wider apart where that makes more than 16,384 points (65,536 in a shell).

### Maps that draw themselves

- The packed scene page cannot show such a map: a project that has one stays on a Studio with the page of bd77e4c (card 073). What follows is that page's contract.
- A scene whose root has `built` draws itself when the `terrain` module also exports `ownDrawing(place)`: null for a scene the Studio draws, else a function of the renderer that resolves to `{ words, states, walkable(), tick(now), draw(camera, now), set(words), facts() }`. The scene page keeps its addresses, cameras, walking and panels, and hands the map its renderer, clock and camera.
- Such a page's renderer keeps a forward depth buffer, as the game's does.
- `states` is `[{ id, name, when }]`, the first one the map at rest: with two or more, the scene page shows a button for each (T goes to the next). The one picked is the address's `state=<id>`, a word of the map's own that `set` takes, so `look --map state=<id>` shoots it. `walkable()` is asked again after each `set`.
- `window.studioMap.set(words)` rests the map before it applies the words; `facts()` counts the last frame drawn.
- A camera may carry `lens`, its vertical field of view in degrees; the address carries it as a sixth number, left out at the walking lens.
- An eye a tenth of a metre or more off a standing height is held there, flying; nearer, it stands on the floor.
- A map that swaps its parts in a dev server answers `window.studioSwaps()` with `{ swapped, ms, errors }` since the last ask. Under the Studio's clock `ms` reads the page's frozen time: time swaps with `--clock off`.

### Bake and models

- A baked model is remade only when what shapes it changes. The bake's own code counts only through `BAKING_CODE` of `pipeline/bake/levels.mjs`: a new file the bake's output depends on goes in that list.
- The bake hashes a model source, a composed prop's part model or a place input again only when its size or modified time moved.
- The slow loops of the bake (shade, sky, rays) are C in `pipeline/bake/kernels/`, four rays at a time; after a change there `node pipeline/bake/kernels/build.mjs` makes `kernels.wasm` again, with a clang that knows wasm32 and lld. Commit both.
- The bakes start one thread for each core, and for each 1.8 GB of the machine's memory at most.
- The bake writes the size and the mean colour of every picture into `<content>/pictures.json`, under a print of its source: commit it with the picture.
- Every picture is stretched into one of the two shapes of `engine/world/format.js`, so it fits a layer of a picture array.
- The pictures of a pack are kept in `<content>/pictures/` in the sizes it holds, under a print of their source and of their settings: commit that folder with the picture (in LFS when it is large), and a fresh checkout only copies them.
- The props, models and lab pages draw a material picture from its own file; only a pack holds it in another size.
- A WebP texture stays WebP, since Node has no WebP decoder: `bake prop` on a model with WebP textures needs Chrome unless `--maps none`.
- One bake runs at a time on the machine, through `studio-bake.lock` in the system's temp folder. A bake killed hard leaves the lock, and the next bake takes it over once that process is gone.
- Heavy models are always in the main checkout. A worktree reads the models the main checkout has; `worktree-ready` leaves `<content>/assets/` as LFS pointers.
- Lamps and banners are makers, never catalogue models.
- Never cut a painted model into regions.
- If an intake comes in sideways, set `model.turn` in the record and run the intake again.
- Tripo's image tab refuses some prompts without saying why. `picture` (paid, OpenRouter) is the backup.

### Rig and motion

- Tripo delivers every model about 1 m tall: give the true `--height` at intake, never guess it.
- The marks' limits were tuned on a small set of hand-marked clips; contact is within about 2 frames of the hand mark. A ground punch reads as a landing, a raised fist as a gesture, and a socket's tip is one forearm along it, for an unknown weapon length.
- `motion audit` blends are the plain textbook fade and inertial blend; a game whose blend differs is judged by the closer one. Its limits judge only what a change adds over the two clips played alone.

### Studies

- Frame n is the n-th picture ffmpeg decodes. The page shows the middle of frame n, the same picture only for a take that starts at 0 with a steady frame rate: a variable-rate capture may be a frame off.
- `study detect`'s limits were tuned on the synthetic sample study only, not yet on a real game's take.
- A span's `to` is the time its last frame ends; the page and `study show` print its last frame.
- The stage's frame is the pair's: figure A stands at the origin, B on the +x line from it unless something else fixes the turn.
- Upright figures under a level camera never decide the lens. A camera turning in place past two fixed ground points, or a figure's joints from its pose key, can; else the lens is set by hand, carried from the nearest shot that has one, or assumed.
- One standing figure alone leaves the camera's height open: hold it, click the horizon (two points where flat ground meets the sky far away), or use joints. A hillside or a tree line is not a horizon.
- On a camera key, "measured" means the points decide it given what was set; "held" means the fit agrees only because something was held.
- Pose keys and their handles are on the content's `kit/motions/body-female.glb` skeleton scaled to the figure's height, so a handle may sit a few centimetres off the ghost's mesh.
- The picture is taken as square pixels with its centre on the lens axis: a cropped or reframed recording puts every camera off.

## The sample

- Every model in `sample/assets/` is by Quaternius, CC0 1.0, from Poly Pizza, kept byte for byte, except the character, converted with `rig intake --keep-clips` (map `pipeline/rig/maps/quaternius.json`) as the Studio's end-to-end proof of `rig intake`.
- Sources: `CHARACTER_ADVENTURER` https://poly.pizza/m/ZwF0K7WBmu (pack Ultimate Modular Women), `TABLE_PEDESTAL` https://poly.pizza/m/yYEEJzKxb4, `CHAIR_BENTWOOD` https://poly.pizza/m/kLViSk9EhX, `CRATE_WOOD` https://poly.pizza/m/NlXe0ZJGUd.
- `LAMP_STREET` https://poly.pizza/m/Bq1Qj4DAre, `TREE_PINE` https://poly.pizza/m/gX8WmgkeEm, `WALL_STONE` https://poly.pizza/m/CkF171SeTV, `BUCKET_WOOD` https://poly.pizza/m/83obI9bNun.
- Everything else in `sample/` was written for this repo, CC0.

## The Claude layer

What every game project shares, in `claude/`. A project's own `CLAUDE.md` is the higher home and wins over it.

- `claude sync` never deletes a copy the Studio no longer has.
- `fill-studio.mjs` runs from the project's copy, because in a new worktree `studio/` is still empty when it starts.
- No plugin: Windows-side Claude has no plugins and cloud sessions skip project plugins.

To adopt it in a project:

1. Put `@studio/claude/rules.md` at the top of the project's `CLAUDE.md`, and delete from it every rule that file already holds.
2. Copy the `hooks` block of `claude/settings.example.json` into `.claude/settings.json`.
3. Run `node studio/bin/studio.mjs claude sync` and commit `.claude/agents`, `.claude/skills` and `.claude/hooks/fill-studio.mjs`.
4. Set `tripo` in `studio.config.mjs`, and restart Claude so it loads the agents.
