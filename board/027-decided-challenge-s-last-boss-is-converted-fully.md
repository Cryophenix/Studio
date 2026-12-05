---
title: Decided: Challenge's last boss is converted fully to the Studio skeleton
status: decided
track: design
---
One boss is on another skeleton family and its poses are written in code as angles in that family's bone axes. Its builder asked: convert fully, keep only its clips, or drop it. The plan (section 6) says this boss goes through the conversion once, so: convert fully. The angle tables are converted once, the same way clips are, and the game then plays them on the Studio's bone names; no run-time retarget stays.

## Log
