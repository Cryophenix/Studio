---
title: Decided: the old scene engine is gone, places are packed
status: decided
track: tooling
---
The scene page draws a place from its packs (README, "The world's pack"), with one engine in engine/world/. Profiles, features, switches and the drawing effects of a scene (engine/render/features, profiles, registry, casters, switches, frame, sunshadow; engine/scene/fx, loader, baked and the files around them) and the compressed pictures (KTX2) are deleted. The effects contract lives on for labs, in labs/lab/. The props and models pages keep three.js.

A project that imports one of these files breaks when it moves its Studio pin: it stays on its pin, or keeps its own copy of the file. The last commit that has them is a0908ec.

## Log
- 2026-12-24: Asked by the user on 2026-12-23: challenge the core implementation. A judge who built none of it compared 16 views, walks and six more places, and said yes on 2026-12-24.
