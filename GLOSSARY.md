# Glossary

The words the studio is described in. One word per thing: if the code or a document uses another word for something listed here, the code or the document is wrong. A game's rules have their own words, in the game.

## Props

| Term | Meaning | In the code today |
|---|---|---|
| **Asset** | One entry of the catalogue, by its upper-case id with the kind first (`CHEST_STRONG`). | `<content>/catalogue/<ID>.json` |
| **Prop** | An asset placed in a scene; the props page shows every asset alone. | `props` of a scene |
| **Family** | Where an asset sits in the tree of the props page, general to particular (`furniture/table`); the last word is the kind. | `family` |
| **Status** | How an asset is drawn: `model` (a glb), `made` (built in code), `stand-in` (a box), `wanted` (requested). | `status` |
| **Review** | Where the user's judgement stands: `created`, `pending`, `accepted`. | `review` |
| **Stand-in** | The plain box of an asset's size, drawn when it has no model and kept as the shape walkers feel. | `bakeAlone` in `catalogue/bake.js` |
| **Concept** | The isolated picture a model was made from. | `concept` |
| **Region** | One part of a shape-only model with its shared material. | `<content>/regions/<ID>.json` |
| **Composed** | A prop built from parts in code. | `<content>/composed/<ID>.json` |
| **Level** | One of a model's levels of detail. | `<out>/baked/models.json` |

## Scenes

| Term | Meaning | In the code today |
|---|---|---|
| **Scene** | A ground, its areas and its props, walked on the scene page. | `<content>/scenes/<id>.json` |
| **Area** | A named box of a scene; a branch of the tree of cameras. | `areas` |
| **Camera** | A saved eye: where, how high, which way, one line of what it shows. | `<content>/views/<scene>.json` |
| **Stand-in camera** | The aerial camera a scene or area without a camera of its own gets. | `standIn` in `shared/cameras.js` |

## Rendering

| Term | Meaning | In the code today |
|---|---|---|
| **Feature** | Something the pages can draw, on by default or not. | `render/features/<id>.json` |
| **Effect** | A feature off by default, in its own two files. | `scene/fx/<id>.js`, `.json` |
| **Switch** | One choice about how a page draws, with a name, a default and words the address and the tools use. | `SWITCHES` in `render/switches.js` |
| **Profile** | A named set of switches, picked with `profile=<name>` or `--profile <name>`; a switch given beside it wins over it. | `render/profiles/<name>.json` |

## Work

| Term | Meaning | In the code today |
|---|---|---|
| **Card** | One piece of planned work. | `board/<number>-<slug>.md` |
| **Note** | What the user sends from a page with N: a picture, red marks, words, where they stood. | `feedback/` |
| **Shot service** | The one headless Chrome every tool asks for pictures. | `tools/service.mjs` |
| **Sheet** | One labelled contact sheet of views. | `<out>/shots/*.png` |
| **Orchestrator** | The session that talks to the user, starts the shot service, merges and commits. | |
| **Builder** | An agent working in its own worktree on one card. | `.claude/agents/builder.md` |
