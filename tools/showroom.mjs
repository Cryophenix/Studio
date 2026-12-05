import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from './atomic.mjs';
import { PROJECT, inProject } from '../config.mjs';
import { readCommand } from './cli.mjs';
import { catalogueAt } from '../engine/catalogue/files.mjs';
import { PROP, SCENE_FORMAT, SCENE_KIND, pathOf } from '../engine/scene/nodes.js';
import { sceneText } from '../engine/scene/disk.mjs';
import { slugOf } from '../engine/shared/cameras.js';

const ID = 'showroom';
const GAP = 1.5;
const ROW = 36;
const BETWEEN_AREAS = 8;
const MARGIN = 12;
const FACING_SOUTH = { '+Z': 0, '+X': 90 };
const round = (v) => Math.round(v * 100) / 100;
const words = (slug) => slug.charAt(0).toUpperCase() + slug.slice(1).replace(/-/g, ' ');

function areaOf(name, assets, top) {
  const parent = pathOf(ID, name), props = [], counts = new Map();
  let x = 0, y = top, rowDeep = 0, widest = 0;
  for (const asset of assets) {
    const [length, depth] = asset.box, turned = FACING_SOUTH[asset.model.front] === 90, wide = turned ? depth : length, deep = turned ? length : depth;
    if (x > 0 && x + wide > ROW) {
      y += rowDeep + GAP;
      x = 0;
      rowDeep = 0;
    }
    const slug = slugOf(asset.id), n = (counts.get(slug) ?? 0) + 1;
    counts.set(slug, n);
    props.push({ id: `${slug}-${n}`, kind: PROP, parent, asset: asset.id, at: [round(x + wide / 2), round(y + deep / 2)], turn: FACING_SOUTH[asset.model.front] ?? 0 });
    x += wide + GAP;
    widest = Math.max(widest, x - GAP);
    rowDeep = Math.max(rowDeep, deep);
  }
  return { area: { id: name, name: words(name), kind: 'area', parent: ID, box: [0, round(top), round(widest), round(y + rowDeep)] }, props, bottom: round(y + rowDeep) };
}

export function showroom(catalogue) {
  const shown = [...catalogue].filter((asset) => asset.box && (asset.modelled || asset.status === 'made'));
  const families = [...new Set(shown.map((asset) => slugOf(asset.family?.split('/')[0] ?? 'unsorted')))].sort();
  const areas = [], props = [];
  let top = 0;
  for (const family of families) {
    const assets = shown.filter((asset) => slugOf(asset.family?.split('/')[0] ?? 'unsorted') === family).sort((a, b) => (a.family ?? '').localeCompare(b.family ?? '') || a.id.localeCompare(b.id));
    const laid = areaOf(family, assets, top);
    areas.push(laid.area);
    props.push(...laid.props);
    top = round(laid.bottom + BETWEEN_AREAS);
  }
  const east = Math.max(...areas.map((area) => area.box[2]));
  const root = {
    id: ID,
    name: 'Showroom',
    kind: SCENE_KIND,
    box: [-MARGIN, -MARGIN, round(east + MARGIN), round(top - BETWEEN_AREAS + MARGIN)],
    note: 'Every modelled prop of the catalogue, by family; remade by studio showroom, never by hand',
  };
  return { format: SCENE_FORMAT, nodes: [root, ...areas, ...props] };
}

readCommand({ name: 'showroom', usage: 'usage: studio showroom\n  lays every modelled prop of the catalogue out by family into <content>/scenes/showroom.json, one area node per family' });
const file = join(PROJECT.content, 'scenes', `${ID}.json`);
const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).nodes ?? [] : [];
const pathOfNode = (node) => pathOf(node.parent, node.id);
const kept = new Map(before.map((node) => [pathOfNode(node), node]));
const laid = showroom(catalogueAt(PROJECT.content));
const scene = { ...laid, nodes: laid.nodes.map((node) => ({ ...kept.get(pathOfNode(node)), ...node })) };
writeAtomic(file, sceneText(scene));
console.log(`showroom: ${scene.nodes.filter((node) => node.kind === PROP).length} props in ${scene.nodes.filter((node) => node.kind === 'area').length} areas -> ${inProject(PROJECT, file)}`);
