import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { PROJECT } from '../config.mjs';
import { writeJsonAtomic } from './atomic.mjs';
import { atRef, planLines as refLines, refPlan } from './atRef.mjs';
import { cardDuring, cardWords, watchCard } from './cardWatch.mjs';
import { drawnInSoftware } from './chrome.mjs';
import { fileName } from './files.mjs';
import { flatMeasures, frameStats, median, medianPerKey, overBudget, pairedDifference } from './frameStats.mjs';
import { DEFAULT_HOOKS } from './pageJob.mjs';
import { pageEntryOf, pageRequest, requestLines } from './pageShots.mjs';
import { joinQuery } from './query.mjs';
import { shoot } from './shoot.mjs';

const FRAMES = 120;
const WARM_S = 1;
const ROUNDS = 3;
const MEASURE_ALLOWANCE_S = 240;
const ms = (value) => (value === null || value === undefined ? 'n/a' : value.toFixed(value < 10 ? 2 : 1));
const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;
const sum = (list) => list.reduce((total, value) => total + value, 0);
const mean = (list) => (list.length ? sum(list) / list.length : null);

function moveOf(entry, name, seconds) {
  if (!name) return null;
  const named = entry?.hooks?.moves?.[name];
  if (named?.keys) return { keys: [named.keys].flat() };
  if (named?.call) return { call: named.call, seconds };
  return { call: `${DEFAULT_HOOKS.moves}[${JSON.stringify(name)}]`, seconds };
}

export function eachOf(text) {
  const [key, values] = text.split(/=(.*)/s);
  const list = (values ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!key || !list.length) throw new Error('takes key=a,b,c, such as q=high,medium,low');
  return { key, values: list };
}

function perfRequest(spec, options, root, replay) {
  const entry = pageEntryOf(spec);
  const request = pageRequest(spec, { ...options, size: options.size ?? replay?.size, query: joinQuery(replay?.query, options.query) || undefined, noQuery: Boolean(replay) || options.noQuery, view: replay ? undefined : options.view, plain: false }, root);
  if (replay) request.views = [{ name: replay.view ?? request.views[0].name, query: '' }];
  const views = options.each ? request.views.flatMap((view) => options.each.values.map((value) => ({ name: `${view.name} ${options.each.key}=${value}`, query: joinQuery(view.query, `${options.each.key}=${encodeURIComponent(value)}`) }))) : request.views;
  const frames = options.frames ?? FRAMES;
  const named = (hook) => Boolean(entry?.hooks?.[hook]);
  return {
    ...request,
    views,
    sheet: `perf-${request.sheet}`,
    out: join(PROJECT.shots, `perf-${request.sheet}`),
    tolerant: true,
    alone: true,
    browser: { ...request.browser, unpaced: !options.capped },
    clock: null,
    measure: {
      frames, warmMs: (options.warm ?? WARM_S) * 1000, gpuTimer: true, uncap: !options.capped,
      move: moveOf(entry, options.move, Math.ceil(frames / 30)), moveName: options.move ?? null,
      bench: true, benchNamed: named('bench'), spend: true, spendNamed: named('spend'),
      profile: Boolean(options.cpuProfile), snapshot: Boolean(options.snapshot), replay: replay?.state ?? null, shoot: Boolean(options.pictures),
      forget: options.forget ?? [], read: options.read ?? [],
    },
    timeoutMs: options.timeoutMs ?? Math.round((MEASURE_ALLOWANCE_S + views.length * (frames / 10 + (options.warm ?? WARM_S) + (options.cpuProfile ? frames / 5 : 0))) * 1000),
  };
}

