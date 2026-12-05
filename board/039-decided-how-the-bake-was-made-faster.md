---
title: Decided: how the bake was made faster
status: decided
track: studio
---
- The shade of a prop built in code is cast on its finest level only; coarser levels take the value of the nearest point of the same material facing the same way. The finest level's picture is unchanged; coarser levels differ slightly from before (mean difference under 2 of 255 on the two props compared) and came closer to the finest level.
- Models and place effects bake on worker threads; the default is the number of cores less one, and a thread starts only when there is enough work, so a small content stays on one thread.
- A kept result names the code that shapes it, per kind of result. A change elsewhere in the Studio no longer remakes anything.
- 'bake <node path>' is a bake of that node alone.
- Not decided here: the projects move to this commit in one last pointer move, on their 'studio' branch.

## Log
- 2026-12-05: after a run used over 10 GB: at most 8 bake threads by default and none when nothing is cold; an effect that makes nothing is kept, not remade each run.
