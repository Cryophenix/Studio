import { FEATURES } from './features.js';

const HERE = import.meta.url;
const ANY = '*';
const SLOT_KEYS = ['parts', 'set'];
const SWAP_KEYS = ['to', 'tile'];

const nodeModule = (name) => import(/* @vite-ignore */ name);

async function onDisk() {
  const { existsSync, readFileSync, readdirSync } = await nodeModule('node:fs');
  const { join } = await nodeModule('node:path');
  const { PROJECT } = await nodeModule(new URL('../config.mjs', HERE).href);
  const file = join(PROJECT.content, 'slots.json'), folder = join(PROJECT.content, 'materials');
  return {
    table: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {},
    sets: existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)) : null,
  };
}

const read = import.meta.env ? { table: Object.values((await import('virtual:studio-files/{content}/slots.json')).default)[0] ?? {}, sets: null } : await onDisk();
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
  if (swap) return { set: swap.swap[slot].to, tile: swap.swap[slot].tile ?? null, by: swap.id };
  return SLOTS[slot]?.set ? { set: SLOTS[slot].set, tile: null, by: null } : null;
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
      if (!isPlain(to) || Object.keys(to).some((key) => !SWAP_KEYS.includes(key)) || typeof to.to !== 'string') problems.push(`${f.file}: swap.${slot} is { "to": "<material set>", "tile"?: metres }`);
      else if (setMissing(to.to)) problems.push(`${f.file}: swap.${slot}: no material set ${to.to} (materials/${to.to}.json)`);
    }
  }
  return problems;
}
