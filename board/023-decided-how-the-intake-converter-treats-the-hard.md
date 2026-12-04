---
title: Decided: how the intake converter treats the hard cases
status: decided
track: design
---
Four choices for the rig converter. 1. Arms and legs are set to an exact T-pose and the mesh is rebound to it; fingers are left as they are when inside the 30 degree tolerance. Why: clips made on one character must fit every other. 2. A source rig that lacks a middle spine bone or the neck gets that bone inserted, with no skin weight, and the report says so. Why: clips name those bones. 3. A four-legged rig that happens to use two-legged bone names is refused by the rest-pose check (its spine does not point up), with no special case. 4. 'rig check' runs on every character of a project inside 'studio verify', so a file re-exported from another tool with a changed bone roll is caught.

## Log
