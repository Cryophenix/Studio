import { BoxGeometry, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Skeleton, Vector3 } from 'three';
import { clone as cloneRigged } from 'three/addons/utils/SkeletonUtils.js';
import { gltfLoader } from '../shared/gltf.js';

const byName = (files) => Object.fromEntries(Object.entries(files).map(([path, value]) => [path.split('/').pop().replace(/\.(glb|json)$/, ''), value]));
export const kitFiles = ({ parts = {}, clips = {}, specs = {}, standIn = null }) => ({ parts: byName(parts), clips: byName(clips), specs: byName(specs), standIn });
const HANGS_ON = { head: 'Head', right: 'RightHand', left: 'LeftHand' };
const STAND_IN_HEIGHT = { player: 1.62, enemy: 1.75 };
const STAND_IN_TINT = { player: '#3d5a9e', enemy: '#8a4a32' };
const STAND_IN_SHAPES = new Set(['sword', 'axe', 'spear']);
const STEEL = { color: '#c9ced6', metalness: 0.8, roughness: 0.3 };
const WOOD = { color: '#6b4a2e', roughness: 0.8 };
const RAISED = new Vector3(0, 0.86, 0.5);
const GRIPPED = new Vector3(0, 0.15, 1);
const GRIP = new Vector3(-0.07, -0.02, 0.02);

const loaded = new Map();
const loader = gltfLoader();
export const readCompressed = (ktx2) => loader.setKTX2Loader(ktx2);
function gltfAt(url) {
  if (!loaded.has(url)) loaded.set(url, loader.loadAsync(url));
  return loaded.get(url);
}

export async function preloadRecipe(recipe, files) {
  const names = [recipe.body, recipe.head, recipe.armour, recipe.tail, recipe.people, ...Object.values(recipe.weapon ?? {})].filter((name) => name && !name.startsWith('stand-in:'));
  const motions = files.clips[recipe.body];
  await Promise.all([...names.map((name) => gltfAt(partUrl(name, files))), ...(motions ? [gltfAt(motions)] : [])]);
}

export const standInReady = (files) => Boolean(files.standIn);

function partUrl(name, files) {
  if (name.startsWith('stand-in:')) {
    if (!files.standIn) throw new Error('the stand-in fighter needs a stand-in model handed to kitFiles as standIn (the Studio\'s pages hand engine/models/stand-in/Xbot.glb: three.js r170 examples/models/gltf/Xbot.glb through studio rig intake, kept out of git)');
    return files.standIn;
  }
  const url = files.parts[name];
  if (!url) throw new Error(`no kit part "${name}" in the content's kit/parts/`);
  return url;
}

export async function partScene(name, files) {
  const gltf = await gltfAt(partUrl(name, files));
  const scene = cloneRigged(gltf.scene);
  if (name.startsWith('stand-in:')) {
    const only = name.slice('stand-in:'.length);
    const unwanted = [];
    scene.traverse((node) => {
      if (node.isMesh && node.name !== only) unwanted.push(node);
    });
    for (const node of unwanted) node.removeFromParent();
  }
  return { scene, gltf };
}

const skinnedIn = (scene) => {
  const found = [];
  scene.traverse((node) => node.isSkinnedMesh && found.push(node));
  return found;
};

function bonesOf(root) {
  const bones = new Map();
  root.traverse((node) => node.isBone && bones.set(node.name, node));
  return bones;
}

function adoptExtraBones(mesh, bones, extras, name) {
  for (const bone of mesh.skeleton.bones) {
    if (bones.has(bone.name) || !bone.parent?.isBone || !bones.has(bone.parent.name)) continue;
    const parent = bones.get(bone.parent.name);
    if (parent === bone.parent) continue;
    parent.add(bone);
    bone.traverse((own) => {
      if (!own.isBone) return;
      bones.set(own.name, own);
      extras.push({ bone: own, rest: own.quaternion.clone() });
    });
  }
  const missing = mesh.skeleton.bones.filter((bone) => !bones.has(bone.name)).map((bone) => bone.name);
  if (missing.length) throw new Error(`kit part "${name}" is skinned to bones that neither the body nor the part's own chains hold: ${missing.slice(0, 6).join(', ')}`);
}

function hiddenBy(part) {
  const hidden = new Set();
  part.traverse((node) => {
    const hides = node.userData?.hides;
    for (const region of (Array.isArray(hides) ? hides : String(hides ?? '').split(/\s+/)).filter(Boolean)) hidden.add(region);
  });
  return hidden;
}

function bindTo(part, root, bones, name, extras) {
  for (const mesh of skinnedIn(part)) {
    adoptExtraBones(mesh, bones, extras, name);
    const skeleton = new Skeleton(mesh.skeleton.bones.map((bone) => bones.get(bone.name)), mesh.skeleton.boneInverses);
    const home = root.getObjectByName(mesh.parent?.name ?? '') ?? root;
    const bindMatrix = mesh.bindMatrix.clone();
    home.add(mesh);
    mesh.bind(skeleton, bindMatrix);
  }
}

function hang(part, bone) {
  part.updateMatrixWorld(true);
  bone.attach(part);
}

