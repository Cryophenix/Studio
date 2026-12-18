import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { askService, ensureService, errorAndPlace } from './browser.mjs';
import { GPU_PROBE } from './chrome.mjs';
import { loadingClock, shootClock } from './clock.mjs';
import { HOT_TAKEN } from './hot.mjs';
import { PROJECT } from '../config.mjs';
import { checkoutFile, fileName } from './files.mjs';
import { decodePicture } from './lighten.mjs';
import { SHEET_BACKGROUND, blank, contactSheet, crop, decodePng, fit, label, letterbox, writePng } from './png.mjs';

export const PAGE_TIMEOUT_MS = Number(process.env.LOOK_TIMEOUT_MS) || 90000;
export const KEPT_THROUGH_BREAK = '(no picture; the kept page keeps its last good parts until the file is fixed)';
const WORKTREE_GIVES_UP_S = 530;
const MAIN_GIVES_UP_S = 960;
const ANSWER_MARGIN_S = 15;
const GIVES_UP_S = PROJECT.worktree ? WORKTREE_GIVES_UP_S : MAIN_GIVES_UP_S;

export const sheetFile = (outDir, request) => join(outDir, `${fileName(String(request.sheet), 'shot')}.png`);

async function pictureCell(page, root, view, cell) {
  if (!view.image) return blank(cell.width, cell.height, SHEET_BACKGROUND);
  const image = await decodePicture(readFileSync(checkoutFile(view.image, root)), page);
  const [x, y, w, h] = view.crop ?? [0, 0, image.width, image.height];
  return letterbox(crop(image, x, y, w, h), cell);
}

function addressOf(base, request, view) {
  const query = view.query ?? request.query ?? '';
  const hash = view.hash ?? request.hash ?? '';
  return { page: `${base}${request.path}${query ? `?${query}` : ''}`, hash };
}

const sized = (page, { width, height }) => page.viewportSize()?.width === width && page.viewportSize()?.height === height;

const twoFrames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

const readFlag = (page, flag) => page.evaluate((name) => window[name] ?? null, flag);

export const holdFrames = (page) => page.evaluate(() => {
  if (window.heldFrames) return;
  const request = window.requestAnimationFrame.bind(window);
  window.heldFrames = { request, waiting: [] };
  window.requestAnimationFrame = (draw) => {
    window.heldFrames.waiting.push(draw);
    return 0;
  };
});

export const releaseFrames = (page) => page.evaluate(() => {
  const held = window.heldFrames;
  if (!held) return;
  window.requestAnimationFrame = held.request;
  window.heldFrames = null;
  held.waiting.forEach((draw) => held.request(draw));
});

export function checkRequest(request) {
  const missing = ['path', 'views', 'size', 'ready', 'sheet'].filter((key) => request[key] === undefined);
  if (missing.length) throw new Error(`the request lacks ${missing.join(', ')}`);
  if (!Array.isArray(request.views) || !request.views.length || request.views.some((view) => typeof view.name !== 'string')) throw new Error('views must be a list of { name, hash?, query? } or { name, picture: true, image?, crop? }');
}

export function checkPageRequest(request) {
  const missing = ['path', 'views', 'size', 'ready', 'sheet', 'out'].filter((key) => request[key] === undefined);
  if (missing.length) throw new Error(`the page request lacks ${missing.join(', ')}`);
  if (!Array.isArray(request.views) || !request.views.length || request.views.some((view) => typeof view.name !== 'string')) throw new Error('views must be a list of { name, query? }');
  if (!Array.isArray(request.ready) || request.ready.some((signal) => !signal.kind)) throw new Error('ready must be a list of signals as tools/signals.mjs makes them');
}

const canSwap = (page) => page.evaluate(() => typeof window.studioSwaps === 'function');
const askSwaps = (page) => page.evaluate(() => window.studioSwaps());
const firstLine = (error) => String(error.message ?? error).split('\n')[0];

