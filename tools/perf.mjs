import { existsSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeJsonAtomic } from './atomic.mjs';
import { CARD_LIMITS, cardDuring, watchCard } from './cardWatch.mjs';
import { PROJECT } from '../config.mjs';
import { flag, listOf, millisecondsOf, need, numberAs, readCommand } from './cli.mjs';
import { fileName, readJson } from './files.mjs';
import { flatMeasures, overBudget } from './frameStats.mjs';
import { arrivals } from './arrivals.mjs';
import { eachOf, perfPages } from './pagePerf.mjs';
import { ISOLATE_FLAG, SWITCH_FLAGS, fixedWords, fxWords, lightestOf, liveWords, profileOf, switchAddress, switchOptions, viewsOfScene } from './look.mjs';
import { LIVE, LIVE_HIDDEN_UI } from './sheets.mjs';
import { PAGE_TIMEOUT_MS, shoot } from './shoot.mjs';
import { PAGE_VIEW, liveViews } from './views.mjs';

const READY = 'perfMeasured';
const FACTS = 'perfFacts';
const SIZE = [800, 500];
const BUDGET_S = 20;
const LOAD_ALLOWANCE_S = 240;
const OVERRUN = 1.5;
const SOFTWARE = /swiftshader|llvmpipe|software|basic render/i;
const CARDS = [[/nvidia|geforce|rtx|quadro/i, 'the NVIDIA card'], [/radeon|amd/i, 'the AMD card'], [/intel/i, 'the integrated Intel card']];
const SHOTS = PROJECT.shots;
const COSTS = join(SHOTS, 'costs.json');
const STEP_FEATURES = { shadows: 'shadows' };
const round = (v, k = 10) => Math.round(v * k) / k;
const fine = (v) => round(v, 100);
const LARGEST_SHOWN = 6;

