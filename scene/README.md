# The drawing engine

What every page draws with: the view, the sun and sky, the materials, glass and water, and the effects.

- `stage.js`: the one view under every page (renderer, profile light, shadows, frame, redraw loop) and the orbit controls.
- `sunlight.js`, `skymap.js`: the sun and its shadows, the sky picture and sun disc.
- `materials.js`, `glass.js`, `glassprobes.js`, `panes.js`, `water.js`: the tiling materials, glass, rooms behind panes and water.
- `baked.js`, `placemesh.js`: the baked layer format and its three.js meshes (the catalogue's stand-ins are drawn through it).
- `fx/`: the effects; `surfacechain.js`, `framechain.js`, `fxgeometry.js` run their three families.

## Effects

- An effect is `fx/<id>.js` and `fx/<id>.json` (families geometry, surface, light, frame); data it reads at load sits in `fx/<id>/`. Looks are made in isolated labs first, then ported.
- With no surface effect on, every shader is byte for byte what the project's own patches make; with no frame effect on, the scene draws straight to the screen.
- Every patch of a three.js shader goes through `patched` (`render/kit.js`), which throws when the text it replaces is gone, so a three.js upgrade cannot drop a patch silently.
- Every renderer is made with `reversedDepthBuffer: true`: depth 0 is far, so a shader that reads depth tests the sky with `fx_isSky` (`framechain.js`) or `USE_REVERSED_DEPTH_BUFFER`, never against 1.0; three.js flips depth tests, polygon offsets, depth clears and shadows itself, but its CSS2DRenderer does not, so `stage.js` places the tags with a copy of the camera in forward depth (else tags behind the camera show). The frame effects' depth texture is float, where reversed depth gains precision; the window's own depth buffer stays 24-bit.
- A surface effect's `key` must hold every parameter compiled in and every fact its code reads, or a switch will not recompile what changed.
- Every effect on costs two full-screen passes (the joined one and sharpen).
- Water costs about 0.8 ms a frame on the Intel GPU.
- `frost-ground` clears the snow along each scene's `paths` (`{ line: [[x, y, h?]...], width?, level? }`).
- Many effects (`slab-bevel`, `snow-caps`, `icicles`, `snow-drifts`, `lit-windows`, `window-interior`) act on layers an earlier project baked from its plans (floor, solid, glass, panes, windows, roofs); with props alone they find nothing to work on.
- A surface effect that hashes a value carried from the vertices rounds it first: the graphics card does not hand back a per-piece constant bit for bit across a triangle.
- A shader takes `dFdx`/`fwidth`, and the values it takes them of, outside any branch: slopes taken inside a branch are undefined at triangle edges, and shots stop being repeatable.
- `fx/grade/table.cube` is the same colour table as `table.png`.

## Models

- A model's level is the coarsest whose measured error (`errors` in `baked/models.json`) stays under `errorPixels` of `bake/lod.json` on screen, or `cardPixels` for models with leaf cards.
- The view and the arriving models wait at most 5 s for shaders (`compiledWithin` in `render/frame.js`), then draw and warn.
- After a jump to a view, `jumped()` must run so walking history (levels, sun shadow box) is forgotten.
- Materials are world-aligned from plan metres.
- A model's parts keep a fixed matrix (`matrixAutoUpdate` off) and always recompute their world matrix when asked: since r185 three.js skips that for such objects when only the parent moved, so boxes taken from a moved model came out at its old place.
