import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { createServer as createHttp, request as httpRequest } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'node:util';
import { createServer as createVite } from 'vite';
import { HOST, PRIVATE_SERVICE, SERVICE_DIR, SERVICE_PORT, SERVICE_VITE_PORT, freePort, launchBrowser, listening, openPage } from './browser.mjs';
import { PROJECT, STUDIO, forgetProjectModules, isNever, oneStudioCopy, oneThree, projectModules, projectPaths, studioCopyOf } from '../config.mjs';
import { watchHeat } from './cardWatch.mjs';
import { GPU_PROBE, chromePlan, stopChrome } from './chrome.mjs';
import { clockKey, clockScript } from './clock.mjs';
import { studioOf, worktreesOf } from './checkouts.mjs';
import { flag, readCommand } from './cli.mjs';
import { codePrint, filesPrint, serverCode } from './codePrint.mjs';
import { codeFiles } from '../pipeline/bake/inputs.mjs';
import { EVERY_OWNER, WRITING, forgetFiles, forgetOwned, moduleEdits } from './edits.mjs';
import { HOT_ROUTE, HOT_SERVER, hotUpdates } from './hot.mjs';
import { staticFolders } from './staticFiles.mjs';
import { runPageJob } from './pageJob.mjs';
import { propsApi } from './propsApi.mjs';
import { labDesk } from '../labs/lab/server.js';
import { modelsDesk } from '../pages/models/server.js';
import { motionGraphDesk } from '../labs/motion-graph/server.js';
import { KEPT_THROUGH_BREAK, PAGE_TIMEOUT_MS, checkPageRequest, checkRequest, sheetFile, shootSheet } from './shoot.mjs';

const WORKTREE_JOB_S = 240;
const MAIN_JOB_S = 600;
const WORKTREE_STALL_S = 150;
const MAIN_STALL_S = 180;
const QUEUE_WAIT_S = 300;
export const WORKTREE_VIEWS = 12;
const TELL_EVERY_S = 30;
const WATCH_EVERY_MS = 5000;
const ANSWER_MARGIN_S = 5;
const PAGES_AT_ONCE = 4;
const KEPT_PAGES = 12;
const KEPT_SCENE_PAGES = 6;
const KEPT_IDLE_MS = 15 * 60 * 1000;
const CLOSE_WITHIN_MS = 5000;
const MAIN = PROJECT.main;
const WORKTREE = PROJECT.worktree;
const CONTENT_DATA = ['assets', 'materials', 'catalogue', 'data', 'data/floors', 'plants', 'kit'];
const FALLBACK_DATA = ['assets', 'materials'];
const PAGE_SERVER_START_MS = 90000;
const PAGE_SERVER_IDLE_MS = 15 * 60 * 1000;
const CHROME_IDLE_MS = 10 * 60 * 1000;

const within = (ms, promise) => Promise.race([promise, new Promise((done) => setTimeout(done, ms))]);

function scheduler(countNow, changed) {
  const running = [];
  const waiting = [];
  const next = () => {
    for (const ticket of [...waiting]) {
      if (running.some((other) => other.alone)) return;
      if (ticket.alone ? running.length : running.length >= countNow()) return;
      if (running.some((other) => other.within === ticket.within)) continue;
      waiting.splice(waiting.indexOf(ticket), 1);
      running.push(ticket);
      changed(running);
      ticket.run().finally(() => {
        running.splice(running.indexOf(ticket), 1);
        changed(running);
        next();
      });
    }
  };
  return {
    enter: (ticket) => {
      waiting.push(ticket);
      next();
    },
    leave: (ticket) => {
      if (waiting.includes(ticket)) waiting.splice(waiting.indexOf(ticket), 1);
    },
    wake: next,
    running,
    waiting,
  };
}

const seconds = (ms) => Math.round(ms / 1000);

const projects = new Map();
const checkoutsInside = new Set();

function pathsOf(root) {
  const config = join(root, 'studio.config.mjs');
  const key = `${root} ${statSync(config, { throwIfNoEntry: false })?.mtimeMs ?? 0}`;
  if (!projects.has(key)) projects.set(key, projectPaths(root));
  return projects.get(key);
}

async function checkoutOf(root) {
  if (typeof root !== 'string' || !existsSync(join(root, 'studio.config.mjs'))) throw new Error(`root must be the absolute path of a checkout with a studio.config.mjs, got ${root}`);
  const real = realpathSync(resolve(root));
  const main = realpathSync(MAIN);
  const inside = relative(main, real);
  const outside = inside.startsWith('..') || isAbsolute(inside) || resolve(main, inside) !== real;
  if (outside && !worktreesOf(main).some((tree) => tree.path === real) && !worktreesOf(real).length) throw new Error(`${root} is not in a git checkout: the shot service serves the main checkout, folders inside it, its worktrees, and any other project's checkout or worktree`);
  const paths = await pathsOf(real);
  const ownStudio = studioOf(real);
  const within = outside ? real : inside.split(sep).join('/');
  if (!outside && within) checkoutsInside.add(within);
  return { root: real, within, outside, paths, config: filesPrint([join(real, 'studio.config.mjs')]), studio: ownStudio.submodule ? `${ownStudio.path}/` : '' };
}

