import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT } from '../../config.mjs';
import { assetAt } from '../catalogue/files.mjs';
import { codeKindOf } from '../catalogue/source.mjs';
import { assetIdOf, isPiece } from '../catalogue/piece.js';
import { checkScene, cleanPath, everything, isProp, isolationOf, nodeAt, openScene, placedProp, readSync, sceneIdOf, subtree } from './nodes.js';

export const SCENES = join(PROJECT.content, 'scenes');
export const VIEWS = join(PROJECT.content, 'views');

const jsonAt = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

const namesIn = (folder) => (existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).sort() : []);

export const sceneIds = (folder = SCENES) => namesIn(folder);
export const onDisk = (work, folder = SCENES) => readSync(work, (file) => jsonAt(join(folder, file)));

export function sceneOnDisk(id, folder = SCENES) {
  if (!sceneIds(folder).includes(id)) throw new Error(`no scene "${id}" in the scenes folder: ${sceneIds(folder).join(', ') || 'none'}`);
  const scene = onDisk(openScene(id), folder);
  return { scene, entries: onDisk(everything(scene), folder) };
}

export const scenesOnDisk = (folder = SCENES) => new Map(sceneIds(folder).map((id) => [id, sceneOnDisk(id, folder)]));

export const sceneNodesOnDisk = (folder = SCENES) => Object.fromEntries([...scenesOnDisk(folder)].map(([id, { entries }]) => [id, entries.map((entry) => entry.written)]));

export function isolationOnDisk(path, folder = SCENES) {
  const id = sceneIdOf(cleanPath(path));
  if (!sceneIds(folder).includes(id)) throw new Error(`"${path}" does not start with a scene: ${sceneIds(folder).join(', ') || 'none'}`);
  const scene = onDisk(openScene(id), folder);
  return { scene, isolation: onDisk(isolationOf(scene, path), folder) };
}

export function assetsUnder(path, folder = SCENES) {
  const id = sceneIdOf(cleanPath(path));
  if (!sceneIds(folder).includes(id)) throw new Error(`"${path}" does not start with a scene: ${sceneIds(folder).join(', ') || 'none'}`);
  const scene = onDisk(openScene(id), folder);
  const top = onDisk(nodeAt(scene, path), folder);
  if (!top) throw new Error(`no node "${path}" in the scene ${id}`);
  return [...new Set(onDisk(subtree(scene, top), folder).filter(isProp).map((entry) => entry.written.asset))].sort();
}

export const viewsOnDisk = (folder = VIEWS) => Object.fromEntries(namesIn(folder).map((name) => [name, jsonAt(join(folder, `${name}.json`)) ?? []]));

export function propsOnDisk(folder = SCENES) {
  return [...scenesOnDisk(folder)].flatMap(([id, { entries }]) => entries.filter(isProp).map((entry) => ({ scene: id, entry, prop: placedProp(entry) })));
}

const LONGEST_LINE = 160;

function compact(value, indent) {
  const flat = JSON.stringify(value);
  if (value === null || typeof value !== 'object' || indent.length + flat.length <= LONGEST_LINE) return flat;
  const inner = `${indent}  `;
  if (Array.isArray(value)) return `[\n${value.map((item) => `${inner}${compact(item, inner)}`).join(',\n')}\n${indent}]`;
  return `{\n${Object.entries(value).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${compact(item, inner)}`).join(',\n')}\n${indent}}`;
}

export const sceneText = (json) => `${compact(json, '')}\n`;

export const assetSizeOf = (content = PROJECT.content) => (id) => {
  if (codeKindOf(id)) return null;
  const asset = assetAt(content, assetIdOf(id));
  if (isPiece(id) && asset?.status !== 'made') return undefined;
  return asset ? asset.box : undefined;
};

export function checkScenes({ scenes = SCENES, views = VIEWS, content = PROJECT.content } = {}) {
  const found = scenesOnDisk(scenes), cameras = viewsOnDisk(views), assetSize = assetSizeOf(content);
  const problems = [], warnings = [], counts = [];
  for (const file of Object.keys(cameras)) if (!found.has(file)) problems.push(`views/${file}.json: no scene ${file} in the scenes folder`);
  for (const [id, { scene, entries }] of found) {
    const listed = (cameras[id] ?? []).map((camera) => ({ file: id, camera }));
    const said = checkScene(scene, entries, { assetSize, cameras: listed });
    problems.push(...said.problems);
    warnings.push(...said.warnings);
    counts.push({ id, nodes: entries.length, props: entries.filter(isProp).length, files: scene.files.length, cameras: listed.length });
  }
  return { problems, warnings, counts };
}