const PERF = {
  name: 'perf',
  usage: `usage: studio perf <view>... [flags]
  <view>  views of the scene page as look takes them (a saved camera's path or name, <path>/*, x,y,level,heading,pitch[,lens] in --scene),
          or page:<path> views of any page, Studio or project, measured by the flags marked page: (frame times standing still and moving, GL counts, GPU timer, bench and spend hooks, load)`,
  flags: [
    flag('--scene <path>', 'a scene of the content\'s scenes, or a place in one by its node path, that the raw views stand in; alone, its cameras'),
    ISOLATE_FLAG,
    flag('--batch', "merges each place's props into one mesh per material as it loads (?batch)"),
    flag('--arrival', "how the scene page arrives instead of what it costs: starts studio dev twice and times its second first answer, then opens each view there with an empty browser cache at 1280x720 (or --size) and gives time, bytes, files, programs, graphics memory, heap and the longest script at 'code ready', 'first image' (drawn and one can walk), 'seen complete' and 'all loaded': the marks ?stats=1 shows on the page"),
    flag('--profile <a,b>', 'the profiles measured, each on a page of its own, so each has its own bytes fetched and time to a first picture (default plain, or as look picks one for --fx)', { key: 'profiles', as: listOf }),
    flag('--fx <list>', "one more set measured on the first profile's page: its features changed by these words, as look's --fx takes them; words naming features fixed when the page opens apply to every page"),
    flag('--name <name>', 'the run written, <out>/shots/perf-<name>.json (default from the scene or the first view)'),
    flag('--against <older perf json>', 'prints every number beside the same number of an older run (<out>/shots/perf-<name>.json), as a difference and a share', { as: (text) => need(resolve(text), existsSync, `finds no older run ${resolve(text)}`) }),
    ...SWITCH_FLAGS,
    flag('--size <WxH>', 'pixels of one view (default 800x500)', { as: (text) => need(text.split('x').map(Number), (size) => size.length === 2 && size.every((n) => n > 0), 'takes WxH') }),
    flag('--set-time <seconds>', 'seconds one set may take, the switching off of each feature included, before it records "over budget" and moves on (default 20)', { as: numberAs('takes seconds per set of effects', (n) => n > 0) }),
    flag('--budget <file.json>', 'limits to compare with, { "<measure>": most } or { "<view>/<measure>": most }; exit 1 over any; a limit whose measure was not taken is a warning (page measures: load.ms, load.mb, still.* and moving.* (mean, p50, p95, p99, worst, gpu, calls, draws, triangles), allocations.*, bench.<pass>, spend.<effect>.<figure>; budgetMeasures in tools/pagePerf.mjs)', { as: (text) => need(resolve(text), existsSync, `finds no budget file ${resolve(text)}`) }),
    flag('--view <name>', 'page: a named view of a project page (pages.<name>.views), repeatable; default every view the page names', { many: true }),
    flag('--query <query>', "page: words added to the page's address after its base query and the view's own"),
    flag('--ready <signal>', "page: when the page is ready, in place of its pages entry's ready (forms in the Studio's README.md, Project pages)"),
    flag('--no-query', "page: leaves out the page's base query (pages.<name>.query), for its live state rather than its test state"),
    flag('--forget <storage key>', "page: removes that key from the page's localStorage before it loads, repeatable", { many: true }),
    flag('--read <selector>', "page: prints the text of that element after the timing, such as the page's own frame meter, repeatable", { many: true }),
    flag('--each <key=a,b,c>', 'page: a fresh page per value, the key added to the query (q=high,medium,low), each with its own load time', { as: eachOf }),
    flag('--dpr <n>', 'page: the device pixel ratio of the page (default 1)', { as: numberAs('takes a ratio such as 1.5', (n) => n > 0) }),
    flag('--capped', "page: keeps vsync, Chrome's frame limit and the page's own frame cap, which perf otherwise lifts so the card runs at full clock"),
    flag('--pictures', 'page: also a picture of each view after its measure, into <out>/shots/perf-<name>/'),
    flag('--frames <n>', 'page: frame intervals timed standing still, and again along --move (default 120)', { as: numberAs('takes a whole number of frames', (n) => Number.isInteger(n) && n > 1) }),
    flag('--warm <seconds>', 'page: seconds the page draws before the timing begins (default 1)', { as: numberAs('takes seconds', (n) => n >= 0) }),
    flag('--move <name>', "page: a camera move the page exposes, timed after standing still: pages.<name>.hooks.moves.<move> ({ keys } held, or { call } given the seconds), else window.studioMoves[<move>](seconds)"),
    flag('--cpu-profile', "page: also traces Chrome's threads (the GPU process's busy share) and samples the page's CPU (own time by function and by file)"),
    flag('--snapshot <file.json>', "page: saves the page state its state hook gives (hooks.state, else window.studioState: save() and restore(saved)), with its address and size"),
    flag('--replay <file.json>', 'page: restores a saved page state before measuring, at its address and size unless --query or --size say otherwise'),
    flag('--ab <git ref>', 'page: measures this tree and another commit (a temporary worktree, removed after) in turn, A B then B A, and prints each difference with its spread'),
    flag('--rounds <n>', 'page: rounds of --ab (default 3)', { as: numberAs('takes a whole number', (n) => Number.isInteger(n) && n > 0) }),
    flag('--gpu', 'page: draws on the graphics card (default shots.gpu in studio.config.mjs); vsync and the frame limit are always off for perf'),
    flag('--headed', 'page: a visible window instead of a hidden one'),
    flag('--json', 'page: prints the whole result as JSON instead of lines'),
    flag('--dry-run', 'page: prints the browser command, the addresses and what is measured, and measures nothing'),
    flag('--walk <seconds>', 'walks the page instead of measuring features: half the time forward and turning, half standing still, counting the screen frames and the frames drawn per second, and reads the NVIDIA card with nvidia-smi meanwhile (temperature, watts, load, clock); stops the shot service if the card passes --card-limit', { as: numberAs('takes seconds', (n) => n > 0) }),
    flag('--card-limit <C,W>', 'temperature and watts at which --walk stops the shot service at once (default 80,120); watts must be read twice in a row, because nvidia-smi gives a lone false reading now and then (588 W once, left out of the averages)', { as: (text) => need(text.split(',').map(Number), (pair) => pair.length === 2 && pair.every((n) => n > 0), 'takes C,W') }),
    flag('--timeout <seconds>', 'seconds the whole measure may take (default the page load allowance plus the budget of every set)', { key: 'timeoutMs', as: millisecondsOf }),
  ],
  notes: `per profile: the bytes fetched and the time to a first picture; per view and per set: what each step of the frame costs, and what the frame gains when each feature drawn is switched off alone;
a profile's budgetMs is checked against its frame time. Writes <out>/shots/perf-<name>.json and prints its table, and keeps each feature's latest measured cost in <out>/shots/costs.json for the scene page's Settings; the pictures of the views go to <out>/shots/perf-<name>-<profile>.png`,
  check: checkPerf,
};

