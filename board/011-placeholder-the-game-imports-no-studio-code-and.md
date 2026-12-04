---
title: Placeholder: the game imports no Studio code and starts with studio/ empty
status: done
track: step-1
needs: [9]
---
Uses 'studio export code' (card 3). Done when the game runs with the studio/ folder empty and its pictures are the same as before.

## Log
- 2026-12-05: done on Placeholder's studio branch (pushed). The code the running game needs moved from the labs into the game; the generic Studio code it still calls was copied in once with 'export code' (31 modules, about 4,600 lines, with the manifest); the game reads its content and the baked files by its own dev-server config. Proof: no import of the Studio, of a lab or of a Studio virtual module in any file the game loads; with the studio folder moved away, the main screen, a battle, a close-up fight and a dialogue load with no failed request and no console error; with it back, verify, the 544 tests and the typecheck pass, 'export code --check' reports all 90 files unchanged, and the 27 pictures equal the ones taken before any change (18 to the pixel, 9 within their known noise). Two Studio fixes came with it: the kit loader takes its files from the caller, and a Studio page that loads a project module loads the game's unchanged export copies as the Studio's own files, so one copy of each module runs.
