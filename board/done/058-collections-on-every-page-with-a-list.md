---
title: Collections on every page with a list
status: done
track: studio
---
Proves: one system of collections (scenes, models, vfx, motions) filters every page that has a list, filled from the page or the command line.
Outside: renaming the timed effects to VFX, a page that lists motions.

## Log
- 2026-12-14: On the user's word in Placeholder. Collections are <content>/collections/<kind>.json, read and changed through api/props/collections and the collection verb; engine/shared/collections.js is the select and the membership menu. Wired into the Catalogue, Scenes, Models and timed effects pages; Placeholder's motion studio uses the same module for its cases. Checked in Placeholder with a driven browser: each page filters by a picked collection and opens the menu without a page error.
