/**
 * Adapted from LinearAbiltyCastingThreeJS (MIT, Copyright (c) 2026
 * mohamedachrefelouafi) — core/Layers.js.
 *
 * MODIFIED: every layer is 0. The donor separates WORLD / VFX / DISTORTION /
 * CONTACT because its pipeline renders a depth prepass and a distortion pass
 * over specific layers; ours renders one pass over everything, and a camera
 * only sees layer 0 by default — a vendored system that set `layers.set(VFX)`
 * would be silently invisible in our scene. Keep the names so the vendored
 * files stay diffable against upstream.
 * See ATTRIBUTION.md.
 */
export const LAYER = Object.freeze({
  WORLD: 0,
  VFX: 0,
  DISTORTION: 0,
  CONTACT: 0
});

export function setLayerRecursive(object, layer) {
  object.traverse((node) => node.layers.set(layer));
  return object;
}
