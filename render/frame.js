import { BackSide, DoubleSide, FrontSide, MeshBasicMaterial, MeshDepthMaterial, Scene, Vector2, Vector3, Vector4, WebGLRenderTarget } from 'three';
import { createFrames } from '../scene/framechain.js';
import { STEPS, feature } from './features.js';
import { arrivedLate, jumpedForShot } from '../shared/shot.js';

const SKY_LAYERS = { clouds: 1e6, dome: 2e6 };
const COPY_READERS_ORDER = -1;
const SHADOW_SIDE = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide };
const QUERY_PATIENCE_MS = 2000;
const SHADER_PATIENCE_MS = 5000;
const FIRST_USE_MS = 8;
const UPLOAD_BYTES_A_SLICE = 12 * 1048576;

const plugged = new Map(STEPS.map((step) => [step, new Set()]));
const ranks = new WeakMap();
const eye = new Vector3(), buffer = new Vector2(), scissor = new Vector4();
let bound = null;
let meter = null;

export const pictureCopy = { texture: { value: null }, display: { value: 0 } };

const stepOf = (name) => STEPS.indexOf(name.split(':')[0]);
const shown = (object) => [object.material].flat().some((material) => material?.visible);

export function plug(step, hooks, id) {
  if (!plugged.has(step)) throw new Error(`no step "${step}" in the frame: ${STEPS.join(', ')}`);
  if (id !== undefined && !(step in (feature(id)?.plugs ?? {}))) throw new Error(`${id} adds to the ${step} step, which the plugs of ${feature(id)?.file ?? 'its note'} do not name`);
  if (hooks.objects?.length && step !== 'sky') throw new Error(`${id ?? 'a plug'}: only the sky step takes objects`);
  if (hooks.drawn?.length && step !== 'see-through') throw new Error(`${id ?? 'a plug'}: only the see-through step takes drawn things`);
  const entry = { id, pick: hooks.pick, before: hooks.before, jumped: hooks.jumped, objects: hooks.objects ?? [], offscreen: (hooks.offscreen ?? []).map((drawing) => ({ ...drawing, stale: true })), drawn: hooks.drawn ?? [], readsCopy: hooks.readsCopy === true };
  plugged.get(step).add(entry);
  if (bound) placeInSky(entry);
  seenThrough(entry);
  return {
    redraw() {
      for (const drawing of entry.offscreen) drawing.stale = true;
    },
    unplug() {
      plugged.get(step).delete(entry);
      for (const { object } of entry.objects) object.removeFromParent();
      for (const object of entry.drawn) Object.assign(object, { onBeforeRender: () => {}, onAfterRender: () => {} });
    },
  };
}

export const plugsFor = (id) => ({ plug: (step, hooks) => plug(step, hooks, id) });

export function ranked(thing, rank, { keep = false } = {}) {
  if (!keep || !ranks.has(thing)) ranks.set(thing, rank);
}

function byRank(a, b) {
  const ra = ranks.get(a), rb = ranks.get(b);
  if (ra === undefined) return rb === undefined ? a.id - b.id : -1;
  if (rb === undefined) return 1;
  return ra < rb ? -1 : ra > rb ? 1 : 0;
}

