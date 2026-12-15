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
const SERVICE_START_MS = 60000;

export function listening(port) {
  return new Promise((done) => {
    const socket = createConnection({ port, host: HOST });
    socket.once('connect', () => { socket.destroy(); done(true); });
    socket.once('error', () => done(false));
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
    ask.end();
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
  spawn(process.execPath, [join(STUDIO, 'tools', 'keeper.mjs'), join(STUDIO, 'tools', 'service.mjs')], { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, detached: true, windowsHide: true, stdio: ['ignore', log, log] }).unref();
  const began = Date.now();
  while (Date.now() - began < SERVICE_START_MS) {
    if (await listening(SERVICE_PORT)) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the shot service did not start within ${SERVICE_START_MS / 1000} s; its log is ${SERVICE_LOG}`);
}

export async function launchBrowser(plan = chromePlan({ shots: PROJECT.config.shots })) {
  if (WORKTREE && !PRIVATE_SERVICE) throw new Error('a worktree never starts Chrome: ask the orchestrator to start the shot service (studio shots serve)');
  return startChrome(plan);
}

export async function openPage(browser, origin, { width, height, dpr = 1 }, { tolerant = false, outside = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
  await page.addInitScript(() => {
    window.studioTool = true;
  });
  const errors = [], warnings = [];
  let fail;
  const failed = new Promise((_, reject) => { fail = reject; });
  failed.catch(() => {});
  const failWith = (text) => {
    if (tolerant) return warnings.push(text);
    errors.push(text);
    fail(new Error(`the page failed: ${errors.join(' | ')}`));
  };
  page.on('pageerror', (error) => failWith(String(error)));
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
  return { page, errors, warnings, failed };
}

export function askService(route, request, timeoutMs, heard = () => {}) {
  return new Promise((done) => {
    const body = JSON.stringify(request);
    const silent = setTimeout(() => {
      ask.destroy();
      done({ errors: [`gave up after ${(timeoutMs / 1000).toFixed(0)} s without an answer from the shot service on :${SERVICE_PORT}; studio look --queue shows what it is doing`], views: [], ms: 0 });
    }, timeoutMs);
    const ask = httpRequest({ host: HOST, port: SERVICE_PORT, path: route, method: 'POST', timeout: 0, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (reply) => {
      let text = '';
      let last = '';
      reply.setEncoding('utf8');
      reply.on('data', (chunk) => {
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
        try {
          done(JSON.parse(text || last));
        } catch (error) {
          done({ errors: [`bad reply from the shot service: ${error.message}`], views: [], ms: 0 });
        }
      });
    });
    ask.on('error', (error) => {
      clearTimeout(silent);
      done({ errors: [`the shot service did not answer: ${error.message}`], views: [], ms: 0 });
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