const PAGE_ONLY = ['view', 'query', 'ready', 'noQuery', 'forget', 'read', 'dpr', 'capped', 'pictures', 'each', 'frames', 'warm', 'move', 'cpuProfile', 'snapshot', 'replay', 'ab', 'rounds', 'gpu', 'headed', 'json', 'dryRun'];

function checkPerf(options) {
  options.views = viewsOfScene(options);
  if (!options.views.length && !options.replay) throw new Error('give a view');
  const pages = options.views.filter((view) => view.startsWith(PAGE_VIEW));
  if (pages.length || (options.replay && !options.views.length)) {
    if (pages.length !== options.views.length) throw new Error('page: views and scene views are measured apart: give one kind');
    const sceneOnly = ['isolate', 'batch', 'profiles', 'fx', 'walk', 'against', 'setTime'].filter((key) => options[key] !== undefined && options[key] !== false);
    if (sceneOnly.length) throw new Error(`${sceneOnly.map((key) => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`).join(', ')} measure the scene page, not a page: view`);
    return { ...options, page: true };
  }
  const pageOnly = PAGE_ONLY.filter((key) => options[key] !== undefined && options[key] !== false);
  if (pageOnly.length) throw new Error(`${pageOnly.map((key) => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`).join(', ')} measure page: views`);
  if (!options.profiles && options.fx) {
    const lightest = lightestOf(options.fx);
    if (lightest.profile) Object.assign(options, { profiles: [lightest.profile], fx: lightest.fx, chosen: lightest.chosen });
  }
  options.profiles ??= ['plain'];
  for (const name of options.profiles) profileOf(name);
  return switchOptions(options);
}

function pagesOf(options) {
  return options.profiles.map((name, k) => {
    const profile = profileOf(name);
    const sets = [{ name, words: liveWords(profile.switches.fx), budgetMs: profile.budgetMs ?? null }];
    if (options.fx && !k) sets.push({ name: `fx ${options.fx}`, words: liveWords([profile.switches.fx, options.fx].filter(Boolean).join(',')), budgetMs: null });
    return { profile: name, sets };
  });
}

function request(options, { profile, sets }, name) {
  const views = liveViews(options.views, { scene: options.scene, isolate: options.isolate });
  const [width, height] = options.size ?? SIZE;
  const address = switchAddress({ ...options, profile: profile === 'plain' ? undefined : profile, fx: fixedWords(fxWords(options)) || undefined, standIns: false, lodOff: false, show: undefined });
  const flags = address.hash;
  const budget = options.setTime ?? BUDGET_S;
  const query = [address.query, options.batch && 'batch', `perf=${encodeURIComponent(JSON.stringify(sets))}`, `perfBudget=${budget}`, options.walk && `perfWalk=${options.walk}`, `run=${Date.now()}`].filter(Boolean).join('&');
  return {
    root: PROJECT.root,
    path: LIVE,
    query,
    views: views.map((view) => ({ name: view.name, hash: `${view.hash}&${flags}`, query: `node=${view.node}&${query}` })),
    size: { width, height },
    columns: Math.min(3, views.length),
    ready: READY,
    facts: FACTS,
    hide: LIVE_HIDDEN_UI,
    alone: true,
    sheet: `perf-${name}-${profile}`,
    timeoutMs: options.timeoutMs ?? Math.round((Math.max(PAGE_TIMEOUT_MS / 1000, LOAD_ALLOWANCE_S) + (options.walk ? views.length * options.walk : estimate(views.length, sets.length, budget))) * 1000),
  };
}

const estimate = (views, sets, budget) => views * (sets + 1) * budget * OVERRUN;

const shown = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 1 : 2));
const signed = (v) => `${v > 0 ? '+' : ''}${shown(v)}`;
const share = (now, was) => (was ? `${signed(Math.round(((now - was) / Math.abs(was)) * 100))}%` : now ? 'new' : '0%');
const against = (now, was) => (was === undefined || shown(now) === shown(was) ? shown(now) : `${shown(now)} (${signed(now - was)}, ${share(now, was)})`);
const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;
const sum = (list, key) => list.reduce((total, item) => total + item[key], 0);

