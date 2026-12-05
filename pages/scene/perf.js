import { chooseFeatures, features, featuresReady, fromAddress, isFeatureOn } from '../../engine/render/registry.js';
import { frameTimer, measureFrame } from '../../engine/render/frame.js';
import { drawn } from '../../engine/render/switches.js';
import { FIRST_PICTURE, PHASE, stillWorking } from '../../engine/shared/shot.js';
import { graphicsMemory } from '../../engine/render/gpumemory.js';
import { pacedFrame } from '../../engine/render/pace.js';

const TIMED_FRAMES = 5;
const GAIN_FRAMES = 5;
const WARM_UP_FRAMES = 3;
const asked = new URLSearchParams(location.search);
const BUDGET_MS = 1000 * (Number(asked.get('perfBudget')) || 20);
const LARGEST_FILES = 12;
const WALK_S = Number(asked.get('perfWalk')) || 0;
const WALK_TURN_S = 3;
const LOOKUPS = /\b(?:texture|texture2D|textureLod)\s*\(/g;
const PHASES = ['modules', 'view', 'bakes', 'textures', 'meshes', 'terrain', 'reach survey', 'models', 'first model drawn', 'all models drawn', 'longest frame while loading', 'map', 'first frame', 'glass probe face'];
const KINDS = [['bakes', /\.bin(\?|$)/], ['models', /\.glb(\?|$)/], ['images', /\.(png|jpe?g|webp|ktx2)(\?|$)/i], ['data', /\.json(\?|$)/], ['code', /./]];

const ALL_RESOURCES = 100000;
performance.setResourceTimingBufferSize(ALL_RESOURCES);

const sources = new WeakMap(), kinds = new WeakMap(), attached = new WeakMap();
const counted = { links: 0, used: null };

for (const Context of [globalThis.WebGL2RenderingContext, globalThis.WebGLRenderingContext].filter(Boolean)) {
  const own = Context.prototype;
  const { createShader, shaderSource, attachShader, linkProgram, useProgram } = own;
  own.createShader = function (type) {
    const shader = createShader.call(this, type);
    if (shader) kinds.set(shader, type);
    return shader;
  };
  own.shaderSource = function (shader, source) {
    sources.set(shader, source);
    return shaderSource.call(this, shader, source);
  };
  own.attachShader = function (program, shader) {
    attached.set(program, [...(attached.get(program) ?? []), shader]);
    return attachShader.call(this, program, shader);
  };
  own.linkProgram = function (program) {
    counted.links++;
    return linkProgram.call(this, program);
  };
  own.useProgram = function (program) {
    counted.used?.add(program);
    return useProgram.call(this, program);
  };
}

const LONG_FRAME_MS = 50;
const LONGEST_KEPT = 40;
const GL_KINDS = {
  compile: ['compileShader', 'linkProgram'],
  'shader wait': ['getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getUniformLocation', 'getActiveUniform', 'getActiveAttrib', 'getAttribLocation'],
  textures: ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'texStorage2D', 'generateMipmap'],
  buffers: ['bufferData', 'bufferSubData'],
  draws: ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'readPixels', 'clientWaitSync', 'finish'],
};
const spans = [];
const ledger = { gl: {}, started: performance.now(), heap: performance.memory?.usedJSHeapSize ?? 0 };
const longFrames = [];
let recording = true;

const bytesIn = (args) => args.reduce((sum, a) => sum + (a?.byteLength ?? (a?.width && a?.height ? a.width * a.height * 4 : 0)), 0);
for (const Context of [globalThis.WebGL2RenderingContext].filter(Boolean)) {
  for (const [kind, names] of Object.entries(GL_KINDS)) {
    for (const name of names) {
      const call = Context.prototype[name];
      if (!call) continue;
      Context.prototype[name] = function (...args) {
        const began = performance.now();
        const result = call.apply(this, args);
        const spent = ledger.gl[kind] ??= { n: 0, ms: 0, mb: 0 };
        spent.n++;
        spent.ms += performance.now() - began;
        if (kind === 'textures' || kind === 'buffers') spent.mb += bytesIn(args) / 1048576;
        return result;
      };
    }
  }
}

new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) if (entry.duration >= 2) spans.push({ name: entry.name.replace(PHASE, ''), start: entry.startTime, end: entry.startTime + entry.duration });
}).observe({ type: 'measure' });

const SAMPLE_MS = 5;
const SAMPLES_KEPT = 400000;
const OWN_CODE = /\/studio\/(?!node_modules)/;
let sampler = null;
try {
  sampler = new Profiler({ sampleInterval: SAMPLE_MS, maxBufferSize: SAMPLES_KEPT });
} catch {}

