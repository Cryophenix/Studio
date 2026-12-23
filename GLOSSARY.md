# Glossary

The words the studio is described in. One word per thing: if the code or a document uses another word for something listed here, the code or the document is wrong. A game's rules have their own words, in the game.

## Props

| Term | Meaning | In the code today |
|---|---|---|
| **Asset** | One entry of the catalogue, by its upper-case id with the kind first (`CRATE_WOOD`). | `<content>/catalogue/<ID>.json` |
| **Prop** | An asset placed in a scene: a node of kind `prop`, a leaf of the tree; the props page shows every asset alone. | `kind: "prop"` nodes |
| **Family** | Where an asset sits in the tree of the props page, general to particular (`furniture/table`); the last word is the kind. | `family` |
| **Status** | How an asset is drawn: `model` (a glb), `made` (built in code by the bake), `code` (built by the prop source), `stand-in` (a box), `wanted` (requested). | `status` |
| **Maker** | A module that builds a `made` asset at bake time into a GLB. | `pipeline/bake/made/`, `makers` in `studio.config.mjs` |
| **Piece** | One build of a made asset, `<ID>~<variant>`, placed in a scene as its `asset`. | `defaultPiece`, `pieceLevels` |
| **Prop source** | A project module that builds props in code from a kind and a seed. | `props` in `studio.config.mjs` |
| **Proposal** | A candidate shown beside what is kept until accepted or dropped: for an asset, a model; in a study, an item the tool found, drawn hollow. | `<content>/proposals/<ID>.glb`, `proposals()`; a study's `proposals/<take>.json` |
| **Variant** | An asset drawn as another's model with parts swapped or recoloured. | `variant` |
| **Comment** | A note about one asset, kept with its seed and camera. | `asset` of a note |
| **Review** | Where the user's judgement stands: `created`, `pending`, `accepted`. | `review` |
| **Stand-in** | The plain box of an asset's size, drawn when it has no model and kept as the shape walkers feel. | `bakeAlone` in `engine/catalogue/bake.js` |
| **Concept** | The isolated picture a model was made from. | `concept` |
| **Region** | One part of a shape-only model with its shared material. | `<content>/regions/<ID>.json` |
| **Composed** | A prop built from parts in code. | `<content>/composed/<ID>.json` |
| **Level** | One of a model's levels of detail. | `<out>/baked/models.json` |

## Scenes

| Term | Meaning | In the code today |
|---|---|---|
| **Scene** | One tree of nodes in format `scene/2`, its root the ground, walked on the scene page. | `<content>/scenes/<id>.json` |
| **Node** | One entry of a scene's tree: a place or a prop. | `nodes` of a scene file |
| **Place** | A node that is not a prop (scene, area, building, room, group: its `kind` is a free word). | `kind` |
| **Place geometry** | A place's own meshes beside its props (its building), given by the project's places module. | `placeGeometry`, `places` in `studio.config.mjs` |
| **Layer** | A named part of a place geometry (`floor`, `walls`) that effects find it by; each mesh also says whether it is solid for the probes, drawn at all, which Studio look it takes and which feature shows it. | `layer`, `solid`, `drawn`, `look`, `feature` of a place mesh |
| **Place data** | Named data a project gives for a place (lamps, room boxes), read by its effects. | `placeData`, `data(name)` |
| **Area** | The kind of place a converted `scene/1` area became. | `kind: "area"` |
| **Node path** | The chain of ids from a scene's root to a node, the address every page and tool takes. | `yard/court`, `?node=` |
| **Sub-file** | A file holding one place's subtree, named by that place's `file`, loadable alone. | `<content>/scenes/<scene>/...` |
| **Sees** | The places seen from a place; isolating it loads them too. | `sees` |
| **Stand point** | Where a character page stands its character in a place: the place's `stand`, else the free spot nearest the place's centre. | `stand`, `standPoint` in `engine/scene/address.js` |
| **Isolation** | What the node loader loads for a path: the node, everything under it, the places it sees and everything under them. | `isolationOf` in `engine/scene/nodes.js` |
| **Tree file** | The node tree `bake <path>` writes beside the merged GLBs, each place naming its GLB, for a game's own loader. | `<out>/nodes/<path>.tree.json` |
| **Camera** | A saved eye: where, how high, which way, one line of what it shows, attached to a place by its node path. | `<content>/views/<scene>.json` |
| **Stand-in camera** | The aerial camera a place with a box and no camera of its own gets. | `standIn` in `engine/shared/cameras.js` |

