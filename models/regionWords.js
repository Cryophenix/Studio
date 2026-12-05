export const REGION_WORDS = {
  marble: { set: 'marble_plain', veins: 3.5, roughness: 0.3, metalness: 0, like: [226, 224, 218], said: ['marble', 'alabaster'] },
  stone: { set: null, roughness: 0.6, metalness: 0, like: [186, 182, 172], said: ['stone', 'granite', 'limestone'] },
  plaster: { set: 'plaster_white', roughness: 0.8, metalness: 0, like: [232, 228, 218], said: ['plaster', 'stucco'] },
  lapis: { set: 'floor_blue', roughness: 0.35, metalness: 0, like: [47, 79, 158], said: ['lapis'] },
  gilt: { set: 'gilt', roughness: 0.3, metalness: 0.75, like: [205, 172, 104], said: ['gilt', 'gilded', 'gold', 'golden'] },
  bronze: { set: 'bronze', roughness: 0.4, metalness: 0.75, like: [140, 96, 52], said: ['bronze', 'copper'] },
  brass: { set: 'bronze', roughness: 0.32, metalness: 0.85, like: [190, 150, 82], said: ['brass'] },
  copper: { set: 'bronze', roughness: 0.3, metalness: 0.85, like: [222, 140, 92], said: [] },
  silver: { set: 'silver', roughness: 0.3, metalness: 0.75, like: [190, 190, 194], said: ['silver', 'pewter'] },
  iron: { set: null, roughness: 0.5, metalness: 0.6, like: [52, 52, 56], said: ['iron', 'steel', 'wrought'], colour: [96, 96, 100], trim: true },
  wood: { set: 'wood_bench', own: true, roughness: 0.6, metalness: 0, like: [112, 70, 40], said: ['wood', 'wooden', 'oak', 'walnut', 'timber', 'pine', 'mahogany', 'cedar'] },
  cloth: { set: 'canvas', own: true, roughness: 0.85, metalness: 0, like: null, said: ['cloth', 'wool', 'woollen', 'linen', 'velvet', 'fabric', 'cushion', 'curtain', 'drape', 'tapestry', 'robe', 'canvas', 'coat', 'cloak', 'banner', 'felt', 'mattress', 'blanket', 'pillow', 'quilt', 'bedding', 'costume', 'costumes'], look: 'cloth' },
  silk: { set: null, own: true, roughness: 0.36, metalness: 0, like: [40, 66, 170], said: ['silk', 'satin', 'damask'], look: 'cloth' },
  fur: { set: 'canvas', own: true, roughness: 1, metalness: 0, like: [224, 218, 204], said: ['fur', 'fleece', 'ermine'], look: 'cloth' },
  leather: { set: null, own: true, roughness: 0.55, metalness: 0, like: [84, 52, 32], said: ['leather', 'boots', 'boot', 'belt', 'strap', 'saddle', 'harness'] },
  paper: { set: null, own: true, roughness: 0.85, metalness: 0, like: [224, 212, 182], said: ['paper', 'parchment', 'ledger', 'book', 'document', 'documents', 'map', 'maps'] },
  glass: { set: null, roughness: 0.08, metalness: 0, like: [176, 198, 212], said: ['glass', 'pane', 'panes', 'lens'], colour: [150, 175, 190], clear: true, cast: false },
  wax: { set: null, roughness: 0.42, metalness: 0, like: [243, 234, 214], said: ['wax', 'candle', 'candles'], glow: [1, 0.55, 0.22, 0.22] },
  flame: { set: null, roughness: 1, metalness: 0, like: [255, 196, 120], said: ['flame', 'flames'], look: 'flame', cast: false },
  skin: { set: null, own: true, roughness: 0.6, metalness: 0, like: [212, 160, 128], said: [], people: true, small: true },
  hair: { set: null, own: true, roughness: 0.7, metalness: 0, like: [58, 42, 30], said: ['hair', 'beard'], people: true, small: true, above: 0.8 },
  paint: { set: null, own: true, roughness: 0.6, metalness: 0, like: null, said: ['painted', 'lacquered', 'enamel'] },
};

export const FINISHES = {
  satin: { roughness: 0.3 },
  watered: { roughness: 0.3 },
  damask: { roughness: 0.42 },
  velvet: { roughness: 0.92 },
  crushed: { roughness: 0.92 },
  weave: { roughness: 0.8 },
  leaf: { roughness: 0.26, metalness: 1, colour: [232, 184, 92], plain: true },
};

export const WORDS = Object.keys(REGION_WORDS);
export const WILDCARDS = WORDS.filter((word) => !REGION_WORDS[word].like);

export const hexOf = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
export const rgbOf = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

export function drawnColour({ material, colour }) {
  const word = REGION_WORDS[material] ?? REGION_WORDS.paint;
  if (word.own && colour) return rgbOf(colour);
  return word.colour ?? word.like ?? (colour ? rgbOf(colour) : [200, 200, 200]);
}

export function regionLabels(text) {
  const bytes = typeof atob === 'function' ? Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(text, 'base64'));
  return bytes;
}

export function drawnGroups(regions) {
  const keys = new Map(), groupOf = regions.map((region) => {
    const key = `${region.material}|${REGION_WORDS[region.material]?.own ? region.colour : ''}`;
    if (!keys.has(key)) keys.set(key, keys.size);
    return keys.get(key);
  });
  const groups = [...keys.keys()].map((key) => {
    const first = regions[groupOf.indexOf(keys.get(key))];
    return { material: first.material, colour: REGION_WORDS[first.material]?.own ? first.colour : null };
  });
  return { groups, groupOf };
}