function stacksOf(trace) {
  const name = (f) => `${f.name || '(anonymous)'}@${(trace.resources[f.resourceId] ?? '').split('/').pop().split('?')[0]}:${f.line ?? ''}`;
  const own = (f) => OWN_CODE.test(trace.resources[f.resourceId] ?? '');
  return trace.samples.map(({ timestamp, stackId }) => {
    const chain = [];
    for (let id = stackId; id !== undefined && id !== null; id = trace.stacks[id].parentId) chain.push(trace.frames[trace.stacks[id].frameId]);
    return { at: timestamp, top: chain[0] ? name(chain[0]) : '(idle or native)', own: [...new Set(chain.filter(own).map(name))] };
  });
}

function heaviest(samples, key, count) {
  const tally = new Map();
  for (const sample of samples) for (const word of [sample[key]].flat()) tally.set(word, (tally.get(word) ?? 0) + 1);
  return [...tally].sort((a, b) => b[1] - a[1]).slice(0, count).map(([word, n]) => `${word} ${Math.round((100 * n) / samples.length)}%`);
}

async function profiled() {
  if (!sampler) return;
  const stopping = sampler;
  sampler = null;
  const samples = stacksOf(await stopping.stop());
  for (const frame of longFrames) {
    const inside = samples.filter((s) => s.at >= frame.at && s.at <= frame.at + frame.ms);
    if (!inside.length) continue;
    frame.self = heaviest(inside, 'top', 5);
    frame.own = heaviest(inside, 'own', 8);
  }
}

const animationFrames = [];
try {
  new PerformanceObserver((list) => animationFrames.push(...list.getEntries())).observe({ type: 'long-animation-frame', buffered: true });
} catch {}

function scriptsOf(start, end) {
  const frames = animationFrames.filter((f) => f.startTime < end && f.startTime + f.duration > start);
  return frames.flatMap((f) => [...f.scripts]).sort((a, b) => b.duration - a.duration).slice(0, 3).map((s) => `${s.sourceFunctionName || s.invoker || s.invokerType || '?'}@${(s.sourceURL || '').split('/').pop().split('?')[0]} ${round(s.duration)}`);
}

function beat(now) {
  if (!recording) return;
  requestAnimationFrame(beat);
  const ms = now - ledger.started, heap = performance.memory?.usedJSHeapSize ?? 0;
  if (ms > LONG_FRAME_MS) {
    const gl = Object.fromEntries(Object.entries(ledger.gl).filter(([, v]) => v.ms >= 1).map(([k, v]) => [k, { n: v.n, ms: round(v.ms), mb: round(v.mb) }]));
    longFrames.push({ at: round(ledger.started), ms: round(ms), gl, work: spans.filter((w) => w.start < now && w.end > ledger.started).slice(-8).map((w) => `${w.name} ${round(w.start / 1000)}-${round(w.end / 1000)}s`), scripts: scriptsOf(ledger.started, now), heapDropMB: round(Math.max(0, ledger.heap - heap) / 1048576), graphicsMB: host ? graphicsMemory(host.view.renderer.getContext()).totalMB : null });
  }
  Object.assign(ledger, { gl: {}, started: now, heap });
}
requestAnimationFrame(beat);

const SETS = JSON.parse(asked.get('perf') || '[{"name":"plain","words":""}]');
let host = null, pending = true, measuring = false;

export function attach(context) {
  host = context;
  window.addEventListener('hashchange', () => { pending = true; });
}

export const busy = () => measuring;

export async function afterFrame() {
  if (!pending) return;
  pending = false;
  measuring = true;
  recording = false;
  await profiled();
  try {
    window.perfFacts = WALK_S ? await walked(WALK_S) : await facts(SETS);
  } finally {
    measuring = false;
  }
  window.perfMeasured = (window.perfMeasured ?? 0) + 1;
}

const round = (v, k = 10) => Math.round(v * k) / k;

