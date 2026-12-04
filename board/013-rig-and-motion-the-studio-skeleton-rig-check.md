---
title: Rig and motion: the Studio skeleton, rig check, intake maps, clip marks, model lab, motion graph
status: doing
track: step-2
needs: [9]
---
Plan section 6 and the rows 'Skeleton and model' and 'Motion graph' of section 8, fold-ins included.

## Log
- 2026-12-04: first part merged (commit 033dafc): rig/skeleton.json (65 bones, 20 required), five intake maps (mixamo, tripo, bip001, unreal, rigify) and the converter steps in rig/README.md. Every real rigged file found on this machine is fully covered by its map. The unreal and rigify maps are partly from knowledge of those rigs: no standard Epic mannequin or generated Rigify file is on this machine. Still to build: the converter, rig check, clip marks, model lab, motion graph.
- 2026-12-04: clip marks merged (commit e9d9b5a): 'marks' measures contacts, blows (wind-up, strike, chain, recovery), foot plants, travel, loop points, holds and twos, and writes one marks file per clip in the same shape as the hand-made marks, so a person can correct it. Against 21 hand-made contact marks: median 0.7 frame away, worst 9, 2 missed, 4 invented; as good as the two existing finders on the same clips (median 1.0). Known weak spots: a slow two-handed thrust is not seen as a blow; gesture clips (power-up, win, fall, roll) get a blow they should not have; recovery end is late on clips whose travel was removed. Foot plants have no hand marks to compare with.
