import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT, inProject, studioUrl } from '../config.mjs';
import { flag, need, numberAs, readCommand } from './cli.mjs';
import { CLOCK_FLAG, MOMENT_FLAG, clockOf } from './clock.mjs';
import { shoot } from './shoot.mjs';
import { assetAt, catalogueAt } from '../engine/catalogue/files.mjs';
import { assetNoteLines } from '../pages/feedback/lines.mjs';
import { whereLines } from './inPlace.mjs';
import { assetsUnder } from '../engine/scene/disk.mjs';
import { codeKindOf } from '../engine/catalogue/source.mjs';
import { stagedQuery } from '../engine/catalogue/stage.js';

const DESIGN = PROJECT.content;
const CONTENT = inProject(PROJECT, DESIGN);
const PAGE = `${studioUrl(PROJECT)}pages/props/`;
const READY = 'propsReady';
const FACTS = 'propsFacts';
const VIEWS = ['front', 'back', 'side', 'close', 'top', 'own'];
const DEFAULT_VIEWS = ['front', 'back', 'side', 'close'];
const LEVEL_VIEWS = ['front', 'close'];
const LEVELS = [0, 1, 2, 3];
const SIZE = 384;
const TIMEOUT_MS = 180000;

const PROP_SHOT = {
  name: 'prop-shot',
  usage: `usage: studio prop-shot <id> [--variant <key>] [<id> [--variant <key>]]... [flags]
       studio prop-shot --in <node path> [flags]
  <id>  an asset of the catalogue (<content>/catalogue/<id>.json, with a size of three numbers)`,
  flags: [
    flag('--in <path>', 'every asset placed in that node and the places under it, after the ids given; the sheet is named after the node'),
    flag('--variant <key>', 'the variant of the id before it', { take: (options, key) => { if (!options.args.length) throw new Error('follows an id'); (options.variants ??= {})[options.args.length - 1] = key; } }),
    flag('--view <view>', `${VIEWS.join(', ')}, repeatable (default: ${DEFAULT_VIEWS.join(', ')}; with --lods ${LEVEL_VIEWS.join(', ')})`, { key: 'views', many: true, as: (view) => need(view, (v) => VIEWS.includes(v), `takes ${VIEWS.join(', ')}`) }),
    flag('--size <pixels>', 'pixels per square cell', { default: String(SIZE), as: numberAs('takes whole pixels, at least 64', (n) => Number.isInteger(n) && n >= 64) }),
    flag('--name <group>', 'the sheet written, <out>/shots/props-<group>.png (default the first id)'),
    flag('--compare', "stand-in and model side by side when <content>/assets/<id>.glb exists (the page's default)", { set: true }),
    flag('--no-compare', 'the stand-in alone', { key: 'compare', set: false }),
    flag('--model', 'the model alone, at full detail, when <content>/assets/<id>.glb exists'),
    flag('--profile <name>', 'draws with a rendering profile of studio/engine/render/profiles, such as full for the scene page\'s look (default: the page\'s studio light)'),
    flag('--camera <yaw,pitch,distance,x,y,z>', 'one more view from that camera (degrees, metres, the point looked at), repeatable: close-ups of joints and materials', { key: 'cameras', many: true, as: (text) => need(text.split(',').map(Number), (n) => n.length === 6 && n.every(Number.isFinite), 'takes six numbers: yaw,pitch,distance,x,y,z') }),
    flag('--walk <x,z,feet,heading,pitch>', 'one more view at eye height, standing as the walk mode does (?walk=: metres, degrees, heading 0 looks to -z), repeatable', { key: 'walks', many: true, as: (text) => need(text, (t) => t.split(',').length === 5 && t.split(',').every((n) => Number.isFinite(Number(n))), 'takes five numbers: x,z,feet,heading,pitch') }),
    flag('--seed <n>', 'the seed given to every seeded asset built by the prop source (?seed=)', { as: numberAs('takes a whole number from 1', (n) => Number.isInteger(n) && n >= 1) }),
    flag('--grid', 'the variations: for a seeded asset its seed and the eight after it, in a 3 by 3 grid (?grid=1)'),
    flag('--specimens', 'each id given and, below it, a row for every catalogue variant of it (records whose variant.of is that id); with --grid each row also shows its own variations'),
    flag('--lods',"the model's levels of detail 0 to 3 alone, side by side for each view, from <out>/baked/ (studio bake)"),
    CLOCK_FLAG,
    MOMENT_FLAG,
  ],
  notes: 'writes one sheet to <out>/shots/<name>.png: one row per asset, its concept crop first, then the views',
  check: (options) => {
    if (options.in !== undefined) Object.assign(options, { args: [...new Set([...options.args, ...assetsUnder(options.in)])], name: options.name ?? options.in.replace(/\//g, '-') });
    if (!options.args.length) throw new Error(options.in ? 'the node holds no prop' : 'give an asset id, or --in <node path>');
    if (options.specimens) {
      if (options.variants) throw new Error('--specimens shows every variant: not with --variant');
      const records = [...catalogueAt(DESIGN)];
      options.args = options.args.flatMap((id) => [id, ...records.filter((asset) => asset.variant?.of === id).map((asset) => asset.id).sort()]);
    }
    const assets = options.args.map((id, k) => ({ id, ...(options.variants?.[k] && { variant: options.variants[k] }) }));
    if (options.model && options.compare !== undefined) throw new Error('--model and --compare or --no-compare exclude each other');
    return { ...options, assets, compare: options.compare ?? null, lods: options.lods ?? false, model: options.model ?? false, profile: options.profile ?? null, views: options.views ?? (options.lods ? LEVEL_VIEWS : DEFAULT_VIEWS) };
  },
};

function shotAsset(id) {
  if (codeKindOf(id)) return { asset: assetAt(DESIGN, id), code: codeKindOf(id), modelSize: null };
  const asset = assetAt(DESIGN, id);
  if (!asset) throw new Error(`${id} is not in the catalogue: no ${CONTENT}/catalogue/${id}.json in ${PROJECT.root}`);
  if (!asset.size) throw new Error(`${CONTENT}/catalogue/${id}.json has no size of three positive numbers (length, depth, height in metres)`);
  return { asset, modelSize: asset.drawnModelSize ?? assetAt(PROJECT.mainContent, id)?.drawnModelSize ?? null };
}

function conceptPicture({ asset }) {
  return asset?.concept ? { image: `${CONTENT}/${asset.concept.image}`, crop: asset.concept.crop } : {};
}

const AXES = ['length', 'depth', 'height'];
const FILLS_AT_LEAST = 0.7;

function fillLine(id, { asset, code, modelSize: model }) {
  if (code) return `${id}  built in code by the prop source (kind ${code.kind}${code.seeded ? ', seeded' : ''})`;
  const box = asset.size;
  if (asset.status === 'made') return `${id}  made by the maker ${asset.maker} at bake time, to the size of its record`;
  if (!model) return `${id}  no model size in its catalogue file: run the intake`;
  const shares = box.map((v, a) => model[a] / v);
  const largest = box.indexOf(Math.max(...box));
  const text = shares.map((share, a) => `${Math.round(share * 100)}% ${AXES[a]}`).join(', ');
  const under = shares[largest] < FILLS_AT_LEAST ? `  UNDER ${Math.round(FILLS_AT_LEAST * 100)}% on its largest axis (${AXES[largest]}): the model is much smaller than its box` : '';
  return `${id}  fills its box: ${text}${under}`;
}

function queryOf(asset, view, compare, level = null, options = {}) {
  const query = new URLSearchParams({ id: asset.id });
  if (asset.variant) query.set('v', asset.variant);
  if (options.seed) query.set('seed', String(options.seed));
  if (options.grid) query.set('grid', '1');
  query.set('shot', '1');
  query.set('view', view);
  if (compare !== null) query.set('compare', compare ? '1' : '0');
  if (options.model) query.set('model', '1');
  if (options.profile) query.set('profile', options.profile);
  if (level !== null) query.set('lod', String(level));
  return stagedQuery(query, codeKindOf(asset.id)?.stage).toString();
}

function cameraQuery(asset, [yaw, pitch, distance, ...target], options) {
  const query = new URLSearchParams(queryOf(asset, 'front', options.compare, null, options));
  query.delete('view');
  for (const [key, value] of Object.entries({ yaw, pitch, dist: distance, target: target.join(',') })) query.set(key, String(value));
  return query.toString();
}

function walkQuery(asset, standing, options) {
  const query = new URLSearchParams(queryOf(asset, 'front', options.compare, null, options));
  query.delete('view');
  query.set('walk', standing);
  return query.toString();
}

const levelViews = (asset, options) => options.views.flatMap((view) => LEVELS.map((level) => ({ name: `${asset.id} level ${level} ${view}`, query: queryOf(asset, view, true, level, options) })));

function propRequest(options, notes) {
  const views = options.assets.flatMap((asset) => (options.lods ? levelViews(asset, options) : [
    { name: `${asset.id} concept`, picture: true, ...conceptPicture(notes.get(asset.id)) },
    ...options.views.map((view) => ({ name: `${asset.id} ${view}`, query: queryOf(asset, view, options.compare, null, options) })),
    ...(options.cameras ?? []).map((camera, k) => ({ name: `${asset.id} camera ${k + 1}`, query: cameraQuery(asset, camera, options) })),
    ...(options.walks ?? []).map((standing, k) => ({ name: `${asset.id} walk ${k + 1}`, query: walkQuery(asset, standing, options) })),
  ]));
  return {
    root: PROJECT.root,
    path: PAGE,
    views,
    size: { width: options.size, height: options.size },
    columns: options.lods ? options.views.length * LEVELS.length : options.views.length + (options.cameras?.length ?? 0) + (options.walks?.length ?? 0) + 1,
    ready: READY,
    facts: FACTS,
    sheet: `props-${options.name ?? options.assets[0].id}${options.lods ? '-levels' : ''}`,
    clock: clockOf({ clock: options.clock, moment: options.moment }),
    timeoutMs: TIMEOUT_MS * options.assets.length,
  };
}

const metres = (v) => (Math.abs(v) < 10 ? v.toFixed(2) : v.toFixed(1));
const sizeText = (s) => (s ? `${metres(s.length)} x ${metres(s.depth)} x ${metres(s.height)} m` : 'no size');
const count = (n) => Number(n ?? 0).toLocaleString('en-GB');

function assetLine(asset, facts) {
  if (!facts) return `${asset.id}  not shot`;
  if (facts.id !== asset.id) return `${asset.id}  NOT FOUND: the page showed ${facts.id} instead; this sheet is not ${asset.id}`;
  const parts = [`${facts.id}${facts.variant?.key ? ` [${facts.variant.key}]` : ''}`, `${facts.code ? 'built in code' : 'stand-in'} ${sizeText(facts.size)}, ${count(facts.triangles)} triangles, ${facts.drawCalls} draw calls`];
  if (facts.model) parts.push(`model ${sizeText(facts.model.size)}, ${count(facts.model.triangles)} triangles, ${facts.model.drawCalls} draw calls${Number.isFinite(facts.model.bytes) ? ` (${(facts.model.bytes / 1048576).toFixed(1)} MB)` : ` (${facts.model.file})`}`);
  parts.push(facts.mode);
  if (facts.built) parts.push(Object.entries(facts.built).map(([term, value]) => `${term} ${typeof value === 'object' ? JSON.stringify(value) : value}`).join(', '));
  if (facts.proposal) parts.push(`proposal ${facts.proposal.file}${facts.proposal.error ? ` DOES NOT LOAD: ${facts.proposal.error}` : ''}`);
  if (facts.model?.facts?.length) parts.push(facts.model.facts.join(' '));
  if (facts.warnings?.length) parts.push(`WARNINGS ${facts.warnings.join('; ')}`);
  return parts.join('  ');
}

function levelsLine(asset, shots) {
  const triangles = LEVELS.map((level) => shots.find((view) => view.name.startsWith(`${asset.id} level ${level} `))?.facts?.model?.triangles);
  if (triangles.every((t) => t === undefined)) return `${asset.id}  no levels shown: run studio bake, or the asset has no model`;
  return `${asset.id}  levels ${triangles.map((t, level) => `${level}: ${t === undefined ? 'not shown' : count(t)}`).join(', ')} triangles`;
}

function placedLine(id) {
  try {
    return `${whereLines(id)[0].replace(/:$/, '')} (studio look --asset ${id} shoots them)`;
  } catch (error) {
    return `${id}  copies not known: ${error.message}`;
  }
}

export async function propShot(options, log = console.log) {
  const began = Date.now();
  const notes = new Map(options.assets.map((asset) => [asset.id, shotAsset(asset.id)]));
  const request = propRequest(options, notes);
  const reply = await shoot(request);
  const shots = reply.views.filter((view) => !view.picture);
  const missed = [];
  options.assets.forEach((asset) => {
    if (options.lods) log(levelsLine(asset, shots));
    const facts = shots.find((view) => view.name.startsWith(`${asset.id} `))?.facts;
    log(assetLine(asset, facts));
    if (facts && facts.id !== asset.id) missed.push(`${asset.id} (the page showed ${facts.id})`);
    else if (facts) log(fillLine(asset.id, notes.get(asset.id)));
    log(placedLine(asset.id));
    for (const line of assetNoteLines(asset.id)) log(line);
  });
  if (reply.errors.length) throw new Error(reply.errors.join(' | '));
  if (missed.length) throw new Error(`the props page does not know ${missed.join(', ')}: its catalogue file may not read, or the page lists it under another id`);
  log(`sheet ${relative(process.cwd(), reply.sheet).split('\\').join('/')}  (${options.assets.length} assets, ${((Date.now() - began) / 1000).toFixed(1)} s)`);
  return reply.sheet;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  propShot(readCommand(PROP_SHOT)).catch((error) => {
    console.error(`prop-shot: ${error.message}`);
    process.exit(1);
  });
}