function summary(facts) {
  const framesOf = (run) => {
    if (!run) return null;
    const stats = frameStats(run.intervals);
    const per = (key) => mean(run.perFrame.map((frame) => frame[key]));
    return { ...stats, gpu: run.gpuTimed ? mean(run.gpuMs) : null, gpuP95: run.gpuTimed ? frameStats(run.gpuMs)?.p95 ?? null : null, pageTimesGpu: run.pageTimesGpu, calls: per('calls'), draws: per('draws'), triangles: per('triangles'), made: run.made, alive: run.alive };
  };
  const loadBytes = sum(Object.values(facts.load.bytes ?? {}));
  return {
    name: facts.name,
    device: facts.device,
    load: { ms: facts.loadMs, mb: loadBytes / 1048576, files: sum(Object.values(facts.load.files ?? {})), bytes: facts.load.bytes, count: facts.load.files, largest: facts.load.largest, heapMB: facts.load.heapMB },
    still: framesOf(facts.still),
    moving: framesOf(facts.moving),
    bench: facts.bench ? medianPerKey(facts.bench.map((answer) => (typeof answer === 'number' ? { value: answer } : flatMeasures(answer)))) : null,
    spend: facts.spend ?? null,
    threads: facts.threads ? { gpuProcessShare: facts.threads.gpuProcessMs === null ? null : facts.threads.gpuProcessMs / facts.threads.wallMs, gpuProcessMsPerFrame: facts.threads.gpuProcessMs === null ? null : facts.threads.gpuProcessMs / Math.max(1, facts.threads.frames), pageShare: facts.threads.pageMs === null ? null : facts.threads.pageMs / facts.threads.wallMs } : null,
    profile: facts.profile ?? null,
    read: facts.read ?? null,
    picture: facts.picture ?? null,
    uncapped: facts.uncapped ?? false,
    snapshot: facts.snapshot,
    warnings: facts.warnings,
  };
}

export function budgetMeasures(run) {
  const frames = (value) => (value ? { mean: value.mean, p50: value.p50, p95: value.p95, p99: value.p99, worst: value.worst, gpu: value.gpu, calls: value.calls, draws: value.draws, triangles: value.triangles } : undefined);
  return flatMeasures({ load: { ms: run.load.ms, mb: run.load.mb }, still: frames(run.still), moving: frames(run.moving), allocations: run.still?.made, bench: run.bench, spend: run.spend });
}

function framesLine(label, value) {
  if (!value) return null;
  const gpu = value.gpu !== null ? `; gpu ${ms(value.gpu)} ms (p95 ${ms(value.gpuP95)}) by timer query` : value.pageTimesGpu ? '; gpu: the page times the graphics card itself (read its spend hook)' : value.draws ? '; gpu: no timer query in this browser' : '; gpu: nothing drawn to time';
  const made = Object.entries(value.made ?? {}).filter(([, n]) => n).map(([kind, n]) => `${n} ${kind}`).join(', ');
  return [
    `  ${label} ${value.frames} frames: mean ${ms(value.mean)} ms (${Math.round(value.fps)} a second), p50 ${ms(value.p50)}, p95 ${ms(value.p95)}, p99 ${ms(value.p99)}, worst ${ms(value.worst)}${gpu}`,
    `    a frame: ${Math.round(value.calls)} gl calls, ${Math.round(value.draws)} draws, ${(value.triangles / 1000).toFixed(1)} k triangles; alive: ${value.alive.textures} textures, ${value.alive.buffers} buffers, ${value.alive.programs} programs; made while measuring: ${made || 'nothing'}`,
  ].join('\n');
}

function spendLines(spend) {
  if (!spend) return [];
  const rows = Array.isArray(spend) ? spend.map((row) => [row.name ?? '?', row]) : Object.entries(spend);
  return ['  spend per effect (the page\'s own figures):', ...rows.map(([name, row]) => `    ${name}: ${typeof row === 'number' ? ms(row) : Object.entries(row).filter(([key]) => key !== 'name').map(([key, value]) => `${key} ${typeof value === 'number' ? ms(value) : value}`).join(', ')}`)];
}

