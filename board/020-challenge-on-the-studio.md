---
title: Challenge on the Studio
status: doing
track: step-4
needs: [13, 16]
---
Plan section 9. Catalogue records, characters and clips on the Studio skeleton, runtime retarget deleted, a board. Lands on its studio branch.

## Log
- 2026-12-05: first phase started (no browser): branch 'studio' in a separate worktree, submodule, config, Claude layer, old tool copies deleted, characters and clips onto the Studio skeleton, run-time retarget removed.
- 2026-12-05: first phase on the pushed branch 'studio', not finished. Done: submodule, config with 11 pages and never: pages/index.html, Claude layer, board, 25 props with catalogue records, one sound manifest, four Biped-family characters and their clips on the Studio skeleton (all pass 'rig check'; hands, feet and head within 0.04 to 0.5 percent of height), the run-time retarget deleted, nothing in the game referring to the Studio. Not done: verify fails (the bake refuses its WebP-textured props; three of its own boss checks fail on a knee, a clip seam and a sword); one boss on another skeleton family is not converted; six old tools stay until the Studio covers them. It found 12 gaps in the Studio: eight in the rig tools (being fixed now), then bake, stats, audio synth, a missing README.
- 2026-12-05: first phase, second part, pushed. All five characters, the boss of the other skeleton family included, are on the Studio skeleton and pass 'rig check' (hands, feet and head within 0.04 to 0.52 percent of height); the boss's 520 hand-written angles were converted once through one-pose clips and its code plays them on the new bone names (within 0.08 percent). The lunge knee and the clip seam checks pass now. The sound script is replaced by 'studio audio synth' for 43 of 48 sounds (six old files kept where the new ones were not close); the stats page reads 'studio stats'; twelve props re-baked with 'studio bake prop'. verify passes except one of its own checks: a sword goes through the body in three clips, because the source moves the weapon socket and the Studio keeps only its turning: being fixed in the Studio.
