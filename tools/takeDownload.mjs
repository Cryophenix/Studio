import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { writeJsonAtomic } from './atomic.mjs';
import { flag, numberAs, oneOf, readCommand } from './cli.mjs';
import { readJson } from './files.mjs';

const WORK = join(tmpdir(), 'studio-downloads');
const TAKEN = join(WORK, 'taken');
const LOCK_STALE_MS = 5 * 60 * 1000;
const POLL_MS = 500;
const STABLE_MS = 2000;
const UNFINISHED = /\.(crdownload|tmp|part|partial|download)$/i;
const IMAGE = ['.png', '.jpg', '.jpeg', '.webp'];
const WAIT_S = { image: 120, model: 180 };

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function fail(message) {
  console.error(`take-download: ${message}`);
  process.exit(1);
}

const TAKE_DOWNLOAD = {
  name: 'take-download',
  usage: 'usage: pnpm take-download -- <ID> --kind image|model [flags]\n  with none of --begin, --take, --release: takes the lock and waits at once (enough for a model, which is found by its name <ID>.glb)',
  flags: [
    flag('--kind <image|model>', 'what is downloaded', { as: oneOf('image', 'model') }),
    flag('--begin', 'waits for the download lock, notes the files already in the folder, and returns: click the download in Chrome next', { key: 'mode', set: 'begin' }),
    flag('--take', 'waits for the new finished file, moves it out of the folder, releases the lock, prints its path', { key: 'mode', set: 'take' }),
    flag('--release', "drops this asset's lock without taking anything", { key: 'mode', set: 'release' }),
    flag('--from <folder>', 'the folder downloads arrive in', { default: process.env.DOWNLOADS ?? join(homedir(), 'Downloads'), as: resolve }),
    flag('--timeout <seconds>', 'seconds to wait for the file (default 120 for an image, 180 for a model)', { key: 'timeoutS', as: numberAs('takes seconds', (n) => n > 0) }),
  ],
  check: (options) => {
    if (options.args.length > 1) throw new Error('one asset id at a time');
    const [id] = options.args;
    if (!id || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id)) throw new Error('give an asset id');
    if (!options.kind) throw new Error('--kind is image or model');
    if (!existsSync(options.from)) throw new Error(`no folder ${options.from}`);
    return { ...options, id, mode: options.mode ?? 'both', timeoutS: options.timeoutS ?? WAIT_S[options.kind] };
  },
};

const lockOf = ({ kind, id }) => join(WORK, kind === 'image' ? 'lock-image' : `lock-model-${id}`);
const ownerFile = (lock) => join(lock, 'owner.json');

function readOwner(lock) {
  try {
    return readJson(ownerFile(lock));
  } catch {
    return null;
  }
}

function lockAge(lock) {
  const owner = readOwner(lock);
  const since = owner ? Date.parse(owner.began) : statSync(lock, { throwIfNoEntry: false })?.mtimeMs;
  return since === undefined ? 0 : Date.now() - since;
}

function folderNow(from) {
  const seen = {};
  for (const name of readdirSync(from)) {
    const stat = statSync(join(from, name), { throwIfNoEntry: false });
    if (stat?.isFile()) seen[name] = stat.mtimeMs;
  }
  return seen;
}

async function takeLock(options) {
  mkdirSync(WORK, { recursive: true });
  const lock = lockOf(options);
  const began = Date.now();
  let told = false;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const owner = readOwner(lock);
    if (owner?.id === options.id && owner?.kind === options.kind) {
      console.warn(`take-download: ${options.id} already held this lock since ${owner.began}; taking it again`);
      break;
    }
    if (lockAge(lock) > LOCK_STALE_MS) {
      console.warn(`take-download: breaking a stale lock left by ${owner ? `${owner.id} (${owner.kind}) since ${owner.began}` : 'an unknown holder'}`);
      rmSync(lock, { recursive: true, force: true });
      continue;
    }
    if (!told) {
      console.log(`waiting for the download lock, held by ${owner ? `${owner.id} (${owner.kind}) since ${owner.began}` : 'another operator'}`);
      told = true;
    }
    if (Date.now() - began > LOCK_STALE_MS + POLL_MS * 4) fail('the lock did not come free');
    await sleep(POLL_MS);
  }
  const owner = { id: options.id, kind: options.kind, from: options.from, began: new Date().toISOString(), before: options.kind === 'image' ? folderNow(options.from) : namedLike(options, folderNow(options.from)) };
  writeJsonAtomic(ownerFile(lock), owner);
  return owner;
}

