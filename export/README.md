# Export

`glb.mjs` reads any still GLB into parts placed in world space (materials with their textures carried along) and writes one: plain floats, or packed with `EXT_meshopt_compression` like the bake; its `openGlb` reads any accessor of any GLB, skinned and animated ones too, meshopt and sparse ones decoded, for the rig and motion tools. `object.mjs` reads a three.js object the same way. `ue/` holds the Unreal rules. Commands in `tools/README.md`.

## What a GLB for Unreal follows (`export ue`)

- Metres, Y up, as glTF: Unreal's glTF import makes centimetres and Z up by itself, so nothing is scaled or turned here.
- One node, one mesh, no transform: every node and instance transform is baked into the vertices; a mirroring transform flips the triangles so their fronts stay out.
- One primitive per material: parts are merged by material name, slots in the order they first appear, so Unreal makes one material slot each.
- Stable names: node, mesh and file are the model's name (the builder's root object, or the file name) with every run of characters other than letters, digits and `_` turned into `_`; material names are kept as given, since Unreal matches slots by them.
- No degenerate triangles: a triangle less high than `--flat` (default 1 µm) over its longest side is dropped and counted; Nanite would drop it anyway.
- Normals always written (computed by area when a part has none), since Unreal imports with its normal recompute off; normals are unit length.
- Tangents only when every part of the material gives them; none are invented (a Nanite build with explicit tangents grows with the square of the triangles).
- At most 4 UV sets (Nanite's limit); vertex colours kept, white where a merged part has none.
- 32-bit floats and 32-bit indices, no compression extension: the glTF importer reads neither meshopt nor quantized data.
- Textures of a GLB stay embedded; a builder writes its own texture files beside the GLB and names them in its root's `userData`.
- Beside `<name>.glb`, `<name>.json` holds the root's `userData` and an `export` report: triangles, flat triangles dropped, triangles per material, bounds.
- Normal maps stay OpenGL (green up); Unreal flips green on import.

## A builder module

A project that builds its geometry in code hands it over through one module of its own, run as `export ue <module.mjs> --out <folder> [-- <words>]`:

- `export default async function build({ out, args })` returns a three.js `Object3D` (any three version: it is read, never drawn).
- `out` is the output folder (it exists), for the textures and files the project writes itself; `args` are the words after `--`.
- The root's `name` names the GLB; its `userData` goes into `<name>.json` as it is.
- Visible meshes are read, instanced meshes once per instance, groups of a multi-material mesh one by one; skinned meshes are refused.
- Attributes read: `position`, `normal`, `tangent`, `uv`, `uv1` to `uv3`, `color` (3 or 4 values).
- A material gives its `name` (unnamed: `material_<n>`), `side` (double-sided), `alphaTest` (mask) or `transparent` (blend), and colour, metalness and roughness when it has them.

## What the code does not tell

- `bake prop` writes JPEG for opaque textures and PNG for the rest: jpeg-js does no colour subsampling, so at quality 75 its files match WebP 82's fidelity at about twice WebP's bytes; the packed geometry more than makes up for it.
- A GLB from `bake prop` needs the meshopt decoder in the game's loader (`GLTFLoader.setMeshoptDecoder`).
