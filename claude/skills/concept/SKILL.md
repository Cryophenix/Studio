---
name: concept
description: Makes concept pictures with an image model (a prop's look, a room or place painting, a paint-over of a scene render). Use whenever a concept picture is generated or fed back for changes.
argument-hint: <what the picture is for>
---

The picture to make: $ARGUMENTS

A concept picture shows what things look like: shapes of single pieces, materials, colours, ornament, mood. It never
decides sizes, positions or layout: those come from the plan and the game. Generated art gets scale and perspective
wrong, so it is inspiration, adapted to the game's palette and scale, never copied 1:1.

## 1. Plan before paint-over

If the picture adds new structures to a place (a building, a wing, a stair, a terrace), do not ask the image model to
invent them on a view of empty ground: it draws them in its own impossible perspective. First:
1. The structures are laid out in the scene at true size (a builder card), with variations if useful.
2. The user picks from plan and eye-level sheets of the named views.
3. Only then the image model repaints a render of the chosen layout, with the prompt starting "Keep every volume
   exactly; only dress it".

A picture of a single prop, a material or a mood needs no plan.

## 2. Prompt

- At most 110 words.
- No people, ever. End with: "Empty of people: no figures anywhere, so that every piece of furniture, ornament and
  floor shows whole."
- Write the prompt in the project's prompt log, next to the pictures (the project's `CLAUDE.md` or README names the folder), before
  generating.

## 3. Generate

- One image per generation. Check the Number of Images reads 1 before every Generate: it keeps its last value. More
  only when the user names the picture for it.
- Use the free image generations (Tripo's image tab); never a paid image. The browser is used by one agent at a time:
  if another one holds it, dispatch a `tripo-operator` with "a picture alone" instead.
- Download the picture straight away into the project's concept folder: that is a standing yes.

## 4. Feedback rounds, at most 3

Each change fed back to the image model with a generated picture as its reference is one round. A picture is fed back
at most 3 times in a chain: it degrades fast after that. Keep the depth in the file name (`<name>-g1.png`, `-g2`,
`-g3`). After the third round, start again from an original source: the plan sheet, a scene render, a sketch, or the
first prompt rewritten.

## 5. Check before showing

Before the user sees a picture, check it yourself against the real place: ground plane, edges, neighbours, the size of
a door or a step, and against the brief. A picture with impossible perspective or a structure off its ground is made
again, not shown.

## 6. Show

Give the user the picture path, its prompt, its depth, and a question with ready answers (keep it, change one named
thing, start again from the source), the recommended one first. A picture waiting on the user is a card with that
question.
