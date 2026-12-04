---
title: Shots, perf and the three.js upgrade
status: doing
track: step-2
needs: [9]
---
Plan section 4 item 1 (warm shot service, probes before reviewers, checks limited to what changed) and the rows 'Shots' and 'Perf' of section 8, fold-ins included. Latest three.js, WebGLRenderer with reversed depth.

## Log
- 2026-12-05: three.js upgrade, first phase done on a branch, not merged yet (it waits for its pictures): three.js 0.187.0 with a reversed depth buffer on all five renderers; every shader patch goes through one helper that fails loudly when its target text is missing (76 patch runs against the new shader sources pass); the sample bakes byte-identical. Second phase: before and after pictures and perf, when the browser is free.
