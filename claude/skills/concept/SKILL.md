---
name: concept
description: Makes concept pictures with an image model (a prop's look, a place, a paint-over of a render). Use whenever a concept picture is generated or fed back.
argument-hint: <what the picture is for>
---

The picture to make: $ARGUMENTS

A concept picture shows looks, never sizes or layout.

- New structures are laid out in the scene first and picked by the user; only then is a render repainted, the prompt starting "Keep every volume exactly; only dress it".
- Prompt: at most 110 words, ending "Empty of people: no figures anywhere, so that every piece of furniture, ornament and floor shows whole." Log it before generating.
- One image per generation, through Codex (`codex exec -i <refs>`, its built-in image tool). Tripo's image tab only when Codex refuses.
- At most 3 feedback rounds in a chain (`-g1` to `-g3`), then restart from a source.
- Check it against the real place before showing; show path, prompt, depth and ready answers.
