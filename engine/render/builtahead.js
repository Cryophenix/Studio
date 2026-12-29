import { WebGLRenderTarget } from 'three';
import { drawnPart, shadowCasters, shown } from './casters.js';
import { drawnOut } from '../shared/shot.js';
import { loadingStep } from '../shared/steps.js';

const POLL_MS = 10;
const FIRST_USE_MS = 8;
const LONGEST_WAIT_MS = 30000;
const later = () => new Promise((resume) => setTimeout(resume, POLL_MS));

async function onTheCard(renderer) {
  const until = performance.now() + LONGEST_WAIT_MS, done = drawnOut(renderer);
  while (!done() && !renderer.getContext().isContextLost() && performance.now() < until) await later();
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

export async function programsReady(renderer, materials, { what, patience, pause, onStep = () => {} }) {
  const until = performance.now() + patience;
  const programsNow = () => [...new Set([...materials].flatMap((material) => [...(renderer.properties.get(material).programs?.values() ?? [])]))];
  for (;;) {
    const programs = programsNow(), waiting = programs.filter((program) => !program.isReady()).length;
    onStep(programs.length - waiting, programs.length);
    if (!waiting) break;
    if (performance.now() > until) {
      console.warn(`the shaders of ${what} were still compiling after ${patience / 1000} s; they are drawn anyway`);
      return false;
    }
    await pause();
  }
  await firstUses(programsNow(), pause);
  return true;
}

function overridden(scene) {
  const { overrideMaterial } = scene, objects = [];
  scene.traverseVisible((object) => shown(object) && objects.push(Object.assign(Object.create(object), { material: overrideMaterial })));
  return { traverse: (visit) => objects.forEach(visit), traverseVisible: () => {} };
}

export function buildAhead(renderer, what) {
  const twins = new Map(), plain = new WebGLRenderTarget(1, 1), own = { render: renderer.render, clear: renderer.clear }, still = { render: () => {}, clear: () => {} };
  let building = 0, holding = 0;
  const wear = (functions) => Object.assign(renderer, functions);
  const settled = () => (holding ? still : own);

  function compiled(draw, unseen) {
    const materials = new Set(), take = (list) => list.forEach((material) => materials.add(material));
    const compile = (scene, camera) => {
      wear(own);
      try {
        const into = renderer.getRenderTarget(), override = scene.overrideMaterial;
        const casters = renderer.shadowMap.enabled && !override && shadowCasters(scene, twins);
        take(renderer.compile(override ? overridden(scene) : unseen ? scene : drawnPart(scene), camera, scene));
        if (!casters) return;
        renderer.setRenderTarget(plain);
        take(renderer.compile(casters, camera, scene));
        renderer.setRenderTarget(into);
      } finally {
        wear(standIn);
      }
    };
    const standIn = { render: compile, clear: still.clear };
    wear(standIn);
    try {
      draw();
    } finally {
      wear(settled());
    }
    return materials;
  }

  return {
    get building() {
      return building > 0;
    },
    async build(draw, { unseen = false, hold = false, pictures = [draw] } = {}) {
      building += 1;
      try {
        const materials = compiled(draw, unseen);
        if (hold) holding += 1;
        wear(settled());
        try {
          await programsReady(renderer, materials, { what, patience: LONGEST_WAIT_MS, pause: later, onStep: (done, total) => loadingStep('Shaders', done, total) });
          for (const [n, picture] of pictures.entries()) {
            loadingStep('First picture', n, pictures.length);
            wear(own);
            try {
              picture();
            } finally {
              wear(settled());
            }
            await onTheCard(renderer);
          }
        } finally {
          if (hold) holding -= 1;
          wear(settled());
        }
      } finally {
        building -= 1;
      }
    },
  };
}
