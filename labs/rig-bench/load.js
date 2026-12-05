import { AnimationMixer } from 'three';
import { gltfLoader } from '../../engine/shared/gltf.js';
import { assemble, kitFiles } from '../../engine/models/kit.js';
import bench from 'virtual:studio-bench';
import ENTRIES from 'virtual:studio-files/{bench}/entries/*/*.json';
import RIGGED from 'virtual:studio-urls/{bench}/rigged/*.glb';
import RECIPES from 'virtual:studio-files/{content}/kit/fighters/*.json';
import MOTIONS from 'virtual:studio-urls/{content}/kit/motions/*.glb';
import PARTS from 'virtual:studio-urls/{content}/kit/parts/*.glb';
import SPECS from 'virtual:studio-files/{content}/kit/motions/*.json';
import { motionSource } from './follow.js';

const STAND_IN = Object.values(import.meta.glob('../../engine/models/stand-in/Xbot.glb', { eager: true, query: '?url', import: 'default' }))[0] ?? null;
const KIT = kitFiles({ parts: PARTS, clips: MOTIONS, specs: SPECS, standIn: STAND_IN });

export const NO_BENCH = 'this project has no rig bench: bench.folder in studio.config.mjs names a folder holding entries/<technique>/<model>.json and rigged/, and the content needs kit/motions/ with the bodies the entries play';
export const stem =(path) => path.split('/').pop().replace(/\.(json|glb|mp4)$/, '');
export const entries = Object.fromEntries(Object.entries(ENTRIES).map(([path, entry]) => [`${path.split('/').at(-2)}/${stem(path)}`, entry]));
export const defaultEntry = (kind) => bench[kind] ?? Object.keys(entries)[0];
const rigged = Object.fromEntries(Object.entries(RIGGED).map(([path, url]) => [stem(path), url]));
const recipes = Object.fromEntries(Object.entries(RECIPES).map(([path, recipe]) => [stem(path), recipe]));
const motions = Object.fromEntries(Object.entries(MOTIONS).map(([path, url]) => [stem(path), url]));

export async function motionsFor(name) {
  const url = motions[name];
  if (!url) throw new Error(`no kit motions "${name}" (${Object.keys(motions).join(', ')})`);
  const gltf = await gltfLoader().loadAsync(url);
  const extra = await Promise.all(Object.entries(motions).filter(([clip]) => !clip.startsWith('body-')).map(([, clipUrl]) => gltfLoader().loadAsync(clipUrl)));
  return motionSource(gltf.scene, [...gltf.animations, ...extra.flatMap((each) => each.animations)]);
}

export async function targetFor(entry) {
  if (entry.kit) {
    const recipe = recipes[entry.kit];
    if (!recipe) throw new Error(`no kit fighter "${entry.kit}"`);
    const kit = await assemble(recipe, KIT);
    return { root: kit.root, body: recipe.body };
  }
  const url = rigged[stem(entry.rigged ?? '')];
  if (!url) throw new Error(`no rigged model "${entry.rigged}" in the bench folder's rigged/`);
  const gltf = await gltfLoader().loadAsync(url);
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
