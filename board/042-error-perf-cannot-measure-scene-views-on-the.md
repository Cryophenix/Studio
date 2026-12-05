---
title: Error: perf cannot measure scene views on the graphics card
status: eyes
track: studio
---
perf accepts --gpu only for page views, so scene views are timed in software, and those times only compare with each other. Found when measuring the largest scene with and without isolation.

## Log
