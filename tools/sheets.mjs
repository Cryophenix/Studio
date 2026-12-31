import { rmSync, unlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { PROJECT, studioUrl } from '../config.mjs';
import { TIERS } from '../engine/world/tiers.js';
import { drawnInSoftware } from './chrome.mjs';
import { flag, oneOf } from './cli.mjs';
import { clockOf } from './clock.mjs';
import { fileName } from './files.mjs';
import { GAP, contactSheet, crop, readPng, relabel, writePng } from './png.mjs';
import { PAGE_TIMEOUT_MS, shoot } from './shoot.mjs';
import { WORKTREE_VIEWS } from './service.mjs';
import { ASPECT, ASSET_VIEW, hiddenUi } from './views.mjs';

const WORKTREE = PROJECT.worktree;
export const LIVE = `${studioUrl(PROJECT)}pages/scene/`;
export const LIVE_HIDDEN_UI = '.top,.note,#map,#status,#fx,#trouble,#meters{display:none!important}';
export const FULL_TIER = 'strong';
export const TIER_FLAG = flag('--tier <name>', `the scene page's tier (${Object.keys(TIERS).join(', ')}; default ${FULL_TIER}, the full one)`, { as: oneOf(...Object.keys(TIERS)) });
export const placeQuery = (node, tier = FULL_TIER) => `node=${node}&shot&tier=${tier}`;
const READY = 'drawnFrames';
const PROPS_READY = 'propsReady';
const SHEET_WIDTH = 1600;
const CELL_WIDTH = 800;

const sheetSlug = (words) => fileName(words, 'look');

function layoutOf(options, count) {
  const columns = Math.max(1, Math.min(count, options.columns ?? 3));
  const [width, height] = options.size ?? [Math.min(CELL_WIDTH, Math.floor((SHEET_WIDTH - GAP * (columns - 1)) / columns)), 0];
  const shot = { width, height: height || Math.round(width * ASPECT) };
  const cellWidth = Math.min(shot.width, Math.floor((SHEET_WIDTH - GAP * (columns - 1)) / columns));
  const cell = { width: cellWidth, height: Math.round((shot.height * cellWidth) / shot.width) };
  return { columns, shot, cell };
}

function sheetName(options, views) {
  const first = options.views[0];
  if (options.name) return sheetSlug(options.name);
  const asset = options.views.find((view) => view.startsWith(ASSET_VIEW));
  if (asset) return sheetSlug(`asset ${asset.slice(ASSET_VIEW.length)}${options.scene ? ` ${options.scene}` : ''}`);
  return sheetSlug(views[0].name);
}

function sheetsOf(options, views) {
  const name = sheetName(options, views);
  const per = options.per ?? (WORKTREE ? WORKTREE_VIEWS : views.length);
  if (views.length <= per) return [{ views, sheet: name }];
  return Array.from({ length: Math.ceil(views.length / per) }, (_, k) => ({ views: views.slice(k * per, (k + 1) * per), sheet: `${name}-${k + 1}` }));
}

function sheetRequests(options, { views, sheet }, query) {
  const grid = layoutOf(options, views.length);
  const paths = [...new Set(views.map((view) => view.path))];
  const parted = paths.length > 1;
  const parts = paths.map((path, p) => {
    const live = path === LIVE;
    const at = views.flatMap((view, i) => (view.path === path ? [i] : []));
    const request = {
      root: options.root ?? PROJECT.root,
      path,
      ...(options.gpu !== undefined || options.headed ? { browser: { gpu: options.gpu, headed: Boolean(options.headed) } } : {}),
      views: at.map((i) => ({ name: views[i].name, hash: views[i].hash, ...(views[i].query && { query: views[i].query }) })),
      size: grid.shot,
      cell: grid.cell,
      columns: parted ? 1 : grid.columns,
      ready: path === `${studioUrl(PROJECT)}pages/props/` ? PROPS_READY : READY,
      facts: 'shotFacts',
      hide: live ? LIVE_HIDDEN_UI : hiddenUi(views[at[0]].interface),
      sheet: parted ? `${sheet}--part-${p + 1}` : sheet,
      timeoutMs: options.timeoutMs ?? PAGE_TIMEOUT_MS,
      clock: clockOf(options),
      ...(live && query && { query }),
      ...(live && { resizes: true }),
      ...(options.fresh && { fresh: true }),
      ...(options.map !== undefined && { map: options.map }),
    };
    return { request, at };
  });
  return { views, grid, sheet, parts };
}

function stitch({ views, grid, sheet, parts }, replies) {
  const images = [], shot = [];
  parts.forEach(({ request, at }, p) => {
    const strip = readPng(replies[p].sheet);
    unlinkSync(replies[p].sheet);
    at.forEach((i, k) => {
      const cell = crop(strip, 0, k * (grid.cell.height + GAP), grid.cell.width, grid.cell.height);
      images[i] = relabel(cell, `${k + 1} ${request.views[k].name}`, `${i + 1} ${views[i].name}`);
      shot[i] = replies[p].views[k];
    });
  });
  const file = join(dirname(replies[0].sheet), `${sheet}.png`);
  writePng(file, contactSheet(images, grid.columns, grid.cell));
  const retried = replies.map((reply) => reply.retried).filter(Boolean).join(' | ');
  return { sheet: file, views: shot, gpu: replies[0].gpu, errors: [], ms: Math.max(...replies.map((reply) => reply.ms)), readyMs: Math.min(...replies.map((reply) => reply.readyMs)), ...(retried && { retried }), loads: replies.map((reply) => reply.load).filter(Boolean) };
}

async function shootAll(plan) {
  const replies = await Promise.all(plan.parts.map(({ request }) => shoot(request)));
  const errors = replies.flatMap((reply) => reply.errors);
  if (errors.length) {
    if (replies.length > 1) for (const reply of replies) if (reply.sheet) rmSync(reply.sheet, { force: true });
    const retried = replies.map((reply) => reply.retried).filter(Boolean).join(' | ');
    return { errors, views: replies.flatMap((reply) => reply.views), ms: 0, readyMs: 0, loads: replies.map((reply) => reply.load).filter(Boolean), ...(retried && { retried }) };
  }
  return replies.length === 1 ? replies[0] : stitch(plan, replies);
}

const counted = (counts) => Object.entries(counts ?? {}).map(([kind, n]) => `${kind} ${n}`).join(', ');
const arrivals = (facts) => (counted(facts?.afterReady) ? `  ARRIVED AFTER READY: ${counted(facts.afterReady)}` : '');
const thousands = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} k` : String(n));
const EASED = 1.01;
const drawn = (counts) => (counts ? `  ${thousands(counts.triangles)} triangles, ${counts.draws} draws${counts.ease > EASED ? `, ${counts.ease.toFixed(1)} times coarser to stay in the tier's triangles` : ''}` : '');
const loadWords = (load) => `${({
  kept: () => 'page kept: no code changed since its last picture',
  swapped: () => `swapped ${load.parts.join(', ')} in ${(load.ms / 1000).toFixed(1)} s`,
  loaded: () => `loaded afresh: ${load.why}`,
})[load.way]()}${load.resized ? `; resized to ${load.resized}` : ''}`;

async function lookSheet(options, wanted, query, log) {
  const began = Date.now();
  const reply = await shootAll(sheetRequests(options, wanted, query));
  for (const load of reply.loads ?? [reply.load].filter(Boolean)) log(loadWords(load));
  reply.views.forEach((view, i) => log(`${i + 1}  ${view.name}${view.hash ? `  #${view.hash}` : ''}${drawn(view.map ?? view.facts?.drawn)}${arrivals(view.facts)}`));
  if (reply.retried) log(`   tried twice; the first try failed: ${reply.retried}`);
  if (reply.errors.length) throw new Error(reply.errors.join(' | '));
  if (reply.gpu) log(`drawn by ${reply.gpu.renderer}${drawnInSoftware(reply.gpu.renderer) ? ' (software)' : ''}`);
  const seconds = (ms) => (ms / 1000).toFixed(1);
  const waited = Date.now() - began - reply.ms;
  log(`sheet ${relative(process.cwd(), reply.sheet).split('\\').join('/')}  (${reply.views.length} views, ${seconds(Date.now() - began)} s, first view ${seconds(waited + reply.readyMs)} s)`);
  return reply.sheet;
}


export function shotAspect(options) {
  const { shot } = layoutOf(options, 1);
  return shot.width / shot.height;
}

export async function shootSheets(options, views, query, log) {
  const sheets = [];
  for (const wanted of sheetsOf(options, views)) sheets.push(await lookSheet(options, wanted, query, log));
  return sheets;
}
