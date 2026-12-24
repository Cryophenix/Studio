import { SLIDES } from '../models/regionWords.js';
import { FINISHES } from '../world/format.js';

const HERE = import.meta.url;
export const ANY = '*';
const LAY_KEYS = ['set', 'tile', 'map', 'shuffle', 'cut', 'colour', 'roughness', 'finish', 'figure', 'light'];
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

export function setFor(slot) {
  const { parts, ...lay } = SLOTS[slot] ?? {};
  return lay.set ? { tile: null, ...lay } : null;
}

const isCount = (value) => Number.isInteger(value) && value >= 1;
const isShare = (value, most) => value === undefined || (Number.isFinite(value) && value >= 0 && value < most);
const CUT = '"cut": { "rows", "columns", "stagger"?: 0 to 1, "margin"?: 0 to 0.5 }';

function layProblems(where, { set, tile, map, shuffle, cut, colour, roughness, finish, figure, light }) {
  const problems = [];
  if (set === undefined) problems.push(`${where}: how a set is laid needs the set`);
  if (tile !== undefined && !(Number.isFinite(tile) && tile > 0)) problems.push(`${where}: tile is the metres the picture's width covers, above 0`);
  if (map !== undefined && map !== 'uv') problems.push(`${where}: map is "uv" (the mesh's own texture coordinates) or absent (world tiling)`);
  if (shuffle !== undefined && shuffle !== true) problems.push(`${where}: shuffle is true or absent`);
  if (colour !== undefined && !COLOURS.includes(colour)) problems.push(`${where}: colour is ${COLOURS.map((one) => `"${one}"`).join(' or ')}, or absent (the set's own colour)`);
  if (cut !== undefined && (!isPlain(cut) || Object.keys(cut).some((key) => !CUT_KEYS.includes(key)) || !isCount(cut.rows) || !isCount(cut.columns) || !isShare(cut.stagger, 1.0001) || !isShare(cut.margin, 0.5))) problems.push(`${where}: ${CUT}`);
  if (!isShare(roughness, 1.0001)) problems.push(`${where}: roughness is 0 to 1`);
  if (finish !== undefined && !FINISHES.includes(finish)) problems.push(`${where}: finish is one of ${FINISHES.join(', ')}`);
  if (figure !== undefined && !/^#[0-9a-f]{6}$/i.test(figure)) problems.push(`${where}: figure is the "#rrggbb" of the picture's light parts`);
  if (light !== undefined && !(Number.isFinite(light) && light > 0)) problems.push(`${where}: light is how light the figure's part of the picture is, above 0`);
  return problems;
}

export function slotProblems() {
  const problems = [], known = read.sets;
  if (!isPlain(SLOTS)) return ['slots.json: expected { "<slot>": { "parts": ["<ASSET_ID or *>/<material or node name, or *>"], "set"?: "<material set>" } }'];
  for (const [slot, entry] of Object.entries(SLOTS)) {
    const { parts, ...lay } = isPlain(entry) ? entry : {};
    if (!isPlain(entry) || Object.keys(lay).some((key) => !LAY_KEYS.includes(key))) problems.push(`slots.json: ${slot} takes parts, ${LAY_KEYS.join(', ')}`);
    else if (!Array.isArray(parts) || !parts.every((part) => typeof part === 'string' && part.split('/').length === 2)) problems.push(`slots.json: ${slot}: parts is a list of "<ASSET_ID or *>/<material or node name, or *>"`);
    if (Object.keys(lay).length) problems.push(...layProblems(`slots.json: ${slot}`, lay));
    if (lay.set !== undefined && known && !known.includes(lay.set)) problems.push(`slots.json: ${slot}: no material set ${lay.set} (materials/${lay.set}.json)`);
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
