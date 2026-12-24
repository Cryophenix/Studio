import { copyFileSync, existsSync, unlinkSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPicture } from './lighten.mjs';
import { GAP, SHEET_BACKGROUND, blank, captioned, crop, fit, paste, picturesSheet, readPng, writePng } from './png.mjs';
import { compare } from './same.mjs';
import { WORKTREE_VIEWS } from './service.mjs';
import { PROJECT, isNever } from '../config.mjs';
import { atRef, planLines as refLines, refPlan } from './atRef.mjs';
import { askService, serviceStatus } from './browser.mjs';
import { chromePlan, planLines } from './chrome.mjs';
import { CLOCK_FLAG, MOMENT_FLAG, SEED_FLAG, clockOf, clockWords } from './clock.mjs';
import { fileName } from './files.mjs';
import { lookPages, wantsPageJob } from './pageShots.mjs';
import { flag, millisecondsOf, need, numberAs, readCommand } from './cli.mjs';
import { LIVE, TIER_FLAG, placeQuery, shootSheets, shotAspect } from './sheets.mjs';
import { ASSET_VIEW, PAGE_VIEW, cameraLines, liveViews, pageView, placeNamed, saveView } from './views.mjs';
import { whereLines } from './inPlace.mjs';
import { assetNoteLines } from '../pages/feedback/lines.mjs';
import { assetAt } from '../engine/catalogue/files.mjs';

const ANY_TIER = /\btier=\w+/;
const OTHER_TIER = 'tier=weak';

export function viewsOfScene(options) {
  if (options.scene !== undefined) options.scene = placeNamed(options.scene);
  if (options.args.length) return options.args;
  return options.scene !== undefined ? [options.scene] : [];
}

export const ISOLATE_FLAG = flag('--isolate', "loads only each view's place: the node its camera hangs under (--scene for raw views), everything under it and the nodes it sees, with their props (?node=<path>); without it the page loads the view's whole scene");

