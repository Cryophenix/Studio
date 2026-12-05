---
title: For your eyes: what the last reviewers and auditors found
status: eyes
track: studio
---
At the end, agents that had built nothing checked the work: three reviewers looked at every before and after picture pair themselves, and two auditors ran the plan's lists on a fresh clone. By the user's word, what they found is listed here, not chased. The full tables and the review of each picture are kept on the build machine (`.local/handover/audit-final-*.md`, `.local/evidence/<project>/review.txt`).

Pictures, by project
- Floor, Tree, Claude-maps: no fault. Every difference is something that moves with time or a meter's text.
- Placeholder: 27 pairs, 1 equal, 20 expected, 2 faults, 4 that cannot be judged. Faults: on the rig bench live page the refusal text runs out of its cell over its neighbour; on one lab page the effect list lies over the right fifth of the picture. Not judged: four lab pages whose side panel squeezes the picture at the small size shot. One view first reported as a fault (small props gone) was an old picture: shot again after the scale fix, the props are back.
- Challenge: 9 pairs, 6 expected, 1 fault, 2 that cannot be judged. Fault: in its model lab an information box got wider and covers a character's boots. Not judged: in one air clip a small white object that sat far back now hangs above the player's head; an armour piece at a boss's hip is not visible in the new rest pose. Hair now draws on both lab characters where the scalp was bare.
- Unreal: 12 pairs, none right yet. Besides what card 37 lists: the carved band along the top of the hall's walls is gone, a carpet lost its pattern, the grass texture is flat in one profile and tiled in the other, outdoor walls are beige where they were white, roofs are bluer, one tree shadow is blocky.

The plan's lists on the sample
- Sections 6, 7 and 7b: 38 items; 28 work, 7 work with a limit, 1 fails, 2 need a project to check. Fails: a board card cannot name a node that opens its place (a note can). Limits: rig check accepts a clip keyed 60 times a second; no page plays a motion file's spans, holds and twos; perf never measures the time to a first picture; the node loader loads by node and batches, but has no hiding of unseen rooms, no unloading and no detail by distance; on two pages `?node=` needs a second parameter or opens on an asset outside the node.
- Section 8, the fold-in rows: 37 items; 31 are built, have a command, a README line and a card. Missing: a bench command crashes on the sample's packed entry; the texture audit reports a false problem on the sample (it ignores a set's relief file); no card says Chrome on Windows ever ran from the tools; no card says frost was seen working after its last fix, or names a check of the crystal lab; the second water lab is not ported and no card asked which to keep.
- Section 4: 78 items, 76 fine. `dev --help` starts the server, and `claude sync --help` is refused.

## Log
- 2026-12-05: fixed since (68c051b): the bench crash, the false texture problem, a node on a board card, --help on every verb, the 60 a second clip, the first picture time in perf, the two pages with ?node=, the refusal text on the rig bench. Proofs added on card 16: frost seen working, the crystal check named and shot. The node loader's limits are written in the scene README and left to the user. Still open from this list: no page plays a motion file's spans, holds and twos.
- 2026-12-05: closed since: the faults fixed are on cards 13 to 16; the node loader's limits and the two tool gaps left are error cards (41, 42) and one error card on the largest project's board.