const press = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function walked(seconds) {
  const { view } = host, gl = view.renderer.getContext(), named = gl.getExtension('WEBGL_debug_renderer_info');
  const counts = { ticks: 0, drawn: 0 };
  const draw = view.draw;
  view.draw = () => {
    const drew = draw();
    if (drew) counts.drawn++;
    return drew;
  };
  let ticking = true;
  const tick = () => {
    if (!ticking) return;
    counts.ticks++;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  measuring = false;
  const phases = [];
  for (const [name, moving] of [['walking', true], ['still', false]]) {
    const from = { ...counts }, began = performance.now(), startedAt = Date.now(), until = began + (seconds * 1000) / 2;
    if (moving) press('KeyW', true);
    for (let turn = 0; performance.now() < until; turn++) {
      const side = turn % 2 ? 'KeyA' : 'KeyD';
      if (moving) press(side, true);
      await pause(Math.min(WALK_TURN_S * 1000, until - performance.now()));
      if (moving) press(side, false);
      await stillWorking();
    }
    if (moving) press('KeyW', false);
    const s = (performance.now() - began) / 1000;
    phases.push({ name, from: startedAt, to: Date.now(), seconds: round(s), ticksPerS: round((counts.ticks - from.ticks) / s), drawnPerS: round((counts.drawn - from.drawn) / s), pace: window.paceFacts?.() ?? null });
  }
  ticking = false;
  view.draw = draw;
  measuring = true;
  return { gpu: named ? gl.getParameter(named.UNMASKED_RENDERER_WEBGL) : 'unknown', pixels: [gl.drawingBufferWidth, gl.drawingBufferHeight], phases };
}

const fine = (v) => round(v, 100);
const least = (list) => Math.min(...list);

function fragmentOf(gl, program) {
  const shader = (attached.get(program) ?? []).find((s) => kinds.get(s) === gl.FRAGMENT_SHADER);
  return shader ? sources.get(shader) ?? '' : '';
}

function loadFacts() {
  const measures = performance.getEntriesByType('measure').filter((m) => m.name.startsWith(PHASE));
  const spent = new Map(), times = new Map();
  for (const m of measures) {
    const name = m.name.slice(PHASE.length);
    spent.set(name, (spent.get(name) ?? 0) + m.duration);
    times.set(name, (times.get(name) ?? 0) + 1);
  }
  const start = measures.length ? Math.min(...measures.map((m) => m.startTime)) : 0;
  spent.set('modules', start);
  const end = measures.length ? Math.max(...measures.map((m) => m.startTime + m.duration)) : 0;
  const [pictured] = performance.getEntriesByName(FIRST_PICTURE, 'measure');
  const bytes = Object.fromEntries(KINDS.map(([kind]) => [kind, 0]));
  const files = Object.fromEntries(KINDS.map(([kind]) => [kind, 0]));
  const sized = [];
  for (const entry of performance.getEntriesByType('resource')) {
    const address = entry.name.split('#')[0].replace(location.origin, '');
    const [kind] = KINDS.find(([, pattern]) => pattern.test(address));
    const size = entry.encodedBodySize || entry.transferSize || 0;
    bytes[kind] += size;
    files[kind]++;
    sized.push({ kind, file: address.split('?')[0], bytes: size, ms: round(entry.duration) });
  }
  const largest = sized.sort((a, b) => b.bytes - a.bytes).slice(0, LARGEST_FILES);
  const bakes = sized.filter((entry) => entry.kind === 'bakes').map(({ file, bytes, ms }) => ({ file, bytes, ms }));
  return {
    phases: PHASES.filter((name) => spent.has(name)).map((name) => ({ name, ms: round(spent.get(name)), times: times.get(name) ?? 1 })),
    readyMs: round(end),
    firstPictureMs: pictured ? round(pictured.startTime + pictured.duration) : null,
    bytes,
    files,
    largest,
    bakes,
    heapMB: performance.memory ? round(performance.memory.usedJSHeapSize / 1048576) : null,
    longFrames: [...longFrames].sort((a, b) => b.ms - a.ms).slice(0, LONGEST_KEPT).sort((a, b) => a.at - b.at),
  };
}

async function sceneFacts() {
  const { view } = host;
  let meshes = 0, visible = 0, triangles = 0, instanced = 0;
  const geometries = new Set();
  const trianglesOf = (g) => (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;
  view.scene.traverse((object) => {
    if (!object.isMesh) return;
    meshes++;
    if (!geometries.has(object.geometry)) {
      geometries.add(object.geometry);
      triangles += trianglesOf(object.geometry);
    }
    instanced += trianglesOf(object.geometry) * (object.isInstancedMesh ? object.count : 1);
  });
  view.scene.traverseVisible((object) => {
    if (object.isMesh && [object.material].flat().some((m) => m.visible)) visible++;
  });
  const { geometries: inMemory, textures } = view.renderer.info.memory;
  return { meshes, visibleMeshes: visible, geometries: inMemory, textures, graphics: graphicsMemory(view.renderer.getContext(), 40), trianglesInMemory: triangles, trianglesWithCopies: instanced, modelParts: host.models.length, modelFailures: drawn('props') ? [...(await import('../../engine/models/load.js')).modelFailures] : [] };
}

function drawOnce(withShadows) {
  const { view } = host, { renderer } = view, gl = renderer.getContext(), pixel = new Uint8Array(4);
  renderer.shadowMap.needsUpdate = withShadows;
  view.render();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
}

function shaderFacts() {
  const gl = host.view.renderer.getContext();
  counted.used = new Set();
  drawOnce(true);
  const used = [...counted.used];
  counted.used = null;
  const fragments = used.map((p) => fragmentOf(gl, p));
  return {
    programs: used.length,
    programsInMemory: host.view.renderer.info.programs.length,
    fragmentChars: fragments.reduce((sum, f) => sum + f.length, 0),
    textureLookups: fragments.reduce((sum, f) => sum + (f.match(LOOKUPS)?.length ?? 0), 0),
  };
}

const drawnPaced = () => Promise.all([stillWorking(), pacedFrame()]);

async function warmUp(withShadows) {
  for (let i = 0; i < WARM_UP_FRAMES; i++) {
    drawOnce(withShadows);
    await drawnPaced();
  }
}

async function stepFrames(withShadows, count, deadline) {
  const frames = [];
  await warmUp(withShadows);
  for (let tries = 0; frames.length < count && tries < count * 2 && (!frames.length || performance.now() < deadline); tries++) {
    host.view.renderer.shadowMap.needsUpdate = withShadows;
    const steps = await measureFrame(() => host.view.render());
    if (steps) frames.push(steps);
    await drawnPaced();
  }
  const names = [...new Set(frames.flatMap((steps) => steps.map(({ step }) => step)))];
  return names.map((step) => {
    const seen = frames.map((steps) => steps.find((s) => s.step === step)).filter(Boolean), last = seen[seen.length - 1];
    return { step, ms: fine(least(seen.map((s) => s.ms))), draws: last.draws, triangles: last.triangles, pixels: last.pixels, frames: seen.length };
  });
}

async function wallFrames(withShadows, count, deadline) {
  const times = [];
  await warmUp(withShadows);
  for (let i = 0; i < count && (!times.length || performance.now() < deadline); i++) {
    const began = performance.now();
    drawOnce(withShadows);
    times.push(performance.now() - began);
    await drawnPaced();
  }
  return { ms: round(least(times)), frames: times.length };
}

const sumOf = (steps, key) => steps.reduce((sum, step) => sum + step[key], 0);

async function switchTo(words) {
  const links = counted.links, began = performance.now();
  const on = chooseFeatures(words);
  await featuresReady();
  drawOnce(true);
  const switched = { on, ms: round(performance.now() - began), programs: counted.links - links };
  await drawnPaced();
  return switched;
}

const without = (words, id) => [words, `-${id}`].filter(Boolean).join(',');

const costOf = (steps) => ({ ms: sumOf(steps, 'ms'), draws: sumOf(steps, 'draws'), triangles: sumOf(steps, 'triangles') });

async function gainsOf(words, deadline) {
  const drawnNow = features().filter((f) => f.running && isFeatureOn(f.id) && !f.always);
  const gains = [];
  let before = costOf(await stepFrames(true, GAIN_FRAMES, deadline));
  for (const f of drawnNow) {
    if (!f.live) {
      gains.push({ id: f.id, fixed: true });
      continue;
    }
    if (performance.now() > deadline) {
      gains.push({ id: f.id, skipped: true });
      continue;
    }
    await switchTo(without(words, f.id));
    const also = drawnNow.filter((g) => g.id !== f.id && !isFeatureOn(g.id)).map((g) => g.id);
    const alone = costOf(await stepFrames(true, GAIN_FRAMES, deadline));
    await switchTo(words);
    const after = costOf(await stepFrames(true, GAIN_FRAMES, deadline));
    gains.push({ id: f.id, ms: fine((before.ms + after.ms) / 2 - alone.ms), draws: after.draws - alone.draws, triangles: after.triangles - alone.triangles, also });
    before = after;
  }
  return gains;
}

async function setFacts({ name, words, budgetMs = null }) {
  const deadline = performance.now() + BUDGET_MS;
  const switched = await switchTo(words);
  const shaders = shaderFacts();
  const moving = await stepFrames(true, TIMED_FRAMES, deadline), still = await stepFrames(false, TIMED_FRAMES, deadline);
  const frame = { moving: await wallFrames(true, TIMED_FRAMES, deadline), still: await wallFrames(false, TIMED_FRAMES, deadline) };
  const gains = await gainsOf(words, deadline);
  return { name, words, budgetMs, on: switched.on, switch: { ms: switched.ms, programs: switched.programs }, shaders, steps: { moving, still }, frame, gains, overBudget: performance.now() > deadline };
}

async function facts(sets) {
  const { view } = host, gl = view.renderer.getContext(), named = gl.getExtension('WEBGL_debug_renderer_info');
  await switchTo('default');
  const measured = [];
  for (const set of sets) measured.push(await setFacts(set));
  await switchTo('default');
  fromAddress();
  view.invalidate();
  return {
    gpu: named ? gl.getParameter(named.UNMASKED_RENDERER_WEBGL) : 'unknown',
    timer: frameTimer(),
    pixels: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    load: loadFacts(),
    scene: await sceneFacts(),
    sets: measured,
  };
}
