---
title: The board and wiki panels answer links: a link opens the wiki on a page or the board on a card
status: eyes
---
Proves: a link written in a Claude message or anywhere else opens the wiki panel on a given page and the board panel on a given card. Asked by the user from the Placeholder project on 2026-12-12. Outside: links to a heading inside a page; links from a browser page of the Studio.

## Log
- 2026-12-12: The extension answers links (a URI handler, version 1.1.0): /wiki?page=<page> opens the wiki panel on a page, /board?card=<number> opens the board panel on a card; an unknown page or card says so and opens the panel as usual. One line in the README. Packaged and installed on the home machine. Checked: the three files parse. Not checked: a click on a link, which needs the window reloaded; whether a vscode:// link is clickable in a Claude message is the user's to see.
