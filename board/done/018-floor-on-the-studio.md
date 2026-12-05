---
title: Floor on the Studio
status: done
track: step-3
needs: [15, 16]
---
Plan section 9. Bench into Studio perf, export into the Studio. Lands on Floor's studio branch.

## Log
- 2026-12-05: first phase started (no browser): branch 'studio' in a separate worktree, submodule, the export as a builder for 'studio export ue', config, Claude layer, board, and a written comparison of its bench and shot tools against the Studio's.
- 2026-12-05: first phase done on the pushed branch 'studio'. The export is a builder for 'studio export ue': same file and node names, same seven material slots in order, same attributes and bounds, ten textures byte-equal, every field the importing side reads still equal; 668,875 zero-area triangles dropped (105 MB against 124 MB). Config, Claude layer and board in place; verify passes; the site does not mention the Studio and a clone with an empty studio folder builds a site byte-identical to main's. Its bench and shot tools stay until the Studio's perf and look can do what they do: the exact list is written down for the shots and perf work (card 15).
- 2026-12-05: second phase on the pushed branch 'studio' (d3e9b4c), submodule at 79c95fe: its own shot and bench tools are deleted and its 'shots' and 'bench' scripts call the Studio's look and perf. Before/after: the eight named views are equal to the pixel (0 pixels differ, real graphics card on both sides); the two pictures of the running site differ only by its clock-driven light and the fading loading screen (main shot twice against itself differs as much) and the built site is byte-identical to main's, with the Studio folder present or moved away. Its bench numbers through 'perf' fall inside the spread of two runs of its old bench. verify passes. Left: move the submodule to the final Studio commit.
- 2026-12-05: last round on the pushed branch (eaac991), submodule at 759ec62, verify green with the new steps: the eight views shot again under the shot clock equal the earlier set to the pixel, with no extra flag. The two pictures of the running site could not be retaken from the built site: 'look static:' never got past the site's loading screen (probably its 22 MB baked file read as a stream from the Studio's plain file server: a Studio fault to fix); the two builds are byte-identical, and the earlier site pictures stay in the evidence. Left: the submodule on the final Studio commit.
- 2026-12-05: finished on the pushed branch (ba9feb2), submodule on the final Studio commit (f5de816), verify and the project's own check green; built with the Studio folder moved away, the site is byte-identical to main's build and loads. The two pictures of the built site, main against the branch: 181 and 44 of 1.3 million pixels differ, all inside one small box, the frame meter's text, which shows a real timer (main shot twice differs from itself by 138). The eight views stay equal to the pixel.
- 2026-12-05: submodule moved to the Studio's final commit bb5d7cc on the pushed branch (5645011): verify and the build green.
- 2026-12-05: merged: the user checked it and asked for the merge; main moved to the branch tip (5645011) by a plain fast-forward, pushed.