const LOOK = {
  name: 'look',
  usage: `usage: studio look <view>... [flags]
       studio look --save "<place path>/<name>" x,y,level,heading,pitch[,lens] [--note "<words>"] [--replace]
       studio look --tree [<path>]
       studio look --queue | --cancel <sheet name>|mine
  <view>  a camera by its path: the node path of its place, then its name (yard/court/the-table),
          the end of a path, or any part of a camera's name, case ignored; a place's path takes its own cameras, <path>/* every camera under it
          x,y,level,heading,pitch[,lens] as the live page's address takes it (plan metres, degrees, 0 = north, negative pitch looks down, lens the vertical field of view, 65 when left out), in --scene or the showroom
          page:<path>[?query][#hash] any page as it opens, the Studio's panels hidden when the page has no pages entry, else the elements its entry's interface selectors pick;
          <path> starts with a project page's name (pages in studio.config.mjs), a Studio page's folder, or is a path from the project's root;
          page: alone is the start page; a page listed in never is refused
          static:<folder>[/<page>] a built site as plain files, a folder its root (a page file: the highest folder above it with an index.html), nothing compiled (ready when loaded, or --ready)
          file:<path> one file as the browser opens it, such as an SVG picture
          asset:<ID> as --asset <ID>`,
  flags: [
    flag('--size <WxH>', 'pixels of one view (default: the width of one column of a 1600 px sheet, 8 by 5)', { as: (text) => text.split('x').map(Number) }),
    flag('--columns <n>', 'views per row (default 3)', { as: Number }),
    flag('--per <views>', 'views per sheet: more views than that are written as <name>-1.png, <name>-2.png ... (default: all on one sheet in the main checkout, 12 in a worktree, which the shot service holds to)', { as: numberAs('takes a whole number of views', (n) => Number.isInteger(n) && n > 0) }),
    flag('--name <name>', 'the sheet written, <out>/shots/<name>.png (default from the first view)'),
    flag('--timeout <seconds>', 'seconds one sheet may take before the look gives up and names the step it was at (default 90, or LOOK_TIMEOUT_MS; a first failure is tried once more by itself; the shot service gives a job from a worktree what it asks, at least 240 s, and no job more than 600 s)', { key: 'timeoutMs', as: millisecondsOf }),
    flag('--asset <ID>', 'an asset of the catalogue where the scenes place it: says how many copies stand where, prints the notes about it that wait in the inbox, then shoots copies close and in their setting'),
    flag('--sites <n>', 'with --asset, how many copies are shot', { default: '2', as: numberAs('takes a whole number of groups', (n) => Number.isInteger(n) && n > 0) }),
    flag('--near <x,y>', 'with --asset, the copies nearest that plan point', { as: (text) => need(text.split(',').map(Number), (at) => at.length === 2 && at.every(Number.isFinite), 'takes x,y in plan metres') }),
    flag('--scene <path>', 'a scene of the content\'s scenes, or a place in one by its node path, that the raw views and --asset look in; alone, its cameras'),
    ISOLATE_FLAG,
    TIER_FLAG,
    flag('--fresh', "loads the page afresh, whatever the shot service keeps for this checkout: the last pictures before landing use it"),
    flag('--keep', 'for a page: view, leaves the page open in the shot service and shoots on it again while its address, size and files stay the same, with no load; only for steps that leave nothing behind, such as a jump to a frame'),
    flag('--map <words>', "on a page whose map brings its own drawing (window.studioMap), the map's own words, set before the pictures (ages=...&figures&fold=0.4); without it the map is at rest"),
    flag('--twice', 'loads the page in the light tier, then shoots each sheet twice on that kept page and fails with the count of pixels that differ; the second sheet is kept as <name>-again.png only when they differ'),
    flag('--save <path>', 'writes one camera (the same five numbers look takes) instead of shooting: its path is the node path of an existing place, and its name last'),
    flag('--tree', 'prints the tree of places and their cameras (or the part under a path) instead of shooting'),
    flag('--note <words>', 'with --save, a note kept with the view'),
    flag('--replace', 'with --save, overwrites the camera at that path'),
    flag('--queue', 'prints what the shot service is running and what waits, with seconds'),
    flag('--cancel <sheet|mine>', 'drops one sheet (by the name it is written under) or every sheet of this checkout (mine)'),
    flag('--view <name>', "a named view of a project page (pages.<name>.views in studio.config.mjs), repeatable; default every view the page names", { many: true }),
    flag('--query <query>', "words added to the page's address after its base query and the view's own (a=1&b=2)"),
    flag('--ready <signal>', "when the page is ready, in place of its pages entry's ready: a window word (drawnFrames), body.<class>, gone <selector>, or any expression of the page"),
    flag('--interface', "keeps the page's whole interface in the picture, for a page: view"),
    flag('--plain', 'one unlabelled full-size picture per view (or per shoot step) into --out, no sheet'),
    flag('--out <folder>', 'where --plain and --frames write their pictures (default <out>/shots/<name>/), or where the sheet is written (default <out>/shots/); made when missing'),
    flag('--steps <file.json>', 'plays the page before shooting: a JSON list of steps (press, hold, click, wait, eval, time, shoot, frames; format in tools/steps.mjs), on each view'),
    flag('--frames <n>', 'n numbered pictures 00000.png on, one every --every ms, into --out, for a video tool to join', { as: numberAs('takes a whole number of frames', (n) => Number.isInteger(n) && n > 0) }),
    flag('--every <ms>', 'milliseconds between two --frames (default 41.7, 24 a second); with the page\'s frame hook, the time each frame steps', { as: numberAs('takes milliseconds', (n) => n > 0) }),
    flag('--video <file>', 'joins the --frames into a video with ffmpeg when the machine has it, else says where the frames are'),
    flag('--at <git ref>', 'shoots the same views again from another commit (a temporary worktree of the project, removed after), then says how many pixels differ'),
    flag('--beside <other>', 'one picture, <name>-beside.png: the sheet as asked on the left, on the right the same sheet from at:<git ref>, of another view (asset:<ID>, a camera path, page:...) with the same flags, or a picture file:<path>[#x,y,w,h] (PNG, JPEG or WebP, cropped, fitted to the sheet\'s height)'),
    CLOCK_FLAG,
    MOMENT_FLAG,
    SEED_FLAG,
    flag('--gpu', 'draws on the graphics card instead of in software (default shots.gpu in studio.config.mjs); studio shots gpu says what card the browser reports'),
    flag('--software', 'draws without the graphics card whatever the config says: the same picture on every machine, for a comparison while the card is busy or hot; much slower'),
    flag('--headed', 'opens a visible window instead of a hidden one'),
    flag('--keep-going', "prints the page's errors and warnings instead of failing on its first error"),
    flag('--dry-run', 'prints the browser command, the addresses, the ready signal and the steps, and shoots nothing'),
  ],
  notes: 'writes one contact sheet to <out>/shots/<name>.png; a project page with a pages entry in studio.config.mjs, and any --view, --query, --plain, --steps or --frames, goes through the page path: its own ready signal, views and base query',
  check: checkLook,
};

