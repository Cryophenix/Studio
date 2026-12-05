---
title: Unreal on the Studio
status: doing
track: step-4
needs: [13, 14, 15, 16, 17]
---
Plan section 9. Shared copies deleted, pages point at studio/, bake writes scene/2, the 107 rooms exported once. Lands on its studio branch.

## Log
- 2026-12-05: first phase started (no browser): branch 'studio' in a separate worktree, submodule, config, old copies of shared parts deleted, its generators on the Studio's modules and three.js 0.187, its bake writing scene/2 with the 107 rooms, formats, Claude layer.
- 2026-12-05: first phase on the pushed branch 'studio', not finished. Done: submodule, config (five pages), Claude layer with the isolation rule first, board from the Studio's tools (the built board differs from the old one by one line), 90 old tool files deleted, its own generators on three.js 0.187 (162 shader chunk references and 35 replaced strings checked), and its bake writing scene/2: one root, 9 districts, 14 places, 107 rooms, 18,909 props and 157 cameras in 24 files, the check passing; one hall loads alone with 143 props and 10 MB of models against 18,689 props and 191 MB for its whole precinct. Not done: verify fails on 8 assets its own code makes at bake time, and 154 files stay, about 120 of them older copies of the Studio's page engine, because a project cannot yet add its own effects, feature notes, profiles and makers to the Studio. That is being built in the Studio now.
- 2026-12-05: the Studio now has what this project lacked (project effects, profiles, makers, variants, per-axis scale, places that open outside, geometry effects at bake time, surface slots and swaps, plant habits, banner kinds, cloth finishes). Next: its builder plugs its own in and deletes the engine copies.
