import { FEATURES } from './features.js';
import { SLIDES } from '../models/regionWords.js';

const HERE = import.meta.url;
export const ANY = '*';
const SLOT_KEYS = ['parts', 'set'];
const SWAP_KEYS = ['to', 'tile', 'map', 'shuffle', 'cut', 'colour'];
const CUT_KEYS = ['rows', 'columns', 'stagger', 'margin'];
const COLOURS = ['mesh', 'own'];

const nodeModule = (name) => import(/* @vite-ignore */ name);

async function onDisk() {
  const { existsSync, readFileSync, readdirSync } = await nodeModule('node:fs');
  const { join } = await nodeModule('node:path');
  const { PROJECT } = await nodeModule(new URL('../../config.mjs', HERE).href);
  const file = join(PROJECT.content, 'slots.json'), folder = join(PROJECT.content, 'materials');
  const files = existsSync(folder) ? readdirSync(folder) : null, sets = files && files.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
  const noteOf = (set) => {
    try {
      return JSON.parse(readFileSync(join(folder, `${set}.json`), 'utf8'));
    } catch {
      return {};
    }
  };
  return {
    table: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {},
    sets,
    files: files ?? [],
    notes: Object.fromEntries((sets ?? []).map((set) => [set, noteOf(set)])),
  };
}

const fromModule = async () => ({ table: Object.values((await import('virtual:studio-files/{content}/slots.json')).default)[0] ?? {}, sets: null });
const read = import.meta.env ? await fromModule() : await onDisk().catch(fromModule);
export const SLOTS = read.table;

const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value);
const lower = (text) => String(text ?? '').toLowerCase();
export const SWAPS = FEATURES.filter((f) => isPlain(f.swap)).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

export function slotOf(asset, nodeName, materialName) {
  for (const [slot, { parts = [] }] of Object.entries(SLOTS)) {
    for (const part of parts) {
      const [id, name] = part.split('/');
      if (id !== ANY && id !== asset) continue;
      if (name === ANY || lower(name) === lower(materialName) || lower(name) === lower(nodeName)) return slot;
    }
  }
  return null;
}

export function setFor(slot, isOn) {
  const swap = SWAPS.filter((f) => f.swap[slot] && isOn(f.id)).pop();
  if (swap) {
    const { to, tile = null, ...lay } = swap.swap[slot];
    return { set: to, tile, by: swap.id, ...lay };
  }
  return SLOTS[slot]?.set ? { set: SLOTS[slot].set, tile: null, by: null } : null;
}

const isCount = (value) => Number.isInteger(value) && value >= 1;
const isShare = (value, most) => value === undefined || (Number.isFinite(value) && value >= 0 && value < most);
const CUT = '"cut": { "rows", "columns", "stagger"?: 0 to 1, "margin"?: 0 to 0.5 }';

function layProblems(where, { tile, map, shuffle, cut, colour }) {
  const problems = [];
  if (tile !== undefined && !(Number.isFinite(tile) && tile > 0)) problems.push(`${where}: tile is the metres the picture's width covers, above 0`);
  if (map !== undefined && map !== 'uv') problems.push(`${where}: map is "uv" (the mesh's own texture coordinates) or absent (world tiling)`);
  if (shuffle !== undefined && shuffle !== true) problems.push(`${where}: shuffle is true or absent`);
  if (colour !== undefined && !COLOURS.includes(colour)) problems.push(`${where}: colour is ${COLOURS.map((one) => `"${one}"`).join(' or ')}, or absent (the set's own colour)`);
  if (cut !== undefined && (!isPlain(cut) || Object.keys(cut).some((key) => !CUT_KEYS.includes(key)) || !isCount(cut.rows) || !isCount(cut.columns) || !isShare(cut.stagger, 1.0001) || !isShare(cut.margin, 0.5))) problems.push(`${where}: ${CUT}`);
  return problems;
}

export function slotProblems() {
  const problems = [], known = read.sets;
  const setMissing = (set) => known && !known.includes(set);
  if (!isPlain(SLOTS)) return ['slots.json: expected { "<slot>": { "parts": ["<ASSET_ID or *>/<material or node name, or *>"], "set"?: "<material set>" } }'];
  for (const [slot, entry] of Object.entries(SLOTS)) {
    if (!isPlain(entry) || Object.keys(entry).some((key) => !SLOT_KEYS.includes(key))) problems.push(`slots.json: ${slot} takes ${SLOT_KEYS.join(', ')}`);
    else if (!Array.isArray(entry.parts) || !entry.parts.every((part) => typeof part === 'string' && part.split('/').length === 2)) problems.push(`slots.json: ${slot}: parts is a list of "<ASSET_ID or *>/<material or node name, or *>"`);
    if (entry?.set !== undefined && setMissing(entry.set)) problems.push(`slots.json: ${slot}: no material set ${entry.set} (materials/${entry.set}.json)`);
  }
  for (const f of SWAPS) {
    if (f.live !== false) problems.push(`${f.file}: a swap is fixed when the page opens: write "live": false`);
    for (const [slot, to] of Object.entries(f.swap)) {
      if (!(slot in SLOTS)) problems.push(`${f.file}: swaps ${slot}, which slots.json does not name`);
      if (!isPlain(to) || Object.keys(to).some((key) => !SWAP_KEYS.includes(key)) || typeof to.to !== 'string') problems.push(`${f.file}: swap.${slot} is { "to": "<material set>", "tile"?: metres, "map"?: "uv", "shuffle"?: true, ${CUT}?, "colour"?: ${COLOURS.map((one) => `"${one}"`).join(' or ')} }`);
      else {
        if (setMissing(to.to)) problems.push(`${f.file}: swap.${slot}: no material set ${to.to} (materials/${to.to}.json)`);
        problems.push(...layProblems(`${f.file}: swap.${slot}`, to));
      }
    }
  }
  for (const [set, note] of Object.entries(read.notes ?? {})) {
    if (note.veins !== undefined && !(Number.isFinite(note.veins) && note.veins > 0)) problems.push(`materials/${set}.json: veins is the power the darks of the colour are raised to, above 0`);
    if (note.slide !== undefined && !SLIDES.includes(note.slide)) problems.push(`materials/${set}.json: slide is ${SLIDES.map((one) => `"${one}"`).join(' or ')}, or absent (a prop's cuts and copies slide it both ways)`);
    if (note.relief === undefined) continue;
    if (typeof note.relief !== 'string' || !note.relief.endsWith('.png')) problems.push(`materials/${set}.json: relief is the name of a PNG beside it, its height in the red channel`);
    else if (!read.files.includes(note.relief)) problems.push(`materials/${set}.json: no relief picture materials/${note.relief}`);
  }
  return problems;
}
