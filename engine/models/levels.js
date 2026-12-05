import { Box3, Matrix4, Vector3 } from 'three';
import studioSettings from '../../pipeline/bake/lod.json' with { type: 'json' };
import PROJECT_LOD from 'virtual:studio-files/{content}/lod.json';
import { plug } from '../render/frame.js';
import { chosenLevel, rulesFor, withProjectRules } from '../../pipeline/bake/lodrules.js';
import { switches } from '../render/switches.js';

const settings = withProjectRules(studioSettings, Object.values(PROJECT_LOD)[0]);
const forcedLevel = switches.lod;

const groups = [];
const inverse = new Matrix4(), eye = new Vector3();
const seen = { x: NaN, y: NaN, z: NaN, scale: NaN };
let unseen = false;

function show(group, level) {
  group.level = level;
  const hidden = level >= group.hidden;
  for (let i = 0; i < group.meshes.length; i++) {
    const mesh = group.meshes[i], levels = group.levels[i];
    mesh.visible = !hidden;
    if (!hidden) mesh.geometry = levels[Math.min(level, levels.length - 1)];
  }
}

export function watchLevels(model, meshes, placed) {
  const { onScreen } = rulesFor(settings, model.id, model.asset?.family), whole = model.box(), copy = new Box3(), around = new Box3();
  let diameter = 0, height = 0;
  for (const matrix of placed) {
    copy.copy(whole).applyMatrix4(matrix);
    around.union(copy);
    diameter = Math.max(diameter, copy.min.distanceTo(copy.max));
    height = Math.max(height, copy.max.y - copy.min.y);
  }
  const group = { meshes, levels: model.parts.map((part) => part.levels), min: around.min, max: around.max, diameter, kept: height > onScreen.keptTallerThan, screen: onScreen, errors: model.lighter.errors, limit: model.lighter.cards ? onScreen.cardPixels : onScreen.errorPixels, hidden: model.lighter.errors.length, level: -1 };
  if (typeof forcedLevel === 'number') return show(group, forcedLevel);
  groups.push(group);
  unseen = true;
}

export function atCoarsest(work) {
  for (const group of groups) {
    group.meshes.forEach((mesh, i) => {
      mesh.visible = true;
      mesh.geometry = group.levels[i][Math.min(group.hidden - 1, group.levels[i].length - 1)];
    });
  }
  try {
    return work();
  } finally {
    for (const group of groups) {
      const { level } = group;
      show(group, Math.max(0, level));
      group.level = level;
    }
  }
}

function distanceTo({ min, max }, at) {
  const dx = Math.max(min.x - at.x, 0, at.x - max.x), dy = Math.max(min.y - at.y, 0, at.y - max.y), dz = Math.max(min.z - at.z, 0, at.z - max.z);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function chooseLevels(camera, renderer) {
  if (!camera.isPerspectiveCamera) return false;
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements;
  const scale = (renderer.domElement.height * camera.zoom) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  if (!unseen && e[12] === seen.x && e[13] === seen.y && e[14] === seen.z && scale === seen.scale) return false;
  seen.x = e[12];
  seen.y = e[13];
  seen.z = e[14];
  seen.scale = scale;
  unseen = false;
  let space = null, changed = false;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i], above = group.meshes[0].parent;
    if (!above) {
      unseen = true;
      continue;
    }
    if (above !== space) {
      space = above;
      above.updateWorldMatrix(true, false);
      eye.set(e[12], e[13], e[14]).applyMatrix4(inverse.copy(above.matrixWorld).invert());
    }
    const distance = distanceTo(group, eye);
    const level = chosenLevel(distance > 0 ? (group.diameter * scale) / distance : Infinity, group.level, group.screen, group.errors, group.limit, group.kept);
    if (level !== group.level) {
      show(group, level);
      changed = true;
    }
  }
  return changed;
}

function forgetLevels() {
  for (const group of groups) group.level = -1;
  unseen = true;
}

if (forcedLevel === 'auto') plug('scene', { pick: ({ camera, renderer }) => chooseLevels(camera, renderer), jumped: forgetLevels }, 'levels');
