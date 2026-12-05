---
title: For your eyes: what to play before merging each branch
status: eyes
track: projects
---
One line per project: what to open or play before merging its `studio` branch. Each branch is pushed, its submodule is on the Studio's final commit (bb5d7cc), and `verify` is green there. The before and after pictures of each are kept on the build machine under `.local/evidence/<project>/` (a contact sheet and one line per picture).
- Placeholder: play one battle on each of the two outdoor maps, then the arena with the stand-in fighters; look at the fighters, their armour and the props. Then open the contact sheet for the grade (a faint shift) and the side panels that now show on the lab pages. Before merging: the old untracked files under `studio/` in the main checkout sit in the way of the submodule, and the converted stand-in model has to be copied beside the game's arena code (it is out of git). The project's remote main moved 18 commits after the branch was made (its READMEs were folded into one, new cards were added, one with the same number as the branch's own card): the merge needs care.
- Floor: run the site and walk the floor. The contact sheet should show every pair the same; only the frame meter's text differs.
- Claude-maps (branch made from `dev`): start the dev desk, open the prop page (seeds, a proposal, a prop on water), then walk two of the maps. Its `CLAUDE.md` will conflict with the uncommitted edit in the main checkout, and the remote `dev` is 7 commits ahead of the local one the branch was made from.
- Challenge: play one fight against the kit boss and one against the last boss; watch the back cloth and the player's back piece. The characters are on the Studio skeleton, so rest poses changed (arms down to a T-pose) and one death clip moved by a few centimetres.
- Tree: open the site. Its three views are equal to the pixel; the source is the same as main's.
- Unreal: not ready to replace its old page. Open the contact sheet first, then the hall and one outdoor place on the Studio's scene page in both profiles. The hall drawn alone still lacks its dome and its end wall; see the other card for the rest. Run its sky bake once after merging (6 minutes; its output is not in git).

## Log
