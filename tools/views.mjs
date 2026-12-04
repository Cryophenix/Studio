import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BODY } from '../live/body.js';
import { ROOT_FILE, allCameras, cameraTree, camerasFor, firstScene, nodeAt, sceneOf, slugOf, treeLines } from '../shared/cameras.js';
import { PROJECT, STUDIO, inProject, studioUrl } from '../config.mjs';
import { writeJsonAtomic } from './atomic.mjs';
import { readJson } from './files.mjs';
import { assetViews } from './inPlace.mjs';

export const PAGE_VIEW = 'page:';
export const ASSET_VIEW = 'asset:';
export const ASPECT = 0.625;
const VIEWS = join(PROJECT.content, 'views');
const SCENES = join(PROJECT.content, 'scenes');
const SCENES_SAID = inProject(PROJECT, SCENES);
const VIEWS_SAID = inProject(PROJECT, VIEWS);
const EVERY = '/*';

const round = (v) => Math.round(v * 10) / 10;

const jsonFiles = (folder) => Object.fromEntries((existsSync(folder) ? readdirSync(folder) : []).filter((name) => name.endsWith('.json')).map((name) => [name.slice(0, -5), readJson(join(folder, name))]));

export const scenesOnDisk = () => jsonFiles(SCENES);

export function sceneNamed(name) {
  const scenes = scenesOnDisk();
  if (!scenes[name]) throw new Error(`no scene "${name}" in ${SCENES_SAID}: ${Object.keys(scenes).join(', ') || 'none'}`);
  return scenes[name];
}

const worldCameras = () => cameraTree({ scenes: scenesOnDisk(), files: jsonFiles(VIEWS) });

export function cameraLines(path = '') {
  const found = nodeAt(worldCameras(), path.split('/').map(slugOf).join('/'));
  if (!found) throw new Error(`no place "${path}" in the tree of cameras`);
  return treeLines(found);
}

const asLookView = (view, name = view.path ?? view.name) => ({ name, scene: sceneOf(view), at: [view.at[0], view.at[1], round(view.z - BODY.eye), (Math.round(view.yaw) + 360) % 360, view.pitch] });

function camerasOfSpec(spec, tree = worldCameras()) {
  if (spec.endsWith(EVERY)) {
    const found = nodeAt(tree, spec.slice(0, -EVERY.length).split('/').map(slugOf).join('/'));
    if (!found) throw new Error(`no place "${spec.slice(0, -EVERY.length)}" in the tree of cameras`);
    const under = allCameras(found);
    if (!under.length) throw new Error(`no camera is saved under ${found.path || 'the world'}`);
    return under;
  }
  const cameras = camerasFor(tree, spec);
  if (!cameras.length) throw new Error(`no camera "${spec}": not a path or a name of a camera (studio look --tree lists them), not x,y,level,heading,pitch`);
  return cameras;
}

export function saveView({ save, numbers, note, replace, scene }) {
  const at = numbers?.split(',').map(Number);
  if (!at || at.length !== 5 || at.some((n) => !Number.isFinite(n))) throw new Error(`--save "<path>" takes x,y,level,heading,pitch as look takes them, got ${numbers ?? 'nothing'}`);
  const parts = save.split('/').map((part) => part.trim()).filter(Boolean);
  const name = parts.pop();
  if (!name) throw new Error('--save needs a path ending with the camera\'s name, such as "showroom/furniture/From the south"');
  const tree = worldCameras();
  const file = parts.length ? slugOf(parts[0]) : ROOT_FILE;
  if (file === ROOT_FILE && !scene) throw new Error(`a camera saved at the root of the world needs --scene: the scene it stands in (${tree.children.map((child) => child.slug).join(', ')})`);
  if (file !== ROOT_FILE && !tree.children.some((child) => child.slug === file)) throw new Error(`a saved path starts with a scene (${tree.children.map((child) => child.slug).join(', ')}), or is a bare name with --scene; got "${parts[0]}"`);
  const under = parts.slice(1).map(slugOf).join('/');
  const path = [file === ROOT_FILE ? '' : file, under, slugOf(name)].filter(Boolean).join('/');
  const holder = allCameras(tree).find((camera) => camera.path === path);
  if (holder && !replace) throw new Error(`a camera ${path} is already in ${VIEWS_SAID}/${holder.file}.json: give another name, or --replace`);
  const [x, y, level, yaw, pitch] = at;
  const view = { name, ...(under && { under }), ...(file === ROOT_FILE && { scene }), at: [x, y], z: Math.round((level + BODY.eye) * 100) / 100, yaw, pitch, ...(note && { note }) };
  mkdirSync(VIEWS, { recursive: true });
  const kept = jsonFiles(VIEWS)[file] ?? [];
  const slot = holder ? kept.findIndex((camera) => camera.name === holder.name && (camera.under ?? '') === (holder.under ?? '')) : -1;
  if (slot >= 0) kept[slot] = view;
  else kept.push(view);
  writeJsonAtomic(join(VIEWS, `${file}.json`), kept);
  return `${holder ? 'replaced' : 'saved'} ${path} in ${VIEWS_SAID}/${file}.json`;
}

function rawView(spec, scene) {
  const numbers = spec.split(',');
  if (numbers.length < 2 || numbers.length > 5 || numbers.some((n) => n !== '' && !Number.isFinite(Number(n)))) return null;
  return { name: spec, scene: scene ?? firstScene(Object.keys(scenesOnDisk())), at: numbers.map((n) => (n === '' ? NaN : Number(n))) };
}

function resolveViews(specs, { aspect, scene, sites, near }) {
  return specs.flatMap((spec) => {
    if (spec.startsWith(ASSET_VIEW)) return assetViews(spec.slice(ASSET_VIEW.length), { aspect, scene, sites, near });
    const raw = rawView(spec, scene);
    return raw ? [raw] : camerasOfSpec(spec).map((camera) => asLookView(camera));
  });
}

function pagePath(asked) {
  const [first, ...rest] = asked.split('/');
  const page = rest.length ? PROJECT.config.pages[first] : null;
  if (page) return { path: `${inProject(PROJECT, PROJECT.pageFolders[first])}/${rest.join('/')}`, interface: Boolean(page.interface) };
  if (!asked || existsSync(join(STUDIO, first))) return { path: `${studioUrl(PROJECT)}${asked}`, interface: false };
  return { path: asked, interface: false };
}

export function pageView(spec) {
  const address = spec.slice(PAGE_VIEW.length);
  const [beforeHash, hash = ''] = address.split(/#(.*)/s);
  const [file, query = ''] = beforeHash.split(/\?(.*)/s);
  const asked = file.replace(/^\/+/, '').replace(/^index\.html$/, '');
  return { name: `${asked || 'start'}${query ? `?${query}` : ''}${hash ? `#${hash}` : ''}`, ...pagePath(asked), query, hash };
}

const hashOf = (view) => view.at.map((n) => (Number.isFinite(n) ? n : 'NaN')).join(',');

export function liveViews(specs, { aspect = 1 / ASPECT, ...where } = {}) {
  return resolveViews(specs, { aspect, ...where }).map((view) => ({ name: view.name, scene: view.scene, hash: hashOf(view) }));
}
