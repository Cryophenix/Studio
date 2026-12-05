# Sample content

A small content set laid out like a project's content folder (`assets/<ID>.glb`, `catalogue/<ID>.json`), so every Studio page and tool runs without a game.

## Sources

Every file is by Quaternius under CC0 1.0 (public domain dedication, https://creativecommons.org/publicdomain/zero/1.0/), downloaded as `.glb` from its Poly Pizza page and kept byte for byte (no conversion, no rescale), except the character.

- `assets/CHARACTER_ADVENTURER.glb`: https://poly.pizza/m/ZwF0K7WBmu, "Adventurer", pack Ultimate Modular Women (https://quaternius.com/packs/ultimatemodularwomen.html), Quaternius, CC0 1.0; converted from the page's file with `node tools/rigIntake.mjs <download>.glb --out assets/CHARACTER_ADVENTURER.glb --keep-clips` (map `rig/maps/quaternius.json`).
- `assets/TABLE_PEDESTAL.glb`: https://poly.pizza/m/yYEEJzKxb4, "Table", pack not named on the page, Quaternius, CC0 1.0.
- `assets/CHAIR_BENTWOOD.glb`: https://poly.pizza/m/kLViSk9EhX, "Chair", pack not named on the page, Quaternius, CC0 1.0.
- `assets/CRATE_WOOD.glb`: https://poly.pizza/m/NlXe0ZJGUd, "Crate", pack not named on the page, Quaternius, CC0 1.0.
- `assets/LAMP_STREET.glb`: https://poly.pizza/m/Bq1Qj4DAre, "Streetlight", pack not named on the page, Quaternius, CC0 1.0.
- `assets/TREE_PINE.glb`: https://poly.pizza/m/gX8WmgkeEm, "Pine Tree", pack not named on the page, Quaternius, CC0 1.0.
- `assets/WALL_STONE.glb`: https://poly.pizza/m/CkF171SeTV, "Wall", pack not named on the page, Quaternius, CC0 1.0.
- `assets/BUCKET_WOOD.glb`: https://poly.pizza/m/83obI9bNun, "Bucket", pack not named on the page, Quaternius, CC0 1.0.
- `catalogue/*.json`: written for this repo, CC0 like the models.
- `graphs/adventurer.json`: a motion graph of the character's clips with three cases, written for this repo, CC0.
- `props.js`: the sample prop source, written for this repo, CC0: a seeded crate stack (with a proposal) and a weather vane whose vane turns.
- `makers/signposts.js`: the sample maker, written for this repo, CC0: a signpost from boxes, `~one` board (its default piece) or `~two`; both stand in the yard's court, one scaled per axis.
- `composed/BENCH_PLANK.json`: a plank bench built from three blocks by `studio compose`, written for this repo, CC0; it stands in the court, so `bake yard/court` proves a composed prop reaches the node GLB.
- `composed/CASKET_CANDLE.json`: a casket in `crushed` velvet with a `watered` silk lid, gilt bands (region `gilt`, for `gold-leaf`) and a lit candle (wax and flame, for `glow`), built by `studio compose`, written for this repo, CC0; it stands on the bench.
- `makers/flags.js`, `catalogue/FLAG_SWALLOWTAIL.json`: a flag on a gilt pole from the Studio's banner maker in the newer designs (swallowtail, hanging brackets, hanging two-faced), written for this repo, CC0; it stands in the court.
- `scenes/yard.json` court `paths`: a walked lane from the open south and a bed round the weather vane, for `frost-ground`.
- `places.js`: the sample places module, written for this repo, CC0: the court's gravel ground (`court-ground`, layer and look `ground`, over the court's box, so `frost-ground` has a surface to lay snow on and clear on the lane) and its pavilion from boxes: two `floor` slabs (`court-floor`, look `floor`, a `slabSeed` per slab), `walls` (`court-wall`, a part of the `wall-stone` slot) with a doorway, a `glass` panel (look `clear`, seen through), a rail drawn by nobody (`drawn: false`, for the probes) and a standing figure (layer `crowd`, feature `people`, not solid); the doorway as place data; a bucket stands on a slab.
- `slots.json`, `materials/stone_grey.*`, `stone_warm.*` (32-pixel pictures generated in code, `stone_warm_relief.png` its blocks' height), `features/swap-warm-walls.json`: the walls' slot and the court floor's (no set of its own), the two material sets and the swap the `yard` profile draws: the walls warm with `shuffle` and `cut` (no slab seed: blocks of a world grid), the floor slabs grey with `cut` (one stone per `slabSeed`); `geometry.json`: where the bake runs `ledge-caps` (with the court's props) and `kerb`.
- `materials/marble_plain.*`, `gilt.*`, `wood_bench.*`, `canvas.*`: the material sets the Studio's region words ask for (marble, gilt, wood, cloth and fur), 32-pixel pictures generated in code, so the sample's models draw them instead of their flat colour.
- `kit/motions/body-female.glb`: the kit motions the bench pages play, the sample character packed by `export unit` with three of its clips renamed to the bench's moves by `clips cut` (`Run` as `run`, `Sword_Slash` as `slash-sword-2`, `HitRecieve` as `hit-heavy`); the moves `kneel`, `stance` and `cast` have no clip here and say so.
- `bench/`: the rig bench folder (`bench.folder`): one entry `intake/adventurer` of model `adventurer` (`models.json`), its rigged file the sample character packed by `export unit` with its own `Idle`.
- `moves/run/`: the posing moves folder's one move (`posing.moves`): `move.json` and `takes/run.mp4`, one second of the rig bench's front view of the run shot by `look --frames --video`; no marks, so nothing to lift (lifting needs SAM 3D Body, not installed here).
- `pages/sketch/`: a tiny project page (a canvas drawing and a panel its entry's `interface` hides in pictures), the sample config's one `pages` entry, so `look page:sketch/` and the note tool have a project page to open; written for this repo, CC0.
- `wiki/`: two wiki pages and the gathered `open.md` and `to-make.md`, so `studio wiki` runs on the Studio alone; written for this repo.
- `budget.json`: a counts-only budget for `perf page:live/?node=yard/court --budget sample/budget.json` (draws, triangles, GL calls, programs, megabytes fetched, the frame steps' spend), counts that hold on any machine; written for this repo.
- `profiles/winter.json`: the sun and `frost-ground` alone: snow on the court's ground, the walked lane cleared, the bed round the weather vane white (`look yard/court --profile winter`); written for this repo, CC0.
- `effects/vignette.js`, `.json`, `profiles/yard.json`, `lod.json`: the sample's own effect (darker corners), profile and level-of-detail override, written for this repo, CC0, named in the Studio's `studio.config.mjs`.
- `effects/kerb.js`, `.json`: a geometry effect building a kerb round the court's floor slab, its mesh named `court-kerb`, a part of the walls' slot in `slots.json`, so it is drawn in the walls' stone (the path a geometry effect's mesh takes to a slot); run on the court by `geometry.json`, off by default; written for this repo, CC0.
- `effects/doorway-tint.js`, `.json`: a surface effect that reads the place data `doorways` and warms what stands near the court's doorway, written for this repo, CC0.

## Facts the files do not tell

- Sizes are the box of every vertex in the scene's rest pose, through the node transforms (skinned meshes through their joints), written as x, z, y in metres.
- The character is on the Studio skeleton (`rig/skeleton.json`): its rest pose is the T-pose, so its size is the arm span; its 24 clips are on the same skeleton, 30 samples a second, and it is the Studio's own end-to-end proof of `rig intake` (it must pass `rig check`).
- The crate, bucket, wall and tree have no real front; `+Z` is the axis they face in the file.
