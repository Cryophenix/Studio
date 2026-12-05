import { BODY } from '../pages/scene/body.js';
import { assetAt } from '../engine/catalogue/files.mjs';
import { PROJECT } from '../config.mjs';
import { propsOnDisk } from '../engine/scene/disk.mjs';

const DESIGN = PROJECT.content;

const FOV = 65;
const RAD = Math.PI / 180;
const CLOSE = { margin: 1.5, pitch: 20, nearest: 1.5 };
const SETTING = { reach: 2.5, pitch: 32, nearest: 6 };
const PRINT = 10;

const round = (v) => Math.round(v * 10) / 10;
const halfAngle = (aspect) => Math.min((FOV / 2) * RAD, Math.atan(Math.tan((FOV / 2) * RAD) * aspect));

export function copiesOf(id, scene) {
  const size = assetAt(DESIGN, id)?.box ?? [1, 1, 1];
  return propsOnDisk().filter(({ prop }) => prop.asset === id && (!scene || prop.path.startsWith(`${scene}/`)))
    .map(({ scene: name, entry, prop }) => ({ scene: name, node: entry.parent.path, at: [prop.at[0], prop.at[1], prop.level ?? 0], size }));
}

function lookingNorthAt([x, y, z], distance, pitch, floor) {
  const rise = distance * Math.sin(pitch * RAD), back = distance * Math.cos(pitch * RAD);
  return [round(x), round(y + back), round(Math.max(floor, z + rise - BODY.eye)), 0, -pitch];
}

function copyViews(id, copy, aspect) {
  const radius = Math.hypot(...copy.size) / 2, half = halfAngle(aspect), [x, y, base] = copy.at;
  const close = Math.max(CLOSE.nearest, (CLOSE.margin * radius) / Math.sin(half));
  const where = `${copy.scene} (${round(x)}, ${round(y)})`;
  return [
    { name: `${id} close, ${where}`, scene: copy.scene, node: copy.node, at: lookingNorthAt([x, y, base + copy.size[2] / 2], close, CLOSE.pitch, base) },
    { name: `${id} in its setting, ${where}`, scene: copy.scene, node: copy.node, at: lookingNorthAt([x, y, base + copy.size[2] / 2], Math.max(SETTING.nearest, SETTING.reach * close), SETTING.pitch, base) },
  ];
}

export function assetViews(id, { aspect, scene, sites = 2, near } = {}) {
  const copies = copiesOf(id, scene);
  if (!copies.length) throw new Error(`no copy of ${id} in ${scene ? `the scene ${scene}` : 'any scene of the content'}`);
  const gap = (copy) => (near ? Math.hypot(copy.at[0] - near[0], copy.at[1] - near[1]) : 0);
  return [...copies].sort((a, b) => gap(a) - gap(b)).slice(0, sites).flatMap((copy) => copyViews(id, copy, aspect));
}

export function whereLines(id, scene) {
  const copies = copiesOf(id, scene), byScene = new Map();
  for (const copy of copies) byScene.set(copy.scene, [...(byScene.get(copy.scene) ?? []), copy]);
  const head = `${id}  ${copies.length} cop${copies.length === 1 ? 'y' : 'ies'} in ${byScene.size} scene${byScene.size === 1 ? '' : 's'}${copies.length ? ':' : ''}`;
  return [head, ...[...byScene].map(([name, list]) => `  ${name}: ${list.length} at ${list.slice(0, PRINT).map((c) => `(${round(c.at[0])}, ${round(c.at[1])})`).join(' ')}${list.length > PRINT ? ` and ${list.length - PRINT} more` : ''}`)];
}
