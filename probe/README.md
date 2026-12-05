# Probes

Geometric checks of a model, run before any picture is taken. `tools/probe.mjs` holds one table, `PROBES`: a new probe is one entry there (`name: { module, help }`) and one module here.

- A probe module exports `command` (its flags, read by `tools/cli.mjs`) and `async run(options)`, which prints its findings and returns the exit code: 0 when the model passes, 1 when it does not.
- A probe that exports `takesNodes = true` gets the node paths as they were typed (`options.args`) and reads the scene itself (`placed.mjs`: each prop's footprint and height from its record); the others get `options.inputs`.
- `tools/probe.mjs` turns each word given into `options.inputs`, `{ name, model, ground }`: a `.glb` file read as it is (`ground` null), or a node path read as the still props of the node and the places under it, placed as the scene places them, `ground` the node's level (`nodeModel` in `bake/nodes.mjs`).
- A node path also reads the solid meshes of its places' own geometry (`scene/README.md`): `floating` counts them as parts that hold props up, `clash` tests each prop's box against their triangles (named `<path>:<layer>`; the depth is how far they reach into the box, the smallest over the three axes), `reach` blocks the squares within the body's radius of their triangles that run between knee and chest height.
- Every probe takes `--json` and prints its findings as JSON instead.
- Models are read with `export/glb.mjs`, so a probe sees the parts in world space whatever the node tree.

## floating

- A part is a piece of surface whose triangles are joined at their corners (same position, whatever the normals or UVs).
- Two parts touch when their surfaces come within the tolerance, or cross; the ground plane is horizontal at `--ground`, else at a node's level, else at the model's lowest point.
- A part floats when no chain of touching parts links it to the ground; a part wholly inside another without touching its surface floats too.
- The default tolerance, 1% of the model's largest side, is a few pixels when the whole model fills the picture.
- Time grows with the triangles and the tolerance: about 90 s for 1.8 million triangles at 0.66 m.

## clash

- A prop's box is its footprint (the record's size turned by `turn`, times `scale`) from its level up to its height; boxes are compared first, sorted along x, so most pairs are never looked at.
- With `--meshes`, only triangles inside the two boxes' common part are tested; the depth of a crossing is the smallest side of the overlap of both props' crossing triangles.
- A rigged character's model does not read as a still model: its pairs are judged by their boxes.

## reach

- A camera stands when its eye is at the body's eye height above the node's level, within a step; higher cameras are views from above and are not starting points.
- Only props whose foot is within a step of the node's level and whose top is more than a step above it block; a place is reached when one free square inside its box is.