export function runLines(run) {
  const fetched = Object.entries(run.load.bytes ?? {}).filter(([, bytes]) => bytes).map(([kind, bytes]) => `${kind} ${mb(bytes)} (${run.load.count[kind]})`).join(', ');
  const lines = [
    `${run.name}: ready ${run.load.ms} ms after loading began; fetched ${run.load.mb.toFixed(1)} MB in ${run.load.files} files${fetched ? `: ${fetched}` : ''}${run.load.heapMB !== null ? `; JS heap ${run.load.heapMB} MB` : ''}${run.uncapped ? '; frame cap lifted by the page' : ''}`,
    framesLine('standing still,', run.still),
    run.read && `  read on the page: ${Object.entries(run.read).map(([selector, text]) => `${selector} "${text ?? 'not found'}"`).join(', ')}`,
    framesLine('moving,', run.moving),
    run.bench && `  bench, median of ${3} after a warm-up: ${Object.entries(run.bench).map(([key, value]) => `${key} ${ms(value)}`).join(', ')}`,
    ...spendLines(run.spend),
    run.threads && `  threads: Chrome's GPU process busy ${run.threads.gpuProcessShare === null ? 'n/a' : `${Math.round(run.threads.gpuProcessShare * 100)}% of the time (${ms(run.threads.gpuProcessMsPerFrame)} ms a frame)`}, the page's main thread ${run.threads.pageShare === null ? 'n/a' : `${Math.round(run.threads.pageShare * 100)}%`}`,
    ...(run.profile ? [`  CPU: busy ${ms(run.profile.busyMs / Math.max(1, run.profile.frames))} ms a frame over ${run.profile.frames} frames; own time by function:`, ...run.profile.functions.slice(0, 8).map((row) => `    ${ms(row.ms / Math.max(1, run.profile.frames)).padStart(7)} ms  ${row.key}`), '  by file:', ...run.profile.files.slice(0, 5).map((row) => `    ${ms(row.ms / Math.max(1, run.profile.frames)).padStart(7)} ms  ${row.key}`)] : []),
    run.picture && `  picture ${relative(process.cwd(), run.picture)}`,
    ...run.warnings.map((warning) => `  warning: ${warning}`),
  ];
  return lines.filter(Boolean);
}

async function measureOnce(request, log) {
  const card = request.browser.gpu ? watchCard(undefined, log) : null;
  const began = Date.now();
  const reply = await shoot(request);
  const tripped = card?.stop();
  if (card) log(`  while measuring: ${cardWords(cardDuring(card.samples, began, Date.now()))}${tripped ? `; ${tripped}` : ''}`);
  if (reply.errors?.length) throw new Error(reply.errors.join(' | '));
  const runs = reply.measures.map(summary);
  for (const run of runs) run.warnings = run.warnings.filter((warning) => !(warning.startsWith('no bench hook') && !request.measure.benchNamed) && !(warning.startsWith('no spend hook') && !request.measure.spendNamed));
  if (reply.gpu) log(`drawn by ${reply.gpu.renderer}${drawnInSoftware(reply.gpu.renderer) ? ' (SOFTWARE: frame times mean nothing, counts hold)' : ''}${reply.gpu.timer ? '; timer query available' : '; no timer query'}${reply.chrome ? `; ${reply.chrome}` : ''}`);
  return runs;
}

function abLines(views, armA, armB, ref) {
  const key = (label, read) => {
    const a = armA.map(read), b = armB.map(read);
    const difference = pairedDifference(a, b);
    if (!difference) return null;
    const share = difference.share === null ? '' : `, ${difference.share > 0 ? '+' : ''}${Math.round(difference.share * 100)}%`;
    return `    ${label}: ${ms(median(a))} -> ${ms(median(b))} ms, ${difference.difference > 0 ? '+' : ''}${ms(difference.difference)} ms${share} (pairs from ${ms(difference.least)} to ${ms(difference.most)}, ${difference.pairs} pairs)`;
  };
  return views.flatMap((name, v) => {
    const runsOf = (arm) => arm.map((runs) => runs[v]);
    const benchKeys = [...new Set(runsOf(armA).flatMap((run) => Object.keys(run.bench ?? {})))];
    const rows = [
      ['still mean', (run) => run.still?.mean], ['still p95', (run) => run.still?.p95], ['still gpu', (run) => run.still?.gpu],
      ['moving mean', (run) => run.moving?.mean], ['moving p95', (run) => run.moving?.p95],
      ...benchKeys.map((bench) => [`bench ${bench}`, (run) => run.bench?.[bench]]),
    ];
    return [`  ${name}, this tree -> ${ref}:`, ...rows.map(([label, read]) => key(label, (runs) => read(runs[v]))).filter(Boolean)];
  });
}

