import { spawn } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PROJECT, STUDIO } from '../config.mjs';
import { chromePlan, startChrome } from './chrome.mjs';

const WORKTREE = PROJECT.worktree;

export const HOST = '127.0.0.1';
const FAVICON = '/favicon.ico';
const DEFAULT_PORT = 5190;
export const SERVICE_PORT = Number(process.env.SHOT_SERVICE_PORT) || DEFAULT_PORT;
export const SERVICE_VITE_PORT = Number(process.env.SHOT_SERVICE_VITE_PORT) || null;

export const freePort = () => new Promise((done, fail) => {
  const probe = createServer();
  probe.once('error', fail);
  probe.listen(0, HOST, () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});
export const PRIVATE_SERVICE = SERVICE_PORT !== DEFAULT_PORT;
export const SERVICE_DIR = join(tmpdir(), PRIVATE_SERVICE ? `studio-shot-service-${SERVICE_PORT}` : 'studio-shot-service');
const SERVICE_LOG = join(SERVICE_DIR, 'service.log');
const SERVICE_START_MS = 180000;

const ANSWERS_WITHIN_MS = 1000;

export function listening(port) {
  return new Promise((done) => {
    const socket = createConnection({ port, host: HOST });
    socket.once('connect', () => { socket.destroy(); done(true); });
    socket.once('error', () => done(false));
    socket.setTimeout(ANSWERS_WITHIN_MS, () => { socket.destroy(); done(false); });
  });
}

const SERVICE_STOP_MS = 15000;

async function restartWhenStale() {
  const status = await serviceStatus();
  if (!status || status.studio !== STUDIO || !status.stale) return;
  if (WORKTREE && !PRIVATE_SERVICE) {
    console.log('  shot service: its code or config changed since it started; it restarts at the next look from the main checkout');
    return;
  }
  if (status.running || status.waiting) {
    console.log('  shot service: its code or config changed since it started; it is busy, so this job uses it as it is, and the next one finds it idle and restarts it');
    return;
  }
  console.log('  shot service: its code or its config changed since it started: restarting it');
  await new Promise((done) => {
    const ask = httpRequest({ host: HOST, port: SERVICE_PORT, path: '/stop', method: 'POST' }, (reply) => { reply.resume(); reply.on('end', done); });
    ask.on('error', done);
    ask.end(JSON.stringify({ reason: `its code or config changed, and a look from ${PROJECT.root} found it idle: it starts again` }));
  });
  const began = Date.now();
  while (Date.now() - began < SERVICE_STOP_MS && (await listening(SERVICE_PORT))) await new Promise((done) => setTimeout(done, 250));
}

export async function ensureService() {
  if (await listening(SERVICE_PORT)) await restartWhenStale();
  if (await listening(SERVICE_PORT)) return;
  if (WORKTREE && !PRIVATE_SERVICE) throw new Error(`no shot service on :${SERVICE_PORT}; a worktree never starts one: ask the orchestrator to run any look in the main checkout, which starts it`);
  mkdirSync(dirname(SERVICE_LOG), { recursive: true });
  const log = openSync(SERVICE_LOG, 'a');
  const service = spawn(process.execPath, [join(STUDIO, 'tools', 'keeper.mjs'), join(STUDIO, 'tools', 'service.mjs')], { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
  let left = null;
  service.on('exit', (code) => { left = code ?? 1; });
  service.unref();
  const began = Date.now();
  while (Date.now() - began < SERVICE_START_MS && left === null) {
    if (await listening(SERVICE_PORT)) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  if (await listening(SERVICE_PORT)) return;
  throw new Error(left === null ? `the shot service is still starting after ${SERVICE_START_MS / 1000} s: look again in a moment; its log is ${SERVICE_LOG}` : `the shot service stopped while starting (code ${left}); its log is ${SERVICE_LOG}`);
}

export async function launchBrowser(plan = chromePlan({ shots: PROJECT.config.shots })) {
  if (WORKTREE && !PRIVATE_SERVICE) throw new Error('a worktree never starts Chrome: ask the orchestrator to start the shot service (studio shots serve)');
  return startChrome(plan);
}

const PLACE_WAIT_MS = 150;
const shortPlace = (text) => text.replace(/https?:\/\/[^/\s)]+/g, '').replace(/\?[^:\s)]*(?=:\d)/g, '');
const firstFrame = (stack) => String(stack ?? '').split('\n').find((line) => /^\s+at /.test(line))?.trim();

export function errorAndPlace(stack) {
  const frame = firstFrame(stack);
  return `${String(stack).split('\n')[0]}${frame ? ` (${shortPlace(frame)})` : ''}`;
}

async function exceptionPlaces(devtools) {
  const places = [];
  if (!devtools) return places;
  devtools.on('Runtime.exceptionThrown', ({ exceptionDetails: thrown }) => {
    if (URL.canParse(thrown.url ?? '')) places.push(`${new URL(thrown.url).pathname}:${thrown.lineNumber + 1}:${thrown.columnNumber + 1}`);
  });
  await devtools.send('Runtime.enable');
  return places;
}

const NO_CARET = 'input, textarea, [contenteditable] { caret-color: transparent !important; }';

export async function capture({ page, devtools }) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  if (!devtools) return page.screenshot({ type: 'png', timeout: 0 });
  const { data } = await devtools.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
  return Buffer.from(data, 'base64');
}

export const HOT_TAKEN = '[vite] connected.';

async function hotSocket(page) {
  const hot = { socket: null, asked: '' };
  await page.routeWebSocket((url) => url.searchParams.has('token'), (socket) => {
    Object.assign(hot, { socket, asked: '' });
    socket.onMessage((text) => {
      const said = JSON.parse(String(text));
      if (said.event === 'vite:invalidate') hot.asked = said.data?.path ?? 'a module';
    });
    socket.send(JSON.stringify({ type: 'connected' }));
  });
  return hot;
}

const PRETEND_POINTER_LOCK = () => {
  let held = null;
  const hold = (element) => {
    if (held === element) return;
    held = element;
    document.dispatchEvent(new Event('pointerlockchange', { bubbles: true }));
  };
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => held });
  Element.prototype.requestPointerLock = function () {
    return Promise.resolve().then(() => hold(this));
  };
  Document.prototype.exitPointerLock = () => queueMicrotask(() => hold(null));
  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !held) return;
    event.stopImmediatePropagation();
    hold(null);
  }, true);
};

