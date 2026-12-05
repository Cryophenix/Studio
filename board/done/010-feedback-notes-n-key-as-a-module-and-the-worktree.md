---
title: Feedback notes (N key) as a module, and the worktree tools
status: done
track: step-1
needs: [8]
---
Plan section 7 and step 1.3. Notes with crop and red marks on every Studio page and on project pages served by the Studio dev server; 'studio inbox'. Folds in Unreal's crop tool. Worktree tools: worktree-ready, merge-agent.

## Log
- 2026-12-05: merged (dc98302) and pushed; Placeholder's branch follows. The note tool is a module, feedback/: N on any page gives a picture, a crop box, red marks, words; the note keeps the address and camera, and on scene pages the object under each mark. The dev server adds it to every page it serves, Studio or project, so a game file never mentions it; a page entry with 'notes: false' is left alone. 'studio inbox' prints for each note the command that shows the same view again. Proof: on the sample scene a cropped note with one mark on the tree saved the tree's id, and reopening its address with the same crop gave a picture with 0 pixels different; same on a game page of the first project. Worktree tools were proven in a scratch project (card 26). The first project now takes its rules, agents, skills and hooks from the Studio (claude sync), each hook tried on sample input.
