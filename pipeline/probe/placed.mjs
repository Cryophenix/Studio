import { openedNode, placeGeometryUnder } from '../bake/nodes.mjs';
import { PROJECT } from '../../config.mjs';
import { assetSizeOf } from '../../engine/scene/disk.mjs';
import { boxOf, footprint, isProp, levelOf, placedProp } from '../../engine/scene/nodes.js';

function trianglesOfMesh({ positions, indices }) {
  const list = [];
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [0, 1, 2].map((k) => [0, 1, 2].map((axis) => positions[indices[i + k] * 3 + axis]));
    list.push({ corners, min: [0, 1, 2].map((axis) => Math.min(...corners.map((c) => c[axis]))), max: [0, 1, 2].map((axis) => Math.max(...corners.map((c) => c[axis]))) });
  }
  return list;
}

export async function solidsUnder(entries) {
  return (await placeGeometryUnder(entries)).filter((mesh) => mesh.solid).map((mesh) => ({ name: `${mesh.path}:${mesh.layer}`, mesh, triangles: trianglesOfMesh(mesh) }));
}

export async function propsUnder(path, content = PROJECT.content) {
  const { top, entries } = openedNode(path);
  const sizeOf = assetSizeOf(content);
  const props = [], skipped = [];
  for (const entry of entries.filter(isProp)) {
    const size = sizeOf(entry.written.asset);
    if (!size) {
      skipped.push(`${entry.path} (${entry.written.asset}: no size in its record)`);
      continue;
    }
    const placed = placedProp(entry);
    const plan = footprint(entry, size);
    props.push({ path: entry.path, asset: entry.written.asset, placed, plan, low: placed.level, high: placed.level + size[2] * placed.scale[2], entry });
  }
  const places = entries.filter((entry) => !isProp(entry) && entry !== top && entry.written.box);
  return { top, level: levelOf(top), box: boxOf(top), props, places, solids: await solidsUnder(entries), skipped };
}

export const planBoxText = ([x0, y0, x1, y1]) => `x ${x0.toFixed(2)} to ${x1.toFixed(2)}, y ${y0.toFixed(2)} to ${y1.toFixed(2)}`;