const isProjectPage = (checkout, path) => checkout.outside || !path.replace(/^\/+/, '').startsWith(checkout.studio);
const slotOf = (checkout, path) => `${checkout.within} ${path.replace(/^\/+/, '')}`;

function folderPrint(path) {
  if (!existsSync(path)) return `${path} none`;
  const files = readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isFile() && !entry.name.endsWith(WRITING)).map((entry) => entry.name).sort();
  return [path, ...files.map((name) => {
    const stat = statSync(join(path, name), { throwIfNoEntry: false });
    return stat ? `${name} ${stat.size} ${stat.mtimeMs}` : `${name} gone`;
  })].join('\n');
}

function dataPrint({ root, paths }) {
  const main = realpathSync(MAIN);
  const world = join(paths.out, 'world'), packed = existsSync(world) ? readdirSync(world, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => join(world, name)).concat(world) : [];
  const folders = [paths.baked, ...packed, ...CONTENT_DATA.map((folder) => join(paths.content, folder)), ...(root === main ? [] : FALLBACK_DATA.map((folder) => join(paths.mainContent, folder)))];
  return createHash('sha1').update(folders.map(folderPrint).join('\n')).digest('hex');
}

function checkoutOfFile(file) {
  const parts = relative(realpathSync(MAIN), resolve(file)).split(sep);
  if (parts[0] === '..' || parts.includes('node_modules')) return EVERY_OWNER;
  const path = parts.join('/');
  return [...checkoutsInside].filter((within) => path === within || path.startsWith(`${within}/`)).sort((a, b) => b.length - a.length)[0] ?? '';
}

const rootOfFile = (file) => join(realpathSync(MAIN), checkoutOfFile(file ?? MAIN) ?? '');

