---
title: For your eyes: lit surfaces are about 1 percent darker since the three.js upgrade
status: eyes
track: step-2
---
three.js changed how it shares light between the matte and the shiny part of a surface (release 181), and its shadow filter. Every Studio picture of a lit surface is about 1 percent darker with slightly different shadow edges; skies, grass and water are unchanged. Nothing was tuned to hide it. Look at one scene you know well and say if the lights should be raised a little. Also to check once on a real graphics card: the frame cost of the new shadow filter (measured here in software only, where it is not slower).

## Log
