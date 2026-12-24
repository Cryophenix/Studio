import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MATERIAL_COLUMNS, FINISHES as PACKED_FINISHES, SLIDES } from '../../engine/world/format.js';
import { FINISHES, REGION_WORDS, drawnColour, glowFor, rgbOf, slideFor, toLinear } from '../../engine/models/regionWords.js';
import { setFor, slotOf } from '../../engine/render/slots.js';
import { FEATURES, feature } from '../../engine/render/features.js';
import { TILE as PIECE_TILE } from '../../made/pieces/surface.js';
import { writeAtomic } from '../../tools/atomic.mjs';

const WHITE = [1, 1, 1];
const BUMP = 0.6;
const DIGITS = 5;
const OWN_ROOM = 1.5;
const CARDS = { foliage: 0.7, blossom: 0.7, crystal: 0.14 };
const ICE = { tint: [0.38, 0.6, 0.95], glow: [0.16, 0.42, 0.92, 0.75], roughness: 0.06 };
const FLAME = [1, 0.62, 0.3, 6];
const CLEAR = 0.35;

const linear = (rgb) => rgb.map((v) => toLinear(v / 255));
const colourOf = (hex) => linear(rgbOf(hex));
const isOn = (id) => feature(id).default !== false;
const laidOn = (slot) => Object.assign({}, ...FEATURES.filter(({ laid, slots, default: shown }) => laid && shown !== false && slots?.includes(slot)).map(({ laid, params }) => Object.fromEntries(Object.entries(laid).map(([word, value]) => [word, params[value]?.value ?? value]))));
const mended = (value) => Number(value.toPrecision(DIGITS));

