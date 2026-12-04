import { spawn } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { PROJECT, STUDIO } from '../config.mjs';

const WORKTREE = PROJECT.worktree;

export const HOST = '127.0.0.1';
const DEFAULT_PORT = 5190;
export const SERVICE_PORT = Number(process.env.SHOT_SERVICE_PORT) || DEFAULT_PORT;
export const SERVICE_VITE_PORT = Number(process.env.SHOT_SERVICE_VITE_PORT) || SERVICE_PORT + 1;
export const PRIVATE_SERVICE = SERVICE_PORT !== DEFAULT_PORT;
export const SERVICE_DIR = join(tmpdir(), PRIVATE_SERVICE ? `studio-shot-service-${SERVICE_PORT}` : 'studio-shot-service');
const SERVICE_LOG = join(SERVICE_DIR, 'service.log');
const GL_ARGS = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const GL_MODES = { software: ['--use-gl=angle', '--use-angle=swiftshader'], card: ['--force_high_performance_gpu'] };
const UNPACED_ARGS = ['--disable-gpu-vsync', '--disable-frame-rate-limit'];
const SERVICE_START_MS = 60000;

export function listening(port) {
  return new Promise((done) => {
    const socket = createConnection({ port, host: HOST });
    socket.once('connect', () => { socket.destroy(); done(true); });
    socket.once('error', () => done(false));
  });
}

export async function ensureService() {
  if (await listening(SERVICE_PORT)) return;
  if (WORKTREE) throw new Error(`no shot service on :${SERVICE_PORT}; a worktree never starts one: ask the orchestrator to run any look in the main checkout, which starts it`);
  mkdirSync(dirname(SERVICE_LOG), { recursive: true });
  const log = openSync(SERVICE_LOG, 'a');
  spawn(process.execPath, [join(STUDIO, 'tools', 'service.mjs')], { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, detached: true, windowsHide: true, stdio: ['ignore', log, log] }).unref();
  const began = Date.now();
  while (Date.now() - began < SERVICE_START_MS) {
    if (await listening(SERVICE_PORT)) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the shot service did not start within ${SERVICE_START_MS / 1000} s; its log is ${SERVICE_LOG}`);
}

export async function launchBrowser() {
  if (WORKTREE && !PRIVATE_SERVICE) throw new Error('a worktree never starts Chrome: ask the orchestrator to start the shot service (studio shots serve)');
  const options = { headless: true, args: [...GL_ARGS, ...(GL_MODES[process.env.SHOT_GL] ?? []), ...(process.env.SHOT_VSYNC === 'off' ? UNPACED_ARGS : [])] };
  if (process.env.CHROME_PATH) return chromium.launch({ ...options, executablePath: process.env.CHROME_PATH });
  try {
    return await chromium.launch({ ...options, channel: 'chrome' });
  } catch {
    return chromium.launch(options);
  }
}

export async function openPage(browser, origin, { width, height }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  let fail;
  const failed = new Promise((_, reject) => { fail = reject; });
  failed.catch(() => {});
  const failWith = (text) => {
    errors.push(text);
    fail(new Error(`the page failed: ${errors.join(' | ')}`));
  };
  page.on('pageerror', (error) => failWith(String(error)));
  page.on('crash', () => failWith('the page crashed'));
  page.on('console', (message) => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) failWith(message.text()); });
  await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
  return { page, errors, failed };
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
