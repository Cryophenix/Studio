import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BODY } from '../pages/scene/body.js';
import { allCameras, cameraTree, camerasFor, firstScene, nodeAt, sceneOf, slugOf, treeLines } from '../engine/shared/cameras.js';
import { PROJECT, START_PAGE, STUDIO, inProject, studioUrl } from '../config.mjs';
import { writeJsonAtomic } from './atomic.mjs';
import { assetViews } from './inPlace.mjs';
import { SCENES, VIEWS, sceneIds, scenesOnDisk, viewsOnDisk } from '../engine/scene/disk.mjs';
import { cleanPath, sceneIdOf } from '../engine/scene/nodes.js';

export const PAGE_VIEW = 'page:';
const PAGE_HIDDEN_UI = '.app>aside,.app>#tree,.top,#panelToggle,.bar,.tools,.note,.stage .lab,#status,#view .tags{display:none!important}.stage{height:100vh!important}';
export const hiddenUi = (shown) => (shown === true ? '' : typeof shown === 'string' || Array.isArray(shown) ? `${[shown].flat().join(',')}{display:none!important}` : PAGE_HIDDEN_UI);
export const ASSET_VIEW = 'asset:';
export const ASPECT = 0.625;
const SCENES_SAID = inProject(PROJECT, SCENES);
const VIEWS_SAID = inProject(PROJECT, VIEWS);
const EVERY = '/*';

const round = (v) => Math.round(v * 10) / 10;
const heading = (yaw) => (yaw % 360 < 0 ? (yaw % 360) + 360 : yaw % 360);

export function placeNamed(path) {
  const wanted = cleanPath(path), id = sceneIdOf(wanted);
  if (!sceneIds().includes(id)) throw new Error(`no scene "${id}" in ${SCENES_SAID}: ${sceneIds().join(', ') || 'none'}`);
  if (!nodeAt(worldCameras(), wanted)) throw new Error(`no place "${wanted}" in the scene ${id} (studio look --tree ${id})`);
  return wanted;
}

const worldCameras = () => cameraTree({ scenes: new Map([...scenesOnDisk()].map(([id, { scene }]) => [id, scene])), files: viewsOnDisk() });

export function cameraLines(path = '') {
  const found = nodeAt(worldCameras(), path.split('/').map(slugOf).join('/'));
  if (!found) throw new Error(`no place "${path}" in the tree of places`);
  return treeLines(found);
}

export const asLookView = (view, name = view.path ?? view.name) => ({ name, scene: sceneOf(view), node: view.node.path, at: [view.at[0], view.at[1], round(view.z - BODY.eye), heading(view.yaw), view.pitch, ...(view.lens === undefined ? [] : [view.lens])] });

function camerasOfSpec(spec, tree = worldCameras()) {
  if (spec.endsWith(EVERY)) {
    const found = nodeAt(tree, spec.slice(0, -EVERY.length).split('/').map(slugOf).join('/'));
    if (!found) throw new Error(`no place "${spec.slice(0, -EVERY.length)}" in the tree of places`);
    const under = allCameras(found);
    if (!under.length) throw new Error(`no camera is saved under ${found.path || 'the world'}`);
    return under;
  }
  const cameras = camerasFor(tree, spec);
  if (!cameras.length) throw new Error(`no camera "${spec}": not a path or a name of a camera (studio look --tree lists them), not x,y,level,heading,pitch[,lens]`);
  return cameras;
}

export function saveView({ save, numbers, note, replace }) {
  const at = numbers?.split(',').map(Number);
  if (!at || at.length < 5 || at.length > 6 || at.some((n) => !Number.isFinite(n))) throw new Error(`--save "<path>" takes x,y,level,heading,pitch[,lens] as look takes them, got ${numbers ?? 'nothing'}`);
  const parts = save.split('/').map((part) => part.trim()).filter(Boolean);
  const name = parts.pop();
  if (!name || !parts.length) throw new Error('--save needs the path of a place, then the camera\'s name, such as "yard/court/The table"');
  const tree = worldCameras();
  const under = parts.join('/');
  if (!nodeAt(tree, under)) throw new Error(`no place "${under}" to save a camera under: the path of a place of the scenes (studio look --tree), then the camera's name`);
  const file = sceneIdOf(under);
  const path = `${under}/${slugOf(name)}`;
  const holder = allCameras(tree).find((camera) => camera.path === path);
  if (holder && !replace) throw new Error(`a camera ${path} is already in ${VIEWS_SAID}/${holder.file}.json: give another name, or --replace`);
  const [x, y, level, yaw, pitch, lens] = at;
  const view = { name, under, at: [x, y], z: Math.round((level + BODY.eye) * 100) / 100, yaw, pitch, ...(lens !== undefined && { lens }), ...(note && { note }) };
  mkdirSync(VIEWS, { recursive: true });
  const kept = viewsOnDisk()[file] ?? [];
  const slot = holder ? kept.findIndex((camera) => camera.name === holder.name && cleanPath(camera.under ?? '') === holder.under) : -1;
  if (slot >= 0) kept[slot] = view;
  else kept.push(view);
  writeJsonAtomic(join(VIEWS, `${file}.json`), kept);
  return `${holder ? 'replaced' : 'saved'} ${path} in ${VIEWS_SAID}/${file}.json`;
}

function rawView(spec, scene) {
  const numbers = spec.split(',');
  if (numbers.length < 2 || numbers.length > 6 || numbers.some((n) => n !== '' && !Number.isFinite(Number(n)))) return null;
  const place = scene ?? firstScene(sceneIds());
  return { name: spec, scene: sceneIdOf(place), node: place, at: numbers.map((n) => (n === '' ? NaN : Number(n))) };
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
  const page = PROJECT.config.pages[first]?.folder ? PROJECT.config.pages[first] : null;
  if (page) {
    const namesFile = rest.length > 0 && rest.at(-1) !== '';
    const path = `${[inProject(PROJECT, PROJECT.pageFolders[first]), ...rest].filter(Boolean).join('/')}${namesFile ? '' : '/'}`;
    return { path: path === '/' ? '' : path, interface: page.interface ?? false };
  }
  if (!asked || existsSync(join(STUDIO, first))) return { path: `${studioUrl(PROJECT)}${asked || START_PAGE}`, interface: false };
  return { path: asked, interface: false };
}

export function pageView(spec) {
  const address = spec.slice(PAGE_VIEW.length);
  const [beforeHash, hash = ''] = address.split(/#(.*)/s);
  const [file, query = ''] = beforeHash.split(/\?(.*)/s);
  const asked = file.replace(/^\/+/, '').replace(/^index\.html$/, '');
  return { name: `${asked || 'start'}${query ? `?${query}` : ''}${hash ? `#${hash}` : ''}`, ...pagePath(asked), query, hash };
}

export const hashOf = (view) => view.at.map((n) => (Number.isFinite(n) ? n : 'NaN')).join(',');

export const loadedNode = (view, isolate) => (isolate ? view.node ?? view.scene : view.scene);

export function liveViews(specs, { aspect = 1 / ASPECT, isolate = false, ...where } = {}) {
  return resolveViews(specs, { aspect, ...where }).map((view) => ({ name: view.name, scene: view.scene, node: loadedNode(view, isolate), hash: hashOf(view) }));
}
