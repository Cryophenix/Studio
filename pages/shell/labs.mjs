import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { PROJECT, STUDIO, inProject } from '../../config.mjs';
import { desk, reply } from '../../engine/shared/desk.mjs';

const ROUTE = '/api/labs';
const NOTE = 'lab.json';
const BY_STUDIO = 'studio';
const HOST = '127.0.0.1';
const STARTING = 'starting', RUNNING = 'running', FAILED = 'failed', STOPPED = 'stopped';
const READY_WITHIN_MS = 60000;
const ASKED_EVERY_MS = 250;
const IDLE_AFTER_MS = 15 * 60 * 1000;
const SWEEP_EVERY_MS = 60 * 1000;
const LOG_TAIL = 800;

const LABS = join(PROJECT.content, 'labs');
const LOGS = join(PROJECT.out, 'labs');
const held = new Map();
const failures = new Map();

function labsOnDisk() {
  if (!existsSync(LABS)) return [];
  return readdirSync(LABS, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(join(LABS, entry.name, NOTE))).map((entry) => {
    const folder = join(LABS, entry.name), note = JSON.parse(readFileSync(join(folder, NOTE), 'utf8'));
    return { name: entry.name, folder, title: note.title ?? entry.name, note: note.note ?? '', start: note.start };
  });
}

const urlOf = (port) => `http://${HOST}:${port}/`;
const logOf = (name) => join(LOGS, `${name}.log`);
const tailOf = (name) => (existsSync(logOf(name)) ? readFileSync(logOf(name), 'utf8').slice(-LOG_TAIL).trim() : '');

const freePort = () => new Promise((found, failed) => {
  const probe = createServer();
  probe.once('error', failed);
  probe.listen(0, HOST, () => {
    const { port } = probe.address();
    probe.close(() => found(port));
  });
});

function commandOf(lab) {
  if (lab.start === BY_STUDIO) return { command: process.execPath, args: [join(STUDIO, 'tools', 'labServe.mjs'), lab.name], shell: false };
  if (typeof lab.start !== 'string' || !lab.start.trim()) throw new Error(`${inProject(PROJECT, join(lab.folder, NOTE))} needs "start": the command that serves the lab on the port given as PORT, or "${BY_STUDIO}" for the Studio's own server`);
  return { command: lab.start, args: [], shell: true };
}

async function answered(port) {
  try {
    return (await fetch(urlOf(port), { signal: AbortSignal.timeout(ASKED_EVERY_MS * 8) })).status;
  } catch {
    return null;
  }
}

async function ready(name, one) {
  const until = Date.now() + READY_WITHIN_MS;
  let last = null;
  while (Date.now() < until) {
    if (held.get(name) !== one) throw new Error(one.left ?? 'it was stopped while starting');
    last = await answered(one.port);
    if (last !== null && last < 400) return;
    await new Promise((later) => setTimeout(later, ASKED_EVERY_MS));
  }
  stop(name);
  throw new Error(`${last === null ? 'nothing answered' : `its first page answered HTTP ${last}`} on port ${one.port} within ${READY_WITHIN_MS / 1000} s.\n${tailOf(name)}`);
}

async function start(name) {
  const lab = labsOnDisk().find((each) => each.name === name);
  if (!lab) throw new Error(`no lab ${name}: a lab is a folder of ${inProject(PROJECT, LABS)} holding ${NOTE}`);
  const running = held.get(name);
  if (running) {
    running.seen = Date.now();
    await running.ready;
    return running.port;
  }
  failures.delete(name);
  const { command, args, shell } = commandOf(lab), port = await freePort();
  mkdirSync(LOGS, { recursive: true });
  const log = openSync(logOf(name), 'w');
  const child = spawn(command, args, { cwd: lab.folder, shell, detached: process.platform !== 'win32', stdio: ['ignore', log, log], env: { ...process.env, PORT: String(port), HOST, STUDIO, STUDIO_PROJECT: PROJECT.root } });
  const one = { child, port, seen: Date.now(), state: STARTING, ready: null, left: null };
  held.set(name, one);
  child.once('exit', (code, signal) => {
    one.left = `it stopped by itself (${signal ? `killed by ${signal}` : `exit ${code}`}).\n${tailOf(name)}`;
    if (held.get(name) !== one) return;
    endGroup(child);
    held.delete(name);
    failures.set(name, one.left);
  });
  one.ready = ready(name, one).then(() => { one.state = RUNNING; }, (error) => {
    failures.set(name, error.message);
    throw error;
  });
  await one.ready;
  return port;
}

function endGroup(child) {
  try {
    if (process.platform === 'win32') child.kill();
    else process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill();
  }
}

function stop(name) {
  const one = held.get(name);
  if (!one) return false;
  held.delete(name);
  endGroup(one.child);
  return true;
}

const stateOf = (name) => held.get(name)?.state ?? (failures.has(name) ? FAILED : STOPPED);
const listed = () => labsOnDisk().map(({ name, folder, title, note }) => ({ name, title, note, folder: inProject(PROJECT, folder), state: stateOf(name), port: held.get(name)?.port ?? null, error: failures.get(name) ?? null }));

function watchOver() {
  const sweep = setInterval(() => {
    for (const [name, one] of held) if (Date.now() - one.seen > IDLE_AFTER_MS) stop(name);
  }, SWEEP_EVERY_MS);
  sweep.unref();
  const stopAll = () => [...held.keys()].forEach(stop);
  process.once('exit', stopAll);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => { stopAll(); process.exit(0); });
}

let watching = false;

async function handle(req, res, url) {
  if (!watching) {
    watching = true;
    watchOver();
  }
  const name = url.searchParams.get('name');
  if (url.pathname === '/list' && req.method === 'GET') return reply(res, 200, listed());
  if (req.method !== 'POST') return reply(res, 404, { error: `GET ${ROUTE}/list, POST ${ROUTE}/start|stop|seen?name=<lab>` });
  if (url.pathname === '/start') return reply(res, 200, { port: await start(name) });
  if (url.pathname === '/stop') {
    failures.delete(name);
    return reply(res, 200, { stopped: stop(name) });
  }
  if (url.pathname === '/seen') {
    if (held.has(name)) held.get(name).seen = Date.now();
    return reply(res, 200, { state: stateOf(name), error: failures.get(name) ?? null });
  }
  reply(res, 404, { error: `no ${ROUTE}${url.pathname}` });
}

export const labsDesk = desk('studio-labs', ROUTE, handle);
