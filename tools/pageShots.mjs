import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { PROJECT, inProject, isNever } from '../config.mjs';
import { atRef, planLines as refLines, refPlan } from './atRef.mjs';
import { chromePlan, drawnInSoftware, planLines } from './chrome.mjs';
import { clockOf, clockWords } from './clock.mjs';
import { fileName } from './files.mjs';
import { joinQuery } from './query.mjs';
import { GAP, contactSheet, decodePng, fit, label, readPng, writePng } from './png.mjs';
import { compare } from './same.mjs';
import { PAGE_TIMEOUT_MS, shoot } from './shoot.mjs';
import { failureOf, saidOf, signalsOf } from '../engine/shared/signals.mjs';
import { checkSteps, framesAsSteps } from './steps.mjs';
import { PAGE_VIEW, hiddenUi, pageView } from './views.mjs';
import { STATIC_READY, isStaticView, staticView } from './staticFiles.mjs';

const DEFAULT_SIZE = [1280, 800];
export const shownPath = (file) => (relative(process.cwd(), file).startsWith('..') ? file : relative(process.cwd(), file));
const SHEET_WIDTH = 1600;
const COLUMNS = 3;
const PLAIN_FLAGS = ['plain', 'steps', 'frames', 'view', 'query', 'video', 'out', 'ready', 'interface'];

