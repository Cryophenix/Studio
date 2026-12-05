---
title: Decided: clips may carry a few keys between the 30 samples a second, and extra bones may move
status: decided
track: design
---
The contract said: clips at 30 samples a second, rotation on every bone, translation on the hips only. Two real cases broke it. A very fast move keyed 60 times a second lost its true pose between two samples (a knee went through the floor), and a clip whose length is not a whole number of samples lost its last pose. So: a clip keeps its exact end as a last key, and gets a half-step key only where the in-between pose misses the source by more than 1 cm. And extra bones that the source moves (knee correctives, face) keep their translation, which makes those clip files 40 to 60 percent larger. Body bones keep the rule as written. rig check accepts both.

## Log
- 2026-12-05: the limit, decided after the audit: a clip is refused when over a third of one track's keys sit halfway between samples. A clip keyed 60 times a second has half of them there; a clip with a few fast moments stays far under a third. Written in the rig README.
- 2026-12-05: a clip keyed mostly between samples is a warning, not a failure: real fast moves keyed 60 a second keep their detail; rig check names and counts them.
