import { AnimationMixer, Group, Quaternion, Vector3 } from 'three';
import { gltfLoader, skeletonNodes } from '../../shared/gltf.js';

const ROOT = 'Hips';
const WEAPON_HAND = 'RightHand';
const FEET = ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'];

function skeleton(root) {
  root.updateMatrixWorld(true);
  const bones = Object.fromEntries(skeletonNodes(root));
  if (!bones[ROOT]) throw new Error(`the figure is not on the Studio skeleton: it has no bone named ${ROOT}`);
  const order = [];
  bones[ROOT].traverse((node) => {
    if (bones[node.name] === node) order.push(node.name);
  });
  const bound = new Map();
  root.traverse((node) => {
    if (node.isSkinnedMesh) node.skeleton.bones.forEach((bone, n) => bound.set(bone, node.skeleton.boneInverses[n].clone().invert()));
  });
  const rest = {}, place = {};
  for (const [name, bone] of Object.entries(bones)) {
    rest[name] = new Quaternion();
    place[name] = new Vector3();
    if (bound.has(bone)) bound.get(bone).decompose(place[name], rest[name], new Vector3());
    else {
      bone.getWorldQuaternion(rest[name]);
      bone.getWorldPosition(place[name]);
    }
  }
  const floor = Math.min(...FEET.filter((name) => place[name]).map((name) => place[name].y));
  return { root, bones, order, rest, place, hipsHeight: place[ROOT].y - floor };
}

export async function loadFigure(url, weaponUrl = null) {
  const [file, weapon] = await Promise.all([url, weaponUrl].map((one) => (one ? gltfLoader().loadAsync(one) : null)));
  for (const { scene } of [file, weapon].filter(Boolean)) {
    scene.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.frustumCulled = false;
    });
  }
  const stand = new Group();
  stand.add(file.scene);
  const body = skeleton(file.scene);
  if (weapon) body.bones[WEAPON_HAND].add(weapon.scene);
  const hipsParent = body.bones[ROOT].parent;
  return {
    ...body,
    stand,
    hipsParentTurn: hipsParent.getWorldQuaternion(new Quaternion()),
    hipsParentInverse: hipsParent.matrixWorld.clone().invert(),
    local: Object.fromEntries(Object.entries(body.bones).map(([name, bone]) => [name, bone.quaternion.clone()])),
  };
}

export function clipFinder(urls) {
  const files = Object.entries(urls).map(([path, url]) => ({ name: path.split('/').pop().replace(/\.glb$/i, ''), url, opened: null }));
  const found = new Map();
  const open = (file) => {
    file.opened ??= gltfLoader().loadAsync(file.url).then((gltf) => ({ ...skeleton(gltf.scene), mixer: new AnimationMixer(gltf.scene), clips: gltf.animations, playing: null }));
    return file.opened;
  };
  return async function find(name) {
    if (found.has(name)) return found.get(name);
    for (const file of [...files.filter((one) => one.name === name), ...files.filter((one) => one.name !== name)]) {
      const rig = await open(file);
      const clip = rig.clips.find((one) => one.name === name) ?? (file.name === name ? rig.clips[0] : null);
      if (!clip) continue;
      found.set(name, { rig, action: rig.mixer.clipAction(clip), seconds: clip.duration });
      return found.get(name);
    }
    throw new Error(`no clip ${name} in the files vfx.clips names in studio.config.mjs`);
  };
}

const turn = new Quaternion();
const moved = new Vector3();
const LEGS = /^(Hips|(Left|Right)(UpLeg|Leg|Foot|ToeBase|Toe_End))$/;

const acrossTheBody = (name) => name.replace(/^(Left|Right)/, (side) => (side === 'Left' ? 'Right' : 'Left'));

export function pose(source, figure, seconds, mirrored = false) {
  const { rig, action } = source;
  if (rig.playing !== action) {
    rig.playing?.stop();
    action.play();
    rig.playing = action;
  }
  action.time = Math.min(Math.max(seconds, 0), source.seconds);
  rig.mixer.update(0);
  rig.root.updateMatrixWorld(true);
  const scale = figure.hipsHeight / rig.hipsHeight;
  const world = {};
  for (const name of figure.order) {
    const swapped = mirrored && !LEGS.test(name), taken = swapped ? acrossTheBody(name) : name;
    const from = rig.bones[taken], to = figure.bones[name];
    const parent = world[to.parent.name] ?? figure.hipsParentTurn;
    if (from) {
      from.getWorldQuaternion(turn);
      const delta = turn.clone().multiply(rig.rest[taken].clone().invert());
      if (swapped) delta.set(delta.x, -delta.y, -delta.z, delta.w);
      world[name] = delta.multiply(figure.rest[name]);
    } else world[name] = parent.clone().multiply(figure.local[name]);
    to.quaternion.copy(parent.clone().invert().multiply(world[name]));
  }
  rig.bones[ROOT].getWorldPosition(moved).sub(rig.place[ROOT]).multiplyScalar(scale).add(figure.place[ROOT]);
  figure.bones[ROOT].position.copy(moved.applyMatrix4(figure.hipsParentInverse));
  figure.root.updateMatrixWorld(true);
}

export const snapshot = (figure) => ({ turns: figure.order.map((name) => figure.bones[name].quaternion.clone()), hips: figure.bones[ROOT].position.clone() });

export function blendInto(figure, from, to, amount) {
  figure.order.forEach((name, n) => figure.bones[name].quaternion.copy(from.turns[n]).slerp(to.turns[n], amount));
  figure.bones[ROOT].position.copy(from.hips).lerp(to.hips, amount);
  figure.root.updateMatrixWorld(true);
}