function release(options) {
  rmSync(lockOf(options), { recursive: true, force: true });
}

const modelName = (id) => new RegExp(`^${escapeRegExp(id)}( \\(\\d+\\))?\\.glb$`, 'i');

function namedLike({ id }, seen) {
  const wanted = modelName(id);
  return Object.fromEntries(Object.entries(seen).filter(([name]) => wanted.test(name)));
}

function candidates(options, before) {
  const right = options.kind === 'image' ? (name) => IMAGE.includes(extname(name).toLowerCase()) : (name) => modelName(options.id).test(name);
  const found = readdirSync(options.from).filter((name) => !UNFINISHED.test(name) && right(name)).flatMap((name) => {
    const stat = statSync(join(options.from, name), { throwIfNoEntry: false });
    return stat?.isFile() && stat.size > 0 && before[name] !== stat.mtimeMs ? [[name, { size: stat.size, modified: stat.mtimeMs }]] : [];
  });
  return options.kind === 'model' ? found.sort((a, b) => b[1].modified - a[1].modified).slice(0, 1) : found;
}

function move(from, to) {
  try {
    renameSync(from, to);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    copyFileSync(from, to);
    unlinkSync(from);
  }
}

async function waitForFile(options, owner) {
  const until = Date.now() + options.timeoutS * 1000;
  const sizes = new Map();
  for (;;) {
    const found = candidates(options, owner.before);
    const settled = found.filter(([name, file]) => {
      const last = sizes.get(name);
      if (!last || last.size !== file.size || last.modified !== file.modified) {
        sizes.set(name, { size: file.size, modified: file.modified, since: Date.now() });
        return false;
      }
      return Date.now() - last.since >= STABLE_MS;
    });
    if (found.length > 1) throw new Error(`${found.length} new files arrived (${found.map(([name]) => name).join(', ')}): cannot tell which is ${options.id}'s; each is left where it is`);
    if (settled.length === 1) return settled[0][0];
    if (Date.now() > until) throw new Error(`no new ${options.kind === 'image' ? 'image (.png, .jpg, .webp)' : `${options.id}.glb`} finished arriving in ${options.from} within ${options.timeoutS} s${found.length ? ` (${found[0][0]} was still changing)` : ''}`);
    await sleep(POLL_MS);
  }
}

async function take(options, owner) {
  try {
    const name = await waitForFile(options, owner);
    mkdirSync(TAKEN, { recursive: true });
    const kept = join(TAKEN, options.kind === 'image' ? `${options.id}.concept${extname(name).toLowerCase()}` : `${options.id}.glb`);
    rmSync(kept, { force: true });
    move(join(options.from, name), kept);
    console.log(`took ${name}`);
    console.log(kept);
  } finally {
    release(options);
  }
}

const options = readCommand(TAKE_DOWNLOAD);
try {
  if (options.mode === 'release') {
    release(options);
    console.log(`released the ${options.kind} lock of ${options.id}`);
  } else if (options.mode === 'begin') {
    await takeLock(options);
    console.log(`lock taken for ${options.id} (${options.kind}); click the download now, then: pnpm take-download -- ${options.id} --kind ${options.kind} --take`);
  } else if (options.mode === 'take') {
    const owner = readOwner(lockOf(options));
    if (!owner || owner.id !== options.id || owner.kind !== options.kind) fail(`${options.id} holds no ${options.kind} lock: run --begin before clicking the download${owner ? ` (the lock is held by ${owner.id}, ${owner.kind})` : ''}`);
    await take({ ...options, from: owner.from }, owner);
  } else {
    const owner = await takeLock(options);
    if (options.kind === 'model') owner.before = {};
    await take(options, owner);
  }
} catch (error) {
  fail(error.message);
}