export async function openPage(browser, origin, { width, height, dpr = 1 }, { tolerant = false, outside = false, hot = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
  await page.addInitScript((noCaret) => {
    window.studioTool = true;
    addEventListener('DOMContentLoaded', () => document.head?.append(Object.assign(document.createElement('style'), { textContent: noCaret })));
  }, NO_CARET);
  await page.addInitScript(PRETEND_POINTER_LOCK);
  const errors = [], warnings = [];
  let fail;
  const failed = new Promise((_, reject) => { fail = reject; });
  failed.catch(() => {});
  const failWith = (text) => {
    if (tolerant) return warnings.push(text);
    errors.push(text);
    fail(new Error(`the page failed: ${errors.join(' | ')}`));
  };
  const devtools = page.context().browser()?.browserType().name() === 'chromium' ? await page.context().newCDPSession(page) : null;
  const places = await exceptionPlaces(devtools);
  page.on('pageerror', (error) => {
    if (firstFrame(error.stack)) return failWith(`${String(error)} (${shortPlace(firstFrame(error.stack))})`);
    setTimeout(() => failWith(`${String(error)}${places.length ? ` (at ${places.at(-1)})` : ''}`), PLACE_WAIT_MS);
  });
  page.on('crash', () => {
    errors.push('the page crashed');
    fail(new Error('the page crashed'));
  });
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) failWith(message.text());
    else if (tolerant && message.type() === 'warning') warnings.push(`warning: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && !response.url().endsWith(FAVICON)) warnings.push(`the page asked for ${response.url()} and got ${response.status()}`);
  });
  if (!outside) await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
  return { page, devtools, errors, warnings, failed, ...(hot && { hot: await hotSocket(page) }) };
}

const QUIET_MOST_S = 100;

export function askService(route, request, timeoutMs, heard = () => {}) {
  return new Promise((done) => {
    const body = JSON.stringify(request);
    const giveUp = (why) => {
      clearTimeout(silent);
      clearTimeout(quiet);
      ask.destroy();
      done({ errors: [why], views: [], ms: 0 });
    };
    const silent = setTimeout(() => giveUp(`gave up after ${(timeoutMs / 1000).toFixed(0)} s without an answer from the shot service on :${SERVICE_PORT}; studio look --queue shows what it is doing`), timeoutMs);
    let quiet = null;
    const hush = () => {
      if (!request.progress) return;
      clearTimeout(quiet);
      quiet = setTimeout(() => giveUp(`the shot service on :${SERVICE_PORT} said nothing for ${QUIET_MOST_S} s, though it tells every job's progress every 30 s: it hangs; studio look --queue shows what it is doing`), QUIET_MOST_S * 1000);
    };
    hush();
    const ask = httpRequest({ host: HOST, port: SERVICE_PORT, path: route, method: 'POST', timeout: 0, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (reply) => {
      let text = '';
      let last = '';
      reply.setEncoding('utf8');
      reply.on('data', (chunk) => {
        hush();
        const lines = (text + chunk).split('\n');
        text = lines.pop();
        for (const line of lines.filter(Boolean)) {
          last = line;
          try {
            const said = JSON.parse(line);
            if (said.progress) heard(said.progress);
          } catch {}
        }
      });
      reply.on('end', () => {
        clearTimeout(silent);
        clearTimeout(quiet);
        try {
          done(JSON.parse(text || last));
        } catch (error) {
          done({ errors: [`bad reply from the shot service: ${error.message}`], views: [], ms: 0 });
        }
      });
    });
    ask.on('error', (error) => {
      clearTimeout(silent);
      clearTimeout(quiet);
      done({ errors: [`the shot service did not answer: ${error.message}; its log is ${SERVICE_LOG}`], views: [], ms: 0 });
    });
    ask.end(body);
  });
}

export function serviceStatus() {
  return new Promise((done) => {
    const ask = httpRequest({ host: HOST, port: SERVICE_PORT, path: '/status', method: 'GET' }, (reply) => {
      const chunks = [];
      reply.on('data', (chunk) => chunks.push(chunk));
      reply.on('end', () => done(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
    });
    ask.on('error', () => done(null));
    ask.end();
  });
}
