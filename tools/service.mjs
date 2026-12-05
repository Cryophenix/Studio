import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { createServer as createHttp, request as httpRequest } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createVite } from 'vite';
import { HOST, PRIVATE_SERVICE, SERVICE_DIR, SERVICE_PORT, SERVICE_VITE_PORT, freePort, launchBrowser, listening, openPage } from './browser.mjs';
import { PROJECT, STUDIO, forgetProjectModules, isNever, oneStudioCopy, oneThree, projectModules, projectPaths, studioCopyOf } from '../config.mjs';
import { GPU_PROBE, chromePlan, stopChrome } from './chrome.mjs';
import { clockKey, clockScript } from './clock.mjs';
import { studioOf, worktreesOf } from './checkouts.mjs';
import { flag, readCommand } from './cli.mjs';
import { codePrint, filesPrint, serverCode } from './codePrint.mjs';
import { codeFiles } from '../pipeline/bake/inputs.mjs';
import { EDITS_ROUTE, EVERY_OWNER, WRITING, moduleEdits } from './edits.mjs';
import { staticFolders } from './staticFiles.mjs';
import { runPageJob } from './pageJob.mjs';
import { propsApi } from './propsApi.mjs';
import { labDesk } from '../labs/lab/server.js';
import { modelLabDesk } from '../labs/model-lab/server.js';
import { motionGraphDesk } from '../labs/motion-graph/server.js';
import { PAGE_TIMEOUT_MS, checkPageRequest, checkRequest, sheetFile, shootSheet } from './shoot.mjs';

const WORKTREE_JOB_S = 240;
const MAIN_JOB_S = 600;
const WORKTREE_STALL_S = 60;
const MAIN_STALL_S = 180;
const QUEUE_WAIT_S = 300;
export const WORKTREE_VIEWS = 12;
const TELL_EVERY_S = 30;
const WATCH_EVERY_MS = 5000;
const ANSWER_MARGIN_S = 5;
const PAGES_AT_ONCE = 1;
const WARM_PAGES = 1;
const WARM_FOR_MS = 3 * 60 * 1000;
const CLOSE_WITHIN_MS = 5000;
const MAIN = PROJECT.main;
const WORKTREE = PROJECT.worktree;
const CONTENT_DATA = ['assets', 'materials', 'catalogue', 'data', 'data/floors', 'plants', 'kit'];
const FALLBACK_DATA = ['assets', 'materials'];
const PAGE_SERVER_START_MS = 90000;
const PAGE_SERVER_IDLE_MS = 15 * 60 * 1000;
const CHROME_IDLE_MS = 10 * 60 * 1000;

const within = (ms, promise) => Promise.race([promise, new Promise((done) => setTimeout(done, ms))]);

