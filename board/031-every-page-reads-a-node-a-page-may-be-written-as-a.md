---
title: Every page reads a node; a page may be written as a plain folder
status: decided
track: studio
---
An audit of the Studio against the plan found two places where it had drifted.

- Only the scene page and the prop page read ?node= from the address. Decided: every Studio page reads it through one shared function. On the lab page the node shown alone replaces the test scene. On a character or motion page the node becomes the stage the character stands in, so a fighter can be looked at in the place it will fight in.
- The config refused the short way of writing a page (a name and a folder). Decided: a plain folder is accepted; the longer form stays for pages that need more.
- The colour grade table shipped with the Studio had been fitted to one project's paintings. Decided: the Studio ships a neutral table made by a small script; a project that wants its own table gives it in its content. The earlier table remains in the repo's history.

The audit itself: 71 of 73 plan items present and working, 31 of 39 fold-in items fully built and 7 partly, a fresh clone passes verify. What it found missing is being built now.

## Log
