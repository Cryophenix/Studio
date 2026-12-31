import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capture } from './browser.mjs';
import { GPU_PROBE } from './chrome.mjs';
import { clockScript, shootClock } from './clock.mjs';
import { fileName } from './files.mjs';
import { profileSummary, threadBusy } from './frameStats.mjs';
import { joinQuery } from './query.mjs';
import { SIGNALS_HOLD, WHY_FAILED, saidOf } from '../engine/shared/signals.mjs';
import { runSteps } from './steps.mjs';
import { holdFrames, releaseFrames } from './shoot.mjs';

const MEASURE_SCRIPT = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'pageMeasure.js'), 'utf8');
const TRACE_CATEGORIES = ['toplevel', '__metadata'];
const GPU_THREAD = 'CrGpuMain';
const PAGE_THREAD = 'CrRendererMain';
const SAMPLE_US = 200;
const BENCH_CALLS = 3;
export const DEFAULT_HOOKS = { bench: 'window.studioBench', state: 'window.studioState', spend: 'window.studioSpend', uncap: 'window.studioUncap', time: 'window.studioTime', frame: 'window.studioFrame', moves: 'window.studioMoves' };

const addressOf = (base, request, view) => {
  const query = joinQuery(request.query, view.query);
  return `${base}${request.path.replace(/^\/+/, '')}${query ? `?${query}` : ''}${request.fragment ? `#${request.fragment}` : ''}`;
};

const hookOf = (request, name) => request.hooks?.[name] ?? DEFAULT_HOOKS[name];

const EVAL_HOOK = ([expression, args]) => {
  let found;
  try {
    found = (0, eval)(expression);
  } catch {
    return Promise.resolve({ missing: true });
  }
  if (found === undefined || found === null) return Promise.resolve({ missing: true });
  const value = typeof found === 'function' ? found(...args) : found;
  return Promise.resolve(value).then((answer) => ({ answer: JSON.parse(JSON.stringify(answer ?? null)) }));
};

const callHook = (page, request, name, args = []) => page.evaluate(EVAL_HOOK, [hookOf(request, name), args]);

const readyOrFailed = (request) => `((holds) => holds(${JSON.stringify(request.ready)})${request.failed ? ` || holds(${JSON.stringify(request.failed.when)})` : ''})(${SIGNALS_HOLD})`;

async function opened(session, address, request, step) {
  const { page } = session;
  const began = Date.now();
  await step(`loading ${address}`, page.goto(address, { waitUntil: 'load', timeout: 0 }));
  if (request.hide) await step('hiding the interface', page.addStyleTag({ content: request.hide }));
  await step(`waiting until ${saidOf(request.ready)}`, page.waitForFunction(readyOrFailed(request), null, { timeout: 0, polling: 100 }));
  if (request.failed && (await page.evaluate(SIGNALS_HOLD, request.failed.when))) {
    const why = await page.evaluate(WHY_FAILED, request.failed.why);
    throw new Error(`the page says it failed (${saidOf(request.failed.when)})${why ? `: ${why}` : ''}`);
  }
  return Date.now() - began;
}

async function picture(session, out, name, step, at) {
  mkdirSync(out, { recursive: true });
  const file = join(out, `${fileName(name, 'shot')}.png`);
  writeFileSync(file, await step(`taking the picture ${name} at ${at}`, capture(session)));
  return { name, file };
}

async function shootViews(session, base, request, step) {
  const pictures = [], loads = [], saved = [];
  for (const view of request.views) {
    const address = addressOf(base, request, view);
    if (session.loaded === address) {
      if (session.held) await step('letting the kept page draw again', releaseFrames(session.page));
      session.held = false;
      loads.push({ name: view.name, ms: 0, kept: true });
    } else {
      session.loaded = null;
      session.held = false;
      loads.push({ name: view.name, ms: await opened(session, address, request, step) });
      session.loaded = address;
    }
    if (request.clock) await step(`stepping the clock at ${view.name}`, shootClock(session.page, request.clock));
    if (request.steps) {
      const named = (name) => (request.views.length > 1 ? `${view.name}-${name}` : name);
      await runSteps(session.page, request.steps, {
        hooks: request.hooks, frameHook: request.frameHook, clock: request.clock, step,
        shoot: async (name, at) => pictures.push(await picture(session, request.out, named(name), step, at)),
        save: (name, value) => {
          mkdirSync(request.out, { recursive: true });
          const file = join(request.out, named(name));
          writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
          saved.push(file);
        },
      });
    } else {
      await step(`waiting for two frames at ${view.name}`, session.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))));
      pictures.push(await picture(session, request.out, view.name, step, view.name));
    }
  }
  return { pictures, loads, saved };
}

async function held(page, move, run) {
  if (!move) return run();
  if (move.keys) {
    for (const key of move.keys) await page.keyboard.down(key);
    try {
      return await run();
    } finally {
      for (const key of [...move.keys].reverse()) await page.keyboard.up(key);
    }
  }
  const started = page.evaluate(([expression, seconds]) => Promise.resolve((0, eval)(expression)(seconds)), [move.call, move.seconds]);
  started.catch(() => {});
  const result = await run();
  await started.catch(() => {});
  return result;
}

const framesOn = (page, count, gpu) => page.evaluate(([n, timed]) => window.studioMeasure.frames(n, { gpu: timed }), [count, gpu]);

async function traced(browser, page, run) {
  if (typeof browser.startTracing !== 'function') return { result: await run(), busy: null };
  await browser.startTracing(page, { categories: TRACE_CATEGORIES });
  const began = Date.now();
  const result = await run();
  const trace = JSON.parse((await browser.stopTracing()).toString());
  return { result, wallMs: Date.now() - began, events: trace.traceEvents ?? trace };
}

