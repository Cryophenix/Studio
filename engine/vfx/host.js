import { DataTexture, Group, Vector2 } from 'three';
import * as base from './base/index.js';
import { effectProblems } from './entry.js';
import { createFlashes } from './flash.js';
import { createWarmer } from './warm.js';

export const STEP = 1 / 120;
export const SEED = 1;
const FLASH_LIGHTS = 2;
const FAR = { forward: 255, reversed: 0 };
const KINDS = { decals: base.DecalType, bursts: base.BurstMode };

function noDepth(reversed) {
  const far = reversed ? FAR.reversed : FAR.forward;
  const texture = new DataTexture(new Uint8Array([far, far, far, far]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

const SCREEN_KEYS = ['uniforms', 'glsl'];
const SCREEN_GIVEN = ['uPicture', 'uStrength', 'uTime', 'uResolution'];
const SCREEN_FUNCTION = /vec4\s+screen\s*\(\s*(in\s+)?vec2\b/;

function screenSpec(spec) {
  const unknown = Object.keys(spec ?? {}).filter((key) => !SCREEN_KEYS.includes(key));
  const taken = Object.keys(spec?.uniforms ?? {}).filter((name) => SCREEN_GIVEN.includes(name));
  if (unknown.length) throw new Error(`host.screen takes ${SCREEN_KEYS.join(' and ')}, not ${unknown.join(', ')}`);
  if (typeof spec?.glsl !== 'string' || !SCREEN_FUNCTION.test(spec.glsl)) throw new Error('host.screen takes { uniforms, glsl }: glsl defines vec4 screen(vec2 uv)');
  if (taken.length) throw new Error(`host.screen already gives ${taken.join(', ')}: name your uniforms otherwise`);
  return spec;
}

const noScreen = ({ uniforms = {} }) => ({ uniforms, set() {}, dispose() {} });

const wordOf = (kind, key) => Object.keys(KINDS[kind]).find((word) => KINDS[kind][word] === key)?.toLowerCase() ?? String(key);

function freed(group) {
  group.removeFromParent();
  group.traverse((node) => {
    node.geometry?.dispose();
    for (const material of [node.material].flat().filter(Boolean)) material.dispose();
  });
}

export function createHost({ scene, camera, renderer = null, ground = { y: 0, kind: '' }, flashLights = FLASH_LIGHTS, screens = null }) {
  const { frame, random, seedRandom } = base;
  const root = new Group();
  root.name = 'vfx';
  scene.add(root);
  const particles = new base.ParticleEngine(root);
  const pooled = { decals: new base.DecalSystem(root), bursts: new base.BurstSystem(root) };
  const flashes = createFlashes(root, flashLights);
  const warmer = createWarmer(root);
  const depthless = noDepth(Boolean(renderer?.state.buffers.depth.getReversed()));
  const expiry = new Map();
  const made = new Map();
  const cues = [];
  const size = new Vector2();
  let time = 0, uploadWhole = true;
  frame.uSceneDepth.value = depthless;

  function emit(system, count, params) {
    if (count <= 0) return;
    system.emit(count, { time, ...params });
    const life = (params.life ?? 1) * (1 + (params.lifeVariance ?? 0.3));
    expiry.set(system, Math.max(expiry.get(system) ?? 0, time + life));
    system.object3D.visible = true;
  }

  function reserve(kind, key, most) {
    const pool = pooled[kind]._poolFor(key);
    while (pool.free.length + pool.activeCount < most) pool.free.push(pool.factory());
    if (pool.free.length) warmer.warm(pool.free[0].mesh);
  }

  function handed(group, own) {
    return {
      scene: group,
      camera,
      renderer,
      base,
      frame,
      ground,
      random,
      particles,
      decals: pooled.decals,
      bursts: pooled.bursts,
      emit,
      warm: warmer.warm,
      warmMaterial: warmer.warmMaterial,
      reserve,
      get time() {
        return time;
      },
      flash(colour, distance, decay) {
        const flash = flashes.create(colour, distance, decay);
        own.flashes.push(flash);
        return flash;
      },
      cue(type, data = null) {
        cues.push({ time, type, data });
      },
      screen(spec) {
        const made = renderer && screens ? screens.add(screenSpec(spec), frame) : noScreen(screenSpec(spec));
        own.screens.push(made);
        return { uniforms: made.uniforms, set: (strength) => made.set(strength) };
      },
    };
  }

  function add(id, entry) {
    if (made.has(id)) throw new Error(`the effect ${id} is already made`);
    const group = new Group();
    group.name = `vfx:${id}`;
    root.add(group);
    const own = { flashes: [], screens: [] };
    const effect = entry.create(handed(group, own));
    const problems = effectProblems(effect);
    if (problems.length) {
      for (const screen of own.screens) screen.dispose();
      freed(group);
      throw new Error(`the VFX ${id}: ${problems.join('; ')}`);
    }
    made.set(id, { effect, group, own });
    return effect;
  }

  function remove(id) {
    const one = made.get(id);
    if (!one) return;
    one.effect.clear();
    one.effect.dispose?.();
    for (const flash of one.own.flashes) flashes.drop(flash);
    for (const screen of one.own.screens) screen.dispose();
    freed(one.group);
    made.delete(id);
  }

  function reset(seed = SEED) {
    for (const { effect, own } of made.values()) {
      effect.clear();
      for (const screen of own.screens) screen.set(0);
    }
    particles.reset();
    pooled.decals.clear();
    pooled.bursts.clear();
    flashes.clear();
    for (const system of expiry.keys()) system.object3D.visible = false;
    expiry.clear();
    cues.length = 0;
    time = 0;
    frame.uTime.value = 0;
    frame.uDelta.value = 0;
    seedRandom(seed);
    uploadWhole = true;
  }

  function advance(dt) {
    time += dt;
    frame.uTime.value = time;
    frame.uDelta.value = dt;
    for (const { effect } of made.values()) effect.step(dt);
    pooled.decals.update(dt);
    pooled.bursts.update(dt);
    for (const [system, until] of expiry) {
      if (time <= until) continue;
      system.object3D.visible = false;
      expiry.delete(system);
    }
  }

  function present() {
    for (const system of particles.systems.values()) {
      system.flush();
      if (!uploadWhole) continue;
      for (const attribute of Object.values(system.attributes)) {
        attribute.clearUpdateRanges();
        attribute.needsUpdate = true;
      }
    }
    uploadWhole = false;
    flashes.sync();
    if (renderer) frame.uResolution.value.copy(renderer.getDrawingBufferSize(size));
    frame.uCameraNear.value = camera.near;
    frame.uCameraFar.value = camera.far;
  }

  function facts() {
    const systems = {};
    let live = 0;
    for (const [name, system] of particles.systems) {
      systems[name] = system.countLive(time);
      live += systems[name];
    }
    const pools = {};
    for (const kind of Object.keys(pooled)) {
      for (const [key, pool] of pooled[kind].pools) pools[`${kind}.${wordOf(kind, key)}`] = { used: pool.activeCount, size: pool.activeCount + pool.free.length };
    }
    const effects = {};
    for (const [id, { effect }] of made) effects[id] = effect.facts?.() ?? null;
    return { particles: live, systems, decals: pooled.decals.active.length, bursts: pooled.bursts.active.length, pools, effects };
  }

  return {
    root,
    add,
    remove,
    reset,
    advance,
    present,
    facts,
    cues,
    step(dt) {
      advance(dt);
      present();
    },
    get time() {
      return time;
    },
    effect: (id) => made.get(id)?.effect ?? null,
    sun(direction) {
      frame.uLightDir.value.copy(direction).normalize();
    },
    depth(texture) {
      frame.uSceneDepth.value = texture ?? depthless;
    },
    dispose() {
      for (const id of [...made.keys()]) remove(id);
      particles.dispose();
      pooled.decals.dispose();
      pooled.bursts.dispose();
      freed(root);
      depthless.dispose();
    },
  };
}
