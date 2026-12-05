import { drawn } from '../render/switches.js';
import { setFor, slotOf } from '../render/slots.js';
import { describeSurface } from '../scene/surfacechain.js';
import { slotMaterial } from './regionLook.js';

export async function dressSlots(object, asset) {
  const jobs = new Map();
  object.traverse((node) => {
    if (!node.isMesh) return;
    for (const material of [node.material].flat()) {
      const slot = slotOf(asset, node.name, material.name);
      if (!slot || jobs.has(material)) continue;
      const chosen = setFor(slot, drawn);
      describeSurface(material, { slot, ...(chosen && { set: chosen.set }) });
      jobs.set(material, chosen && drawn('textures') ? slotMaterial(material, chosen.set, chosen.tile) : null);
    }
  });
  await Promise.all(jobs.values());
}
