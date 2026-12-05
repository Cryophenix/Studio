import { existsSync, readFileSync } from 'node:fs';
import { writeJsonAtomic } from '../../tools/atomic.mjs';
import { assetAt, assetFile } from './files.mjs';

const ID = /^[A-Z0-9][A-Z0-9_-]*$/;
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const SWAP = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/.+$/;

export function writeVariant(content, id, { of, swap = {}, colour = {} }) {
  if (!ID.test(id ?? '')) throw new Error(`the variant's id ${JSON.stringify(id)} is not upper-case words joined by _`);
  const base = assetAt(content, of);
  if (!base?.modelled) throw new Error(`${of} is not a modelled asset of the catalogue`);
  for (const [part, from] of Object.entries(swap)) if (!SWAP.test(from)) throw new Error(`swap ${part}=${from}: give <ID>/<part>`);
  for (const [part, value] of Object.entries(colour)) if (!COLOUR.test(value)) throw new Error(`colour ${part}=${value}: give #rrggbb`);
  if (!Object.keys(swap).length && !Object.keys(colour).length) throw new Error('a variant swaps or recolours at least one part');
  const file = assetFile(content, id);
  if (existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).variant?.of !== of) throw new Error(`catalogue/${id}.json exists and is no variant of ${of}`);
  const { note } = base;
  writeJsonAtomic(file, {
    status: 'model', label: `${base.label}, variant`, ...(note.family && { family: note.family }), size: base.box,
    model: { size: base.model.size, front: base.model.front }, variant: { of, swap, colour }, review: 'created',
  });
  return `catalogue/${id}.json`;
}
