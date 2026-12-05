import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic, writeJsonAtomic } from '../atomic.mjs';
import { reviewWords } from '../../engine/catalogue/review.js';
import { PASS } from './batches.mjs';

const ROOMS_SHOWN = 4;
const count = (n) => n.toLocaleString('en-GB');
const cell = (text) => String(text).replaceAll('|', '/');


const roomsText = (rooms) => rooms.slice(0, ROOMS_SHOWN).map((r) => `${r.where} ${r.copies}`).join('; ') + (rooms.length > ROOMS_SHOWN ? `; and ${rooms.length - ROOMS_SHOWN} more` : '');

function tallyBy(props, key) {
  const tally = new Map();
  for (const prop of props) {
    const row = tally.get(key(prop)) ?? { props: 0, copies: 0 };
    row.props++;
    row.copies += prop.copies;
    tally.set(key(prop), row);
  }
  return [...tally].sort((a, b) => b[1].copies - a[1].copies);
}

const sourceText = (p) => (p.made ? `${p.source}: ${p.made}` : p.source);
const roomWords = (p) => (p.places.length === 1 ? p.rooms.map((r) => ({ ...r, where: r.where.slice(p.places[0].where.length + 1) })) : p.rooms);

export function writeInventory({ props, unused, unlisted }, proposed) {
  mkdirSync(PASS, { recursive: true });
  const lines = [
    '# Props pass: the inventory',
    '',
    `Written by \`studio props-pass inventory\` on ${new Date().toISOString().slice(0, 10)} from the scenes, the bake and the catalogue. ${props.length} catalogue ids are placed, ${count(props.reduce((s, p) => s + p.copies, 0))} copies in all; most seen first. A copy's area is the scene area whose box holds it; "outside" is every copy in no area. Clash: how many props of the scenes run into a copy of it, by their boxes as \`studio probe clash\` judges them.`,
    '',
    '## By source',
    '',
    '| source | props | copies |',
    '|---|---|---|',
    ...tallyBy(props, sourceText).map(([source, row]) => `| ${source} | ${row.props} | ${count(row.copies)} |`),
    '',
    '## By family',
    '',
    '| family | props | copies |',
    '|---|---|---|',
    ...tallyBy(props, (p) => p.family).map(([family, row]) => `| ${family} | ${row.props} | ${count(row.copies)} |`),
    '',
    '## Proposed batches',
    '',
    'Not opened. Open one with `studio props-pass open <number> <ids...>`.',
    '',
    '| batch | families | props | copies | ids |',
    '|---|---|---|---|---|',
    ...proposed.map((b) => `| ${b.number} | ${b.families.join(', ')} | ${b.props.length} | ${count(b.copies)} | ${b.props.join(' ')} |`),
    '',
    '## Every prop in use',
    '',
    '| # | id | label | family | source | review | copies | scenes | areas | triangles | clash |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...props.map((p, k) => `| ${k + 1} | ${p.id} | ${cell(p.label)} | ${p.family} | ${sourceText(p)} | ${reviewWords(p.review)} | ${count(p.copies)} | ${cell(p.places.map((pl) => `${pl.where} ${pl.copies}`).join('; '))} | ${cell(roomsText(roomWords(p)))} | ${p.triangles === null ? '' : count(p.triangles)} | ${p.clashes || ''} |`),
    '',
    '## Not placed anywhere',
    '',
    unused.length ? unused.join(', ') : 'none',
    '',
    '## Placed but without a catalogue file',
    '',
    unlisted.length ? unlisted.map((u) => `${u.id} ${count(u.copies)}`).join(', ') : 'none',
    '',
  ];
  writeAtomic(join(PASS, 'inventory.md'), lines.join('\n'));
  writeJsonAtomic(join(PASS, 'inventory.json'), { written: new Date().toISOString().slice(0, 10), props, proposed, unused, unlisted });
}
