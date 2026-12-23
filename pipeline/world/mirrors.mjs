import { createHash } from 'node:crypto';
import jpeg from 'jpeg-js';
import { mirrorsOnDisk } from '../../engine/scene/places.mjs';

const QUALITY = 88;

function strip({ levels }, size) {
  const tall = levels.reduce((sum, _, k) => sum + (size >> k), 0), data = Buffer.alloc(size * tall * 4, 255);
  let top = 0;
  levels.forEach((pixels, k) => {
    const wide = size >> k;
    for (let row = 0; row < wide; row++) data.set(pixels.subarray(row * wide * 4, (row + 1) * wide * 4), (top + row) * size * 4);
    top += wide;
  });
  return jpeg.encode({ data, width: size, height: tall }, QUALITY).data;
}

export async function mirrorsOf(place, cells, store) {
  const given = await mirrorsOnDisk(place), kept = new Map();
  if (!given) return { facts: null, kept };
  const { size, steps, range } = given, rooms = cells.filter(({ kind, entry }) => kind === 'room' && entry.written.box);
  for (const room of given.rooms) {
    const [x, h, y] = room.eye, holding = rooms.filter(({ entry: { written: { box: [x0, y0, x1, y1], level = 0 } } }) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && level <= h), top = Math.max(...holding.map(({ entry }) => entry.written.level ?? 0)), cell = holding.find(({ entry }) => (entry.written.level ?? 0) === top);
    if (!cell || kept.has(cell.path)) continue;
    const key = `mirror/${cell.path}`, stamp = createHash('sha1').update(String(QUALITY)).update(room.levels[0]).digest('hex');
    if (!store.get(key, stamp)) store.put(key, stamp, [strip(room, size)]);
    kept.set(cell.path, { key, low: room.low, high: room.high, eye: room.eye, ...(room.round && { round: true }) });
  }
  return { facts: { size, steps, range }, kept };
}