function checkLook(options) {
  if (options.software && options.gpu) throw new Error('--software and --gpu ask for opposite things');
  if (options.software) options.gpu = false;
  if (options.queue || options.cancel !== undefined || options.tree) return options;
  if (options.save !== undefined) {
    if (options.args.length !== 1) throw new Error('--save "<path>" takes one x,y,level,heading,pitch[,lens]');
    return { ...options, numbers: options.args[0] };
  }
  if (options.asset !== undefined && !assetAt(PROJECT.content, options.asset)) throw new Error(`--asset: no catalogue/${options.asset}.json in the content folder`);
  options.views = options.asset !== undefined ? [...options.args, `${ASSET_VIEW}${options.asset}`] : viewsOfScene(options);
  if (!options.views.length) throw new Error('give a view');
  if (options.beside !== undefined) {
    if (options.at || options.twice || options.plain || options.frames) throw new Error('--beside makes one picture of two sheets: not with --at, --twice, --plain or --frames');
    if (options.beside.startsWith(BESIDE_FILE)) besideFile(options.beside);
  }
  return options;
}

const BESIDE_AT = 'at:';
const BESIDE_FILE = 'file:';

function besideFile(other) {
  const [path, area] = other.slice(BESIDE_FILE.length).split(/#(.*)/s);
  const box = area === undefined ? null : area.split(',').map(Number);
  if (box && (box.length !== 4 || !box.every((n) => Number.isInteger(n) && n >= 0) || !box[2] || !box[3])) throw new Error(`--beside ${other}: the crop after # takes x,y,w,h in whole pixels`);
  if (!existsSync(resolve(path))) throw new Error(`--beside ${other}: no picture ${resolve(path)}`);
  return { path: resolve(path), box };
}

function byHeight(sheet, picture, names) {
  const fitted = fit(picture, Math.max(1, Math.round((picture.width * sheet.height) / picture.height)), sheet.height);
  const left = captioned(sheet, names[0]), right = captioned(fitted, names[1]);
  const out = blank(left.width + GAP + right.width, left.height, SHEET_BACKGROUND);
  paste(out, left, 0, 0);
  paste(out, right, left.width + GAP, 0);
  return out;
}

async function lookBesideFile(options, log) {
  const { path, box } = besideFile(options.beside);
  const whole = await readPicture(path);
  const picture = box ? crop(whole, box[0], box[1], Math.min(box[2], whole.width - box[0]), Math.min(box[3], whole.height - box[1])) : whole;
  const sheets = wantsPageJob(options) ? (await lookPages({ ...options, beside: undefined }, log)).map((done) => done.sheet) : await lookHere(options, log);
  return sheets.map((sheet) => {
    const file = sheet.replace(/\.png$/, '-beside.png');
    writePng(file, byHeight(readPng(sheet), picture, [options.views.join(' '), basename(path)]));
    unlinkSync(sheet);
    log(`beside: ${file}`);
    return file;
  });
}

function besideOptions(options, other) {
  if (other.startsWith(BESIDE_AT)) return { label: other, options, at: other.slice(BESIDE_AT.length) };
  return { label: other, options: { ...options, asset: undefined, views: [other] } };
}

async function lookBeside(options, log) {
  const left = await lookHere(options, log);
  const right = besideOptions({ ...options, beside: undefined, name: `${options.name ?? basename(left[0], '.png')}-other` }, options.beside);
  const shootRight = (root) => lookHere({ ...right.options, ...(root && { root }) }, log);
  const others = right.at ? await atRef(right.at, async (root) => (await shootRight(root)).map((file) => {
    const kept = join(PROJECT.shots, basename(file));
    copyFileSync(file, kept);
    return kept;
  }), log) : await shootRight(null);
  const leftLabel = options.asset ? `asset:${options.asset}` : options.views.join(' ');
  return left.map((sheet, k) => {
    const file = sheet.replace(/\.png$/, '-beside.png');
    writePng(file, picturesSheet([readPng(sheet), ...(others[k] ? [readPng(others[k])] : [])], { labels: [leftLabel, right.label] }));
    for (const half of [sheet, others[k]].filter(Boolean)) unlinkSync(half);
    log(`beside: ${file}`);
    return file;
  });
}

function shotViews(specs, aspect, options) {
  const { scene, sites, near, isolate } = options;
  return specs.flatMap((spec) => {
    if (!spec.startsWith(PAGE_VIEW)) return liveViews([spec], { aspect, scene, sites, near, isolate }).map((view) => ({ name: view.name, path: LIVE, hash: view.hash, query: placeQuery(view.node, options.tier) }));
    const page = pageView(spec);
    if (isNever(PROJECT, page.path)) throw new Error(`${page.path} is a page no tool opens (never in studio.config.mjs)`);
    return [page];
  });
}

export async function look(options, log = console.log) {
  if (options.beside?.startsWith(BESIDE_FILE) && !options.dryRun) return lookBesideFile(options, log);
  if (wantsPageJob(options)) return lookPages(options, log);
  if (options.dryRun) return lookDryRun(options, log);
  if (options.beside !== undefined) return lookBeside(options, log);
  if (!options.at) return lookHere(options, log);
  const sheets = await lookHere(options, log);
  const suffix = `-at-${fileName(options.at, 'ref')}`;
  const then = await atRef(options.at, async (root) => {
    const made = await lookHere({ ...options, root, name: `${options.name ?? basename(sheets[0], '.png')}${suffix}` }, log);
    return made.map((file) => {
      const kept = join(PROJECT.shots, basename(file));
      copyFileSync(file, kept);
      return kept;
    });
  }, log);
  sheets.forEach((sheet, k) => {
    if (!then[k]) return;
    const { beyond, pixels } = compare(readPng(sheet), readPng(then[k]));
    log(`${basename(sheet)} against ${options.at}: ${beyond ? `${beyond} of ${pixels} pixels differ, see ${basename(then[k])}` : 'the same'}`);
  });
  return [...sheets, ...then];
}

function lookDryRun(options, log) {
  const views = shotViews(options.views, shotAspect(options), options);
  log(planLines(chromePlan({ gpu: options.gpu ?? Boolean(PROJECT.config.shots.gpu), headed: Boolean(options.headed), shots: PROJECT.config.shots })).join('\n'));
  for (const view of views) log(`  ${view.name}: /${view.path}${view.query ? `?${view.query}` : ''}${view.hash ? `#${view.hash}` : ''}`);
  log(`  ${clockWords(clockOf(options))}`);
  if (options.at) log(refLines(refPlan(options.at)).join('\n'));
  return [];
}

async function lookHere(options, log) {
  if (options.asset !== undefined) for (const line of [...whereLines(options.asset, options.scene), ...assetNoteLines(options.asset)]) log(line);
  const views = shotViews(options.views, shotAspect(options), options);
  return options.twice ? shootTwice(options, views, log) : shootSheets(options, views, '', log);
}

async function shootTwice(options, views, log) {
  const per = options.per ?? (PROJECT.worktree ? WORKTREE_VIEWS : views.length);
  const name = options.name ?? views[0].name;
  const sheets = [], unsteady = [];
  for (let k = 0; k * per < views.length; k++) {
    const chunk = views.slice(k * per, (k + 1) * per);
    const chunkName = views.length > per ? `${name} ${k + 1}` : name;
    const asked = { ...options, per: chunk.length };
    for (const file of await shootSheets({ ...asked, name: `${chunkName} switch` }, chunk.slice(0, 1).map((view) => ({ ...view, query: view.query?.replace(ANY_TIER, OTHER_TIER) })), '', () => {})) unlinkSync(file);
    const [first] = await shootSheets({ ...asked, name: chunkName }, chunk, '', log);
    const [again] = await shootSheets({ ...asked, name: `${chunkName} again` }, chunk, '', () => {});
    const { beyond, largest } = compare(readPng(first), readPng(again));
    if (beyond) unsteady.push(`${basename(first)}: ${beyond} pixels differ the second time (largest ${largest}), see ${basename(again)}`);
    else unlinkSync(again);
    log(beyond ? `twice: ${beyond} pixels differ` : 'twice: the same both times');
    sheets.push(first);
  }
  if (unsteady.length) throw new Error(unsteady.join(' | '));
  return sheets;
}

async function serviceQueue(options) {
  const status = await serviceStatus();
  if (!status) {
    console.log('no shot service is running');
    process.exit(0);
  }
  if (options.cancel !== undefined) {
    const reply = await askService('/cancel', options.cancel === 'mine' ? { root: PROJECT.root } : { sheet: options.cancel }, 10000);
    console.log(reply.errors ? `look: ${reply.errors.join(' | ')}` : `cancelled: ${reply.cancelled.join(', ') || 'nothing matched'}`);
    process.exit(reply.errors ? 1 : 0);
  }
  const jobs = status.jobs ?? [];
  const line = (job) => `${job.state.padEnd(8)} ${String(job.state === 'waiting' ? job.waitedS : job.runningS).padStart(5)} s${job.limitS ? ` of ${job.limitS}` : ''}  ${job.checkout}  ${job.sheet}${job.at ? `  (${job.at})` : ''}`;
  console.log(jobs.length ? jobs.map(line).join('\n') : 'the shot service is idle: nothing running, nothing waiting');
  for (const page of status.kept ?? []) console.log(`kept     ${page.busy ? 'in use' : `unused ${page.unusedS} s`}  ${page.checkout}  ${page.path}`);
  process.exit(0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = readCommand(LOOK);
  if (options.queue || options.cancel !== undefined) await serviceQueue(options);
  if (options.save !== undefined || options.tree) {
    try {
      console.log(options.tree ? cameraLines(options.args[0]).join('\n') : saveView(options));
    } catch (error) {
      console.error(`look: ${error.message}`);
      process.exit(1);
    }
    process.exit(0);
  }
  look(options).catch((error) => {
    console.error(`look: ${error.message}`);
    process.exit(1);
  });
}