const opaqueOrder = (a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || byRank(a.material, b.material) || a.z - b.z || byRank(a.object, b.object);
const transparentOrder = (a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || b.z - a.z || byRank(a.object, b.object);

function areaDrawn() {
  const { renderer } = bound, target = renderer.getRenderTarget();
  if (target) return target.width * target.height;
  if (renderer.getScissorTest()) {
    renderer.getScissor(scissor);
    return Math.round(scissor.z * scissor.w * renderer.getPixelRatio() ** 2);
  }
  renderer.getDrawingBufferSize(buffer);
  return buffer.x * buffer.y;
}

function placeInSky(entry) {
  for (const { object, layer } of entry.objects) {
    if (!(layer in SKY_LAYERS)) throw new Error(`${entry.id}: no sky layer "${layer}": ${Object.keys(SKY_LAYERS).join(', ')}`);
    object.renderOrder = SKY_LAYERS[layer];
    let before = null;
    object.onBeforeRender = () => {
      before = meter.enter('sky');
      meter.cover(areaDrawn());
    };
    object.onAfterRender = () => meter.enter(before);
    bound.scene.add(object);
  }
}

function seenThrough(entry) {
  for (const object of entry.drawn) {
    let before = null;
    if (entry.readsCopy) object.renderOrder = COPY_READERS_ORDER;
    object.onBeforeRender = () => {
      if (entry.readsCopy) bound?.pictures.takeCopy(meter);
      before = meter?.enter('see-through');
    };
    object.onAfterRender = () => meter?.enter(before);
  }
}

const copyRead = () => [...plugged.get('see-through')].some((entry) => entry.readsCopy && entry.drawn.length);

function createMeter(renderer) {
  const gl = renderer.getContext(), timer = gl.getExtension('EXT_disjoint_timer_query_webgl2'), info = renderer.info.render;
  let costs = null, current = null, since = 0, query = null, from = null;
  const close = () => {
    if (!current) return;
    const cost = costs.get(current);
    cost.draws += info.calls - from.calls;
    cost.triangles += info.triangles - from.triangles;
    if (timer) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      cost.queries.push(query);
    } else {
      gl.finish();
      cost.ms += performance.now() - since;
    }
  };
  const open = () => {
    if (!current) return;
    if (!costs.has(current)) costs.set(current, { draws: 0, triangles: 0, pixels: 0, ms: 0, queries: [] });
    from = { calls: info.calls, triangles: info.triangles };
    if (timer) {
      query = gl.createQuery();
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    } else {
      gl.finish();
      since = performance.now();
    }
  };
  const enter = (step) => {
    const was = current;
    if (!costs || step === current) return was;
    close();
    current = step;
    open();
    return was;
  };
  const settled = async (queries) => {
    const until = performance.now() + QUERY_PATIENCE_MS;
    while (queries.some((q) => !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE))) {
      if (performance.now() > until) return false;
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    return !gl.getParameter(timer.GPU_DISJOINT_EXT);
  };
  return {
    timer: timer ? 'gpu' : 'cpu',
    enter,
    add(pixels) {
      if (costs && current) costs.get(current).pixels += pixels;
    },
    cover(pixels) {
      if (costs && current) costs.get(current).pixels = Math.max(costs.get(current).pixels, pixels);
    },
    begin() {
      costs = new Map();
      renderer.info.autoReset = false;
      renderer.info.reset();
    },
    end() {
      enter(null);
      const done = costs;
      costs = null;
      renderer.info.autoReset = true;
      return done;
    },
    async read(done) {
      const queries = [...done.values()].flatMap((cost) => cost.queries);
      const fine = !timer || (await settled(queries));
      for (const cost of done.values()) {
        if (timer && fine) cost.ms = cost.queries.reduce((sum, q) => sum + gl.getQueryParameter(q, gl.QUERY_RESULT), 0) / 1e6;
        cost.queries.forEach((q) => gl.deleteQuery(q));
      }
      if (!fine) return null;
      return [...done].map(([step, { ms, draws, triangles, pixels }]) => ({ step, ms, draws, triangles, pixels })).sort((a, b) => stepOf(a.step) - stepOf(b.step));
    },
  };
}

function timeShadows(renderer) {
  const shadowMap = renderer.shadowMap, drawShadows = shadowMap.render;
  shadowMap.render = (lights, scene, camera) => {
    if (!shadowMap.enabled || (!shadowMap.autoUpdate && !shadowMap.needsUpdate) || !lights.length) return drawShadows.call(shadowMap, lights, scene, camera);
    const before = meter.enter('shadows');
    meter.add(lights.reduce((sum, light) => sum + light.shadow.mapSize.x * light.shadow.mapSize.y, 0));
    drawShadows.call(shadowMap, lights, scene, camera);
    arrivedLate('shadows');
    meter.enter(before);
  };
}

export function bindFrame({ renderer, scene, camera }) {
  renderer.setOpaqueSort(opaqueOrder);
  renderer.setTransparentSort(transparentOrder);
  meter = createMeter(renderer);
  timeShadows(renderer);
  bound = { renderer, scene, camera, pictures: createFrames(renderer, camera, pictureCopy), scratch: new WebGLRenderTarget(1, 1), twins: new Map() };
  for (const entry of plugged.get('sky')) placeInSky(entry);
}

export const usePictures = (list) => bound?.pictures.use(list);

const contextOf = (camera) => ({ renderer: bound.renderer, scene: bound.scene, camera });

function pick(context) {
  for (const step of STEPS) for (const entry of plugged.get(step)) entry.pick?.(context);
}

function aimSky(camera) {
  camera.updateMatrixWorld();
  eye.setFromMatrixPosition(camera.matrixWorld);
  for (const { objects } of plugged.get('sky')) {
    for (const { object, height } of objects) object.position.set(eye.x, height === undefined ? eye.y : typeof height === 'function' ? height() : height, eye.z);
  }
}

function drawOffscreen(renderer) {
  for (const { offscreen } of plugged.get('sky')) {
    for (const drawing of offscreen) {
      if (!drawing.stale) continue;
      const into = renderer.getRenderTarget(), before = meter.enter('sky');
      renderer.setRenderTarget(drawing.target);
      meter.add(areaDrawn());
      renderer.render(drawing.scene, drawing.camera);
      renderer.setRenderTarget(into);
      meter.enter(before);
      drawing.stale = false;
    }
  }
}

function prepare(steps, context) {
  for (const step of steps) {
    if (step === 'sky') {
      aimSky(context.camera);
      drawOffscreen(context.renderer);
    }
    for (const entry of plugged.get(step)) entry.before?.(context);
  }
}

export function drawCounted(scene, camera) {
  meter.add(areaDrawn());
  bound.renderer.render(scene, camera);
}

export function drawFrame() {
  const context = contextOf(bound.camera);
  pick(context);
  prepare(['shadows', 'scene', 'sky'], context);
  bound.pictures.render(bound.scene, { draw: drawCounted, enter: meter.enter, copy: copyRead() });
}

export function drawMap(work) {
  const before = meter.enter('map');
  try {
    return work((camera) => {
      prepare(['scene', 'sky'], contextOf(camera));
      drawCounted(bound.scene, camera);
    });
  } finally {
    meter.enter(before);
  }
}

export async function measureFrame(work = drawFrame) {
  meter.begin();
  try {
    work();
  } catch (error) {
    meter.end();
    throw error;
  }
  return meter.read(meter.end());
}

export const frameTimer = () => meter?.timer ?? 'cpu';

globalThis.studioSpend = async () => {
  if (!bound) return null;
  const steps = await measureFrame();
  return steps && Object.fromEntries(steps.map(({ step, ms, draws, triangles }) => [step, { ms, draws, triangles }]));
};

export function jumped() {
  jumpedForShot();
  for (const step of STEPS) for (const entry of plugged.get(step)) entry.jumped?.();
}

function drawnPart(scene) {
  return { traverse: (visit) => scene.traverseVisible((object) => { if (shown(object)) visit(object); }), traverseVisible: () => {} };
}

function shadowCasters(scene, twins, lit = false) {
  const objects = new Map();
  scene.traverseVisible((object) => {
    if (object.isLight && object.castShadow) lit = true;
    if (!object.castShadow || !shown(object) || !(object.isMesh || object.isPoints || object.isLine)) return;
    const { geometry } = object;
    for (const material of [object.material].flat().filter((m) => m?.visible)) {
      const side = material.shadowSide ?? SHADOW_SIDE[material.side];
      const key = [object.isInstancedMesh, !!object.instanceColor, !!object.morphTexture, object.isSkinnedMesh, object.isBatchedMesh, side, material.map?.channel ?? -1, !!material.alphaMap, material.alphaTest > 0, !!material.displacementMap,
        Object.keys(geometry.attributes).sort().join(), Object.keys(geometry.morphAttributes).sort().join()].join('|');
      if (objects.has(key)) continue;
      if (!twins.has(key)) twins.set(key, new MeshDepthMaterial({ side, map: material.map ?? null, alphaMap: material.alphaMap ?? null, alphaTest: material.alphaTest ?? 0, displacementMap: material.displacementMap ?? null }));
      objects.set(key, Object.assign(Object.create(object), { material: twins.get(key) }));
    }
  });
  return lit ? { traverse: (visit) => objects.forEach((object) => visit(object)), traverseVisible: () => {} } : null;
}

function inSight(object) {
  for (let at = object; at; at = at.parent) if (!at.visible) return false;
  return true;
}

const uploaded = new WeakSet();
const uploader = Object.assign(new Scene(), { overrideMaterial: new MeshBasicMaterial(), matrixWorldAutoUpdate: false });
const noDraw = () => {};
const bytesOf = (mesh) => [mesh.geometry.index, ...Object.values(mesh.geometry.attributes), mesh.instanceMatrix].reduce((sum, attribute) => sum + (attribute?.array?.byteLength ?? 0), 0);

function uploadNow(meshes) {
  const { renderer, scratch, camera } = bound, into = renderer.getRenderTarget();
  uploader.children = meshes.map((mesh) => Object.assign(Object.create(mesh), { parent: uploader, onBeforeRender: noDraw, onAfterRender: noDraw }));
  renderer.setRenderTarget(scratch);
  renderer.render(uploader, camera);
  renderer.setRenderTarget(into);
  uploader.children = [];
}

export async function uploadGeometry(objects, pause) {
  bound.scene.updateMatrixWorld();
  const meshes = [];
  drawnPart(objects ? { traverseVisible: (visit) => objects.forEach((object) => inSight(object) && object.traverseVisible(visit)) } : bound.scene).traverse((object) => {
    if (!(object.isMesh && !uploaded.has(object))) return;
    uploaded.add(object);
    meshes.push(object);
  });
  let batch = [], bytes = 0;
  for (const mesh of meshes) {
    batch.push(mesh);
    bytes += bytesOf(mesh);
    if (bytes < UPLOAD_BYTES_A_SLICE) continue;
    uploadNow(batch);
    batch = [];
    bytes = 0;
    await pause();
  }
  if (batch.length) uploadNow(batch);
}

async function firstUses(programs, pause) {
  let since = performance.now();
  for (const program of programs) {
    program.getUniforms();
    program.getAttributes();
    if (performance.now() - since < FIRST_USE_MS) continue;
    await pause();
    since = performance.now();
  }
}

export async function compiledWithin(materials, what, pause) {
  const until = performance.now() + SHADER_PATIENCE_MS;
  const compiled = () => [...materials].map((material) => bound.renderer.properties.get(material));
  while (compiled().some(({ currentProgram }) => currentProgram?.isReady() === false)) {
    if (performance.now() > until) {
      console.warn(`the shaders of ${what} were still compiling after ${SHADER_PATIENCE_MS / 1000} s; they are drawn anyway`);
      return false;
    }
    await pause();
  }
  await firstUses([...new Set(compiled().flatMap(({ programs }) => [...(programs?.values() ?? [])]))].filter((program) => program.isReady()), pause);
  return true;
}

export function compileFrame(objects = null) {
  const { renderer, scene, scratch, twins } = bound;
  const within = objects && { traverseVisible: (visit) => objects.forEach((object) => inSight(object) && object.traverseVisible(visit)) };
  const materials = new Set();
  const take = (list) => list.forEach((material) => materials.add(material));
  pick(contextOf(bound.camera));
  bound.pictures.render(scene, {
    compiling: true,
    copy: copyRead(),
    draw: (drawn, camera) => {
      if (drawn !== scene) return within ? undefined : take(renderer.compile(drawn, camera));
      const into = renderer.getRenderTarget();
      if (within) {
        take(renderer.compile(drawnPart(within), camera, scene));
        const casters = renderer.shadowMap.enabled && shadowCasters(within, twins, true);
        if (!casters) return;
        renderer.setRenderTarget(scratch);
        take(renderer.compile(casters, camera, scene));
        renderer.setRenderTarget(into);
        return;
      }
      for (const { objects, offscreen } of plugged.get('sky')) {
        if (!objects.some(({ object }) => inSight(object))) continue;
        for (const drawing of offscreen) {
          renderer.setRenderTarget(drawing.target);
          take(renderer.compile(drawing.scene, camera));
        }
      }
      renderer.setRenderTarget(into);
      take(renderer.compile(drawnPart(scene), camera, scene));
      const casters = renderer.shadowMap.enabled && shadowCasters(scene, twins);
      if (!casters) return;
      renderer.setRenderTarget(scratch);
      take(renderer.compile(casters, camera, scene));
      renderer.setRenderTarget(into);
    },
  });
  return materials;
}
