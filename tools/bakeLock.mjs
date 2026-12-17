import { closeSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROJECT } from '../config.mjs';

const LOCK = join(tmpdir(), 'studio-bake.lock');
const POLL_MS = 500;
const UNWRITTEN_MS = 5000;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

function holder() {
  try {
    return JSON.parse(readFileSync(LOCK, 'utf8'));
  } catch {
    return null;
  }
}

function unwrittenFor() {
  try {
    return Date.now() - statSync(LOCK).mtimeMs;
  } catch {
    return 0;
  }
}

function take() {
  try {
    const file = openSync(LOCK, 'wx');
    writeSync(file, JSON.stringify({ pid: process.pid, root: PROJECT.root, since: Date.now() }));
    closeSync(file);
    return true;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return false;
  }
}

const release = () => {
  if (holder()?.pid === process.pid) rmSync(LOCK, { force: true });
};

export async function underBakeLock(work, say = console.log) {
  const began = Date.now();
  let told = 0;
  while (!take()) {
    const held = holder();
    if (held ? !alive(held.pid) : unwrittenFor() > UNWRITTEN_MS) {
      rmSync(LOCK, { force: true });
      continue;
    }
    if (held && held.pid !== told) {
      say(`bake: waiting for the bake of ${held.root} (pid ${held.pid}, started ${Math.round((Date.now() - held.since) / 1000)} s ago): one bake at a time on this machine`);
      told = held.pid;
    }
    await new Promise((resume) => setTimeout(resume, POLL_MS));
  }
  if (told) say(`bake: waited ${((Date.now() - began) / 1000).toFixed(1)} s for the other bake`);
  process.on('exit', release);
  try {
    return await work();
  } finally {
    release();
    process.off('exit', release);
  }
}
