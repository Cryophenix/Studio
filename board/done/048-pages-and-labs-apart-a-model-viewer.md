---
title: Pages any 3D project uses, labs apart: a model viewer, and a Labs group for isolated labs only
status: done
track: studio
---
Proves one rule: a page of the Studio is something any 3D project could use; a lab is a throwaway that answers one question.
Delivers `pages/models/`, "Models" under Library: any GLB from a list of the project's files or dropped on the page.
Its view: orbit, frame, turntable, grid and axes, a choice of light and background.
Its checks: wireframe, normals, one texture channel at a time, the node tree to pick and hide parts, skeleton and bone names.
Its counts: triangles, draws, materials, textures with their sizes, the box in metres.
Its clips: scrub, speed and loop; it takes the model lab's rig check, second clip and part on a socket, and `rig report` reads it; `labs/model-lab/` is deleted.
The sidebar's Labs group lists only isolated labs and pages marked `lab: true`, and is hidden when empty: Look lab, Rig bench and Motion bench are no longer listed.
The verbs stay (`lab`, `lab serve`, `bench`, `rig report`, `motion graph`): a page a verb drives stays reachable by its address.
Code that pages and verbs share leaves `labs/` for `engine/` or `pipeline/`: the posing page and `why` import `labs/rig-bench/` today.
Error met in Placeholder: `scene-pictures` stops on a scene whose id holds an underscore (`isles_v2`): `placePictureFile` returns null, the write throws, the scenes after it are not made.
The board's open count, from card 45: `open` in `tools/board.py` leaves out the cards the layout files as later, so the VS Code status bar and the panel show the cards on the board (Placeholder: 14, not 34).
Outside: the look lab kit and the effects contract; a project's own pages; taking back a reply in the board panel (card 45).
Done when verify is ok here and in Placeholder after `update`, Placeholder's sky islands have their nine pictures, and its status bar counts only the cards on the board.

## Log
- 2026-12-08: Written from Placeholder once its shape was agreed with the user; Placeholder's side is its card 166.
- 2026-12-08: The board's open count joins this card on the user's yes: later cards are not open.
- 2026-12-08: Built on branch card/48-pages-and-labs-apart, landed on main: the Models page (pages/models/) replaces the model lab; the Labs group lists only labs and hides when empty; shared rig-bench code is engine/figure/; scene pictures take any node id (Placeholder's nine sky island pictures made); open leaves out later cards (14 on a copy of Placeholder's board). Sheets 48-after-models and 48-after-shell; rig bench and motion bench unchanged to the pixel. Not proved: the posing view, whose sample picture is a video frame that changes with load timing on the old code too. tools/lab.mjs still imports labs/lab/scaffold.mjs, the look lab kit, outside this card.