export function openMaterials(folder, setNotes) {
  const file = join(folder, 'materials.json'), kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const rows = kept?.columns.join() === MATERIAL_COLUMNS.join() ? kept.rows : [], sets = rows.length ? kept.sets : [];
  const rowAt = new Map(rows.map((row, k) => [row.join(), k])), setAt = new Map(sets.map((id, k) => [id, k])), was = [rows.length, sets.length].join();

  const numberOfSet = (id) => {
    if (!setAt.has(id)) setAt.set(id, sets.push(id) - 1);
    return setAt.get(id);
  };

  const rowOf = ({ set = null, tile = null, tint = WHITE, opacity = 1, figure = null, stagger = 0, roughness = 0.8, metalness = 0, finish = 'plain', glow = null, slide = 'none', shuffle = false, rows: cutRows = 0, columns: cutColumns = 0, veins = null }) => {
    const note = set && setNotes.get(set), [wide, tall] = note ? note.tile.map((metres) => (tile ? metres * (tile / note.tile[0]) : metres)) : [1, 1], [glowR, glowG, glowB, strength] = glow ?? [0, 0, 0, 0], shown = figure ?? tint;
    const values = [note ? numberOfSet(set) : -1, wide, tall, veins ?? note?.veins ?? 1, ...tint, opacity, ...shown, stagger, roughness, metalness, note?.files.normal ? BUMP : 0, PACKED_FINISHES.indexOf(finish), glowR, glowG, glowB, strength, SLIDES.indexOf(slide), shuffle ? 1 : 0, cutRows, cutColumns].map(mended);
    if (values.some((value) => !Number.isFinite(value)) || values[15] < 0) throw new Error(`a material does not read: ${values.join(' ')}`);
    const key = values.join();
    if (!rowAt.has(key)) rowAt.set(key, rows.push(values) - 1);
    return rowAt.get(key);
  };

  const heldSet = (set) => (set && setNotes.has(set) ? set : null);

  const ofRegion = (region) => {
    const word = REGION_WORDS[region.material] ? region.material : 'paint', { roughness, metalness, look, clear, glow } = REGION_WORDS[word], finish = FINISHES[region.finish] ? region.finish : null, own = finish ? FINISHES[finish] : {}, set = heldSet(region.set);
    const tint = linear((!region.chosen && own.colour) || drawnColour({ material: word, colour: region.colour, set: region.chosen, finish }));
    return {
      program: look === 'flame' ? 'flame' : clear ? 'glass' : 'surface',
      laid: Boolean(region.laid),
      figured: finish === 'damask',
      row: rowOf({ set, tint, opacity: clear ? CLEAR : 1, figure: finish === 'damask' && region.figure ? colourOf(region.figure) : null, roughness: region.roughness ?? own.roughness ?? roughness, metalness: own.metalness ?? metalness, finish: clear ? 'clear' : finish ?? (look === 'cloth' ? 'cloth' : 'plain'), glow: glowFor(region) ?? (look === 'flame' ? FLAME : glow ?? null), slide: region.laid ? slideFor(region, setNotes.get(set)?.slide) : 'none' }),
    };
  };

  const slotted = (slot, given) => {
    const chosen = slot && setFor(slot, isOn), set = heldSet(chosen?.set);
    if (!set) return { row: rowOf(given), tile: null, cut: null, colours: 'mesh' };
    const { cut } = chosen, colours = chosen.colour ?? 'set', mean = setNotes.get(set).mean;
    const tint = colours === 'mesh' ? given.tint ?? WHITE : colours === 'own' ? mean.map((v) => v * OWN_ROOM) : mean;
    const { light = 1, figure, ...words } = laidOn(slot), asked = { ...given, set, tile: chosen.tile, veins: 1, tint, shuffle: chosen.shuffle, ...words, ...(figure && { figure: colourOf(figure).map((v, k) => (v * mean[k]) / light) }) };
    return {
      row: rowOf({ ...asked, ...(cut && { rows: cut.rows, columns: cut.columns, stagger: cut.stagger ?? 0 }) }),
      ...(cut && { whole: rowOf(asked), cut }),
      tile: setNotes.get(set).tile.map((metres, _, [wide]) => (chosen.tile ? metres * (chosen.tile / wide) : metres)),
      ownUv: chosen.map === 'uv',
      colours,
    };
  };

  const ofModel = (material, { asset, id, node, isPiece, set }) => {
    const { baseColorFactor = [1, 1, 1, 1], roughnessFactor = 1, metallicFactor = 1 } = material.pbrMetallicRoughness ?? {}, look = asset?.painted ? null : asset?.lookFor(node, material.name), [, rough, metal] = setNotes.get(set)?.ormMean ?? WHITE, given = { tint: baseColorFactor.slice(0, 3), roughness: roughnessFactor * rough, metalness: metallicFactor * metal };
    const slot = slotOf(id, node, material.name);
    if (slot) return { program: 'surface', laid: true, uvBy: isPiece ? PIECE_TILE : 1, ...slotted(slot, { ...given, slide: isPiece ? 'both' : 'none' }) };
    if (look === 'ice') return { program: 'surface', laid: true, row: rowOf({ set, ...given, tint: ICE.tint, roughness: ICE.roughness, metalness: 0, glow: ICE.glow, finish: 'ice' }) };
    const cards = material.alphaMode === 'MASK', mean = set ? setNotes.get(set).mean : WHITE, tint = given.tint.map((v, k) => v * mean[k]);
    return {
      program: cards ? 'leaves' : 'surface',
      laid: true,
      figured: Boolean(set) && !cards,
      colours: 'mesh',
      row: rowOf({ set, ...given, tint, ...(cards && { metalness: 0, roughness: CARDS[look] ?? given.roughness, finish: ['blossom', 'crystal'].includes(look) ? look : 'plain' }), ...(look === 'glow' && { finish: 'amber' }) }),
    };
  };

  return {
    rows, sets, rowOf, ofRegion, ofModel, slotted,
    ownColour: (values) => values.map((v) => v / OWN_ROOM),
    save() {
      if ([rows.length, sets.length].join() !== was) writeAtomic(file, JSON.stringify({ columns: MATERIAL_COLUMNS, rows, sets }));
    },
  };
}
