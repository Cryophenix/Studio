import { Scene } from 'three';
import { SEED, STEP, createHost } from '../host.js';
import { entryProblems } from '../entry.js';
import { copyOf, leaves, rangeOf, read, restore, write } from '../settings.js';
import { clipTime, dimAt, flashAt, momentOf, shakeOffset } from '../timeline.js';
import { bakeAnchors } from './anchors.js';
import { VIEW_KINDS, createCameras } from './cameras.js';
import { clipFinder, loadFigure, pose } from './figure.js';
import { GROUND_KINDS, createGround } from './grounds.js';
import { FACING, inputsOf } from './inputs.js';
import { createMeter, spread } from './meter.js';
import { createPicture } from './picture.js';

const RANGE = 1.4;
const SECONDS = 2;
const STEPS_BETWEEN_TRACED_FRAMES = 4;
const PEAKS = ['drawCalls', 'triangles', 'particles', 'decals', 'bursts'];
const MEMORY = ['geometries', 'textures', 'programs'];

const nextFrame = () => new Promise((resume) => requestAnimationFrame(resume));
const rounded = (ms) => Number(ms.toFixed(4));

export async function createStage({ canvas, cast = {}, picture: look = {}, ground: groundKind = GROUND_KINDS[0], view: viewKind = VIEW_KINDS[0], seed = SEED }) {
  const scene = new Scene();
  const cameras = createCameras();
  const picture = createPicture(canvas, scene, cameras.camera, look);
  const meter = createMeter(picture.renderer);
  const ground = createGround(scene);
  const host = createHost({ scene, camera: cameras.camera, renderer: picture.renderer, ground: ground.state });
  const findClip = clipFinder(cast.clips ?? {});
  const [caster, target] = await Promise.all([cast.caster, cast.target].map((url) => (url ? loadFigure(url) : null)));
  for (const figure of [caster, target]) if (figure) scene.add(figure.stand);
  const stance = (caster || target) && cast.stance ? await findClip(cast.stance) : null;
  const state = { ground: groundKind, view: viewKind, seed, steps: 0, started: false, stepMs: 0, owed: 0, made: 0, soft: false, last: null };
  const defaults = new Map(), baked = new Map();
  let live = null, retired = null;

  function light(kind) {
    ground.set(kind);
    host.sun(ground.toSun);
    state.ground = kind;
  }

  function soften(on) {
    state.soft = on;
    host.depth(on ? picture.depths : null);
  }

  function place(range) {
    for (const [figure, x, turn] of [[caster, -range / 2, FACING.caster], [target, range / 2, FACING.target]]) {
      if (!figure) continue;
      figure.stand.position.set(x, ground.state.y, 0);
      figure.stand.rotation.y = turn;
      figure.stand.updateMatrixWorld(true);
    }
    cameras.place(state.view, range);
  }

  function describe() {
    const { id, entry, settings, sheet, length } = live;
    return {
      id,
      label: entry.label ?? id,
      length,
      range: sheet.range,
      clip: sheet.clip ?? null,
      react: sheet.react ?? null,
      beats: settings.beats ?? {},
      settings: leaves(settings).map(({ path, value }) => ({ path, value, initial: read(defaults.get(entry), path), ...rangeOf(entry.ranges, path, read(defaults.get(entry), path)) })),
      ground: state.ground,
      view: state.view,
      seed: state.seed,
      soft: state.soft,
      step: STEP,
      card: picture.card,
      timer: meter.timer,
      picture: picture.look,
    };
  }

  function begin() {
    host.reset(state.seed);
    state.steps = 0;
    live.inputs.follow(0);
    live.effect.start(live.inputs);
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
    }
    if (wanted > from) state.stepMs = rounded((performance.now() - began) / (wanted - from));
    return state.steps * STEP;
  }

  function standing(figure) {
    if (figure && stance) pose(stance, figure, 0);
  }

  function posed(t) {
    const held = clipTime(t, live.settings);
    if (caster && live.clip) pose(live.clip, caster, held);
    else standing(caster);
    if (!target) return;
    const since = live.react ? held - clipTime(momentOf(live.settings, live.react.at), live.settings) : -1;
    if (since >= 0) pose(live.react.clip, target, since);
    else if (stance) pose(stance, target, 0);
    else if (live.react) pose(live.react.clip, target, 0);
  }

  function draw() {
    const t = state.steps * STEP;
    meter.begin();
    posed(t);
    ground.dim(dimAt(t, live.settings));
    picture.expose(1 + flashAt(t, live.settings));
    cameras.shake(shakeOffset(t, live.settings));
    host.present();
    if (state.soft) picture.depth([host.root, ground.grid]);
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

  function pointsOf(entry, sheet, clip, settings) {
    const key = `${sheet.clip ?? ''} ${sheet.range}`;
    if (baked.get(entry)?.key !== key) {
      standing(caster);
      standing(target);
      baked.set(entry, { key, anchors: bakeAnchors({ caster, target, clip, range: sheet.range, groundY: ground.state.y, clipTimeAt: (t) => clipTime(t, settings) }) });
    }
    return baked.get(entry).anchors;
  }

  async function open(id, entry, written = {}) {
    const problems = entryProblems(entry);
    if (problems.length) throw new Error(`the timed effect ${id}: ${problems.join('; ')}`);
    const settings = entry.settings ?? {};
    if (!defaults.has(entry)) defaults.set(entry, copyOf(settings));
    restore(settings, defaults.get(entry));
    for (const [path, value] of Object.entries(written)) write(settings, path, value);
    const sheet = { range: RANGE, ...entry.stage };
    const clip = caster && sheet.clip ? await findClip(sheet.clip) : null;
    const react = target && sheet.react ? { clip: await findClip(sheet.react.clip), at: sheet.react.at } : null;
    const length = sheet.length ?? clip?.seconds ?? SECONDS;
    place(sheet.range);
    const anchors = pointsOf(entry, sheet, clip, settings);
    if (retired) host.remove(retired);
    retired = live?.name ?? null;
    if (retired) host.effect(retired).clear();
    state.made += 1;
    const name = `${id} ${state.made}`;
    live = { id, name, entry, settings, written: { ...written }, sheet, clip, react, length, lastStep: Math.round(length / STEP), inputs: inputsOf(anchors, sheet.range, ground.state.y), effect: host.add(name, entry) };
    state.started = false;
    seek(0);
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

  light(groundKind);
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
    tick(seconds, loop = true) {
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
    ground: light,
    soft: soften,
    view(kind) {
      state.view = kind;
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
