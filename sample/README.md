# Sample content

A small content set laid out like a project's content folder (`assets/<ID>.glb`, `catalogue/<ID>.json`), so every Studio page and tool runs without a game.

## Sources

Every file is by Quaternius under CC0 1.0 (public domain dedication, https://creativecommons.org/publicdomain/zero/1.0/), downloaded as `.glb` from its Poly Pizza page and kept byte for byte: no conversion, no rescale.

- `assets/CHARACTER_ADVENTURER.glb`: https://poly.pizza/m/ZwF0K7WBmu, "Adventurer", pack Ultimate Modular Women (https://quaternius.com/packs/ultimatemodularwomen.html), Quaternius, CC0 1.0.
- `assets/TABLE_PEDESTAL.glb`: https://poly.pizza/m/yYEEJzKxb4, "Table", pack not named on the page, Quaternius, CC0 1.0.
- `assets/CHAIR_BENTWOOD.glb`: https://poly.pizza/m/kLViSk9EhX, "Chair", pack not named on the page, Quaternius, CC0 1.0.
- `assets/CRATE_WOOD.glb`: https://poly.pizza/m/NlXe0ZJGUd, "Crate", pack not named on the page, Quaternius, CC0 1.0.
- `assets/LAMP_STREET.glb`: https://poly.pizza/m/Bq1Qj4DAre, "Streetlight", pack not named on the page, Quaternius, CC0 1.0.
- `assets/TREE_PINE.glb`: https://poly.pizza/m/gX8WmgkeEm, "Pine Tree", pack not named on the page, Quaternius, CC0 1.0.
- `assets/WALL_STONE.glb`: https://poly.pizza/m/CkF171SeTV, "Wall", pack not named on the page, Quaternius, CC0 1.0.
- `assets/BUCKET_WOOD.glb`: https://poly.pizza/m/83obI9bNun, "Bucket", pack not named on the page, Quaternius, CC0 1.0.
- `catalogue/*.json`: written for this repo, CC0 like the models.

## Facts the files do not tell

- Sizes are the box of every vertex in the scene's rest pose, through the node transforms (skinned meshes through their joints), written as x, z, y in metres.
- The character's rest pose is a relaxed stance with one foot forward, not its bind pose (a T-pose); its size is measured in the rest pose.
- The character is on Quaternius' own rig (`Root`, `Hips`, `UpperArm.L` ...), not yet on the Studio skeleton.
- The crate, bucket, wall and tree have no real front; `+Z` is the axis they face in the file.
