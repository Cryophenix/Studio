---
title: Decided: a project switches to the submodule right after the history split
status: decided
track: design
---
The plan switches Placeholder to the submodule at the end of step 1. Choice: switch as soon as the history is split, on Placeholder's studio branch. Why: every later Studio change (config, dev server, command line) is then checked against a real project instead of an empty repo.

## Log
