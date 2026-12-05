---
title: Claude-maps on the Studio
status: doing
track: step-3
needs: [15, 16, 17]
---
Plan section 9, 'going all the way'. Prop source, patch removed with the three.js upgrade, shader files checked one shot each. Lands on its studio branch, made from dev.

## Log
- 2026-12-05: first phase started (no browser): branch 'studio' from dev in a separate worktree, submodule, three.js 0.187 with its patch removed and every shader patch checked, Claude layer, board, and the written description of its prop builders, prop page, inspector and perf tools for the Studio's prop source and perf work.
- 2026-12-05: first phase done on the pushed branch 'studio' (from dev). three.js 0.187 with the patch deleted (its line is upstream) and every shader patch target checked against the new sources: all match. Submodule, config, Claude layer (its stricter rules kept), board, the Studio's worktree tool. The site builds with the studio folder moved away; 664 tests pass; verify passes. A prop source module wraps its 517 code-built prop kinds for the Studio's prop page, and the lists of what its prop page, inspector, perf and shot tools do that the Studio's do not are written down for the prop page and perf work (cards 15 and 17). Its own prop page and tools stay until the Studio covers them.