function table(header, rows) {
  const widths = header.map((h, c) => Math.max(h.length, ...rows.map((r) => r[c].length)));
  const line = (cells) => cells.map((cell, c) => (c ? cell.padStart(widths[c]) : cell.padEnd(widths[c]))).join('  ');
  return [line(header), ...rows.map(line)].map((row) => `  ${row}`).join('\n');
}

function cardLine(run) {
  const card = CARDS.find(([pattern]) => pattern.test(run.gpu))?.[1] ?? 'an unknown card';
  const software = SOFTWARE.test(run.gpu);
  const timer = run.timer === 'gpu' ? 'each step timed by the graphics card (GPU timer queries)' : 'each step timed on the CPU, waiting for the card with gl.finish: this browser gives no GPU timer query';
  return `${run.views.length} views at ${run.size.join('x')}; drawn by ${software ? 'software' : card}: ${run.gpu}; ${timer}${software || run.timer !== 'gpu' ? '; compare only two runs on the same machine' : ''}; counts hold anywhere`;
}

function loadLines({ profile, ...load }, older) {
  const was = (name) => older?.phases.find((p) => p.name === name)?.ms;
  const phases = load.phases.map(({ name, ms, times }) => `${name} ${against(ms, was(name))}${times > 1 ? ` (${times} times)` : ''}`).join(' | ');
  const total = (facts, key) => Object.values(facts[key]).reduce((a, b) => a + b, 0);
  const fetched = Object.entries(load.bytes).filter(([, bytes]) => bytes).map(([kind, bytes]) => `${kind} ${mb(bytes)} (${load.files[kind]})`).join(', ');
  return [
    `${profile}: fetched ${against(round(total(load, 'bytes') / 1048576), older && round(total(older, 'bytes') / 1048576))} MB in ${total(load, 'files')} files, first picture at ${load.firstPictureMs === null ? 'none drawn' : `${against(load.firstPictureMs, older?.firstPictureMs ?? undefined)} ms`}`,
    `  fetched: ${fetched}; JS heap ${load.heapMB === null ? 'not given' : `${against(load.heapMB, older?.heapMB)} MB`}`,
    `  load ms: ${phases} | ready ${against(load.readyMs, older?.readyMs)}`,
    ...longFrameLines(load.longFrames ?? []),
    `  largest: ${load.largest.slice(0, LARGEST_SHOWN).map(({ file, bytes }) => `${file.split('/').slice(-2).join('/')} ${mb(bytes)}`).join(', ')}`,
  ];
}

function longFrameLines(frames) {
  if (!frames.length) return ['  no frame over 50 ms before the measure began'];
  const gl = (spent) => Object.entries(spent).map(([kind, { n, ms, mb }]) => `${kind} ${shown(ms)} ms/${n}${mb ? `/${shown(mb)} MB` : ''}`).join(', ');
  const line = (f) => `    ${(f.at / 1000).toFixed(1)}  ${shown(f.ms)}  ${gl(f.gl) || '-'}  | ${f.work.join('; ') || '-'}  | ${f.scripts.join('; ') || '-'}${f.heapDropMB ? `  | gc ${shown(f.heapDropMB)} MB` : ''}${f.graphicsMB ? `  | graphics ${shown(f.graphicsMB)} MB` : ''}`;
  const sampled = (f) => (f.self ? [`      self: ${f.self.join('; ')}`, `      own: ${f.own.join('; ')}`] : []);
  return [`  frames over 50 ms (${frames.length} longest, in order): at s, ms, gl calls, measures under way, scripts, heap freed; sampled: self time, own code on the stack`, ...frames.flatMap((f) => [line(f), ...sampled(f)])];
}