function standInWeapon(kind, hand, gripped) {
  const group = new Group();
  const steel = new MeshStandardMaterial(STEEL), wood = new MeshStandardMaterial(WOOD);
  const up = (gripped ? GRIPPED : RAISED).clone().normalize();
  const along = (mesh, from, length) => {
    mesh.position.copy(hand).addScaledVector(up, from + length / 2);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), up);
    group.add(mesh);
  };
  if (kind === 'axe') {
    along(new Mesh(new CylinderGeometry(0.018, 0.022, 0.85, 8), wood), -0.12, 0.85);
    const head = new Mesh(new BoxGeometry(0.02, 0.18, 0.2), steel);
    along(head, 0.6, 0.12);
    head.position.add(new Vector3(0, 0, 0.1).applyQuaternion(head.quaternion));
  } else if (kind === 'spear') {
    along(new Mesh(new CylinderGeometry(0.016, 0.018, 1.9, 8), wood), -0.6, 1.9);
    along(new Mesh(new ConeGeometry(0.035, 0.26, 8), steel), 1.3, 0.26);
  } else {
    along(new Mesh(new CylinderGeometry(0.016, 0.016, 0.16, 8), wood), -0.08, 0.16);
    along(new Mesh(new BoxGeometry(0.2, 0.025, 0.035), steel), 0.08, 0.02);
    along(new Mesh(new BoxGeometry(0.05, 0.85, 0.008), steel), 0.1, 0.85);
  }
  return group;
}

async function rigidPart(name, bones, gripped, files) {
  if (name.startsWith('stand-in:') && STAND_IN_SHAPES.has(name.slice('stand-in:'.length))) {
    const hand = bones.get(HANGS_ON.right).getWorldPosition(new Vector3()).add(gripped ? GRIP : new Vector3());
    return { scene: standInWeapon(name.slice('stand-in:'.length), hand, gripped), bone: null };
  }
  const { scene } = await partScene(name, files);
  return { scene, bone: scene.userData?.bone ?? scene.children[0]?.userData?.bone ?? null };
}

function keptInPlace(clip, hips) {
  const up = hips.position.clone().normalize();
  const track = clip.tracks.find((one) => one.name === `${hips.name}.position`);
  if (!track || track.userData?.inPlace) return;
  const values = track.values, key = new Vector3(), first = new Vector3().fromArray(values, 0);
  const across = first.clone().addScaledVector(up, -first.dot(up));
  for (let i = 0; i < values.length; i += 3) {
    key.fromArray(values, i);
    across.clone().addScaledVector(up, key.dot(up)).toArray(values, i);
  }
  track.userData = { inPlace: true };
}

async function clipsFor(recipe, gltf, hips, files) {
  if (recipe.standIn) return { clips: gltf.animations, states: recipe.states ?? {} };
  const url = files.clips[recipe.body];
  const spec = files.specs[recipe.body];
  if (!url || !spec) return { clips: [], states: {} };
  const clips = (await gltfAt(url)).animations;
  for (const clip of clips) keptInPlace(clip, hips);
  return { clips, states: spec.states };
}

function restHeight(root, bones) {
  root.updateMatrixWorld(true);
  const top = bones.get('HeadTop_End') ?? bones.get('Head');
  return top.getWorldPosition(new Vector3()).y;
}

export async function assemble(recipe, files) {
  const { scene: root, gltf } = await partScene(recipe.body, files);
  root.updateMatrixWorld(true);
  const bones = bonesOf(root);
  if (!bones.has('Hips')) throw new Error(`kit body "${recipe.body}" is not on the Studio skeleton (no bone named Hips): convert it once with studio rig intake`);
  const extras = [], hidden = new Set();
  for (const name of [recipe.armour, recipe.tail].filter(Boolean)) {
    const { scene } = await partScene(name, files);
    scene.updateMatrixWorld(true);
    bindTo(scene, root, bones, name, extras);
    for (const region of hiddenBy(scene)) hidden.add(region);
  }
  root.updateMatrixWorld(true);
  const rigid = [['head', recipe.head], ['right', recipe.weapon?.right], ['left', recipe.weapon?.left]].filter(([, name]) => name);
  const hands = {};
  for (const [slot, name] of rigid) {
    const { scene, bone } = await rigidPart(name, bones, !recipe.standIn, files);
    const holder = bones.get(bone ?? HANGS_ON[slot]);
    if (!holder) throw new Error(`kit part "${name}" hangs on a bone the body lacks: ${bone ?? HANGS_ON[slot]}`);
    for (const region of hiddenBy(scene)) hidden.add(region);
    if (skinnedIn(scene).length) bindTo(scene, root, bones, name, extras);
    else if (slot === 'head' || name.startsWith('stand-in:')) hang(scene, holder);
    else holder.add(scene);
    if (slot !== 'head') hands[slot] = { bone: holder, object: scene };
  }
  for (const region of hidden) {
    const covered = root.getObjectByName(region);
    if (covered) covered.visible = false;
  }
  const { clips, states } = await clipsFor(recipe, gltf, bones.get('Hips'), files);
  let height = restHeight(root, bones);
  if (recipe.standIn) {
    const tint = new Color(STAND_IN_TINT[recipe.team] ?? STAND_IN_TINT.enemy);
    root.traverse((node) => {
      if (!node.isSkinnedMesh) return;
      node.material = node.material.clone();
      if (node.name === 'Beta_Surface') node.material.color.copy(tint);
    });
    const scale = (STAND_IN_HEIGHT[recipe.team] ?? STAND_IN_HEIGHT.enemy) / height;
    const scaled = new Group();
    scaled.scale.setScalar(scale);
    scaled.add(root);
    height *= scale;
    return finish(scaled, bones, clips, states, height, extras, hands);
  }
  if (recipe.scale && recipe.scale !== 1) {
    const scaled = new Group();
    scaled.scale.setScalar(recipe.scale);
    scaled.add(root);
    return finish(scaled, bones, clips, states, height * recipe.scale, extras, hands);
  }
  return finish(root, bones, clips, states, height, extras, hands);
}

function finish(root, bones, clips, states, height, extras, hands) {
  root.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    node.receiveShadow = true;
    if (node.isSkinnedMesh) node.frustumCulled = false;
  });
  return { root, bones, clips, states, height, extras, hands };
}