export async function perfPages(options, log = console.log) {
  const replay = options.replay ? JSON.parse(readFileSync(resolve(options.replay), 'utf8')) : null;
  const specs = replay && !options.views.length ? [replay.page] : options.views;
  const requests = specs.map((spec) => perfRequest(spec, options, PROJECT.root, replay));
  const name = fileName(options.name ?? `${requests[0].sheet.replace(/^perf-/, '')}${options.ab ? ` ab ${options.ab}` : ''}`, 'perf');
  if (options.dryRun) {
    for (const request of requests) {
      log(requestLines(request).join('\n'));
      log(`  measure: ${request.measure.warmMs} ms warm-up, then ${request.measure.frames} frame intervals standing still${request.measure.moveName ? ` and along ${request.measure.moveName} (${request.measure.move.keys ? `keys ${request.measure.move.keys.join('+')} held` : `${request.measure.move.call}(${request.measure.move.seconds})`})` : ''}; bench ${request.hooks.bench ?? DEFAULT_HOOKS.bench} once then 3 times; spend ${request.hooks.spend ?? DEFAULT_HOOKS.spend}${request.measure.profile ? '; then a trace of the browser threads and a CPU profile' : ''}${request.measure.replay ? '; the saved page state restored first' : ''}${request.measure.forget.length ? `; localStorage ${request.measure.forget.join(', ')} removed before loading` : ''}${request.measure.read.length ? `; then reads ${request.measure.read.join(', ')}` : ''}`);
    }
    if (options.ab) log(`${refLines(refPlan(options.ab)).join('\n')}\n  ${options.rounds ?? ROUNDS} rounds, this tree and ${options.ab} in turn (A B, then B A)`);
    return null;
  }
  const result = { when: new Date().toISOString(), command: process.argv.slice(2).join(' '), views: [] };
  if (!options.ab) {
    for (const request of requests) {
      const runs = await measureOnce(request, log);
      result.views.push(...runs);
      if (!options.json) for (const run of runs) log(runLines(run).join('\n'));
    }
  } else {
    const rounds = options.rounds ?? ROUNDS;
    const here = [], there = [];
    await atRef(options.ab, async (root) => {
      const theirs = specs.map((spec) => perfRequest(spec, options, root, replay));
      for (let round = 0; round < rounds; round++) {
        const order = round % 2 ? ['B', 'A'] : ['A', 'B'];
        for (const arm of order) {
          const runs = [];
          for (const request of arm === 'A' ? requests : theirs) runs.push(...(await measureOnce(request, () => {})));
          (arm === 'A' ? here : there).push(runs);
          log(`round ${round + 1} of ${rounds}: ${arm === 'A' ? 'this tree' : options.ab} measured`);
        }
      }
    }, log);
    const names = here[0].map((run) => run.name);
    result.ab = { ref: options.ab, rounds, here, there };
    result.views = here[0];
    if (!options.json) log([`${rounds} rounds, interleaved; medians, and the difference of each pair:`, ...abLines(names, here, there, options.ab)].join('\n'));
  }
  if (options.snapshot) {
    const saved = result.views.find((run) => run.snapshot !== undefined);
    const view = requests[0].views.find((one) => one.name === saved?.name) ?? requests[0].views[0];
    const query = joinQuery(requests[0].query, view.query);
    writeFileSync(resolve(options.snapshot), `${JSON.stringify({ page: specs[0], query, size: [requests[0].size.width, requests[0].size.height], view: view.name, state: saved?.snapshot ?? null, when: result.when }, null, 2)}\n`);
    log(`page state saved in ${relative(process.cwd(), resolve(options.snapshot))} with its address /${requests[0].path.replace(/^\/+/, '')}?${query}${saved?.snapshot ? '' : ' (empty: the page has no state hook)'}`);
  }
  let over = 0;
  if (options.budget) {
    const limits = JSON.parse(readFileSync(resolve(options.budget), 'utf8'));
    result.budget = result.views.map((run) => ({ name: run.name, ...overBudget(budgetMeasures(run), limits, run.name.split(' ')[0]) }));
    for (const view of result.budget) {
      over += view.over;
      if (options.json) continue;
      log(`budget ${view.name}: ${view.over ? `${view.over} OVER` : 'within'}`);
      for (const line of view.lines) log(`  ${line.beyond ? 'OVER' : 'ok  '}  ${line.name} ${ms(line.value)} (at most ${ms(line.most)})`);
      if (view.missing.length) log(`  warning: not measured here: ${view.missing.join(', ')}`);
    }
  }
  const file = join(PROJECT.shots, `perf-${name}.json`);
  mkdirSync(PROJECT.shots, { recursive: true });
  writeJsonAtomic(file, result);
  if (options.json) log(JSON.stringify(result, null, 2));
  else log(relative(process.cwd(), file).split('\\').join('/'));
  if (over) process.exitCode = 1;
  return result;
}