function sceneLine(scene, older) {
  const of = (key, scale = 1) => against(scene[key] / scale, older ? older[key] / scale : undefined);
  return `scene: ${of('meshes')} meshes, ${of('visibleMeshes')} visible; ${of('geometries')} geometries, ${of('textures')} textures; ${of('trianglesInMemory', 1000)} ktris in memory, ${of('trianglesWithCopies', 1000)} ktris with model copies; ${scene.modelParts} model parts${scene.modelFailures.length ? `, failed: ${scene.modelFailures.join('; ')}` : ''}${scene.graphics ? `
  graphics memory: ${against(scene.graphics.totalMB, older?.graphics?.totalMB)} MB (peak ${scene.graphics.peakMB}; textures ${scene.graphics.texturesMB}, render buffers ${scene.graphics.renderbuffersMB}, vertex buffers ${scene.graphics.buffersMB}, canvas ${scene.graphics.canvasMB}); largest: ${scene.graphics.largest.join(', ')}` : ''}`;
}

function stepRows(set, was) {
  const { moving, still } = set.steps;
  const drew = (s) => s.draws || s.pixels;
  const names = [...new Set([...moving, ...still].filter(drew).map(({ step }) => step))];
  const rows = names.map((step) => {
    const now = moving.find((s) => s.step === step), calm = still.find((s) => s.step === step), old = was?.steps.moving.find((s) => s.step === step), oldCalm = was?.steps.still.find((s) => s.step === step);
    const counts = now ?? calm;
    return [step, now ? against(now.ms, old?.ms) : '-', calm ? against(calm.ms, oldCalm?.ms) : '-', shown(counts.draws), shown(counts.triangles / 1000), shown(counts.pixels / 1e6)];
  });
  const total = (list, oldList, key) => against(sum(list, key), oldList ? sum(oldList, key) : undefined);
  rows.push(['all steps', total(moving, was?.steps.moving, 'ms'), total(still, was?.steps.still, 'ms'), shown(sum(moving, 'draws')), shown(sum(moving, 'triangles') / 1000), shown(sum(moving, 'pixels') / 1e6)]);
  return rows;
}

function budgetWords(set) {
  if (!set.budgetMs) return '';
  const over = set.frame.moving.ms - set.budgetMs;
  return over > 0 ? `; OVER its budget of ${shown(set.budgetMs)} ms by ${shown(over)} ms` : `; within its budget of ${shown(set.budgetMs)} ms`;
}

function gainRows(set, was) {
  return set.gains.filter((gain) => !gain.fixed && !gain.skipped).sort((a, b) => b.ms - a.ms).map((gain) => {
    const old = was?.gains.find((g) => g.id === gain.id && !g.fixed && !g.skipped);
    return [gain.id, against(gain.ms, old?.ms), shown(gain.draws), shown(gain.triangles / 1000), gain.also.join(', ')];
  });
}

function setLines(set, was) {
  const s = set.shaders, f = set.frame;
  const lines = [
    `${set.name}${set.words ? ` (fx: ${set.words})` : ''}${set.overBudget ? ' (over its time budget: fewer frames, some features not switched off)' : ''}`,
    table(['step', 'ms moving', 'ms still', 'draws', 'ktris', 'Mpx'], stepRows(set, was)),
    `  frame: ${against(f.moving.ms, was?.frame.moving.ms)} ms moving (shadows drawn again), ${against(f.still.ms, was?.frame.still.ms)} ms still, waited for on the CPU${budgetWords(set)}`,
    `  ${s.programs} programs drawn (${s.programsInMemory} in memory), ${shown(s.fragmentChars / 1000)} kchars of fragment code, ${s.textureLookups} texture lookups; switched on in ${shown(set.switch.ms)} ms, ${set.switch.programs} programs compiled`,
  ];
  const rows = gainRows(set, was);
  if (rows.length) lines.push(table(['switched off alone', 'ms gained', 'draws', 'ktris', 'also off'], rows));
  const fixed = set.gains.filter((g) => g.fixed).map((g) => g.id), skipped = set.gains.filter((g) => g.skipped).map((g) => g.id);
  if (fixed.length) lines.push(`  fixed when the page opens, not switched off here: ${fixed.join(', ')}`);
  if (skipped.length) lines.push(`  not switched off, over the time budget: ${skipped.join(', ')}`);
  return lines;
}