export function pageEntryOf(spec) {
  if (!spec.startsWith(PAGE_VIEW)) return null;
  const path = spec.slice(PAGE_VIEW.length).split(/[?#]/)[0].replace(/^\/+/, '');
  const name = path.split('/')[0];
  const entry = PROJECT.config.pages[name];
  if (entry?.folder) return { name, ...entry };
  const holding = Object.entries(PROJECT.pageFolders).filter(([, folder]) => {
    const inside = inProject(PROJECT, folder);
    return inside !== '' && path.startsWith(`${inside}/`) && extname(path) === '.html';
  }).sort((a, b) => b[1].length - a[1].length)[0];
  return holding ? { name: holding[0], ...PROJECT.config.pages[holding[0]], held: true } : null;
}

export const wantsPageJob = (options) => PLAIN_FLAGS.some((key) => options[key] !== undefined && options[key] !== false) || options.views.some((spec) => isStaticView(spec) || (spec.startsWith(PAGE_VIEW) && pageEntryOf(spec)));

const sizeOf = (options, entry) => {
  const dpr = options.dpr ?? 1;
  if (options.size) return { width: options.size[0], height: options.size[1] || Math.round(options.size[0] * 0.625), dpr };
  const [width, height] = entry?.size ? entry.size.split('x').map(Number) : DEFAULT_SIZE;
  return { width, height, dpr };
};

function viewsOf(entry, spec, options, root) {
  const asked = isStaticView(spec) ? staticView(spec, root) : pageView(spec);
  const named = entry?.views ?? {};
  const picked = options.view ?? Object.keys(named);
  const unknown = picked.filter((name) => !(name in named));
  if (unknown.length) throw new Error(`--view ${unknown.join(', ')}: ${entry ? `the page ${entry.name} names the views ${Object.keys(named).join(', ') || 'none'} (pages.${entry.name}.views in studio.config.mjs)` : 'only a project page named in studio.config.mjs has named views'}`);
  const views = picked.length ? picked.map((name) => ({ name, query: named[name] })) : [{ name: fileName(entry && !entry.held ? entry.name : asked.name, 'page'), query: '' }];
  return { asked, views };
}

export function pageRequest(spec, options, root = PROJECT.root) {
  const entry = pageEntryOf(spec);
  const { asked, views } = viewsOf(entry, spec, options, root);
  if (isNever(PROJECT, asked.path)) throw new Error(`${asked.path} is a page no tool opens (never in studio.config.mjs)`);
  const steps = options.steps ? checkSteps(JSON.parse(readFileSync(resolve(options.steps), 'utf8'))) : options.frames ? framesAsSteps(options.frames, options.every ?? 1000 / 24) : null;
  const sheet = options.name ? fileName(options.name, 'page') : fileName(`${entry && !entry.held ? entry.name : asked.name}${options.view?.length === 1 ? ` ${options.view[0]}` : ''}`, 'page');
  const out = options.plain || options.frames ? (options.out ? resolve(options.out) : join(PROJECT.shots, sheet)) : join(PROJECT.shots, `${sheet}-pictures`);
  return {
    kind: 'page',
    root,
    path: asked.path,
    query: joinQuery(options.noQuery ? '' : entry?.query, asked.query, options.query),
    fragment: asked.hash,
    views,
    size: sizeOf(options, entry),
    ready: signalsOf(options.ready ?? entry?.ready ?? (isStaticView(spec) ? STATIC_READY : undefined)),
    failed: failureOf(entry?.failed),
    hide: options.interface || (entry && !entry.interface) ? '' : hiddenUi(entry ? entry.interface : asked.interface),
    hooks: entry?.hooks ?? {},
    steps,
    frameHook: steps?.some((step) => step.action === 'frames') ? entry?.hooks?.frame ?? null : null,
    clock: clockOf(options),
    out,
    sheet,
    tolerant: Boolean(options.keepGoing),
    keep: Boolean(options.keep),
    fresh: Boolean(options.fresh),
    browser: { gpu: options.gpu ?? Boolean(PROJECT.config.shots.gpu), headed: Boolean(options.headed), unpaced: false },
    timeoutMs: options.timeoutMs ?? PAGE_TIMEOUT_MS,
  };
}

export function requestLines(request) {
  const plan = chromePlan({ ...request.browser, shots: PROJECT.config.shots });
  const address = (view) => `/${request.path.replace(/^\/+/, '')}${joinQuery(request.query, view.query) ? `?${joinQuery(request.query, view.query)}` : ''}${request.fragment ? `#${request.fragment}` : ''}`;
  return [
    ...planLines(plan),
    `page /${request.path} at ${request.size.width}x${request.size.height}${request.size.dpr !== 1 ? ` at device scale ${request.size.dpr}` : ''}, ready when ${saidOf(request.ready)}${request.failed ? `, failed when ${saidOf(request.failed.when)}${request.failed.why ? ` (why: ${request.failed.why})` : ''}` : ''}`,
    ...request.views.map((view) => `  view ${view.name}: ${address(view)}`),
    ...(request.measure ? [] : [`  ${clockWords(request.clock)}`]),
    ...(request.steps ? ['  then on each view:', ...request.steps.map((step, k) => `    ${k + 1}. ${step.said}${step.action === 'time' ? ` through ${request.hooks.time ?? 'window.studioTime'}(hour)` : ''}`)] : []),
    ...(request.frameHook ? [`  each frame calls ${request.frameHook}(frame, every) before its picture`] : []),
    ...(request.measure ? [] : [`  pictures into ${request.out}`]),
  ];
}

function sheetOf(pictures, out, most = COLUMNS) {
  const images = pictures.map((picture, k) => label(decodePng(readFileSync(picture.file)), `${k + 1} ${picture.name}`));
  const columns = Math.min(most, images.length);
  const width = images.length === 1 ? images[0].width : Math.min(images[0].width, Math.floor((SHEET_WIDTH - GAP * (columns - 1)) / columns));
  const cell = { width, height: Math.round((images[0].height * width) / images[0].width) };
  writePng(out, contactSheet(images.map((image) => fit(image, cell.width, cell.height)), columns, cell));
  return out;
}

function video(options, request, pictures, log) {
  if (!options.video) return;
  if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status !== 0) {
    log(`no ffmpeg on this machine: the frames are in ${request.out}; join them with any video tool (${Math.round(1000 / (options.every ?? 1000 / 24))} frames a second, named 00000.png on)`);
    return;
  }
  const fps = (1000 / (options.every ?? 1000 / 24)).toFixed(3);
  const pattern = join(request.out, `${basename(pictures[0].file).replace(/\d{5}\.png$/, '')}%05d.png`);
  const file = resolve(options.video);
  const run = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', fps, '-i', pattern, '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', file], { stdio: 'inherit' });
  log(run.status === 0 ? `video ${shownPath(file)}` : `ffmpeg failed (${run.status}); the frames stay in ${request.out}`);
}

export async function shootPage(request, options, log = console.log, suffix = '') {
  const reply = await shoot(request);
  for (const warning of reply.warnings ?? []) log(`  page: ${warning}`);
  if (reply.errors?.length) throw new Error(reply.errors.join(' | '));
  if (reply.gpu) log(`drawn by ${reply.gpu.renderer}${drawnInSoftware(reply.gpu.renderer) ? ' (software)' : ''}${reply.chrome ? `; ${reply.chrome}` : ''}`);
  for (const load of reply.loads ?? []) log(load.kept ? `  ${load.name}: on the kept page, no load` : `  ${load.name}: ready ${load.ms} ms after loading began`);
  for (const file of reply.saved ?? []) log(`  saved ${shownPath(file)}`);
  if (options.plain || options.frames) {
    for (const picture of reply.pictures) log(`  ${shownPath(picture.file)}`);
    return { pictures: reply.pictures, sheet: null };
  }
  const sheet = sheetOf(reply.pictures, join(options.out ? resolve(options.out) : PROJECT.shots, `${request.sheet}${suffix}.png`), options.columns);
  for (const picture of reply.pictures) rmSync(picture.file, { force: true });
  if (!reply.saved?.length) rmSync(request.out, { recursive: true, force: true });
  log(`sheet ${relative(process.cwd(), sheet)}  (${reply.pictures.length} pictures, ${(reply.ms / 1000).toFixed(1)} s)`);
  return { pictures: reply.pictures, sheet };
}

export async function lookPages(options, log = console.log) {
  const specs = options.views;
  if (specs.some((spec) => !spec.startsWith(PAGE_VIEW) && !isStaticView(spec))) throw new Error('--view, --query, --plain, --steps, --frames, --out and --video take page:, static: and file: views only');
  if (options.video && !options.frames) throw new Error('--video joins the pictures of --frames');
  const asked = specs.map((spec) => pageRequest(spec, options));
  const shared = (request) => asked.filter((other) => other.sheet === request.sheet).length > 1;
  const requests = asked.map((request, k) => (shared(request) ? { ...request, sheet: `${request.sheet}-${k + 1}`, out: `${request.out}-${k + 1}` } : request));
  if (options.dryRun) {
    for (const request of requests) log(requestLines(request).join('\n'));
    if (options.at) log(refLines(refPlan(options.at)).join('\n'));
    return [];
  }
  const done = [];
  for (const request of requests) {
    const now = await shootPage(request, options, log);
    video(options, request, now.pictures, log);
    if (!options.at) {
      done.push(now);
      continue;
    }
    const suffix = `-at-${fileName(options.at, 'ref')}`;
    const then = await atRef(options.at, (root) => shootPage({ ...request, root, out: `${request.out}${suffix}` }, options, log, suffix), log);
    const pairs = now.sheet ? [[now.sheet, then.sheet]] : now.pictures.map((picture, k) => [picture.file, then.pictures[k]?.file]);
    for (const [a, b] of pairs.filter(([, b]) => b)) {
      const { beyond, pixels } = compare(readPng(a), readPng(b));
      log(`  ${basename(a)} against ${options.at}: ${beyond ? `${beyond} of ${pixels} pixels differ` : 'the same'}`);
    }
    done.push(now, then);
  }
  return done;
}
