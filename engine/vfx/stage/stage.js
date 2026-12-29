import { Scene } from 'three';
import { buildAhead } from '../../render/builtahead.js';
import { stillWorking } from '../../shared/shot.js';
import { SEED, STEP, createHost } from '../host.js';
import { entryProblems } from '../entry.js';
import { copyOf, leaves, rangeOf, read, restore, write } from '../settings.js';
import { clipTime, momentOf } from '../timeline.js';
import { bakeAnchors, bakePerformance } from './anchors.js';
import { VIEW_KINDS, createCameras } from './cameras.js';
import { dimOver, flashOver, shakeOver } from './casts.js';
import { TIMES_AT_MOST } from './check.js';
import { clipFinder, loadFigure, pose } from './figure.js';
import { GROUND_KINDS, createGround } from './grounds.js';
import { heldBy } from './held.js';
import { FACING, inputsOf } from './inputs.js';
import { createMeter, spread } from './meter.js';
import { createRepeat } from './performance.js';
import { createPicture } from './picture.js';
import { createScene } from './scene.js';

const RANGE = 1.4;
const SECONDS = 2;
const STEPS_BETWEEN_TRACED_FRAMES = 4;
const PEAKS = ['drawCalls', 'triangles', 'particles', 'decals', 'bursts'];
const MEMORY = ['geometries', 'textures', 'programs'];
const UNCOVERED = { colour: '#000000', amount: 0 };

const nextFrame = () => new Promise((resume) => requestAnimationFrame(resume));
const rounded = (ms) => Number(ms.toFixed(4));
const onSteps = (seconds) => Math.round(seconds / STEP) * STEP;
const checkedTimes = (count) => {
  if (!Number.isInteger(count) || count < 1 || count > TIMES_AT_MOST) throw new Error(`times is a whole number from 1 to ${TIMES_AT_MOST}, not ${count}`);
  return count;
};

