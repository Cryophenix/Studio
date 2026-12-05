import { openedNode } from '../bake/nodes.mjs';
import { PROJECT } from '../config.mjs';
import { assetSizeOf } from '../scene/disk.mjs';
import { boxOf, footprint, isProp, levelOf, placedProp } from '../scene/nodes.js';

export function propsUnder(path, content = PROJECT.content) {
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
  return { top, level: levelOf(top), box: boxOf(top), props, places, skipped };
}

export const planBoxText = ([x0, y0, x1, y1]) => `x ${x0.toFixed(2)} to ${x1.toFixed(2)}, y ${y0.toFixed(2)} to ${y1.toFixed(2)}`;
