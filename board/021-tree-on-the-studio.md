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
- 2026-12-05: final round on the pushed branch (eb63a3f), submodule at b5e3228, verify green (run with Windows node): the site's page is in the config with its three named views; the built site is identical file for file to main's build; the model export is byte-equal to the earlier one. The three views are shot through the Studio; the pictures of main for the comparison are being taken now. Found on the way: drawing this site in software takes about 70 s a view, and a shot of the built site under the shot clock timed out (it works with the real clock).
- 2026-12-05: pictures done, on the pushed branch (d0e91ea): main and the branch shot the same way on the real graphics card, about 3 s a view. The three named views are equal to the pixel (0 of 921600 differ). The built site after load differs on 818 pixels (0.09 percent), because that shot uses the real clock and catches falling petals and the intro fade at slightly different moments; both builds are identical file for file. The site builds with the Studio folder moved away; verify green. Left: the submodule on the final Studio commit.