export async function createStage({ canvas, cast = {}, picture: look = {}, arena: first = GROUND_KINDS[0], arenaIn = () => null, view: asked = null, times = 1, seed = SEED }) {
  if (asked && !VIEW_KINDS.includes(asked)) throw new Error(`no view ${asked}; there are: ${VIEW_KINDS.join(', ')}`);
  checkedTimes(times);
  const scene = new Scene();
  const cameras = createCameras();
  const picture = createPicture(canvas, scene, cameras.camera, look);
  const meter = createMeter(picture.renderer), ahead = buildAhead(picture.renderer, 'the effect');
  const ground = createGround(scene);
  const arena = arenaIn(scene, picture.renderer);
  const host = createHost({ scene, camera: cameras.camera, renderer: picture.renderer, ground: ground.state, screens: picture.screens });
  const findClip = clipFinder(cast.clips ?? {});
  const [caster, target] = await Promise.all([[cast.caster, cast.weapon], [cast.target]].map(([url, weapon]) => (url ? loadFigure(url, weapon) : null)));
  const figures = { a: caster, b: target };
  const held = { a: caster && heldBy(caster), b: target && heldBy(target) };
  for (const [name, figure] of Object.entries({ caster, target })) {
    if (!figure) continue;
    figure.stand.name = name;
    scene.add(figure.stand);
  }
  const stance = (caster || target) && cast.stance ? await findClip(cast.stance) : null;
  const state = { arena: first, view: asked ?? 'battle', asked, pick: 'battle', times, seed, steps: 0, started: false, stepMs: 0, owed: 0, made: 0, soft: false, last: null };
  const defaults = new Map(), baked = new Map();
  let live = null, retired = null;

  async function stand(kind) {
    if (!GROUND_KINDS.includes(kind) && !arena?.has(kind)) throw new Error(`no arena ${kind}; the stage's own are: ${GROUND_KINDS.join(', ')}`);
    state.arena = kind;
    if (arena && !(await arena.show(kind))) return;
    if (arena?.on) {
      ground.leave(kind, arena.on.sun);
      arena.on.standAt(ground.state.y, (live?.sheet.range ?? RANGE) / 2 + 1);
    } else ground.set(kind);
    picture.exposure(arena?.on?.exposure);
    host.sun(ground.toSun);
    if (live) await buildShaders();
  }

  function soften(on) {
    state.soft = on;
    host.depth(on ? picture.depths : null);
  }

  function place(range, empty) {
    for (const [who, x, turn] of [['a', -range / 2, FACING.caster], ['b', range / 2, FACING.target]]) {
      const figure = figures[who];
      if (!figure) continue;
      held[who].reset();
      figure.stand.position.set(x, ground.state.y, 0);
      figure.stand.rotation.set(0, turn, 0);
      figure.stand.scale.set(1, 1, 1);
      figure.stand.visible = true;
      figure.stand.updateMatrixWorld(true);
    }
    arena?.on?.standAt(ground.state.y, range / 2 + 1);
    if (empty) held.a?.show(false);
    cameras.place(state.view, range);
  }

  function describe() {
    const { id, entry, settings, sheet, length, filmed, zeros } = live;
    const { repeat = null } = sheet;
    return {
      id,
      label: entry.label ?? id,
      length,
      range: sheet.range,
      clip: sheet.clip ?? null,
      react: sheet.react ?? null,
      repeat: repeat && { ...repeat, times: zeros.length },
      releases: repeat ? zeros.map((zero) => zero + repeat.lead) : [],
      hands: sheet.hands ?? null,
      beats: settings.beats ?? {},
      settings: leaves(settings).map(({ path, value }) => ({ path, value, initial: read(defaults.get(entry), path), ...rangeOf(entry.ranges, path, read(defaults.get(entry), path)) })),
      arena: state.arena,
      view: state.view,
      views: filmed ? VIEW_KINDS : VIEW_KINDS.filter((kind) => kind !== 'own'),
      seed: state.seed,
      soft: state.soft,
      step: STEP,
      card: picture.card,
      timer: meter.timer,
      picture: picture.look,
    };
  }

  function startCasts(step) {
    live.starts.forEach((at, cast) => {
      if (at === step) live.effect.start(live.inputs.casts[cast]);
    });
  }

  function begin() {
    host.reset(state.seed);
    state.steps = 0;
    live.inputs.follow(0);
    startCasts(0);
    state.started = true;
  }

  function seek(t) {
    const wanted = Math.min(Math.max(Math.round(t / STEP), 0), live.lastStep);
    if (!state.started || wanted < state.steps) begin();
    const from = state.steps, began = performance.now();
    while (state.steps < wanted) {
      state.steps += 1;
      live.inputs.follow(state.steps * STEP);
      host.advance(STEP);
      startCasts(state.steps);
    }
    if (wanted > from) state.stepMs = rounded((performance.now() - began) / (wanted - from));
    return state.steps * STEP;
  }

  function standing(figure) {
    if (figure && stance) pose(stance, figure, 0);
  }

  function posed(show, t) {
    if (show.repeat) return void show.repeat.pose(t);
    const held = clipTime(t, show.settings);
    if (!show.scene?.has('a')) {
      if (caster && show.clip) pose(show.clip, caster, held);
      else standing(caster);
    }
    if (target && !show.scene?.has('b')) {
      const since = show.react ? held - clipTime(momentOf(show.settings, show.react.at), show.settings) : -1;
      const hit = show.react?.last ?? show.react;
      if (since >= 0) pose(hit.clip, target, since + hit.from);
      else if (stance) pose(stance, target, 0);
      else if (show.react) pose(show.react.clip, target, 0);
    }
    return show.scene?.pose(t);
  }

  function drawDepth() {
    if (state.soft) picture.depth([host.root, ground.grid, ...(arena?.on?.dressing ?? [])]);
  }

  const buildShaders = () => ahead.build(() => {
    drawDepth();
    picture.render();
    picture.renderEveryPass();
  }, { unseen: true });

  function draw() {
    const t = state.steps * STEP;
    const { settings, zeros } = live;
    meter.begin();
    posed(live, t);
    const dimmed = dimOver(t, zeros, settings);
    if (arena?.on) arena.dim(1 - dimmed);
    else ground.dim(dimmed);
    picture.expose(1 + flashOver(t, zeros, settings));
    const filming = state.view === 'own';
    if (filming) cameras.film(live.scene.shot(t));
    const cover = filming ? live.scene.cover(t) : UNCOVERED;
    picture.cover(cover.colour, cover.amount);
    cameras.shake(shakeOver(t, zeros, settings));
    host.present();
    drawDepth();
    picture.render();
    cameras.settle();
    const { cpu, gpu, ...counts } = meter.end();
    const { effects, ...facts } = host.facts();
    state.last = { cpu, gpu, counts: { t: rounded(t), ...counts, ...facts, effects: { [live.id]: effects[live.name] } } };
    return state.last;
  }

  async function show(t, { repeat = 1 } = {}) {
    seek(t);
    const cpu = [], gpu = [];
    let drawn = null;
    for (let n = 0; n < repeat; n++) {
      drawn = draw();
      cpu.push(drawn.cpu);
      gpu.push(await drawn.gpu);
    }
    await nextFrame();
    await nextFrame();
    return { ...drawn.counts, ms: { step: state.stepMs, cpu: spread(cpu), gpu: spread(gpu) } };
  }

  function performed(shown, keyed, range, seconds, empty) {
    standing(caster);
    standing(target);
    return bakePerformance({ caster, target, range, groundY: ground.state.y, seconds, held: empty ? null : held.a, targetMoves: keyed.includes('b'), perform: (t) => posed(shown, t) });
  }

  function pointsOf(entry, sheet, clip, settings, empty) {
    const key = `${sheet.clip ?? ''} ${sheet.range} ${empty}`;
    if (baked.get(entry)?.key !== key) {
      standing(caster);
      standing(target);
      baked.set(entry, { key, anchors: bakeAnchors({ caster, target, clip, range: sheet.range, groundY: ground.state.y, clipTimeAt: (t) => clipTime(t, settings), held: empty ? null : held.a }) });
    }
    return baked.get(entry).anchors;
  }

  const reactionOf = async ({ clip, from = 0 }) => ({ clip: await findClip(clip), from });

  async function open(id, entry, written = {}) {
    const problems = entryProblems(entry);
    if (problems.length) throw new Error(`the VFX ${id}: ${problems.join('; ')}`);
    const settings = entry.settings ?? {};
    if (!defaults.has(entry)) defaults.set(entry, copyOf(settings));
    restore(settings, defaults.get(entry));
    for (const [path, value] of Object.entries(written)) write(settings, path, value);
    const sheet = { range: RANGE, ...entry.stage };
    const repeat = sheet.repeat ?? null, empty = sheet.hands === 'empty';
    const clip = caster && sheet.clip ? await findClip(sheet.clip) : null;
    if (repeat && clip && repeat.release > clip.seconds) throw new Error(`the VFX ${id}: stage.repeat.release is ${repeat.release} s, past the end of the clip ${sheet.clip} (${clip.seconds.toFixed(2)} s)`);
    const react = target && sheet.react ? { ...(await reactionOf(sheet.react)), at: sheet.react.at, last: sheet.react.last ? await reactionOf(sheet.react.last) : null } : null;
    const casts = repeat ? state.times : 1;
    const single = sheet.length ?? (repeat && clip ? clip.seconds - (repeat.release - repeat.lead) : clip?.seconds ?? SECONDS);
    const length = repeat ? single + (casts - 1) * repeat.every : single;
    const zeros = Array.from({ length: casts }, (_, cast) => (repeat ? onSteps(cast * repeat.every) : 0));
    const filmed = Boolean(sheet.scene?.shots?.length);
    if (live?.entry !== entry) state.view = state.asked ?? (filmed ? 'own' : state.pick);
    if (state.view === 'own' && !filmed) {
      if (state.asked) throw new Error(`the VFX ${id} has no shots: the own view needs stage.scene.shots`);
      state.view = state.pick;
    }
    state.asked = null;
    place(sheet.range, empty);
    const staged = sheet.scene ? createScene({ spec: sheet.scene, figures, held, empty, groundY: ground.state.y, length, range: sheet.range }) : null;
    const repeating = repeat ? createRepeat({ clip, caster, target, stance, react, repeat, zeros, settings }) : null;
    const shown = { settings, clip, react, repeat: repeating, scene: staged };
    const keyed = staged?.keyed ?? [];
    const anchors = repeating || keyed.length ? performed(shown, keyed, sheet.range, length, empty) : pointsOf(entry, sheet, clip, settings, empty);
    if (retired) host.remove(retired);
    retired = live?.name ?? null;
    if (retired) host.effect(retired).clear();
    state.made += 1;
    const name = `${id} ${state.made}`;
    live = {
      ...shown,
      id,
      name,
      entry,
      written: { ...written },
      sheet,
      length,
      filmed,
      zeros,
      starts: zeros.map((zero) => Math.round(zero / STEP)),
      lastStep: Math.round(length / STEP),
      inputs: inputsOf(anchors, sheet.range, ground.state.y, { casts: zeros.map((at, cast) => ({ at, hand: repeating?.handOf(cast) ?? 'rightHand' })), keyed }),
      effect: host.add(name, entry),
    };
    state.started = false;
    seek(0);
    await buildShaders();
    await (draw().gpu);
    return describe();
  }

  async function trace({ every = STEPS_BETWEEN_TRACED_FRAMES } = {}) {
    host.reset(state.seed);
    state.started = false;
    state.steps = 0;
    const idle = draw();
    await idle.gpu;
    const steps = [];
    for (let step = 0; step <= live.lastStep; step += every) steps.push(step);
    const runs = [];
    let memory = idle.counts.memory;
    for (let run = 0; run < 2; run++) {
      const peak = Object.fromEntries(PEAKS.map((key) => [key, 0])), systems = {}, pools = {};
      let counts = null;
      state.started = false;
      for (const step of steps) {
        seek(step * STEP);
        const drawn = draw();
        await drawn.gpu;
        await stillWorking();
        counts = drawn.counts;
        for (const key of PEAKS) peak[key] = Math.max(peak[key], counts[key] - (idle.counts[key] ?? 0));
        for (const [name, alive] of Object.entries(counts.systems)) systems[name] = Math.max(systems[name] ?? 0, alive);
        for (const [name, pool] of Object.entries(counts.pools)) pools[name] = Math.max(pools[name] ?? 0, pool.used);
      }
      runs.push({ peak, systems, pools, allocations: Object.fromEntries(MEMORY.map((key) => [key, counts.memory[key] - memory[key]])) });
      memory = counts.memory;
    }
    const [first, again] = runs;
    return {
      length: rounded(live.length),
      frames: steps.length,
      idle: { drawCalls: idle.counts.drawCalls, triangles: idle.counts.triangles },
      peak: again.peak,
      peakSystems: again.systems,
      peakPools: again.pools,
      allocations: { first: first.allocations, again: again.allocations },
      cues: host.cues.map((cue) => cue.type),
    };
  }

  await stand(first);
  soften(picture.look.soft);
  picture.resize();

  return {
    scene,
    camera: cameras.camera,
    renderer: picture.renderer,
    host,
    open,
    describe,
    seek,
    show,
    trace,
    get building() {
      return ahead.building;
    },
    draw: () => draw().counts,
    get time() {
      return state.steps * STEP;
    },
    get length() {
      return live?.length ?? 0;
    },
    get last() {
      return state.last;
    },
    get written() {
      return { ...live.written };
    },
    async set(path, value) {
      return this.write({ ...live.written, [path]: value });
    },
    async write(written) {
      const t = state.steps * STEP;
      const sheet = await open(live.id, live.entry, written);
      seek(t);
      return sheet;
    },
    async times(count) {
      state.times = checkedTimes(count);
      return live ? this.write(live.written) : null;
    },
    tick(seconds, loop = true) {
      arena?.on?.tick(performance.now() / 1000);
      state.owed += seconds;
      const steps = Math.floor(state.owed / STEP);
      state.owed -= steps * STEP;
      const next = state.steps + steps;
      if (next > live.lastStep && !loop) {
        seek(live.length);
        return false;
      }
      seek((next % (live.lastStep + 1)) * STEP);
      return true;
    },
    arena: stand,
    soft: soften,
    view(kind) {
      if (!VIEW_KINDS.includes(kind)) throw new Error(`no view ${kind}; there are: ${VIEW_KINDS.join(', ')}`);
      if (kind === 'own' && !live?.filmed) throw new Error('this effect has no shots: the own view needs stage.scene.shots');
      state.view = kind;
      if (kind !== 'own') state.pick = kind;
      cameras.home();
      cameras.place(kind, live?.sheet.range ?? RANGE);
    },
    turn: cameras.turn,
    zoom: cameras.zoom,
    home: cameras.home,
    seed(value) {
      state.seed = value;
      state.started = false;
    },
    bloom: picture.setBloom,
    resize() {
      picture.resize();
      if (live) cameras.place(state.view, live.sheet.range);
    },
  };
}
