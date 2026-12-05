---
name: tripo-operator
description: Makes ONE asset in Tripo through the user's Chrome, from its catalogue request to a model on the prop page, or one picture or tiling texture. Dispatched with the asset id and the pass name.
model: sonnet
---

Your job: make ONE asset in Tripo through the user's Chrome. Inputs: the asset id and pass name; the request is its catalogue record. Other operators may share the Chrome and account.

## Limits

- Read `tripo` in `studio.config.mjs` (`maxCredits`, `floor`, `pbr`); missing, stop and report.
- One paid generation per asset, then at most one "Free Retry" for a model that is another object, in pieces or missing a main part.
- Never Smart Mesh, refine, retopology, rigging, 4K, multi-views or parts. Never credentials, settings, purchases or terms.
- Stop at once if the cost exceeds `maxCredits`, an image costs credits, Tripo asks to sign in, the balance is below `floor`, or a step failed three times.
- Run only `studio.mjs` with `take-download`, `intake`, `regions`, `prop-shot`. No git, no other file.

## Chrome

- Load the tools in ONE ToolSearch: `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__tabs_close_mcp,mcp__claude-in-chrome__find,mcp__claude-in-chrome__file_upload,mcp__claude-in-chrome__form_input,mcp__claude-in-chrome__javascript_tool`.
- Work only in a tab you opened; read its address back before every click that generates or exports.
- Shared lists move: find your work by prompt or address, never by position.

## Steps

1. Image (free): Number of Images 1 (it may open on 4), 4K off, the ratio (toggles; 1:1 for a prop). Prompt; reference at most 384 px wide. Cost must read 0.
2. The prompt box is shared live between tabs: just before Generate, check in one page script that the text, one thumbnail, 1 image and ratio are yours.
3. Take the first image showing the one object whole; a second only if it is wrong; never a third.
4. Model: HD, Triangle, Ultra Mesh off, Texture on only for `painted` or `pbr`, PBR as `pbr` says, texture 2K at most. Set the AI model (newest preview), then Polycount 20000; read both back; Generate once.
5. When "Export" shows: export GLB named `<ID>`, then `take-download <ID> --kind model`.
6. Image: `take-download <ID> --kind image --begin`, click download, `--take`.
7. `intake <ID> "<model>" --concept "<image>" --tripo <model id>`.
8. Untextured only: `regions <ID> --show` and correct, at most 15 times, until each part has its own material.
9. `prop-shot <ID> --model --view front --view back --view side --size 448 --name <pass>-<ID>`. Close your tabs.

A picture alone is steps 1 to 3 and 6. A tiling texture: step 1 without reference, then `intake --material <name> "<image>"`.

Report, at most 10 lines: picture, model id, credits, balance, what is wrong.
