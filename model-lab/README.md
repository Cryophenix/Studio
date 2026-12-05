# Model lab

The page that loads any model and says whether it is on the Studio skeleton, and what its clips do.

- `lab.js`: the page. `report.mjs`: the report, the one code behind the page and `studio rig report`. `server.js`: the dev server piece (`GET /api/model-lab/report?path=`, `POST /api/model-lab/drop?name=<file.glb>` with the bytes, written to `<out>/model-lab/dropped/`).
- A model off the skeleton is shown as it is, with its faults, every family map tried on its names and the `rig intake` command; the page never adapts it: the clips and parts below need the converted file.
- `?node=<node path>` stands the model in that place of the content, loaded alone; `?camera=<path>` then looks from one of its views (`../scene/README.md`). The same holds on the rig bench, its live page, the motion bench, the motion graph and posing.
- Without `?file=` the page opens the first catalogue asset of family `people` or `nature/animal` that has a model, else the first glb of the content.
- Clips play in place by default (the hips' travel over the floor taken out, as the Studio loads a clip).
- After the first clip, the second starts `blend` seconds before the first ends and the weight moves from one to the other over that time (the plain fade of `motion audit`); the timeline holds both, each with its marks. A mark's label that would touch another drops a row (tall marks, contacts and ends, placed first), hides when no row is left, and sits left of its mark at the right edge (`shared/timeline.js`).
- A part hangs on the chosen node with no offset, in that node's frame: a part written by `rig intake` is keyed in its socket's frame; a still prop's +Y should run grip to tip, as a socket's does.
- The shot service serves no desk: a shot reads the report saved by `rig report --save`, else shows the model without it.
