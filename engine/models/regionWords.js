export const REGION_WORDS = {
  marble: { set: 'marble_plain', roughness: 0.3, metalness: 0, like: [226, 224, 218], said: ['marble', 'alabaster'] },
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
  cloth: { set: 'canvas', own: true, oneWay: true, roughness: 0.85, metalness: 0, like: null, said: ['cloth', 'wool', 'woollen', 'linen', 'velvet', 'fabric', 'cushion', 'curtain', 'drape', 'tapestry', 'robe', 'canvas', 'coat', 'cloak', 'banner', 'felt', 'mattress', 'blanket', 'pillow', 'quilt', 'bedding', 'costume', 'costumes'], look: 'cloth' },
  silk: { set: null, own: true, oneWay: true, roughness: 0.36, metalness: 0, like: [40, 66, 170], said: ['silk', 'satin', 'damask'], look: 'cloth' },
  fur: { set: 'canvas', own: true, oneWay: true, roughness: 1, metalness: 0, like: [224, 218, 204], said: ['fur', 'fleece', 'ermine'], look: 'cloth' },
  leather: { set: null, own: true, roughness: 0.55, metalness: 0, like: [84, 52, 32], said: ['leather', 'boots', 'boot', 'belt', 'strap', 'saddle', 'harness'] },
  paper: { set: null, own: true, oneWay: true, roughness: 0.85, metalness: 0, like: [224, 212, 182], said: ['paper', 'parchment', 'ledger', 'book', 'document', 'documents', 'map', 'maps'] },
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
  damask: { roughness: 0.42, figured: true },
  velvet: { roughness: 0.92 },
  crushed: { roughness: 0.92 },
  weave: { roughness: 0.8, figured: true },
  leaf: { roughness: 0.26, metalness: 1, colour: [232, 184, 92], plain: true },
};

export const WORDS = Object.keys(REGION_WORDS);
export const WILDCARDS = WORDS.filter((word) => !REGION_WORDS[word].like);

export const hexOf = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
export const rgbOf = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

export function drawnColour({ material, colour, set, finish }) {
  const word = REGION_WORDS[material] ?? REGION_WORDS.paint;
  if ((word.own || set) && colour) return rgbOf(colour);
  return FINISHES[finish]?.colour ?? word.colour ?? word.like ?? (colour ? rgbOf(colour) : [200, 200, 200]);
}

// the colour a region has a say in: it tints the set it names itself; else only a word that takes a colour, under a finish that brings none, so a set chosen for the whole project changes no colour
export const ownColour = ({ material, colour, finish, set }, held) => ((set && held(set)) || (REGION_WORDS[material]?.own && !FINISHES[finish]?.colour) ? colour ?? null : null);

export const SLIDES = ['along', 'none'];

// how a region's cuts and copies move its picture: its own word, else its set's note, else both ways
export function slideFor({ slide }, noted) {
  if (slide !== undefined && !SLIDES.includes(slide)) throw new Error(`a region's slide is ${SLIDES.map((one) => `"${one}"`).join(' or ')}, or absent (its set's note says it), not ${JSON.stringify(slide)}`);
  return slide ?? noted ?? 'both';
}

export const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

export function glowFor({ glow }) {
  if (glow === undefined || glow === null) return null;
  const { colour, strength = 1 } = glow;
  if (!/^#[0-9a-f]{6}$/i.test(colour ?? '') || !(strength >= 0 && strength < Infinity)) throw new Error(`a region's glow is { colour: "#rrggbb", strength: a number from 0 }, not ${JSON.stringify(glow)}`);
  return [...rgbOf(colour).map((v) => toLinear(v / 255)), strength];
}

export function setProblems(chosen) {
  if (!chosen || typeof chosen !== 'object' || Array.isArray(chosen)) return ['expected { "<region word or finish>": "<material set>" }'];
  return Object.entries(chosen).flatMap(([key, set]) => [
    ...(REGION_WORDS[key] || FINISHES[key] ? [] : [`${key} is neither a region word nor a finish`]),
    ...(typeof set === 'string' && set ? [] : [`${key} names a material set, not ${JSON.stringify(set)}`]),
  ]);
}

// the first set a region asks for that exists: its own, the project's for its finish, the project's for its word; else the word's default, which leaves the noise of a grained wood or a leafed gilt alone. A region that names the set it would get anyway chooses nothing, unless it also tints it with a colour it would otherwise have no say in
export function setFor({ material, colour, finish, set, grained }, chosen, held) {
  const word = REGION_WORDS[material] ?? REGION_WORDS.paint, own = FINISHES[finish] ?? {}, asked = [chosen[finish], own.figured || own.plain ? null : chosen[material]];
  const found = asked.find((name) => name && held(name)), noisy = grained && (material === 'wood' || own.plain);
  const anyway = found ? { set: found, chosen: true } : { set: !noisy && word.set && held(word.set) ? word.set : null, chosen: false };
  const tints = Boolean(colour) && !ownColour({ material, colour, finish }, held);
  return !set || !held(set) || (set === anyway.set && !tints) ? anyway : { set, chosen: true };
}

export function regionLabels(text) {
  const bytes = typeof atob === 'function' ? Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(text, 'base64'));
  return bytes;
}

export function drawnGroups(regions) {
  const keys = new Map(), groupOf = regions.map((region) => {
    const key = `${region.material}|${REGION_WORDS[region.material]?.own || region.set ? region.colour : ''}|${region.set ?? ''}`;
    if (!keys.has(key)) keys.set(key, keys.size);
    return keys.get(key);
  });
  const groups = [...keys.keys()].map((key) => {
    const first = regions[groupOf.indexOf(keys.get(key))];
    return { material: first.material, colour: REGION_WORDS[first.material]?.own || first.set ? first.colour : null, ...(first.set && { set: first.set }) };
  });
  return { groups, groupOf };
}