async function swapParts(session, { updates, edited }, clock, step) {
  const { page, hot } = session;
  const failed = (said) => ({ why: `the swap of ${edited.join(', ') || 'the edited files'} failed: ${said}` });
  if (!hot?.socket) return { why: 'the page has no hot connection' };
  if (!(await step('asking the page whether it swaps parts', canSwap(page)))) return { why: 'the page has no studioSwaps' };
  const began = Date.now();
  try {
    if (session.held) await step('letting the kept page draw again', releaseFrames(page));
    session.held = false;
    if (clock) await step('letting the clock run while the page swaps', loadingClock(page));
    await step('clearing the swaps the page told before', askSwaps(page));
    const taken = page.waitForEvent('console', { predicate: (message) => message.type() === 'debug' && message.text() === HOT_TAKEN, timeout: 0 });
    hot.socket.send(JSON.stringify({ type: 'update', updates }));
    hot.socket.send(JSON.stringify({ type: 'connected' }));
    await step(`handing the page ${updates.length} hot update${updates.length > 1 ? 's' : ''}`, taken);
    if (hot.asked) return { why: `${hot.asked} asked the page to load again` };
    const swaps = await step('waiting for the page to swap its parts', askSwaps(page));
    if (swaps?.errors?.length) return { partFailed: `the edit of ${edited.join(', ')} failed to build: ${swaps.errors.map(errorAndPlace).join(' | ')}` };
    if (!swaps?.swapped?.length) return { why: `the page swapped no part for ${edited.join(', ')}` };
    return { parts: swaps.swapped, ms: Date.now() - began };
  } catch (error) {
    if (firstLine(error).startsWith('timed out')) throw error;
    return failed(firstLine(error));
  }
}

const setMap = (page, words) => page.evaluate((said) => (window.studioMap ? Promise.resolve(window.studioMap.set(said)).then(() => true) : false), words);
const mapFacts = (page) => page.evaluate(() => (typeof window.studioMap?.facts === 'function' ? JSON.parse(JSON.stringify(window.studioMap.facts())) : null));

