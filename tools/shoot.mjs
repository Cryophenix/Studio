import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { askService, ensureService } from './browser.mjs';
import { GPU_PROBE } from './chrome.mjs';
import { PROJECT } from '../config.mjs';
import { checkoutFile, fileName } from './files.mjs';
import { decodePicture } from './lighten.mjs';
import { blank, crop, decodePng, fit, label, paste, writePng } from './png.mjs';

export const PAGE_TIMEOUT_MS = Number(process.env.LOOK_TIMEOUT_MS) || 90000;
export const GAP = 4;
const WORKTREE_GIVES_UP_S = 530;
const MAIN_GIVES_UP_S = 960;
const ANSWER_MARGIN_S = 15;
const GIVES_UP_S = PROJECT.worktree ? WORKTREE_GIVES_UP_S : MAIN_GIVES_UP_S;
const BACKGROUND = [24, 28, 36];

export const sheetFile = (outDir, request) => join(outDir, `${fileName(String(request.sheet), 'shot')}.png`);

export function contactSheet(images, columns, cell) {
  const rows = Math.ceil(images.length / columns);
  const sheet = blank(columns * cell.width + (columns - 1) * GAP, rows * cell.height + (rows - 1) * GAP, BACKGROUND);
  images.forEach((image, i) => paste(sheet, image, (i % columns) * (cell.width + GAP), Math.floor(i / columns) * (cell.height + GAP)));
  return sheet;
}

function letterbox(image, cell) {
  const scale = Math.min(cell.width / image.width, cell.height / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const out = blank(cell.width, cell.height, BACKGROUND);
  paste(out, fit(image, width, height), Math.floor((cell.width - width) / 2), Math.floor((cell.height - height) / 2));
  return out;
}

async function pictureCell(page, root, view, cell) {
  if (!view.image) return blank(cell.width, cell.height, BACKGROUND);
  const image = await decodePicture(readFileSync(checkoutFile(view.image, root)), page);
  const [x, y, w, h] = view.crop ?? [0, 0, image.width, image.height];
  return letterbox(crop(image, x, y, w, h), cell);
}

function addressOf(base, request, view) {
  const query = view.query ?? request.query ?? '';
  const hash = view.hash ?? request.hash ?? '';
  return { page: `${base}${request.path}${query ? `?${query}` : ''}`, hash };
}

const twoFrames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

const readFlag = (page, flag) => page.evaluate((name) => window[name] ?? null, flag);

const holdFrames = (page) => page.evaluate(() => {
  if (window.heldFrames) return;
  const request = window.requestAnimationFrame.bind(window);
  window.heldFrames = { request, waiting: [] };
  window.requestAnimationFrame = (draw) => {
    window.heldFrames.waiting.push(draw);
    return 0;
  };
});

const releaseFrames = (page) => page.evaluate(() => {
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

export async function shootSheet(session, base, request, outDir) {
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
        session.loaded = null;
        session.held = false;
        await step(`loading ${address.page}`, page.goto(`${address.page}${address.hash ? `#${address.hash}` : ''}`, { waitUntil: 'load', timeout: 0 }));
        if (request.hide) await step('hiding the interface', page.addStyleTag({ content: request.hide }));
        await step(`waiting for the page to say it is ready (window.${request.ready})`, page.waitForFunction((flag) => Boolean(window[flag]), request.ready, { timeout: 0, polling: 100 }));
        session.loaded = address.page;
      } else {
        if (session.held) await step('letting the kept page draw again', releaseFrames(page));
        session.held = false;
        const before = await step(`reading window.${request.ready}`, readFlag(page, request.ready));
        const moved = await step(`moving to ${at}`, page.evaluate((next) => { const changed = location.hash !== `#${next}`; location.hash = next; return changed; }, address.hash));
        if (moved && typeof before === 'number') await step(`waiting for a frame drawn at ${at}`, page.waitForFunction(([flag, n]) => (window[flag] ?? 0) > n, [request.ready, before], { timeout: 0, polling: 50 }));
      }
      await step(`waiting for two frames at ${at}`, twoFrames(page));
      const png = await step(`taking the picture of ${at}`, page.screenshot({ type: 'png', timeout: 0 }));
      if (!readyMs) readyMs = Date.now() - began;
      cells.push(named(fit(decodePng(png), cell.width, cell.height), `${i + 1} ${view.name}`));
      const facts = request.facts ? await step(`reading window.${request.facts}`, page.evaluate((name) => JSON.parse(JSON.stringify(window[name] ?? null)), request.facts)) : undefined;
      views.push({ name: view.name, hash: address.hash, ...(facts !== undefined && { facts }) });
    }
    session.gpu ??= await step('reading which graphics card draws', page.evaluate(GPU_PROBE));
    if (session.loaded) {
      await step('putting the kept page to rest', holdFrames(page));
      session.held = true;
    }
  } catch (error) {
    const message = String(error.message ?? error).split('\n')[0];
    const reason = session.errors.length && !message.startsWith('timed out') ? [...session.errors] : [message, ...session.errors];
    return { errors: reason, views, ms: Date.now() - began };
  } finally {
    clearTimeout(alarm);
  }
  mkdirSync(outDir, { recursive: true });
  const sheet = sheetFile(outDir, request);
  writePng(sheet, contactSheet(cells, columns, cell));
  return { sheet, views, readyMs, gpu: session.gpu, ms: Date.now() - began, errors: [] };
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
