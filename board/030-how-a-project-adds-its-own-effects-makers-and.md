---
title: How a project adds its own effects, makers and surfaces
status: decided
track: studio
---
A large project could not delete its old engine copies because the Studio read effects, profiles and code-built assets only from its own folders. Decided while building the way in:

- Three config keys, each a folder: effects, features, profiles. No default folder.
- A project item replaces a Studio one of the same name only when its file says "override": true. Never by name alone.
- Assets built at bake time: a makers folder; the catalogue record names its maker. A variant is written in a scene as <ID>~<variant> and the whole text after the id goes to the maker.
- A prop's scale is one number or three (length, depth, height), applied after the record's own fit.
- A place that opens outside says open: <metres>; this only widens the ground drawn around it when it is shown alone.
- Effects that add geometry (caps on ledges and the like) are built at bake time from the baked triangles; a page slider does not move them. Where each runs is the project's choice in one file of its content folder.
- A surface slot is a model's material name, listed in one file of the content folder with its default material set. A swap note draws another set; of two swaps on one slot the last in order wins; swaps are fixed when the page opens.
- Glow 'most' caps the light one pixel feeds the glow; the new cloth finishes are new words, the old ones are unchanged; every new parameter defaults to the look of before.

Proof on the sample: a vignette effect and a profile from the sample's own folders show in 'studio fx list'; a signpost maker with two variants is baked and placed in the yard; a ledge-caps geometry effect is baked on three props and one place; a wall slot swaps between two generated stone sets by profile; verify checks all of it and passes in a fresh clone.

## Log
- 2026-12-05: added while building place geometry: a project hands a place's own meshes through one more config key, places; meshes only (no model file per layer); a mesh names its look from the Studio's list, and may say it is not drawn (walkable only) or which feature switches it; a geometry effect may hide the layers it replaces; no loading of a place by what is in view yet (the Studio's README says what that would need).
- 2026-12-05: added: a swap takes four separate options (cut into slabs, shuffled courses, the mesh's own mapping, colour kept from the mesh); 'shuffle' means each band of courses is shifted and mirrored, as in the project it came from; a geometry effect asks for a place's props with props: true and sees only that place; a relief map's height is the red channel of a picture named by the material set.