export async function shootSheet(session, base, request, outDir, swap = { updates: null, why: 'the page was not loaded' }) {
  checkRequest(request);
  const began = Date.now();
  const limit = request.timeoutMs ?? PAGE_TIMEOUT_MS;
  const { page } = session;
  const { width, height } = request.size;
  const columns = Math.max(1, Math.min(request.views.length, request.columns ?? 3));
  const cell = request.cell ?? { width, height };
  const cells = [];
  const views = [];
  const named = (image, words) => (request.labels === false ? image : label(image, words));
  let doing = 'starting';
  let alarm;
  const expired = new Promise((_, reject) => { alarm = setTimeout(() => reject(new Error(`timed out after ${(limit / 1000).toFixed(0)} s while ${doing}`)), limit); });
  expired.catch(() => {});
  const step = (name, promise) => {
    doing = name;
    session.doing = name;
    const done = Promise.race([promise, session.failed, expired]);
    done.then(() => { session.movedAt = Date.now(); }, () => {});
    return done;
  };
  let readyMs = 0;
  let load = null;
  const words = request.map ?? '';
  const mapAt = async () => {
    if (session.mapWords === words) return;
    await step(words ? `setting the map to ${words}` : 'putting the map at rest', setMap(page, words));
    session.mapWords = words;
  };
  try {
    for (const [i, view] of request.views.entries()) {
      if (view.picture) {
        cells.push(named(await step(`reading the picture of ${view.name}`, pictureCell(page, request.root, view, cell)), `${i + 1} ${view.name}`));
        views.push({ name: view.name, picture: true });
        continue;
      }
      const address = addressOf(base, request, view);
      const at = `view ${i + 1} (${view.name})`;
      if (session.loaded !== address.page) {
        load ??= { way: 'loaded', why: session.loaded ? 'its address changed' : swap.why };
        session.loaded = null;
        session.held = false;
        if (!sized(page, request.size)) await step(`sizing the page to ${width}x${height}`, page.setViewportSize({ width, height }));
        await step(`loading ${address.page}`, page.goto(`${address.page}${address.hash ? `#${address.hash}` : ''}`, { waitUntil: 'load', timeout: 0 }));
        if (request.hide) await step('hiding the interface', page.addStyleTag({ content: request.hide }));
        await step(`waiting for the page to say it is ready (window.${request.ready})`, page.waitForFunction((flag) => Boolean(window[flag]), request.ready, { timeout: 0, polling: 100 }));
        session.loaded = address.page;
        session.mapWords = '';
        await mapAt();
      } else {
        if (!load && swap.updates?.length) {
          const swapped = await swapParts(session, swap, request.clock, step);
          if (swapped.partFailed) {
            await step('putting the kept page to rest', holdFrames(page));
            session.held = true;
            return { editBroken: true, errors: [`${swapped.partFailed} ${KEPT_THROUGH_BREAK}`], views, ms: Date.now() - began };
          }
          if (swapped.why) return { reload: swapped.why, errors: [], views, ms: Date.now() - began };
          load = { way: 'swapped', parts: swapped.parts, ms: swapped.ms };
          session.mapWords = null;
        }
        load ??= { way: 'kept' };
        if (session.held) await step('letting the kept page draw again', releaseFrames(page));
        session.held = false;
        if (request.clock) await step('letting the clock run while the page moves', loadingClock(page));
        const resized = !sized(page, request.size);
        if (resized) {
          await step(`resizing the kept page to ${width}x${height}`, page.setViewportSize({ width, height }));
          await step(`waiting for two frames at ${width}x${height}`, twoFrames(page));
          load.resized = `${width}x${height}`;
        }
        await mapAt();
        const before = await step(`reading window.${request.ready}`, readFlag(page, request.ready));
        const moved = await step(`moving to ${at}`, page.evaluate(([next, again]) => {
          if (location.hash !== `#${next}`) location.hash = next;
          else if (again) dispatchEvent(new HashChangeEvent('hashchange'));
          else return false;
          return true;
        }, [address.hash, resized]));
        if (moved && typeof before === 'number') await step(`waiting for a frame drawn at ${at}`, page.waitForFunction(([flag, n]) => (window[flag] ?? 0) > n, [request.ready, before], { timeout: 0, polling: 50 }));
      }
      if (request.clock) await step(`stepping the clock at ${at}`, shootClock(page, request.clock));
      await step(`waiting for two frames at ${at}`, twoFrames(page));
      const png = await step(`taking the picture of ${at}`, page.screenshot({ type: 'png', timeout: 0 }));
      if (!readyMs) readyMs = Date.now() - began;
      cells.push(named(fit(decodePng(png), cell.width, cell.height), `${i + 1} ${view.name}`));
      const facts = request.facts ? await step(`reading window.${request.facts}`, page.evaluate((name) => JSON.parse(JSON.stringify(window[name] ?? null)), request.facts)) : undefined;
      const map = await step('reading what the map drew', mapFacts(page));
      views.push({ name: view.name, hash: address.hash, ...(facts !== undefined && { facts }), ...(map && { map }) });
    }
    session.gpu ??= await step('reading which graphics card draws', page.evaluate(GPU_PROBE));
    if (session.loaded) {
      await step('putting the kept page to rest', holdFrames(page));
      session.held = true;
    }
  } catch (error) {
    const message = String(error.message ?? error).split('\n')[0];
    if (load?.way === 'swapped' && !message.startsWith('timed out')) return { reload: `the page failed after the swap of ${swap.edited.join(', ')}: ${message}`, errors: [], views, ms: Date.now() - began };
    const reason = session.errors.length && !message.startsWith('timed out') ? [...session.errors] : [message, ...session.errors];
    return { errors: reason, views, ms: Date.now() - began, ...(load && { load }) };
  } finally {
    clearTimeout(alarm);
  }
  mkdirSync(outDir, { recursive: true });
  const sheet = sheetFile(outDir, request);
  writePng(sheet, contactSheet(cells, columns, cell));
  return { sheet, views, readyMs, gpu: session.gpu, ms: Date.now() - began, errors: [], ...(load && { load }) };
}

let backstop = null;

function armBackstop() {
  if (backstop) return;
  backstop = setTimeout(() => {
    console.error(`${process.argv[1]?.split(/[\\/]/).pop() ?? 'shot'}: gave up ${GIVES_UP_S} s after it started, so no shell waits on it longer; studio look --queue shows what the shot service is doing`);
    process.exit(1);
  }, Math.max(0, GIVES_UP_S * 1000 - process.uptime() * 1000));
  backstop.unref();
}

export async function shoot(request) {
  armBackstop();
  await ensureService();
  const leftMs = GIVES_UP_S * 1000 - process.uptime() * 1000;
  const heard = (text) => console.log(`  shot service: ${text}`);
  return askService('/shoot', { ...request, progress: true, answerWithinS: Math.floor(leftMs / 1000 - ANSWER_MARGIN_S) }, Math.max(1000, leftMs - 2000), heard);
}