function scheduler(count) {
  const running = [];
  const waiting = [];
  const next = () => {
    for (const ticket of [...waiting]) {
      if (running.length >= count) return;
      if (running.some((other) => other.within === ticket.within)) continue;
      waiting.splice(waiting.indexOf(ticket), 1);
      running.push(ticket);
      ticket.run().finally(() => {
        running.splice(running.indexOf(ticket), 1);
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
  const folders = [paths.baked, ...CONTENT_DATA.map((folder) => join(paths.content, folder)), ...(root === main ? [] : FALLBACK_DATA.map((folder) => join(paths.mainContent, folder)))];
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
    plugins: [staticFolders((within) => join(MAIN, within)), oneThree(),oneStudioCopy(), propsApi(MAIN, (file) => pathsOf(rootOfFile(file))), modelLabDesk(), motionGraphDesk(), labDesk(), projectModules(rootOfFile)],
    server: { host: HOST, port: vitePort, strictPort: true, hmr: false, watch: null, fs: { strict: true, allow: [MAIN] }, headers: { 'Document-Policy': 'js-profiling' } },
  });
  await vite.listen();
  const origin = `http://${HOST}:${vitePort}`;
  const startedCode = codePrint();
  const warm = new Map();
  const chromes = new Map();
  const planOf = (request, checkout) => chromePlan({ gpu: request.browser?.gpu ?? Boolean(checkout?.paths.config.shots?.gpu ?? PROJECT.config.shots?.gpu), headed: Boolean(request.browser?.headed), unpaced: Boolean(request.browser?.unpaced), shots: checkout?.paths.config.shots ?? PROJECT.config.shots });
  const chrome = async (plan) => {
    const kept = chromes.get(plan.key);
    if (kept?.browser.isConnected()) {
      kept.usedAt = Date.now();
      return kept.browser;
    }
    if (kept) for (const [key, session] of warm) if (session.plan === plan.key) warm.delete(key);
    const browser = await launchBrowser(plan);
    chromes.set(plan.key, { browser, usedAt: Date.now() });
    return browser;
  };
  await chrome(planOf({}, null));
  const pages = scheduler(PAGES_AT_ONCE);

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
    const first = planOf({}, null).key;
    for (const [key, kept] of chromes) if (key !== first && Date.now() - kept.usedAt > CHROME_IDLE_MS && ![...warm.values()].some((session) => session.plan === key && session.busy)) {
      stopChrome(kept.browser);
      chromes.delete(key);
    }
  }, 60000).unref();

  const codeEdits = new Map();
  const codeOf = (within) => `${codeEdits.get(EVERY_OWNER) ?? 0}.${codeEdits.get(within) ?? 0}`;
  const editsSince = moduleEdits(vite.moduleGraph, checkoutOfFile);
  function forgetEditedModules() {
    for (const owner of editsSince()) codeEdits.set(owner, (codeEdits.get(owner) ?? 0) + 1);
    forgetProjectModules(vite.moduleGraph);
  }
  const configsSeen = new Map();
  function forgetChangedConfig(checkout) {
    const seen = configsSeen.get(checkout.root);
    configsSeen.set(checkout.root, checkout.config);
    if (seen === undefined || seen === checkout.config) return;
    vite.moduleGraph.invalidateAll();
    codeEdits.set(checkout.within, (codeEdits.get(checkout.within) ?? 0) + 1);
  }
  async function pageServerEdits(checkout, path) {
    if (!isProjectPage(checkout, path)) return '';
    const reply = await fetch(new URL(EDITS_ROUTE, (await pageServerOf(checkout)).origin)).then((answer) => answer.json()).catch(() => null);
    return `.${reply?.edits ?? 'unknown'}`;
  }

  async function close(key) {
    const session = warm.get(key);
    warm.delete(key);
    if (session) await within(CLOSE_WITHIN_MS, session.page.close().catch(() => {}));
  }

  async function closeIdle() {
    const idle = [...warm].filter(([, session]) => !session.busy).sort((a, b) => a[1].usedAt - b[1].usedAt);
    const stale = idle.filter(([, session]) => Date.now() - session.usedAt > WARM_FOR_MS);
    const surplus = idle.slice(0, Math.max(0, warm.size - WARM_PAGES));
    for (const [key] of new Set([...stale, ...surplus])) await close(key);
  }
  setInterval(closeIdle, 60000).unref();

  async function pageAttempt(request, checkout, ticket) {
    forgetChangedConfig(checkout);
    forgetEditedModules();
    const plan = planOf(request, checkout);
    const browser = await chrome(plan);
    const base = await baseOf(checkout, request.path);
    const began = Date.now();
    let alarm;
    const expired = new Promise((_, reject) => { alarm = setTimeout(() => reject(new Error(`timed out after ${Math.round((request.timeoutMs ?? PAGE_TIMEOUT_MS) / 1000)} s while ${ticket.session?.doing ?? 'opening a page'}`)), request.timeoutMs ?? PAGE_TIMEOUT_MS); });
    expired.catch(() => {});
    const openFresh = async () => {
      const session = { ...(await openPage(browser, new URL(base).origin, request.size, { tolerant: Boolean(request.tolerant), outside: true })), busy: true, doing: 'starting', movedAt: Date.now() };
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
      const reply = await runPageJob({ openFresh, browser, base }, request, step);
      return { reply: { ...reply, chrome: plan.words }, reused: false };
    } catch (error) {
      const said = String(error.message ?? error).split('\n')[0];
      const page = ticket.session?.errors ?? [];
      return { reply: { errors: page.length && !said.startsWith('timed out') ? [...page] : [said, ...page], warnings: ticket.session?.warnings ?? [], pictures: [], views: [], ms: Date.now() - began }, reused: false };
    } finally {
      clearTimeout(alarm);
      await ticket.session?.page.close().catch(() => {});
    }
  }

  async function attempt(request, checkout, ticket) {
    if (request.kind === 'page') return pageAttempt(request, checkout, ticket);
    const { key } = ticket;
    forgetChangedConfig(checkout);
    forgetEditedModules();
    const code = `${codeOf(checkout.within)}${await pageServerEdits(checkout, request.path)}${isProjectPage(checkout, request.path) ? ` ${(await pageServerOf(checkout)).origin}` : ''}`;
    const data = dataPrint(checkout);
    const kept = warm.get(key);
    if (kept && kept.code !== code) await close(key);
    else if (kept && kept.data !== data) {
      if (request.path === `${checkout.studio}pages/props/`) Object.assign(kept, { loaded: null, data });
      else await close(key);
    }
    const plan = planOf(request, checkout);
    const base = await baseOf(checkout, request.path);
    const reused = warm.has(key);
    if (!reused) {
      const opened = { ...(await openPage(await chrome(plan), new URL(base).origin, request.size)), loaded: null, held: false, data, code, plan: plan.key };
      if (request.clock) await opened.page.addInitScript(clockScript(request.clock));
      opened.page.on('requestfinished', () => { opened.movedAt = Date.now(); });
      warm.set(key, opened);
    }
    const session = warm.get(key);
    Object.assign(session, { busy: true, doing: 'starting', movedAt: Date.now() });
    ticket.session = session;
    try {
      const reply = await shootSheet(session, base, request, checkout.paths.shots);
      if (reply.errors.length && warm.get(key) === session) await close(key);
      return { reply, reused };
    } finally {
      session.busy = false;
      session.usedAt = Date.now();
      forgetEditedModules();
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
    if (warm.get(ticket.key) === ticket.session) close(ticket.key).then(ticket.stop);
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
      if (ticket.cancelled || !first.reply.errors.length || !first.reused || timedOut) return first.reply;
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
      sheet: request.sheet, within: checkout.within, where, asked: Date.now(), started: 0, cancelled: '', ceilingS,
      key: `${checkout.within}|${request.path}|${request.size?.width}x${request.size?.height}|${planOf(request, checkout).key}|${clockKey(request.clock)}`,
      allowedS: Number(request.answerWithinS) > 0 ? Number(request.answerWithinS) : Infinity,
      run: () => run(request, checkout, ticket),
    });
    notes.forEach(tell);
    const waitS = Math.max(1, Math.floor(Math.min(QUEUE_WAIT_S, ticket.allowedS - ANSWER_MARGIN_S)));
    const waitTimer = setTimeout(() => { if (!ticket.started) cancel(ticket, `waited ${waitS} s in the queue and got no page; running: ${listed(pages.running)}; try again later`); }, waitS * 1000);
    const teller = setInterval(() => tell(ticket.started
      ? `running ${seconds(Date.now() - ticket.started)} s of at most ${ticket.limitS} s, ${ticket.session?.doing ?? 'opening a page'}`
      : `waiting ${seconds(Date.now() - ticket.asked)} s of at most ${waitS} s, ${ahead(ticket)}`), TELL_EVERY_S * 1000);
    pages.enter(ticket);
    tell(ticket.started ? `running at once, at most ${ticket.limitS} s` : `queued: ${ahead(ticket)}`);
    let reply;
    try {
      reply = await answered;
    } finally {
      clearTimeout(waitTimer);
      clearInterval(teller);
      pages.leave(ticket);
    }
    await closeIdle();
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
  const http = createHttp((req, res) => {
    const answer = (status, body) => {
      if (!res.headersSent) {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
      }
      res.end(`${JSON.stringify(body)}\n`);
    };
    const limits = { worktreeJobS: WORKTREE_JOB_S, mainJobS: MAIN_JOB_S, worktreeStallS: WORKTREE_STALL_S, mainStallS: MAIN_STALL_S, queueWaitS: QUEUE_WAIT_S, worktreeViews: WORKTREE_VIEWS, oneJobPerCheckout: true };
    if (req.method === 'GET' && req.url === '/status') return answer(200, { running: pages.running.length, waiting: pages.waiting.length, jobs: queue(), warm: [...warm.keys()], vite: origin, studio: STUDIO, code: startedCode, stale: codePrint() !== startedCode, chromes: [...chromes.keys()], pageServers: [...pageServers].map(([root, server]) => `${root} ${server.origin}`), limits });
    if (req.method === 'POST' && req.url === '/stop') {
      answer(200, { stopping: true, running: pages.running.length, waiting: pages.waiting.length });
      return stop();
    }
    const route = req.method === 'POST' && routes[req.url];
    if (!route) return answer(400, { errors: [`POST ${Object.keys(routes).join(' | ')} with a JSON body, GET /status, POST /stop`] });    const chunks = [];
    const ticket = {
      tell: (text) => {
        if (res.writableEnded) return;
        if (!res.headersSent) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/x-ndjson');
        }
        res.write(`${JSON.stringify({ progress: text })}\n`);
      },
    };
    res.on('close', () => { if (!res.writableEnded && ticket.answer) cancel(ticket, 'its client went away'); });
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      try {
        answer(200, await route(JSON.parse(Buffer.concat(chunks).toString('utf8')), ticket));
      } catch (error) {
        answer(200, { errors: [String(error.message ?? error)], views: [], ms: 0 });
      }
    });
  });
  await new Promise((done) => http.listen(SERVICE_PORT, HOST, done));
  const stop = async () => {
    http.close();
    for (const server of pageServers.values()) server.child.kill();
    await within(CLOSE_WITHIN_MS, Promise.all([...chromes.values()].map((kept) => stopChrome(kept.browser))));
    await within(CLOSE_WITHIN_MS, vite.close());
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  console.log(`shot service on :${SERVICE_PORT} (vite :${vitePort}, root ${MAIN}, ${PAGES_AT_ONCE} pages at once, one job per checkout, a job from a worktree what it asks with at least ${WORKTREE_JOB_S} s, no job more than ${MAIN_JOB_S} s, closed after ${WORKTREE_STALL_S} s (${MAIN_STALL_S} s from the main checkout) without a frame or a step, at most ${QUEUE_WAIT_S} s in the queue, at most ${WORKTREE_VIEWS} views in a worktree sheet, ${WARM_PAGES} kept loaded); every checkout sends its shots here`);
}

function askStop() {
  const ask = httpRequest({ host: HOST, port: SERVICE_PORT, path: '/stop', method: 'POST' }, (reply) => {
    reply.resume();
    reply.on('end', () => console.log(`shot service on :${SERVICE_PORT} stopped`));
  });
  ask.on('error', () => console.log(`no shot service on :${SERVICE_PORT}`));
  ask.end();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.on('unhandledRejection', (error) => console.error(`shots:serve: ${error?.message ?? error}`));
  const { stop } = readCommand({
    name: 'shots:serve',
    usage: 'usage: studio shots serve [--stop]\n  starts the shot service in the main checkout (a private one on another port, SHOT_SERVICE_PORT, may run from a worktree)',
    flags: [flag('--stop', 'asks the running shot service to stop')],
  });
  if (stop) askStop();
  else startService().catch((error) => {
    console.error(`shots:serve: ${error.message}`);
    process.exit(1);
  });
}
