import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT, inProject, studioUrl } from '../config.mjs';
import { flag, readCommand } from './cli.mjs';
import { GAP, blank, crop, fit, paste, readPng, text, writePng } from './png.mjs';
import { shoot } from './shoot.mjs';
import { LAB, NO_LAB, why } from './why.mjs';

const MOVES = ['rest', 'run', 'slash', 'kneel', 'hit'];
const OWN = 'own';
const SIDES = ['front', 'side', 'back'];
const CELL = { width: 320, height: 400 };
const COMPARED = [['run', 'side'], ['slash', 'side'], ['kneel', 'side'], ['hit', 'side'], ['kneel', 'back']];
const SMALL = { width: 240, height: 300 };
const HEAD = 62;
const INK = [16, 20, 28];

const BENCH = {
  name: 'bench',
  usage: `usage: studio bench <technique>/<model>... | --all | --table | --compare <model> | --why <technique>/<model>...
  shoots one entry of the rig bench (<bench folder>/entries/<technique>/<model>.json, the folder named by bench in studio.config.mjs): five moves from three sides (and the model's own clip when the entry has "own")
  into sheets/<technique>--<model>.png, the measures of every view into results/<technique>--<model>.json, then rewrites RESULTS.md`,
  flags: [
    flag('--all', 'every entry'),
    flag('--table', 'only rewrites RESULTS.md from the entries and results'),
    flag('--why', 'shoots nothing: poses the entries here, without the browser, and prints for each move which bones hold the stretched surface and what is under the floor'),
    flag('--compare <model>', 'only writes sheets/compare--<model>.png: every shot technique on that model side by side, the least stretched on the left'),
  ],
};

