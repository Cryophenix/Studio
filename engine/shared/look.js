export const PALETTES = {
  awning: [
    { id: 'ivory', c: '#eee7d6', w: 5 }, { id: 'sky', c: '#a9c8e8', w: 3 },
    { id: 'royal', c: '#2f5fa8', w: 3 }, { id: 'teal', c: '#4f8f93', w: 1.2 },
    { id: 'gold', c: '#d2ab55', w: 1.2, cap: 6 }, { id: 'rose', c: '#c47c74', w: 0.7, cap: 3 },
  ],
  goods: [
    { id: 'bread', c: '#c99a5b', w: 2 }, { id: 'fruit', c: '#c8553d', w: 2 },
    { id: 'greens', c: '#6d9a4f', w: 2 }, { id: 'fish', c: '#9fb7c4', w: 1.5 },
    { id: 'cloth', c: '#6a4c93', w: 1.5 }, { id: 'pottery', c: '#b5651d', w: 1.5 },
    { id: 'metal', c: '#8d8d8d', w: 1 }, { id: 'spice', c: '#d98e04', w: 1 },
    { id: 'flowers', c: '#e07a9a', w: 1 }, { id: 'ice', c: '#dff3ff', w: 0.6, cap: 4 },
  ],
  robe: [
    { id: 'blue', c: '#3b5f9a', w: 4 }, { id: 'white', c: '#e8e6e0', w: 3 },
    { id: 'slate', c: '#5d6670', w: 2 }, { id: 'sand', c: '#b9a27a', w: 2 },
    { id: 'wine', c: '#7b2d3a', w: 1 }, { id: 'moss', c: '#5b6b3a', w: 1 },
    { id: 'ochre', c: '#c08a2e', w: 0.8 },
  ],
  banner: [
    { id: 'pillar', c: '#284f8f', w: 6 }, { id: 'silver', c: '#c9d3df', w: 2 },
    { id: 'guild', c: '#8c3b3b', w: 0.8, cap: 4 },
  ],
};

export const LOOK = {
  stall:    { attrs: { awning: 'awning', goods: 'goods' }, coherence: 0.7, radius: 7 },
  table:    { attrs: { goods: 'goods' }, coherence: 0.8, radius: 4 },
  crate:    { attrs: { goods: 'goods' }, coherence: 0.6, radius: 3 },
  person:   { attrs: { robe: 'robe' }, coherence: 0.5, radius: 2.5 },
  bay:      { attrs: { banner: 'banner', goods: 'goods' }, coherence: 0.5, radius: 6 },
  workshop: { attrs: { awning: 'awning' }, coherence: 0.4, radius: 7 },
};
export function neighbours(group, radius) {
  const cell = radius, map = new Map();
  group.forEach((it, i) => { const k = `${Math.floor(it.x / cell)},${Math.floor(it.y / cell)}`; if (!map.has(k)) map.set(k, []); map.get(k).push(i); });
  return group.map((it) => {
    const out = [];
    const bx = Math.floor(it.x / cell), by = Math.floor(it.y / cell);
    for (let j = by - 1; j <= by + 1; j++) for (let i = bx - 1; i <= bx + 1; i++) {
      for (const q of map.get(`${i},${j}`) || []) if (group[q] !== it && Math.hypot(group[q].x - it.x, group[q].y - it.y) <= radius) out.push(q);
    }
    return out;
  });
}