async function profiled(page, run) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: SAMPLE_US });
  await cdp.send('Profiler.start');
  const result = await run();
  const { profile } = await cdp.send('Profiler.stop');
  await cdp.detach();
  return { result, profile };
}

async function measureView(session, browser, base, request, view, step) {
  const { page } = session;
  const measure = request.measure;
  const warnings = [];
  const loadMs = await opened(session, addressOf(base, request, view), request, step);
  const facts = { name: view.name, loadMs, device: await page.evaluate(() => window.studioMeasure.device()), load: await page.evaluate(() => window.studioMeasure.load()) };
  if (measure.snapshot) {
    facts.snapshot = await step('saving the page state', page.evaluate(([expression]) => {
      let state;
      try {
        state = (0, eval)(expression);
      } catch {
        return null;
      }
      if (typeof state?.save !== 'function') return null;
      return Promise.resolve(state.save()).then((value) => JSON.parse(JSON.stringify(value ?? null)));
    }, [hookOf(request, 'state')]));
    if (facts.snapshot === null) warnings.push(`no page state saved: the page has no ${hookOf(request, 'state')} with save() and restore(saved)`);
  }
  if (measure.replay) {
    const restored = await step('restoring the saved page state', page.evaluate(([expression, saved]) => {
      let state;
      try {
        state = (0, eval)(expression);
      } catch {
        return false;
      }
      if (typeof state?.restore !== 'function') return false;
      return Promise.resolve(state.restore(saved)).then(() => true);
    }, [hookOf(request, 'state'), measure.replay]).catch(() => false));
    if (!restored) warnings.push(`the snapshot was not replayed: the page has no ${hookOf(request, 'state')}.restore`);
  }
  if (measure.uncap) {
    const uncapped = await callHook(page, request, 'uncap', []).catch(() => ({ missing: true }));
    facts.uncapped = !uncapped.missing;
  }
  await step(`warming up for ${measure.warmMs} ms`, page.waitForTimeout(measure.warmMs));
  facts.still = await step(`timing ${measure.frames} frames standing still`, framesOn(page, measure.frames, measure.gpuTimer));
  if (measure.read?.length) facts.read = await page.evaluate((selectors) => Object.fromEntries(selectors.map((selector) => [selector, document.querySelector(selector)?.textContent?.trim() ?? null])), measure.read);
  if (measure.move) facts.moving = await step(`timing ${measure.frames} frames along ${measure.moveName}`, held(page, measure.move, () => framesOn(page, measure.frames, measure.gpuTimer)));
  if (measure.bench) {
    const first = await step('calling the bench hook once to warm up', callHook(page, request, 'bench', []));
    if (first.missing) warnings.push(`no bench hook: ${hookOf(request, 'bench')} is not on the page`);
    else {
      facts.bench = [];
      for (let k = 0; k < BENCH_CALLS; k++) facts.bench.push((await step(`calling the bench hook, ${k + 1} of ${BENCH_CALLS}`, callHook(page, request, 'bench', []))).answer);
    }
  }
  if (measure.spend) {
    const spend = await callHook(page, request, 'spend', []).catch(() => ({ missing: true }));
    if (spend.missing) warnings.push(`no spend hook: ${hookOf(request, 'spend')} is not on the page`);
    else facts.spend = spend.answer;
  }
  if (measure.profile) {
    const { result, wallMs, events } = await step('tracing the browser threads', traced(browser, page, () => framesOn(page, measure.frames, false)));
    if (events) {
      const busy = threadBusy(events);
      facts.threads = { wallMs, frames: result.intervals.length, gpuProcessMs: busy[GPU_THREAD] ?? null, pageMs: busy[PAGE_THREAD] ?? null };
    } else warnings.push('this browser gives no trace: no GPU-process busy share');
    const sampled = await step('sampling the page\'s CPU', profiled(page, () => framesOn(page, measure.frames, false)));
    facts.profile = { frames: sampled.result.intervals.length, ...profileSummary(sampled.profile) };
  }
  if (measure.shoot) facts.picture = (await picture(session, request.out, view.name, step, view.name)).file;
  facts.warnings = warnings;
  return facts;
}

export async function runPageJob({ openFresh, browser, base, held = null, keep = false }, request, step) {
  const began = Date.now();
  if (request.measure) {
    const measures = [];
    for (const view of request.views) {
      const session = await openFresh();
      try {
        await session.page.addInitScript({ content: MEASURE_SCRIPT });
        if (request.measure.forget?.length) await session.page.addInitScript((keys) => { for (const key of keys) localStorage.removeItem(key); }, request.measure.forget);
        measures.push(await measureView(session, browser, base, request, view, (name, promise) => step(name, promise, session)));
        measures.at(-1).warnings.push(...session.warnings);
      } finally {
        await session.page.close().catch(() => {});
      }
    }
    return { measures, views: measures.map((m) => ({ name: m.name })), pictures: [], loads: measures.map((m) => ({ name: m.name, ms: m.loadMs })), gpu: measures[0]?.device ?? null, ms: Date.now() - began, errors: [], warnings: [] };
  }
  const session = held ?? (await openFresh());
  try {
    if (!held && request.clock) await session.page.addInitScript(clockScript(request.clock));
    const { pictures, loads, saved } = await shootViews(session, base, request, (name, promise) => step(name, promise, session));
    session.gpu ??= await session.page.evaluate(GPU_PROBE);
    if (keep) {
      await step('putting the kept page to rest', holdFrames(session.page), session);
      session.held = true;
    }
    return { pictures, saved, views: loads.map((load) => ({ name: load.name })), loads, gpu: session.gpu, ms: Date.now() - began, errors: [], warnings: session.warnings };
  } finally {
    if (!keep) await session.page.close().catch(() => {});
  }
}
