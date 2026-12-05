import { Matrix4, Quaternion, Vector3 } from 'three';
import { EXACT, INSERTABLE, body, skeleton } from './contract.js';

const SPINE = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'];
const INSIDE_SHARE = 0.95;

export const directionOf = (name) => new Vector3(...body.get(name).dir).normalize();
export const rollOf = (name) => new Vector3(...body.get(name).roll).normalize();

export function turnAbout(pivot, turn) {
  return new Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z).multiply(new Matrix4().makeRotationFromQuaternion(turn)).multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
}

export function frameOf(y, roll, fallback) {
  const z = roll.clone().addScaledVector(y, -roll.dot(y));
  if (z.length() < 0.1) z.copy(fallback).addScaledVector(y, -fallback.dot(y));
  z.normalize();
  const x = y.clone().cross(z).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

export function studioSkeleton(rig) {
  const { bones, kinds, rest } = rig;
  const byIndex = new Map(bones.map((bone) => [bone.index, bone]));
  const items = new Map();
  const itemOfSource = new Map();
  const keptAncestor = (bone) => {
    for (let at = byIndex.get(bone.parent); at; at = byIndex.get(at.parent)) if (itemOfSource.has(at.index)) return itemOfSource.get(at.index);
    return null;
  };
  for (const studio of skeleton.bones) {
    const source = rig.sourceOf.get(studio.name);
    if (!source || kinds.get(source.index).kind !== 'body') continue;
    const item = { name: studio.name, kind: 'body', source, p: rest.get(source.index).p.clone(), q: rest.get(source.index).q.clone() };
    items.set(item.name, item);
    itemOfSource.set(source.index, item);
  }
  const inserted = [];
  const had = SPINE.map((name) => items.has(name));
  for (let k = 1; k < SPINE.length - 1; k++) {
    if (had[k] || !INSERTABLE.has(SPINE[k])) continue;
    const low = had.lastIndexOf(true, k);
    const high = had.indexOf(true, k);
    if (low < 0 || high < 0) continue;
    const from = items.get(SPINE[low]);
    const item = { name: SPINE[k], kind: 'body', source: null, p: from.p.clone().lerp(items.get(SPINE[high]).p, (k - low) / (high - low)), q: from.q.clone() };
    items.set(item.name, item);
    inserted.push(item.name);
  }
  for (const bone of bones) {
    const result = kinds.get(bone.index);
    if (result.kind !== 'extra' && result.kind !== 'socket') continue;
    const item = { name: result.to, kind: result.kind, source: bone, p: rest.get(bone.index).p.clone(), q: rest.get(bone.index).q.clone() };
    items.set(`${result.kind}:${result.to}`, item);
    itemOfSource.set(bone.index, item);
  }
  for (const item of items.values()) {
    if (item.kind === 'body') {
      let parent = body.get(item.name).parent;
      while (parent && !items.has(parent)) parent = body.get(parent).parent;
      item.parent = parent ? items.get(parent) : null;
    } else item.parent = keptAncestor(item.source);
  }
  for (const item of items.values()) item.children = [...items.values()].filter((other) => other.parent === item);
  for (const item of items.values()) item.turn = new Matrix4();

  const subtree = (item) => [item, ...item.children.flatMap(subtree)];
  const turned = [];
  for (const studio of skeleton.bones) {
    const item = items.get(studio.name);
    const aim = studio.aim && items.get(studio.aim);
    if (!item || !aim) continue;
    const now = aim.p.clone().sub(item.p).normalize();
    const want = directionOf(studio.name);
    const angle = Math.acos(Math.min(1, Math.max(-1, now.dot(want))));
    const tolerance = (studio.tolerance_deg * Math.PI) / 180;
    const exact = EXACT.has(studio.name);
    if (exact ? angle < 1e-6 : angle <= tolerance) continue;
    const by = exact ? angle : angle - tolerance * INSIDE_SHARE;
    const axis = now.clone().cross(want);
    if (axis.length() < 1e-9) axis.copy(Math.abs(now.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).cross(now);
    const turn = new Quaternion().setFromAxisAngle(axis.normalize(), by);
    const about = turnAbout(item.p, turn);
    for (const moved of subtree(item)) {
      moved.p.applyMatrix4(about);
      moved.q.premultiply(turn);
      moved.turn.premultiply(about);
    }
    turned.push({ bone: studio.name, degrees: Math.round((by * 180) / Math.PI) });
  }

  for (const studio of skeleton.bones) {
    const item = items.get(studio.name);
    if (!item) continue;
    const aim = studio.aim && items.get(studio.aim);
    const parentFrame = item.parent?.frame;
    const y = aim ? aim.p.clone().sub(item.p).normalize() : parentFrame ? new Vector3(0, 1, 0).applyQuaternion(parentFrame) : directionOf(studio.name);
    const fallback = parentFrame ? new Vector3(0, 0, 1).applyQuaternion(parentFrame) : new Vector3(0, 0, 1);
    item.frame = frameOf(y, rollOf(studio.name), fallback);
  }
  for (const item of items.values()) {
    if (item.kind !== 'body') item.frame = item.q.clone();
  }

  for (const item of items.values()) {
    if (item.kind !== 'body' || !item.source) continue;
    item.driver = item.source;
    const aimName = body.get(item.name).aim;
    const aim = aimName && items.get(aimName);
    if (!aim?.source) continue;
    const above = byIndex.get(aim.source.parent);
    if (above && kinds.get(above.index).kind === 'fold' && keptAncestor(above) === item) item.driver = above;
  }
  for (const item of items.values()) {
    if (item.kind !== 'body' && item.source) item.driver = item.source;
    if (item.driver) item.driverRest = new Quaternion().setFromRotationMatrix(item.turn).multiply(rest.get(item.driver.index).q);
  }

  const weightTo = (bone) => {
    const result = kinds.get(bone.index);
    if (itemOfSource.has(bone.index) && result.kind !== 'socket') return itemOfSource.get(bone.index);
    if (result.kind === 'fold' || (result.kind === 'drop' && result.orphan)) {
      for (let at = byIndex.get(bone.parent); at; at = byIndex.get(at.parent)) {
        const above = itemOfSource.get(at.index);
        if (above && above.kind !== 'socket') return above;
      }
    }
    return null;
  };
  const ordered = [...skeleton.bones.map((studio) => items.get(studio.name)).filter(Boolean), ...[...items.values()].filter((item) => item.kind === 'extra'), ...[...items.values()].filter((item) => item.kind === 'socket')];
  return { items, ordered, inserted, turned, weightTo, itemOfSource };
}

export function localsOf(ordered, world) {
  return ordered.map((item) => {
    const own = world(item);
    if (!item.parent) return own;
    const parent = world(item.parent);
    const inverse = parent.q.clone().invert();
    return { p: own.p.clone().sub(parent.p).applyQuaternion(inverse), q: inverse.multiply(own.q).normalize() };
  });
}
