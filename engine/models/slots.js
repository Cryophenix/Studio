import { BufferAttribute } from 'three';
import { drawn } from '../render/switches.js';
import { ANY, setFor, slotOf } from '../render/slots.js';
import { describeSurface } from '../scene/surfacechain.js';
import { saltOf, slabCuts } from './laying.js';
import { setTile, slotMaterial } from './regionLook.js';

function laySlabs(geometry, chosen, tile, salt) {
  const seeds = geometry.attributes.slabSeed;
  if (!seeds || geometry.attributes.regionCut) return;
  const { cut, turn } = slabCuts(geometry.attributes.position.array, seeds.array, chosen.cut, tile, salt);
  geometry.setAttribute('regionCut', new BufferAttribute(cut, 4));
  geometry.setAttribute('regionTurn', new BufferAttribute(turn, 1));
}

export async function dressSlots(object, asset, piece = false) {
  const found = new Map();
  object.traverse((node) => {
    if (!node.isMesh) return;
    for (const material of [node.material].flat()) {
      if (!found.has(material)) found.set(material, { slot: slotOf(asset, node.name, material.name), geometries: new Set() });
      found.get(material).geometries.add(node.geometry);
    }
  });
  const jobs = [];
  for (const [material, { slot, geometries }] of found) {
    if (!slot) continue;
    const chosen = setFor(slot, drawn);
    describeSurface(material, { slot, ...(chosen && { set: chosen.set }) });
    if (!chosen || !drawn('textures')) continue;
    const salt = saltOf(slot), shapes = [...geometries];
    jobs.push((async () => {
      if (chosen.cut) {
        const tile = await setTile(chosen);
        if (tile) for (const geometry of shapes) laySlabs(geometry, chosen, tile, salt);
      }
      await slotMaterial(material, chosen, { salt, piece, flat: asset === ANY, colours: shapes.map((geometry) => geometry.attributes.color).filter(Boolean).map(({ array, itemSize }) => ({ values: array, width: itemSize })) });
    })());
  }
  await Promise.all(jobs);
}