async function startService() {
  if (WORKTREE && !PRIVATE_SERVICE) throw new Error('the shot service runs in the main checkout only (a private one on another port, SHOT_SERVICE_PORT, may run from a worktree)');
  if (await listening(SERVICE_PORT)) throw new Error(`port ${SERVICE_PORT} is taken: is the shot service already running?`);
  if (SERVICE_VITE_PORT && (await listening(SERVICE_VITE_PORT))) throw new Error(`port ${SERVICE_VITE_PORT} (SHOT_SERVICE_VITE_PORT) is taken: name another, or leave it out and the service takes a free one`);
  const vitePort = SERVICE_VITE_PORT ?? (await freePort());
  const vite = await createVite({
    configFile: false,
    root: MAIN,
    cacheDir: SERVICE_DIR,
    appType: 'mpa',
    logLevel: 'warn',
    clearScreen: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [staticFolders((within) => join(MAIN, within)), oneThree(),oneStudioCopy(), propsApi(MAIN, (file) => pathsOf(rootOfFile(file))), modelsDesk(), motionGraphDesk(), labDesk(), projectModules(rootOfFile)],
    server: { host: HOST, port: vitePort, strictPort: true, ...HOT_SERVER, watch: null, fs: { strict: true, allow: [MAIN] }, headers: { 'Document-Policy': 'js-profiling' } },
  });
  await vite.listen();
  const origin = `http://${HOST}:${vitePort}`;
  const startedCode = codePrint();
  const kept = new Map();
  const chromes = new Map();
  const planOf = (request, checkout) => chromePlan({ gpu: request.browser?.gpu ?? Boolean(checkout?.paths.config.shots?.gpu ?? PROJECT.config.shots?.gpu), headed: Boolean(request.browser?.headed), unpaced: Boolean(request.browser?.unpaced), shots: checkout?.paths.config.shots ?? PROJECT.config.shots });
  const chrome = async (plan) => {
    const running = chromes.get(plan.key);
    if (running?.browser.isConnected()) {
      running.usedAt = Date.now();
      return running.browser;
    }
    if (running) for (const [slot, session] of kept) if (session.plan === plan.key) kept.delete(slot);
    const browser = await launchBrowser(plan);
    chromes.set(plan.key, { browser, usedAt: Date.now() });
    return browser;
  };
  await chrome(planOf({}, null));
  const heat = watchHeat({ log: console.log, tooHot: (reason) => stop(reason), cooled: () => pages.wake() });
  const pages = scheduler(() => (heat.warm ? 1 : PAGES_AT_ONCE), (running) => heat.drawing(running.some((ticket) => ticket.gpu)));

  const pageServers = new Map();
  async function pageServerOf(checkout) {
    const code = studioCopyOf(checkout.root);
    const print = filesPrint([...serverCode(code, 'pageServer.mjs'), join(checkout.root, 'studio.config.mjs'), ...codeFiles(...checkout.paths.desks)]);
    const kept = pageServers.get(checkout.root);
    if (kept && kept.print === print && kept.child.exitCode === null) {
      kept.usedAt = Date.now();
      return kept;
    }
    if (kept) kept.child.kill();
    const child = spawn(process.execPath, [join(code, 'tools', 'pageServer.mjs')], { cwd: checkout.root, env: { ...process.env, STUDIO_PROJECT: checkout.root }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const said = [];
    const started = await new Promise((done) => {
      const timer = setTimeout(() => done(null), PAGE_SERVER_START_MS);
      let text = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        text += chunk;
        const line = text.split('\n').find((one) => one.startsWith('{'));
        if (!line) return;
        clearTimeout(timer);
        done(JSON.parse(line));
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => said.push(chunk));
      child.on('exit', () => {
        clearTimeout(timer);
        done(null);
      });
    });
    if (!started) {
      child.kill();
      throw new Error(`the page server of ${checkout.root} did not start (${join(code, 'tools', 'pageServer.mjs')}): ${said.join('').trim().split('\n').slice(-4).join(' | ') || 'no word from it'}`);
    }
    const server = { child, print, origin: `http://${HOST}:${started.port}/`, studio: code, usedAt: Date.now() };
    pageServers.set(checkout.root, server);
    console.log(`page server for ${checkout.root} on :${started.port} (Studio code ${code})`);
    return server;
  }

  const baseOf = async (checkout, path) => (isProjectPage(checkout, path) ? (await pageServerOf(checkout)).origin : `${origin}/${checkout.within ? `${checkout.within}/` : ''}`);

  setInterval(() => {
    for (const [root, server] of pageServers) if (Date.now() - server.usedAt > PAGE_SERVER_IDLE_MS) {
      server.child.kill();
      pageServers.delete(root);
    }
    for (const session of kept.values()) {
      if (session.busy) continue;
      if (!existsSync(session.root)) closeKept(session, `its checkout ${session.root} is gone`);
      else if (Date.now() - session.usedAt > KEPT_IDLE_MS) closeKept(session, `nobody asked for it in ${KEPT_IDLE_MS / 60000} minutes`);
    }
    const first = planOf({}, null).key;
    for (const [key, running] of chromes) if (key !== first && Date.now() - running.usedAt > CHROME_IDLE_MS && ![...kept.values()].some((session) => session.plan === key)) {
      stopChrome(running.browser);
      chromes.delete(key);
    }
  }, 60000).unref();

  const hot = hotUpdates(vite);
  const editsSince = moduleEdits(vite.moduleGraph, checkoutOfFile);
  const unforgotten = new Map();
  const grownOwners = new Set();
  const keptOf = (within) => [...kept.values()].filter((session) => session.within === within);
  function noteEdits() {
    const { files, grown } = editsSince();
    for (const [file, owner] of files) {
      if (owner === EVERY_OWNER) {
        forgetFiles(vite.moduleGraph, [file]);
        for (const session of kept.values()) session.reload ||= `${file} is shared by every checkout`;
        continue;
      }
      if (!unforgotten.has(owner)) unforgotten.set(owner, new Set());
      unforgotten.get(owner).add(file);
      for (const session of keptOf(owner)) session.edited.add(file);
    }
    for (const [owner, folder] of grown) {
      grownOwners.add(owner);
      for (const session of keptOf(owner)) if (!session.server) session.reload ||= `files were added to or removed from ${relative(session.root, folder) || 'its root'}`;
    }
  }
  function forgetEdits(within) {
    noteEdits();
    forgetFiles(vite.moduleGraph, unforgotten.get(within) ?? []);
    unforgotten.delete(within);
    if (grownOwners.delete(within)) forgetOwned(vite.moduleGraph, checkoutOfFile, within);
    forgetProjectModules(vite.moduleGraph);
  }
  const configsSeen = new Map();
  function forgetChangedConfig(checkout) {
    const seen = configsSeen.get(checkout.root);
    configsSeen.set(checkout.root, checkout.config);
    if (seen !== undefined && seen !== checkout.config) vite.moduleGraph.invalidateAll();
  }
  const askHot = (server, body) => fetch(new URL(HOT_ROUTE, server), { method: 'POST', body: JSON.stringify(body) }).then((answer) => answer.json());
  async function updatesOf(session) {
    if (session.server) return askHot(session.server, { page: session.slot });
    const files = [...session.edited];
    session.edited.clear();
    if (!files.length) return {};
    const found = await hot(files, (file) => relative(session.root, file).split(sep).join('/'));
    if (found.broken) await editAgain(session, files);
    return found;
  }

  async function editAgain(session, files) {
    if (session.server) return askHot(session.server, { again: files, page: session.slot });
    for (const file of files) session.edited.add(file);
  }

  async function closeKept(session, why) {
    if (kept.get(session.slot) === session) kept.delete(session.slot);
    if (why) console.log(`closed the kept page of ${session.where} (${session.path}), unused for ${seconds(Date.now() - session.usedAt)} s: ${why}`);
    await within(CLOSE_WITHIN_MS, session.page.close().catch(() => {}));
  }

  const roomOf = (session) => (session.job ? 1 : KEPT_PAGES / KEPT_SCENE_PAGES);
  async function keepRoom(where, job = false) {
    const asked = roomOf({ job });
    while ([...kept.values()].reduce((sum, session) => sum + roomOf(session), 0) + asked > KEPT_PAGES) {
      const [oldest] = [...kept.values()].filter((session) => !session.busy).sort((a, b) => a.usedAt - b.usedAt);
      if (!oldest) return;
      await closeKept(oldest, `${where} asked for a page, and the kept pages are full (${KEPT_PAGES} pages of a page job, or ${KEPT_SCENE_PAGES} of the scene page, which holds far more): the least recently used goes`);
    }
  }

  async function pageAttempt(request, checkout, ticket) {
    forgetChangedConfig(checkout);
    forgetEdits(checkout.within);
    const plan = planOf(request, checkout);
    const browser = await chrome(plan);
    const base = request.origin ?? (await baseOf(checkout, request.path));
    const began = Date.now();
    const keep = Boolean(request.keep) && !request.measure;
    const server = isProjectPage(checkout, request.path) ? base : null;
    const tolerant = Boolean(request.tolerant);
    const data = keep ? dataPrint(checkout) : '';
    const slot = slotOf(checkout, request.path);
    const was = keep ? kept.get(slot) : null;
    let held = null;
    if (was) {
      const found = was.job && was.base === base ? await updatesOf(was) : {};
      const same = was.job && !request.fresh && !was.reload && !Object.keys(found).length && was.key === ticket.key && was.base === base && was.config === checkout.config && was.data === data && was.tolerant === tolerant;
      if (same) {
        held = Object.assign(was, { busy: true, doing: 'starting', movedAt: Date.now() });
        ticket.session = held;
      } else await closeKept(was);
    }
    let alarm;
    const expired = new Promise((_, reject) => { alarm = setTimeout(() => reject(new Error(`timed out after ${Math.round((request.timeoutMs ?? PAGE_TIMEOUT_MS) / 1000)} s while ${ticket.session?.doing ?? 'opening a page'}`)), request.timeoutMs ?? PAGE_TIMEOUT_MS); });
    expired.catch(() => {});
    const openFresh = async () => {
      if (keep) await keepRoom(ticket.where, true);
      if (keep && server) await askHot(server, { reset: true, page: slot });
      const session = { ...(await openPage(browser, new URL(base).origin, request.size, { tolerant, outside: true, hot: keep })), busy: true, doing: 'starting', movedAt: Date.now() };
      if (keep) {
        Object.assign(session, { job: true, tolerant, key: ticket.key, slot, root: checkout.root, within: checkout.within, where: ticket.where, path: request.path, base, server, config: checkout.config, data, plan: plan.key, loaded: null, held: false, edited: new Set(), reload: '', usedAt: Date.now() });
        kept.set(slot, session);
      }
      session.page.on('requestfinished', () => { session.movedAt = Date.now(); });
      await session.page.addInitScript(() => {
        const tick = () => {
          window.studioTicks = (window.studioTicks ?? 0) + 1;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      ticket.session = session;
      return session;
    };
    const step = (name, promise, session) => {
      session.doing = name;
      const done = Promise.race([promise, session.failed, expired]);
      done.then(() => { session.movedAt = Date.now(); }, () => {});
      return done;
    };
    try {
      const reply = await runPageJob({ openFresh, browser, base, held, keep }, request, step);
      return { reply: { ...reply, chrome: plan.words }, reused: Boolean(held) };
    } catch (error) {
      const said = String(error.message ?? error).split('\n')[0];
      const page = [...(ticket.session?.errors ?? [])];
      if (keep && ticket.session) await closeKept(ticket.session);
      return { reply: { errors: page.length && !said.startsWith('timed out') ? page : [said, ...page], warnings: ticket.session?.warnings ?? [], pictures: [], views: [], ms: Date.now() - began }, reused: Boolean(held) };
    } finally {
      clearTimeout(alarm);
      if (!keep) await ticket.session?.page.close().catch(() => {});
      else if (ticket.session) Object.assign(ticket.session, { busy: false, usedAt: Date.now() });
      noteEdits();
    }
  }

  function whyLoad(held, request, checkout, { key, base, data }) {
    if (!held) return 'no page was kept for this checkout and path';
    if (held.job) return 'the kept page was opened for a page job';
    if (request.fresh) return 'a fresh load was asked (--fresh)';
    if (held.key !== key) return 'the kept page was opened at another size, browser or clock';
    if (held.base !== base) return 'its page server started again';
    if (held.config !== checkout.config) return 'studio.config.mjs changed';
    if (held.data !== data && request.path !== `${checkout.studio}pages/props/`) return 'the baked models or the content data changed';
    return held.reload;
  }

  async function openKept(request, checkout, ticket, { key, plan, base, data }) {
    await keepRoom(ticket.where);
    const server = isProjectPage(checkout, request.path) ? base : null;
    const slot = slotOf(checkout, request.path);
    if (server) await askHot(server, { reset: true, page: slot });
    const opened = { ...(await openPage(await chrome(plan), new URL(base).origin, request.size, { hot: true })), key, slot, root: checkout.root, within: checkout.within, where: ticket.where, path: request.path, base, server, config: checkout.config, data, plan: plan.key, loaded: null, held: false, edited: new Set(), reload: '', usedAt: Date.now() };
    if (request.clock) await opened.page.addInitScript(clockScript(request.clock));
    opened.page.on('requestfinished', () => { opened.movedAt = Date.now(); });
    kept.set(slot, opened);
    return opened;
  }

  async function aloneAttempt(request, checkout, ticket, { plan, base }) {
    const session = { ...(await openPage(await chrome(plan), new URL(base).origin, request.size)), loaded: null, held: false, busy: true, doing: 'starting', movedAt: Date.now() };
    if (request.clock) await session.page.addInitScript(clockScript(request.clock));
    session.page.on('requestfinished', () => { session.movedAt = Date.now(); });
    ticket.session = session;
    try {
      return { reply: await shootSheet(session, base, request, checkout.paths.shots, { updates: null, why: 'a measure runs alone on a page of its own' }), reused: false };
    } finally {
      await session.page.close().catch(() => {});
      noteEdits();
    }
  }

  async function attempt(request, checkout, ticket) {
    if (request.kind === 'page') return pageAttempt(request, checkout, ticket);
    forgetChangedConfig(checkout);
    forgetEdits(checkout.within);
    const plan = planOf(request, checkout);
    const facts = { key: ticket.key, plan, base: await baseOf(checkout, request.path), data: dataPrint(checkout) };
    if (request.alone) return aloneAttempt(request, checkout, ticket, facts);
    const held = kept.get(slotOf(checkout, request.path));
    let why = whyLoad(held, request, checkout, facts);
    const found = why ? {} : await updatesOf(held);
    if (found.broken) {
      held.usedAt = Date.now();
      return { reply: { errors: [`${found.broken} ${KEPT_THROUGH_BREAK}`], views: [], ms: 0, editBroken: true }, reused: true };
    }
    why ||= found.reload ?? '';
    if (held && why) await closeKept(held);
    let session = why ? await openKept(request, checkout, ticket, facts) : held;
    let swap = { updates: found.updates ?? null, edited: found.edited ?? [], files: found.files ?? [], why: why || 'the page was not loaded' };
    if (!why && session.data !== facts.data) {
      Object.assign(session, { loaded: null, data: facts.data });
      swap = { updates: null, why: 'the baked models or the content data changed' };
    }
    const shootOn = async () => {
      Object.assign(session, { busy: true, doing: 'starting', movedAt: Date.now() });
      ticket.session = session;
      return shootSheet(session, facts.base, request, checkout.paths.shots, swap);
    };
    try {
      let reply = await shootOn();
      const reloaded = Boolean(reply.reload && !ticket.cancelled);
      if (reloaded) {
        await closeKept(session);
        session = await openKept(request, checkout, ticket, facts);
        swap = { updates: null, why: reply.reload };
        reply = await shootOn();
      }
      if (reply.reload) reply = { ...reply, errors: [`the page asked to load again after a fresh load: ${reply.reload}`] };
      if (reply.editBroken) await editAgain(session, swap.files);
      else if (reply.errors.length) await closeKept(session);
      return { reply, reused: !why && !reloaded };
    } finally {
      session.busy = false;
      session.usedAt = Date.now();
      noteEdits();
    }
  }

  const listed = (tickets) => tickets.map((job) => `${job.where} ${job.sheet} (${job.started ? `running ${seconds(Date.now() - job.started)} s` : `waiting ${seconds(Date.now() - job.asked)} s`})`).join(', ') || 'nothing';
  const ahead = (ticket) => `place ${pages.waiting.indexOf(ticket) + 1} in the queue; running: ${listed(pages.running)}; waiting ahead: ${listed(pages.waiting.slice(0, pages.waiting.indexOf(ticket)))}`;

  function cancel(ticket, why) {
    if (ticket.cancelled) return;
    ticket.cancelled = why;
    pages.leave(ticket);
    ticket.answer({ errors: [why], views: [], ms: ticket.started ? Date.now() - ticket.started : 0 });
    if (!ticket.started) return;
    if (ticket.session && kept.get(ticket.session.slot) === ticket.session) closeKept(ticket.session).then(ticket.stop);
    else {
      ticket.session?.page?.close().catch(() => {});
      ticket.stop();
    }
  }

  async function watchStall(ticket, ready) {
    const { session } = ticket;
    if (!session || ticket.cancelled || ticket.probing) return;
    ticket.probing = true;
    const seen = await within(WATCH_EVERY_MS, session.page.evaluate((name) => JSON.stringify([window[name] ?? null, window.shotProgress ?? null]), ready).catch(() => undefined));
    ticket.probing = false;
    if (seen !== undefined && seen !== ticket.seen) Object.assign(ticket, { seen, movedAt: Date.now() });
    const last = Math.max(ticket.started, ticket.movedAt ?? 0, session.movedAt ?? 0);
    const stallS = ticket.within ? WORKTREE_STALL_S : MAIN_STALL_S;
    if (Date.now() - last > stallS * 1000) cancel(ticket, `stalled: the page drew no new frame (window.${ready} and window.shotProgress did not change) and finished no step for ${stallS} s, while ${session.doing}`);
  }

  async function run(request, checkout, ticket) {
    if (ticket.cancelled) return;
    ticket.started = Date.now();
    const left = ticket.allowedS - (ticket.started - ticket.asked) / 1000 - ANSWER_MARGIN_S;
    ticket.limitS = Math.max(1, Math.floor(Math.min(ticket.ceilingS, left)));
    const bound = ticket.limitS < ticket.ceilingS ? `the ${ticket.limitS} s its client had left` : `the ${ticket.ceilingS} s ceiling for a job from ${ticket.within ? 'a worktree' : 'the main checkout'}`;
    const ceiling = setTimeout(() => cancel(ticket, `stopped at ${bound}, while ${ticket.session?.doing ?? 'opening a page'}: split the sheet or use a specimen`), ticket.limitS * 1000);
    const watch = setInterval(() => watchStall(ticket, request.kind === 'page' ? 'studioTicks' : request.ready), WATCH_EVERY_MS);
    const bounded = { ...request, timeoutMs: Math.min(request.timeoutMs ?? PAGE_TIMEOUT_MS, ticket.limitS * 1000) };
    const tries = async () => {
      const first = await attempt(bounded, checkout, ticket);
      const timedOut = first.reply.errors.some((error) => error.startsWith('timed out'));
      if (ticket.cancelled || !first.reply.errors.length || !first.reused || timedOut || first.reply.editBroken) return first.reply;
      const second = await attempt(bounded, checkout, ticket);
      return { ...second.reply, retried: first.reply.errors.join(' | ') };
    };
    try {
      if (request.kind !== 'page') rmSync(sheetFile(checkout.paths.shots, request), { force: true });
      ticket.answer(await Promise.race([tries(), ticket.stopped]));
    } catch (error) {
      ticket.answer({ errors: [String(error.message ?? error).split('\n')[0]], views: [], ms: Date.now() - ticket.started });
    } finally {
      clearTimeout(ceiling);
      clearInterval(watch);
    }
  }

  async function shoot(request, ticket) {
    if (stopping) throw new Error(`the shot service is stopping: ${stopping}`);
    if (request.kind === 'page') checkPageRequest(request);
    else checkRequest(request);
    const checkout = await checkoutOf(request.root);
    const where = (checkout.outside ? relative(dirname(realpathSync(MAIN)), checkout.root) : checkout.within) || 'main';
    if (isNever(checkout.paths, request.path)) throw new Error(`refused: ${request.path} is a page no tool opens (never in studio.config.mjs)`);
    if (checkout.within && request.views.length > WORKTREE_VIEWS) throw new Error(`refused: ${request.views.length} views in one sheet, and a sheet from a worktree takes at most ${WORKTREE_VIEWS}: split it (studio look ... --per ${WORKTREE_VIEWS}) or use a specimen`);
    const askedS = (request.timeoutMs ?? PAGE_TIMEOUT_MS) / 1000;
    const ceilingS = checkout.within ? Math.min(MAIN_JOB_S, Math.max(WORKTREE_JOB_S, Math.ceil(askedS))) : MAIN_JOB_S;
    const notes = askedS > ceilingS ? [`asked for ${Math.round(askedS)} s, but a job runs at most ${MAIN_JOB_S} s: it gets ${ceilingS} s`] : [];
    const tell = request.progress ? ticket.tell : () => {};
    const answered = new Promise((done) => { ticket.answer = done; });
    ticket.stopped = new Promise((done) => { ticket.stop = done; });
    Object.assign(ticket, {
      sheet: request.sheet, within: checkout.within, where, alone: Boolean(request.alone), gpu: planOf(request, checkout).gpu, asked: Date.now(), started: 0, cancelled: '', ceilingS,
      key: `${checkout.within}|${request.path}|${request.resizes ? 'any size' : `${request.size?.width}x${request.size?.height}`} at ${request.size?.dpr ?? 1}x|${planOf(request, checkout).key}|${clockKey(request.clock)}`,
      allowedS: Number(request.answerWithinS) > 0 ? Number(request.answerWithinS) : Infinity,
      run: () => run(request, checkout, ticket),
    });
    notes.forEach(tell);
    const waitS = Math.max(1, Math.floor(Math.min(QUEUE_WAIT_S, ticket.allowedS - ANSWER_MARGIN_S)));
    const waitTimer = setTimeout(() => { if (!ticket.started) cancel(ticket, `waited ${waitS} s in the queue and got no page; running: ${listed(pages.running)}; try again later`); }, waitS * 1000);
    const teller = setInterval(() => tell(ticket.started
      ? `running ${seconds(Date.now() - ticket.started)} s of at most ${ticket.limitS} s, ${ticket.session?.doing ?? 'opening a page'}`
      : `waiting ${seconds(Date.now() - ticket.asked)} s of at most ${waitS} s, ${ahead(ticket)}`), TELL_EVERY_S * 1000);
    if (ticket.gone) cancel(ticket, 'its client went away');
    else pages.enter(ticket);
    tell(ticket.started ? `running at once, at most ${ticket.limitS} s` : `queued: ${ahead(ticket)}`);
    let reply;
    try {
      reply = await answered;
    } finally {
      clearTimeout(waitTimer);
      clearInterval(teller);
      pages.leave(ticket);
    }
    const waitedMs = Date.now() - ticket.asked - reply.ms;
    const tenths = (ms) => (ms / 1000).toFixed(1);
    console.log(`${where}  ${request.sheet}  ${reply.views.length}/${request.views.length} views  ${tenths(reply.ms)} s, waited ${tenths(waitedMs)} s${reply.retried ? `  RETRIED ${reply.retried}` : ''}${reply.errors.length ? `  FAILED ${reply.errors.join(' | ')}` : ''}`);
    return { ...reply, notes, waitedMs };
  }

  const queue = () => [...pages.running, ...pages.waiting].map((job) => ({
    sheet: job.sheet,
    checkout: job.where,
    state: job.started ? (job.cancelled ? 'closing' : 'running') : 'waiting',
    waitedS: seconds((job.started || Date.now()) - job.asked),
    runningS: job.started ? seconds(Date.now() - job.started) : 0,
    ...(job.started && { limitS: job.limitS, at: job.session?.doing ?? 'opening a page' }),
  }));

  async function cancelJobs({ sheet, root }) {
    const within = root ? (await checkoutOf(root)).within : null;
    if (!sheet && within === null) throw new Error('POST /cancel takes { sheet } or { root } or both');
    const chosen = [...pages.running, ...pages.waiting].filter((job) => !job.cancelled && (!sheet || job.sheet === sheet) && (within === null || job.within === within));
    for (const job of chosen) cancel(job, 'cancelled by POST /cancel');
    return { cancelled: chosen.map((job) => `${job.where} ${job.sheet}`) };
  }

  async function gpuOf(request) {
    const checkout = request.root ? await checkoutOf(request.root) : null;
    const plan = planOf(request, checkout);
    const page = await (await chrome(plan)).newPage();
    try {
      return { ...(await page.evaluate(GPU_PROBE)), chrome: plan.words, errors: [] };
    } finally {
      await page.close().catch(() => {});
    }
  }

  const routes = { '/shoot': shoot, '/cancel': cancelJobs, '/gpu': gpuOf };
  const open = new Set();
  let stopping = '';
  const http = createHttp((req, res) => {
    const answer = (status, body) => {
      if (!res.headersSent) {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
      }
      res.end(`${JSON.stringify(body)}\n`);
    };
    const limits = { worktreeJobS: WORKTREE_JOB_S, mainJobS: MAIN_JOB_S, worktreeStallS: WORKTREE_STALL_S, mainStallS: MAIN_STALL_S, queueWaitS: QUEUE_WAIT_S, worktreeViews: WORKTREE_VIEWS, oneJobPerCheckout: true, pagesAtOnce: PAGES_AT_ONCE, keptPages: KEPT_PAGES, keptScenePages: KEPT_SCENE_PAGES };
    if (req.method === 'GET' && req.url === '/status') return answer(200, { running: pages.running.length, waiting: pages.waiting.length, jobs: queue(), kept: [...kept.values()].map((session) => ({ checkout: session.where, path: session.path, busy: Boolean(session.busy), unusedS: session.busy ? 0 : seconds(Date.now() - session.usedAt) })), vite: origin, studio: STUDIO, code: startedCode, stale: codePrint() !== startedCode, chromes: [...chromes.keys()], pageServers: [...pageServers].map(([root, server]) => `${root} ${server.origin}`), limits });
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    if (req.method === 'POST' && req.url === '/stop') {
      req.on('end', () => {
        const { reason } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        answer(200, { stopping: true, running: pages.running.length, waiting: pages.waiting.length });
        stop(reason || 'asked through POST /stop, with no reason given');
      });
      return;
    }
    const route = req.method === 'POST' && routes[req.url];
    if (!route) return answer(400, { errors: [`POST ${Object.keys(routes).join(' | ')} with a JSON body, GET /status, POST /stop with { reason }`] });
    open.add(res);
    res.on('close', () => open.delete(res));
    const ticket = {
      tell: (text) => {
        if (res.writableEnded || res.destroyed) return;
        if (!res.headersSent) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/x-ndjson');
        }
        res.write(`${JSON.stringify({ progress: text })}\n`);
      },
    };
    res.on('close', () => {
      if (res.writableEnded) return;
      ticket.gone = true;
      if (ticket.answer) cancel(ticket, 'its client went away');
    });
    req.on('end', async () => {
      try {
        answer(200, await route(JSON.parse(Buffer.concat(chunks).toString('utf8')), ticket));
      } catch (error) {
        answer(200, { errors: [String(error.message ?? error)], views: [], ms: 0 });
      }
    });
  });
  await new Promise((done) => http.listen(SERVICE_PORT, HOST, done));
  const stop = async (reason, code = 0) => {
    if (stopping) return;
    stopping = reason;
    const told = [...open].filter((res) => !res.writableEnded);
    console.log(`stopping: ${reason}; ${told.length} client${told.length === 1 ? '' : 's'} told at once (${pages.running.length} running, ${pages.waiting.length} waiting)`);
    for (const ticket of [...pages.waiting]) pages.leave(ticket);
    heat.quit();
    for (const res of told) {
      if (!res.headersSent) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
      }
      res.end(`${JSON.stringify({ errors: [`the shot service stopped: ${reason}`], stopped: reason, views: [], ms: 0 })}\n`);
    }
    await within(CLOSE_WITHIN_MS, Promise.all(told.map((res) => new Promise((done) => (res.writableFinished ? done() : res.on('close', done))))));
    http.close();
    http.closeAllConnections();
    for (const server of pageServers.values()) server.child.kill();
    await within(CLOSE_WITHIN_MS, Promise.all([...chromes.values()].map((running) => stopChrome(running.browser))));
    await within(CLOSE_WITHIN_MS, vite.close());
    console.log(`stopped: ${reason}`);
    process.exit(code);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(`it was sent ${signal}`));
  process.on('uncaughtException', (error) => {
    console.error(error?.stack ?? error);
    stop(`it crashed: ${String(error?.message ?? error).split('\n')[0]}`, 1);
  });
  console.log(`shot service on :${SERVICE_PORT} (vite :${vitePort}, root ${MAIN}, ${PAGES_AT_ONCE} pages at once, a measure alone, one job per checkout, a job from a worktree what it asks with at least ${WORKTREE_JOB_S} s, no job more than ${MAIN_JOB_S} s, closed after ${WORKTREE_STALL_S} s (${MAIN_STALL_S} s from the main checkout) without a frame or a step, at most ${QUEUE_WAIT_S} s in the queue, at most ${WORKTREE_VIEWS} views in a worktree sheet, one page kept loaded per checkout and path, ${KEPT_SCENE_PAGES} of the scene page or ${KEPT_PAGES} of a page job at most, each closed after ${KEPT_IDLE_MS / 60000} minutes unasked); every checkout sends its shots here`);
}

function askStop() {
  const ask = httpRequest({ host: HOST, port: SERVICE_PORT, path: '/stop', method: 'POST' }, (reply) => {
    reply.resume();
    reply.on('end', () => console.log(`shot service on :${SERVICE_PORT} stopped`));
  });
  ask.on('error', () => console.log(`no shot service on :${SERVICE_PORT}`));
  ask.end(JSON.stringify({ reason: `asked by shots serve --stop from ${process.cwd()}` }));
}

const two = (n) => String(n).padStart(2, '0');
const stamp = (at = new Date()) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;

function stampEveryLine() {
  for (const level of ['log', 'warn', 'error']) {
    const write = console[level].bind(console);
    console[level] = (...said) => write(`${stamp()}  ${format(...said)}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.on('unhandledRejection', (error) => console.error(`shots:serve: ${error?.message ?? error}`));
  const { stop } = readCommand({
    name: 'shots:serve',
    usage: 'usage: studio shots serve [--stop]\n  starts the shot service in the main checkout (a private one on another port, SHOT_SERVICE_PORT, may run from a worktree)',
    flags: [flag('--stop', 'asks the running shot service to stop')],
  });
  if (stop) askStop();
  else {
    stampEveryLine();
    startService().catch((error) => {
      console.error(`shots:serve: ${error.message}`);
      process.exit(1);
    });
  }
}
