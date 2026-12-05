---
title: Tree on the Studio
status: doing
track: step-4
needs: [16]
---
Plan section 9. Export and floating check from the Studio. Lands on its studio branch.

## Log
- 2026-12-05: first phase started (no browser): branch 'studio' in a separate worktree, submodule, the export as a builder for 'studio export ue', the floating check replaced by 'studio probe floating', config, Claude layer, board.
- 2026-12-05: first phase done on the pushed branch 'studio' (a2906fc). The export is now a builder for 'studio export ue' and the floating check is 'studio probe floating'. Proof: same three material slots, identical bounds, the seven textures byte-equal, 237 zero-area triangles dropped out of 1.8 million; the probe passes where the old check passed; every name the importing side reads still matches; the site builds and nothing in it mentions the Studio. Two site lines were changed only to get past two false alarms of the Studio's import check: the check gets fixed and the lines go back. Second phase: before and after pictures of the site.
- 2026-12-05: the two site lines are back: the site code is byte-identical to main (653e165, pushed), verify and the site build pass, the export is byte-equal to the one checked before. Since the site code did not change, the before and after pictures of the site can only differ by noise; they are still to be taken.
