import { Vector3 } from 'three';
import { VRMSpringBoneCollider, VRMSpringBoneColliderShapeCapsule, VRMSpringBoneColliderShapePlane, VRMSpringBoneJoint, VRMSpringBoneManager } from '@pixiv/three-vrm-springbone';

const STEP = 1 / 60;
const SETTLE_S = 0.8;
const REFERENCE_HEIGHT = 1.7;
const DEFAULTS = { stiffness: 1, gravity: 0.35, drag: 0.4, radius: 0.03, hits: ['floor', 'legs'] };
const CAPSULES = {
  legs: [['LeftUpLeg', 'LeftLeg', 0.075], ['RightUpLeg', 'RightLeg', 0.075], ['LeftLeg', 'LeftFoot', 0.055], ['RightLeg', 'RightFoot', 0.055]],
  torso: [['Hips', 'Spine2', 0.12], ['Spine2', 'Neck', 0.13]],
};
const DOWN = new Vector3(0, -1, 0);

const specOf = (each) => ({ ...DEFAULTS, ...(typeof each === 'string' ? { bones: each } : each) });

function collidersOf(scene, map, size) {
  const floor = new VRMSpringBoneCollider(new VRMSpringBoneColliderShapePlane({ offset: new Vector3(), normal: new Vector3(0, 1, 0) }));
  scene.add(floor);
  const groups = { floor: { name: 'floor', colliders: [floor] } };
  for (const [name, capsules] of Object.entries(CAPSULES)) {
    groups[name] = { name, colliders: capsules.flatMap(([from, to, radius]) => {
      const bone = map.get(from), end = map.get(to);
      if (!bone || !end) return [];
      const tail = bone.worldToLocal(end.getWorldPosition(new Vector3()));
      const collider = new VRMSpringBoneCollider(new VRMSpringBoneColliderShapeCapsule({ radius: radius * size, offset: new Vector3(), tail }));
      bone.add(collider);
      return [collider];
    }) };
  }
  return groups;
}

export function swayOf(entry, { scene, holder, bones, map, height }) {
  const specs = (entry.sway ?? []).map(specOf);
  if (!specs.length) return null;
  holder.updateMatrixWorld(true);
  const size = height / REFERENCE_HEIGHT;
  const groups = collidersOf(scene, map, size);
  const specFor = (bone) => specs.find((spec) => [spec.bones].flat().some((prefix) => bone.name.startsWith(prefix)));
  const manager = new VRMSpringBoneManager();
  const swung = [];
  for (const bone of bones) {
    const spec = specFor(bone);
    if (!spec) continue;
    const child = bone.children.find((each) => each.isBone && specFor(each)) ?? bone.children.find((each) => each.isBone) ?? null;
    manager.addJoint(new VRMSpringBoneJoint(bone, child, {
      stiffness: spec.stiffness * size,
      gravityPower: spec.gravity * size,
      gravityDir: DOWN.clone(),
      dragForce: spec.drag,
      hitRadius: spec.radius * size,
    }, spec.hits.map((name) => groups[name]).filter(Boolean)));
    swung.push(bone.name);
  }
  holder.updateMatrixWorld(true);
  manager.setInitState();
  const colliders = Object.values(groups).flatMap((group) => group.colliders);
  const step = (seconds) => {
    for (const collider of colliders) collider.updateWorldMatrix(true, false);
    manager.update(seconds);
  };
  return {
    swung,
    step,
    rest() {
      manager.reset();
    },
    through(poseAt, until) {
      manager.reset();
      poseAt(0);
      for (let t = 0; t < SETTLE_S; t += STEP) step(STEP);
      for (let t = STEP; t < until; t += STEP) {
        poseAt(t);
        step(STEP);
      }
      poseAt(until);
      step(STEP);
      holder.updateMatrixWorld(true);
    },
  };
}
