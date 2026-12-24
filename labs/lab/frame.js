import { Vector3 } from 'three';
import { createFrames } from './framechain.js';

export const STEPS = ['shadows', 'scene', 'sky'];
const SKY_LAYERS = { clouds: 1e6, dome: 2e6 };

const plugged = new Map(STEPS.map((step) => [step, new Set()]));
const eye = new Vector3();
let bound = null;

export function plugsFor({ id, plugs }) {
  return {
    plug(step, { before, objects = [], offscreen = [] }) {
      if (!plugged.has(step) || !(step in (plugs ?? {}))) throw new Error(`${id} adds to the ${step} step, which its plugs do not name (${STEPS.join(', ')})`);
      if (objects.length && step !== 'sky') throw new Error(`${id}: only the sky step takes objects`);
      const entry = { before, objects, offscreen: offscreen.map((drawing) => ({ ...drawing, stale: true })) };
      for (const { object, layer } of objects) {
        if (!(layer in SKY_LAYERS)) throw new Error(`${id}: no sky layer "${layer}": ${Object.keys(SKY_LAYERS).join(', ')}`);
        object.renderOrder = SKY_LAYERS[layer];
        bound.scene.add(object);
      }
      plugged.get(step).add(entry);
      return {
        redraw() {
          for (const drawing of entry.offscreen) drawing.stale = true;
        },
        unplug() {
          plugged.get(step).delete(entry);
          for (const { object } of entry.objects) object.removeFromParent();
        },
      };
    },
  };
}

export function bindFrame(view) {
  bound = { ...view, pictures: createFrames(view.renderer, view.camera) };
}

export const usePictures = (list) => bound.pictures.use(list);

function aimSky(camera) {
  camera.updateMatrixWorld();
  eye.setFromMatrixPosition(camera.matrixWorld);
  for (const { objects } of plugged.get('sky')) {
    for (const { object, height } of objects) object.position.set(eye.x, height === undefined ? eye.y : typeof height === 'function' ? height() : height, eye.z);
  }
}

function drawOffscreen(renderer) {
  for (const { offscreen } of plugged.get('sky')) {
    for (const drawing of offscreen.filter(({ stale }) => stale)) {
      renderer.setRenderTarget(drawing.target);
      renderer.render(drawing.scene, drawing.camera);
      renderer.setRenderTarget(null);
      drawing.stale = false;
    }
  }
}

export function drawFrame() {
  const { renderer, scene, camera, pictures } = bound;
  aimSky(camera);
  drawOffscreen(renderer);
  for (const step of STEPS) for (const { before } of plugged.get(step)) before?.({ renderer, scene, camera });
  pictures.render(scene);
}