const entryIds = () => readdirSync(join(LAB, 'entries'), { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => readdirSync(join(LAB, 'entries', d.name)).filter((f) => f.endsWith('.json')).map((f) => `${d.name}/${f.slice(0, -5)}`)).sort();
const flat = (id) => id.replace('/', '--');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function summary(views) {
  const posed = views.filter((view) => view.move !== 'rest' && !view.error);
  if (!posed.length) return views.find((view) => view.error) ? { error: views.find((view) => view.error).error } : { restOnly: true, unmapped: [], sinks: [] };
  return {
    stretchedShare: Number(Math.max(...posed.map((view) => view.stretchedShare)).toFixed(4)),
    worstStretch: Math.max(...posed.map((view) => view.worstStretch)),
    sinks: posed.filter((view) => view.sinks).map((view) => view.move).filter((move, i, all) => all.indexOf(move) === i),
    unmapped: posed[0].unmapped,
    triangles: posed[0].triangles,
  };
}

async function benchOne(id) {
  const file = join(LAB, 'entries', `${id}.json`);
  if (!existsSync(file)) throw new Error(`no entry ${id}: ${entryIds().join(', ')}`);
  const entry = readJson(file);
  const fits = readJson(join(LAB, 'models.json')).find((model) => model.id === entry.model)?.motions !== null;
  const moves = [...(fits ? MOVES : MOVES.slice(0, 1)), ...(entry.own === undefined ? [] : [OWN])];
  const rows = [];
  const measured = [];
  for (const side of SIDES) {
    const reply = await shoot({
      root: PROJECT.root,
      path: `${studioUrl(PROJECT)}labs/rig-bench/`,
      query: `entry=${id}`,
      views: moves.map((move) => ({ name: `${move} ${side}`, hash: `move=${move}&side=${side}` })),
      size: CELL,
      cell: CELL,
      columns: moves.length,
      ready: 'drawnFrames',
      facts: 'benchFacts',
      hide: '#status{display:none}',
      sheet: `bench-${flat(id)}-${side}`,
      timeoutMs: 240000,
    });
    if (reply.errors.length) throw new Error(reply.errors.join(' | '));
    rows.push(readPng(reply.sheet));
    unlinkSync(reply.sheet);
    measured.push(...reply.views.map((view) => view.facts));
  }
  mkdirSync(join(LAB, 'sheets'), { recursive: true });
  mkdirSync(join(LAB, 'results'), { recursive: true });
  const sheet = join(LAB, 'sheets', `${flat(id)}.png`);
  const whole = blank(Math.max(...rows.map((row) => row.width)), rows.reduce((sum, row) => sum + row.height, 0) + GAP * (rows.length - 1), [16, 20, 28]);
  rows.reduce((y, row) => (paste(whole, row, 0, y), y + row.height + GAP), 0);
  writePng(sheet, whole);
  const result = { entry: id, shotAt: new Date().toISOString().slice(0, 10), summary: summary(measured), views: measured };
  writeFileSync(join(LAB, 'results', `${flat(id)}.json`), `${JSON.stringify(result, null, 1)}\n`);
  const s = result.summary;
  console.log(s.error ? `${id}: ${s.error}` : s.restOnly ? `${id}: rest only` : `${id}: stretched ${(s.stretchedShare * 100).toFixed(2)} % at worst, worst edge x${s.worstStretch}${s.sinks.length ? `, sinks in ${s.sinks.join(' ')}` : ''}${s.unmapped.length ? `, unmapped ${s.unmapped.join(' ')}` : ''}`);
  console.log(`sheet ${inProject(PROJECT, sheet)}`);
}

function table() {
  const rows = entryIds().map((id) => {
    const entry = readJson(join(LAB, 'entries', `${id}.json`));
    const resultFile = join(LAB, 'results', `${flat(id)}.json`);
    const s = existsSync(resultFile) ? readJson(resultFile).summary : null;
    const measured = entry.failed ? `no rig: ${entry.failed.replace(/\|/g, '/')}` : !s ? 'not shot' : s.error ? `error: ${s.error}` : s.restOnly ? 'rest only: the moves do not fit this body' : `${(s.stretchedShare * 100).toFixed(2)} % / x${s.worstStretch}${s.sinks.length ? ` / sinks: ${s.sinks.join(' ')}` : ''}${s.unmapped.length ? ` / unmapped: ${s.unmapped.length}` : ''}`;
    const [technique, model] = id.split('/');
    return `| ${technique} | ${model} | ${entry.score ?? ''} | ${measured} | ${entry.minutes ?? ''} | ${entry.cost ?? ''} | ${entry.alone === true ? 'yes' : entry.alone === false ? 'no' : ''} | [sheet](sheets/${flat(id)}.png) | ${(entry.notes ?? '').replace(/\|/g, '/')} |`;
  });
  const text = ['# Rig bench results', '', 'Written by `studio bench` from `entries/` and `results/`; do not edit by hand. Score: the user\'s, 1 to 5, set in the entry. Measured: the worst share of stretched triangles over the posed views / the worst edge stretch.', '', '| Technique | Model | Score | Measured | Minutes by hand | Cost | Agent alone | Sheet | Notes |', '|---|---|---|---|---|---|---|---|---|', ...rows, ''].join('\n');
  writeFileSync(join(LAB, 'RESULTS.md'), text);
  console.log(`RESULTS.md: ${rows.length} entries`);
}

function compare(model) {
  const lines = entryIds()
    .filter((id) => id.endsWith(`/${model}`))
    .map((id) => ({ id, sheet: join(LAB, 'sheets', `${flat(id)}.png`), result: join(LAB, 'results', `${flat(id)}.json`) }))
    .filter((line) => existsSync(line.sheet) && existsSync(line.result))
    .map((line) => ({ ...line, s: readJson(line.result).summary }))
    .filter((line) => line.s.stretchedShare !== undefined)
    .sort((a, b) => a.s.stretchedShare - b.s.stretchedShare);
  if (!lines.length) throw new Error(`no shot entry on ${model}`);
  const whole = blank(lines.length * (SMALL.width + GAP) - GAP, HEAD + COMPARED.length * (SMALL.height + GAP), INK);
  lines.forEach((line, column) => {
    const x = column * (SMALL.width + GAP);
    const sheet = readPng(line.sheet);
    text(whole, x + 6, 6, line.id.split('/')[0], 2, [255, 255, 255]);
    text(whole, x + 6, 26, `${(line.s.stretchedShare * 100).toFixed(2)} % / x${line.s.worstStretch}`, 2, [255, 214, 120]);
    text(whole, x + 6, 48, line.s.sinks.length ? `through the floor: ${line.s.sinks.join(' ')}` : 'nothing through the floor', 1, [200, 208, 220]);
    COMPARED.forEach(([move, side], row) => {
      const cell = crop(sheet, MOVES.indexOf(move) * (CELL.width + GAP), SIDES.indexOf(side) * (CELL.height + GAP), CELL.width, CELL.height);
      paste(whole, fit(cell, SMALL.width, SMALL.height), x, HEAD + GAP + row * (SMALL.height + GAP));
    });
  });
  const out = join(LAB, 'sheets', `compare--${model}.png`);
  writePng(out, whole);
  console.log(`${inProject(PROJECT, out)}: ${lines.map((line) => line.id.split('/')[0]).join(', ')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = readCommand(BENCH);
  if (!LAB) throw new Error(NO_LAB);
  if (options.compare) {
    compare(options.compare);
    process.exit(0);
  }
  if (options.why) {
    for (const id of options.args) await why(id, MOVES.slice(1));
    process.exit(0);
  }
  if (!options.table) {
    const ids = options.all ? entryIds().filter((id) => !readJson(join(LAB, 'entries', `${id}.json`)).failed) : options.args;
    if (!ids.length) throw new Error('name an entry, or --all');
    for (const id of ids) await benchOne(id);
  }
  table();
  process.exit(0);
}
