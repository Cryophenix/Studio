# Probes

Geometric checks of a model, run before any picture is taken. `tools/probe.mjs` holds one table, `PROBES`: a new probe is one entry there (`name: { module, help }`) and one module here.

- A probe module exports `command` (its flags, read by `tools/cli.mjs`) and `async run(options)`, which prints its findings and returns the exit code: 0 when the model passes, 1 when it does not.
- `tools/probe.mjs` turns each word given into `options.inputs`, `{ name, model, ground }`: a `.glb` file read as it is (`ground` null), or a node path read as the still props of the node and the places under it, placed as the scene places them, `ground` the node's level (`nodeModel` in `bake/nodes.mjs`).
- Every probe takes `--json` and prints its findings as JSON instead.
- Models are read with `export/glb.mjs`, so a probe sees the parts in world space whatever the node tree.

## floating

- A part is a piece of surface whose triangles are joined at their corners (same position, whatever the normals or UVs).
- Two parts touch when their surfaces come within the tolerance, or cross; the ground plane is horizontal at `--ground`, else at a node's level, else at the model's lowest point.
- A part floats when no chain of touching parts links it to the ground; a part wholly inside another without touching its surface floats too.
- The default tolerance, 1% of the model's largest side, is a few pixels when the whole model fills the picture.
- Time grows with the triangles and the tolerance: about 90 s for 1.8 million triangles at 0.66 m.
