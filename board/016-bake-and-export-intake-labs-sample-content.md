---
title: Bake and export, intake, labs, sample content
status: ready
track: step-2
needs: [9]
---
Rows 'Bake and export', 'Intake' and 'Labs' of section 8, fold-ins included; regions --batch; a small free-licence sample set (one character, one clip, a few props, one scene) so the Studio can be worked on alone.

## Log
- 2026-12-04: sample content merged (commit 86c7e36): one character with 24 clips and seven props, all CC0 by Quaternius, 1.9 MB, with catalogue records. The licence line on each source page was read twice (builder and orchestrator). The character is on its author's own rig, not one of the five intake families: the rig card adds a sixth map for it, which makes it the end-to-end test of intake. Still to build on this card: bake and export, intake, labs, regions --batch, the sample scene.
- 2026-12-04: intake fold-ins merged (commit 8fafb79): 'studio pbr build|set|tint|audit' from the PBR scripts of two projects (their copies were identical), and 'studio audio search|music|voice|add|edit|keep|process|loop|synth|check' from one project's audio tools. Proof: every free path was run on generated textures and sounds; the three keyed services were only shown as dry runs, never called. Left in the games, on purpose: a texture audit tied to one look, a cut-out tool, a floor-fitting tool, the game's own list of synth sounds, its sound lab page.
- 2026-12-04: export fold-ins merged (commit 9bd2b34): 'studio export ue' (one writer for the two that existed; a project plugs its own geometry builder in), 'studio bake prop', and the first geometric probe, 'studio probe floating'. Proof: Floor's court exported through the Studio has the same names, material slots, attributes and bounds as Floor's own writer, minus 881,632 zero-area triangles (172 MB against 194 MB); Tree's output keeps its three slots and bounds; all outputs pass the Khronos glTF validator with no error or warning. 'bake prop' against Challenge's baker on the same generated chair: 470 kB against 499 kB with the same triangle count and textures at least as faithful. The probe passes the seven sample props and fails copies with a lifted part. Not run: Tree's atlas painting in Chrome (project code, stays in Tree). Still to build on this card: labs, regions --batch, a few tool follow-ups.