## Rendering

| Term | Meaning | In the code today |
|---|---|---|
| **Feature** | Something the pages can draw, on by default or not. | `engine/render/features/<id>.json` |
| **Effect** | A feature off by default, in its own two files. | `engine/scene/fx/<id>.js`, `.json`; a project's `effects` folder |
| **Switch** | One choice about how a page draws, with a name, a default and words the address and the tools use. | `SWITCHES` in `engine/render/switches.js` |
| **Slot** | A named surface of models, drawn with a material set. | `<content>/slots.json`, `engine/render/slots.js` |
| **Swap** | A feature note that draws a slot with another material set, laid as it says (texture coordinates, shuffled courses, one stone per slab, the mesh's colour). | `swap` of a feature note: `to`, `tile`, `map`, `shuffle`, `cut`, `colour` |
| **Cut** | The place in a material's picture that one part of a prop, or one slab, takes for itself. | `cut` of a maker's level, `regionCut` |
| **Relief** | A height map beside a material set's picture, laid like it, that surface effects read on the set's slot. | `relief` of `<content>/materials/<set>.json`, `fxSlotRelief` |
| **Slab** | One piece of a floor or wall the geometry tells apart, by the points sharing a seed. | the `slabSeed` attribute |
| **Geometry effect** | An effect that adds meshes to a model or place at bake time; one may hide layers of a place geometry it replaces. | `family: geometry`, `<content>/geometry.json`, `hides` |
| **Profile** | A named set of switches, picked with `profile=<name>` or `--profile <name>`; a switch given beside it wins over it. | `engine/render/profiles/<name>.json`; a project's `profiles` folder |

## VFX

| Term | Meaning | In the code today |
|---|---|---|
| **VFX** | An effect that starts, plays and ends: a blow, a spell. Many may live at once. Not a feature: it is started, never switched on. | `<id>.js` in the project's `vfx.effects` folder; the last section of `labs/lab/contract.md` |
| **Host** | What plays VFX: it owns the clock, the seeded random, the shared systems, and hands them to each effect. A game has its own copy. | `engine/vfx/host.js` |
| **Base** | The code VFX share: particles, decals, bursts, ribbon strip, noise, pools, frame values, maths, colour. | `engine/vfx/base/` |
| **Stage** | The place the Studio plays a VFX on: two plain floors or an arena, two cameras, a caster playing a clip in front of a target. | `engine/vfx/stage/`, `pages/vfx/` |
| **Arena** | A landscape of the project that a page can put behind what it shows, picked in the same Arena list on every page. | `engine/shared/arena.js`, the project's `arena` module |
| **Beat** | A named moment of a VFX, in seconds from its start. | `settings.beats` |
| **Freeze**, **shake**, **flash**, **dim** | What an effect asks of its host at a time or a beat and never does itself: hold the clips, move the camera, brighten the picture, darken the scene behind a glow. | `settings.freezes`, `shakes`, `flashes`, `dims`; `engine/vfx/timeline.js` |
| **Reaction** | The clip the target plays when the effect hits it. | `stage.react` |
| **Soft particles** | Particles that fade where they meet the scene instead of cutting into it; they need the scene's depth. | `softFade` of the base; the stage's depth pass in `engine/vfx/stage/picture.js` |
| **Strip** | Pictures of one VFX at several times, side by side, with the numbers of each. | `studio vfx strip` |

## Motion

| Term | Meaning | In the code today |
|---|---|---|
| **Clip** | One glTF animation on the Studio skeleton. | `animations` of a glb |
| **Marks** | What `studio marks` measures on a clip: blows, plants, holds, travel, loop, the true end. | `<clip>.marks.json` |
| **Sequence** | Clips played one after another through blends, for `motion audit`. | `studio-sequence/1` |
| **Graph** | One character's states and transitions. | `<content>/graphs/<name>.json`, `studio-graph/1` |
| **State** | A node of a graph: a clip, a speed, a loop flag. | `states` |
| **Transition** | An arrow of a graph: from, to, blend seconds, when (a signal or words). | `transitions` |
| **Signal** | A named reason to take a transition, listed in the graph. | `signals` |
| **Case** | A named path through a graph, played and audited as a sequence. | `cases` |

## Studies

| Term | Meaning | In the code today |
|---|---|---|
| **Study** | One recording of someone else's work, taken apart to learn how it was made: its takes and a timeline of each. | `<study folder>/<name>/`, `study.json`; `pages/study/`, `studio study` |
| **Take** | One video of a study. | `takes/<file>` |
| **Track** | One named row of a timeline: its colour, its group and the words it suggests. | `tracks.json`; `engine/timeline/` |
| **Span** | A timeline item from one time to another, both on whole frames. | an item with `from` and `to` |
| **Mark** | A timeline item at one time. Not the marks of a clip. | an item with `from` alone |
| **Shot** | The frames between two cuts: a span of the Shots track, or the take whole when it has none. | `shotsOf` in `pages/study/keys.js` |
| **Figure** | One person of a study, by a letter (A, B), drawn from a bench entry at its standing height. | `figures` of `study.json` |
| **Stage** | The 3D ground and the figures as ghosts, drawn over a take through the camera of the frame. | the Stage switch; `pages/study/stage.js` |
| **Camera key** | The camera at one frame, fitted from points clicked on the picture (feet, heads, joints, the horizon, fixed ground points) or placed by hand in pair terms; between two keys of a shot the camera follows a path. | `cameras` of `stage/<take>.json`; `engine/figure/cameraFit.js` |
| **Measured**, **held** | A camera key the points decide, given what was set; one that agrees only because a number was held. | `fit.status`, `fit.how` of a camera key |
| **Tie** | A camera key's word that something has not moved since the key before: the camera, the camera's place (it turns in place), a figure. Tied keys share one world. | `still` of a camera key |
| **Stance** | A standing figure's height at one key, as a share of its standing height: 0.8 for a crouch. | `stance` of a camera key |
| **Lens** | A shot's lens angle, top to bottom: found, set by hand, carried from another shot, or assumed. | `lens` of a camera key |
| **Pose key** | A figure's pose at one frame, with its handles' state (pins, directions, hand shapes) and where it stands. | `poses` of `stage/<take>.json`; `engine/figure/pose.js`, `handles.js` |
| **Handle** | A point of a figure dragged to pose it: hips, chest, head, hands, feet, elbows and knees. | `engine/figure/handles.js` |

## Labs

| Term | Meaning | In the code today |
|---|---|---|
| **Page** | A Studio page: something any 3D project could use, listed in the sidebar. | `pages/<name>/` |
| **Lab** | A throwaway that answers one question, deleted once the answer is kept; an isolated one is a folder where one agent works on one look, alone, and hands back effects. | `<content>/labs/<name>/`, `lab.json` |
| **Counts** | What a model costs: triangles, vertices, draws, materials, textures with their pixel sizes, its box in metres, its file's size. | `pages/models/counts.js`, `rig report` |
| **Brief** | What a lab's agent is asked for and must hand back. | `BRIEF.md` of a lab |
| **Parameter set** | Chosen values of an effect's parameters, kept by name. | `sets/<effect>.json` of a lab |

## Work

| Term | Meaning | In the code today |
|---|---|---|
| **Card** | One piece of planned work. | `board/<number>-<slug>.md` |
| **Note** | What the user sends from a page with N: a picture, red marks, words, where they stood. | `feedback/` |
| **Shot service** | The one headless Chrome every tool asks for pictures. | `tools/service.mjs` |
| **Sheet** | One labelled contact sheet of views. | `<out>/shots/*.png` |
| **Orchestrator** | The session that talks to the user, starts the shot service, merges and commits. | |
| **Builder** | An agent working in its own worktree on one card. | `.claude/agents/builder.md` |