export function report(run, older = null) {
  const out = [cardLine(run)];
  for (const load of run.loads) out.push(...loadLines(load, older?.loads?.find((l) => l.profile === load.profile)));
  out.push('steps: each time is the least of the frames timed after a warm-up; ms moving is a frame drawn as the view moves, with the shadows drawn again; the sky is drawn inside the scene, after its opaque things and before its see-through ones; a gain is what all steps take with the feature, measured just before and just after, less what they take without it alone, moving');
  run.views.forEach((view, i) => {
    const was = older?.views.find((v) => v.name === view.name);
    out.push('', `${i + 1}  ${view.name}  #${view.hash}`);
    for (const set of view.sets) {
      const old = was?.sets.find((s) => s.name === set.name);
      out.push(...setLines(set, old));
      out.push(`  ${sceneLine(set.scene, old?.scene)}`);
    }
  });
  return out.join('\n');
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

function measuredCosts(run) {
  const seen = new Map();
  const add = (id, cost) => seen.set(id, [...(seen.get(id) ?? []), cost]);
  for (const view of run.views) {
    for (const set of view.sets) {
      for (const gain of set.gains.filter((g) => !g.fixed && !g.skipped)) add(gain.id, gain);
      for (const step of set.steps.moving.filter((s) => STEP_FEATURES[s.step] && s.draws)) add(STEP_FEATURES[step.step], step);
    }
  }
  const where = `${run.scene ? `the ${run.scene} scene` : 'the scenes'}, ${run.views.length} view${run.views.length > 1 ? 's' : ''} at ${run.size.join('x')}`;
  return Object.fromEntries([...seen].map(([id, costs]) => [id, { ms: fine(mean(costs.map((c) => c.ms))), draws: Math.round(mean(costs.map((c) => c.draws))), ktris: round(mean(costs.map((c) => c.triangles)) / 1000), where, gpu: run.gpu, when: run.when }]));
}

function keepCosts(run) {
  const kept = existsSync(COSTS) ? readJson(COSTS) : {};
  writeJsonAtomic(COSTS, { ...kept, ...measuredCosts(run) });
}

const runName = (options) => fileName(options.name ?? `${options.scene ?? options.views[0]}${options.isolate ? ' isolated' : ''}${options.batch ? ' batched' : ''}`, 'perf');

async function walkPerf(options, log) {
  const name = runName(options);
  const runs = [];
  for (const page of pagesOf(options)) {
    const asked = request(options, page, `${name}-walk`);
    log(`walk ${page.profile}: ${asked.views.length} views, ${options.walk} s each after the page loads`);
    const card = watchCard(options.cardLimit ?? [CARD_LIMITS.hotC, CARD_LIMITS.watts], log);
    const reply = await shoot(asked);
    const tripped = card.stop();
    const whole = cardDuring(card.samples, 0, Date.now());
    if (reply.errors.length) throw new Error([tripped, whole && `card over the whole run: ${shown(whole.wattsAvg)} W (most ${shown(whole.wattsMost)}), ${shown(whole.tempAvg)} C (most ${whole.tempMost}), ${whole.samples} samples`, ...reply.errors].filter(Boolean).join(' | '));
    const views = reply.views.map((view) => ({ name: view.name, gpu: view.facts.gpu, pixels: view.facts.pixels, loading: cardDuring(card.samples, 0, view.facts.phases[0].from), phases: view.facts.phases.map((phase) => ({ ...phase, card: cardDuring(card.samples, phase.from, phase.to) })) }));
    runs.push({ profile: page.profile, tripped, views });
  }
  const run = { when: new Date().toISOString(), command: process.argv.slice(2).join(' '), walk: options.walk, runs };
  const file = join(SHOTS, `perf-${name}-walk.json`);
  writeJsonAtomic(file, run);
  for (const { profile, views, tripped } of runs) {
    for (const view of views) {
      log(`${profile}  ${view.name}  ${view.pixels.join('x')} on ${view.gpu}`);
      const cardWords = (c) => (c ? `; card ${shown(c.wattsAvg)} W (most ${shown(c.wattsMost)}), ${shown(c.tempAvg)} C (most ${c.tempMost}), load ${shown(c.loadAvg)} %, ${Math.round(c.mhzAvg)} MHz` : '');
      log(`  loading${cardWords(view.loading)}`);
      for (const p of view.phases) {
        log(`  ${p.name.padEnd(8)} ${shown(p.seconds)} s: ${shown(p.ticksPerS)} screen frames/s, ${shown(p.drawnPerS)} drawn/s${cardWords(p.card)}${p.pace ? `; ${JSON.stringify(p.pace)}` : ''}`);
      }
    }
    if (tripped) log(`  ${tripped}`);
  }
  log(relative(process.cwd(), file).split(sep).join('/'));
  return run;
}

function sceneMeasures(view) {
  return Object.assign({}, ...view.sets.map((set) => flatMeasures({
    [set.name]: {
      frame: { moving: set.frame.moving.ms, still: set.frame.still.ms },
      step: Object.fromEntries(set.steps.moving.filter((step) => step.draws || step.pixels).map((step) => [step.step, { ms: step.ms, draws: step.draws, triangles: step.triangles }])),
    },
  })));
}

function sceneBudget(run, file, log) {
  const limits = readJson(file);
  let over = 0;
  for (const view of run.views) {
    const found = overBudget(sceneMeasures(view), limits, view.name);
    over += found.over;
    log(`budget ${view.name}: ${found.over ? `${found.over} OVER` : 'within'}`);
    for (const line of found.lines) log(`  ${line.beyond ? 'OVER' : 'ok  '}  ${line.name} ${shown(line.value)} (at most ${shown(line.most)})`);
    if (found.missing.length) log(`  warning: not measured here: ${found.missing.join(', ')}`);
  }
  if (over) process.exitCode = 1;
}

export async function perf(options, log = console.log) {
  if (options.page) return perfPages(options, log);
  if (options.arrival) return arrivals(options, runName(options), log);
  if (options.walk) return walkPerf(options, log);
  const pages = pagesOf(options);
  const name = runName(options);
  const older = options.against ? readJson(options.against) : null;
  const budget = options.setTime ?? BUDGET_S;
  if (options.chosen) log(options.chosen);
  const began = Date.now();
  const replies = [];
  let waitedMs = 0;
  for (const page of pages) {
    const asked = request(options, page, name);
    log(`perf ${page.profile}: ${asked.views.length} views x ${page.sets.length} sets at ${budget} s each: at most about ${Math.ceil(estimate(asked.views.length, page.sets.length, budget) / 60)} min after the page loads; it asks the shot service for ${Math.ceil(asked.timeoutMs / 60000)} min, and the service says so below if it gives less`);
    const reply = await shoot(asked);
    if (reply.retried) log(`tried twice; the first try failed: ${reply.retried}`);
    if (reply.errors.length) throw new Error(reply.errors.join(' | '));
    waitedMs += reply.waitedMs || 0;
    replies.push({ page, asked, reply });
  }
  const [first] = replies;
  const facts = first.reply.views[0].facts;
  const run = {
    when: new Date().toISOString(),
    command: process.argv.slice(2).join(' '),
    scene: options.scene ?? null,
    size: [first.asked.size.width, first.asked.size.height],
    gpu: facts.gpu,
    timer: facts.timer,
    budget,
    sets: pages.flatMap((page) => page.sets),
    loads: replies.map(({ page, reply }) => ({ profile: page.profile, ...reply.views[0].facts.load })),
    views: first.reply.views.map((view, i) => ({ name: view.name, hash: view.hash, sets: replies.flatMap(({ reply }) => reply.views[i].facts.sets.map((set) => ({ ...set, scene: reply.views[i].facts.scene }))) })),
  };
  const file = join(SHOTS, `perf-${name}.json`);
  writeJsonAtomic(file, run);
  keepCosts(run);
  log(report(run, older));
  if (options.budget) sceneBudget(run, options.budget, log);
  log(`\n${relative(process.cwd(), file).split('\\').join('/')}  (${((Date.now() - began) / 1000).toFixed(1)} s, of which ${(waitedMs / 1000).toFixed(1)} s waiting for the shot service)`);
  return run;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  perf(readCommand(PERF)).catch((error) => {
    console.error(`perf: ${error.message}`);
    process.exit(1);
  });
}
