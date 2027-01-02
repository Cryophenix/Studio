---
title: Shots never take the mouse
status: done
---
A page that asks for the pointer lock gets a pretend one in every page the tools open, so that a test on Windows leaves the user's mouse alone.

## Log
- 2027-01-02: Done in tools/browser.mjs: click, move and Escape tested with the lock held, the Windows mouse limits stayed the whole screen.
