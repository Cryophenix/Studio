---
title: Split the history of studio/ into the Studio repo, scan it, switch Placeholder to the submodule
status: done
track: step-1
needs: [7]
---
Plan steps 1.2 and 1.5. History filtered to the files that stay. Every commit scanned for game pictures, game pages and secrets before the push; if it cannot be made clean, one fresh commit instead.

## Log
- 2026-12-04: the Studio's code is published as one commit (478a1d2, then a8a3782), scan of the tip clean; see card 24 for why there is no history. Still to do on this card: switch Placeholder's studio branch to the submodule (first step of card 9's builder).
- 2026-12-04: Placeholder's studio branch is on the submodule (pushed). verify, the 544 core tests and the game typecheck pass; the 27 pictures after the switch equal the ones before.
