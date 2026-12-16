import { Matrix4, Quaternion, Vector3 } from 'three';
import { findBlade } from './blade.js';

const PALM_SHARE = 0.5;

const meshesIn = (hand) => {
  const found = [];
  hand?.traverse((node) => {
    if (node.isMesh && !node.isSkinnedMesh) found.push(node);
  });
  return found;
};

function aimOf(written, natural) {
  if (!written) return natural.clone();
  if (Array.isArray(written)) return new Vector3(...written).normalize();
  const from = aimOf(written.from, natural), to = aimOf(written.to, natural);
  const between = from.lerp(to, written.amount);
  return between.lengthSq() > 1e-8 ? between.normalize() : to;
}

function weaponOf(figure) {
  const hand = figure.bones.RightHand;
  const blade = hand && findBlade(hand);
  if (!blade) return null;
  const palm = (figure.bones.RightHandMiddle1?.position ?? new Vector3()).clone().multiplyScalar(PALM_SHARE);
  const axis = blade.tip.clone().sub(blade.base);
  if (axis.lengthSq() < 1e-10) axis.set(0, 1, 0);
  axis.normalize();
  const grip = blade.base.clone().addScaledVector(axis, palm.clone().sub(blade.base).dot(axis));
  const toHand = hand.matrixWorld.clone().invert();
  const parts = meshesIn(hand).map((mesh) => ({
    mesh,
    inHand: toHand.clone().multiply(mesh.matrixWorld),
    parentInHand: toHand.clone().multiply(mesh.parent.matrixWorld),
  }));
  return { hand, tip: blade.tip, base: blade.base, axis, grip, parts };
}

export function heldBy(figure) {
  figure.root.updateMatrixWorld(true);
  const objects = [figure.bones.RightHand, figure.bones.LeftHand].flatMap(meshesIn);
  const rest = new Map(objects.map((mesh) => [mesh, { position: mesh.position.clone(), quaternion: mesh.quaternion.clone(), scale: mesh.scale.clone() }]));
  const weapon = weaponOf(figure);
  const swing = new Quaternion();
  let swung = false;
  const pivot = new Matrix4(), back = new Matrix4(), turned = new Matrix4(), local = new Matrix4();

  function reset() {
    swing.identity();
    swung = false;
    for (const [mesh, kept] of rest) {
      mesh.position.copy(kept.position);
      mesh.quaternion.copy(kept.quaternion);
      mesh.scale.copy(kept.scale);
      mesh.visible = true;
    }
  }

  function show(visible) {
    for (const mesh of rest.keys()) mesh.visible = visible;
  }

  function aim(written, stand) {
    if (!weapon) return;
    const handTurn = weapon.hand.getWorldQuaternion(new Quaternion());
    const natural = weapon.axis.clone().applyQuaternion(handTurn).applyQuaternion(stand.quaternion.clone().invert());
    const wanted = aimOf(written, natural).applyQuaternion(stand.quaternion).applyQuaternion(handTurn.invert()).normalize();
    swing.setFromUnitVectors(weapon.axis, wanted);
    swung = true;
    pivot.makeTranslation(weapon.grip.x, weapon.grip.y, weapon.grip.z);
    back.makeTranslation(-weapon.grip.x, -weapon.grip.y, -weapon.grip.z);
    turned.makeRotationFromQuaternion(swing).premultiply(pivot).multiply(back);
    for (const { mesh, inHand, parentInHand } of weapon.parts) {
      local.copy(parentInHand).invert().multiply(turned).multiply(inHand);
      local.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.updateMatrixWorld(true);
    }
  }

  function ends() {
    if (!weapon) return null;
    const at = (point) => weapon.hand.localToWorld(swung ? point.clone().sub(weapon.grip).applyQuaternion(swing).add(weapon.grip) : point.clone());
    return { tip: at(weapon.tip), base: at(weapon.base) };
  }

  return { reset, show, aim, ends, has: rest.size > 0 };
}
