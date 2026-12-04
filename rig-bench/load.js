import { AnimationMixer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assemble } from '../models/kit.js';
import bench from 'virtual:studio-bench';
import { motionSource } from './retarget.js';

const ENTRIES = import.meta.glob('../../design/labs/rig-bench/entries/*/*.json', { eager: true, import: 'default' });
const RIGGED = import.meta.glob('../../design/labs/rig-bench/rigged/*.glb', { eager: true, query: '?url', import: 'default' });
const RECIPES = import.meta.glob('../../design/kit/fighters/*.json', { eager: true, import: 'default' });
const MOTIONS = import.meta.glob('../../design/kit/motions/*.glb', { eager: true, query: '?url', import: 'default' });

export const stem = (path) => path.split('/').pop().replace(/\.(json|glb|mp4)$/, '');
export const entries = Object.fromEntries(Object.entries(ENTRIES).map(([path, entry]) => [`${path.split('/').at(-2)}/${stem(path)}`, entry]));
export const defaultEntry = (kind) => bench[kind] ?? Object.keys(entries)[0];
const rigged = Object.fromEntries(Object.entries(RIGGED).map(([path, url]) => [stem(path), url]));
const recipes = Object.fromEntries(Object.entries(RECIPES).map(([path, recipe]) => [stem(path), recipe]));
const motions = Object.fromEntries(Object.entries(MOTIONS).map(([path, url]) => [stem(path), url]));

export async function motionsFor(name) {
  const url = motions[name];
  if (!url) throw new Error(`no kit motions "${name}" (${Object.keys(motions).join(', ')})`);
  const gltf = await new GLTFLoader().loadAsync(url);
  const extra = await Promise.all(Object.entries(motions).filter(([clip]) => !clip.startsWith('body-')).map(([, clipUrl]) => new GLTFLoader().loadAsync(clipUrl)));
  return motionSource(gltf.scene, [...gltf.animations, ...extra.flatMap((each) => each.animations)]);
}

export async function targetFor(entry) {
  if (entry.kit) {
    const recipe = recipes[entry.kit];
    if (!recipe) throw new Error(`no kit fighter "${entry.kit}"`);
    const kit = await assemble(recipe);
    return { root: kit.root, body: recipe.body };
  }
  const url = rigged[stem(entry.rigged ?? '')];
  if (!url) throw new Error(`no rigged model "${entry.rigged}" in design/labs/rig-bench/rigged/`);
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    if (node.isSkinnedMesh) node.frustumCulled = false;
  });
  return { root: gltf.scene, body: entry.motions ?? 'body-female', clips: gltf.animations };
}

export function ownClip(root, clips, at) {
  if (!clips?.length) return null;
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(clips[0]);
  const duration = clips[0].duration;
  return {
    duration,
    at: typeof at === 'number' ? at : duration / 2,
    pose(seconds) {
      action.play();
      mixer.setTime(Math.min(seconds, duration - 1e-3));
      root.updateMatrixWorld(true);
    },
    stop() {
      action.stop();
      root.updateMatrixWorld(true);
    },
  };
}
