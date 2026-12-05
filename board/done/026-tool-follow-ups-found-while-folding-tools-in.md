---
title: Tool follow-ups found while folding tools in
status: done
track: step-2
---
Small faults and duplicates the fold-in builders reported: verify's import check walks into other checkouts; the sound tool folded into the audio family; one content-folder helper; the cutter gains welding and an error bound, the lightener a quality option, the level-of-detail packer exists twice; effect notes name an earlier project; 'regions --batch' (plan section 4, item 13); worktree-ready, the session-start hook and 'studio update' tried in a scratch project with an empty studio folder.

## Log
- 2026-12-05: merged (7 commits, head ca8c5be). verify checks only the files git lists; 'audio effects' replaces the sound tool; one content-folder helper; bake prop now calls the cutter and the lightener, and the level-of-detail packer exists once (the 7 sample props bake byte-identical before and after); effect notes no longer name an earlier project. In a scratch project with the Studio as a submodule: claude sync then verify pass, the session-start hook fills an empty studio folder in a new worktree, worktree-ready passes (three faults fixed), 'studio update' moves and commits, and restores on a broken version. Left: two more copies of the GLB reader, and regions ignoring node transforms.
- 2026-12-05: a second round merged (head 16dcdfc): the import check understands Vite's query suffixes and every export form (14 reports on scratch files before, the 3 real ones after); 'export code' follows literal import.meta.glob patterns (one module: 1 file copied before, 53 after, all listed in the manifest); one GLB reader and writer for bake, rig, motion and intake (rig check, rig clips and marks byte-identical on the sample); 'regions' cuts a model as its nodes place it (the sample table stood 1.4 cm tall lying down before, 0.83 m standing after); a field renamed in the clip teardown. Left: a signed whole-number accessor is misread by the reader (old fault, no sample hits it).
