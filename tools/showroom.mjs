import { join } from 'node:path';
import { writeJsonAtomic } from './atomic.mjs';
import { PROJECT, inProject } from '../config.mjs';
import { readCommand } from './cli.mjs';
import { catalogueAt } from '../catalogue/files.mjs';
import { SCENE_FORMAT } from '../catalogue/index.js';

const ID = 'showroom';
const GAP = 1.5;
const ROW = 36;
const BETWEEN_AREAS = 8;
const MARGIN = 12;
const FACING_SOUTH = { '+Z': 0, '+X': 90 };
const round = (v) => Math.round(v * 100) / 100;
const words = (slug) => slug.charAt(0).toUpperCase() + slug.slice(1).replace(/-/g, ' ');

function areaOf(name, assets, top) {
  const props = [];
  let x = 0, y = top, rowDeep = 0, widest = 0;
  for (const asset of assets) {
    const [length, depth] = asset.box, turned = FACING_SOUTH[asset.model.front] === 90, wide = turned ? depth : length, deep = turned ? length : depth;
    if (x > 0 && x + wide > ROW) {
      y += rowDeep + GAP;
      x = 0;
      rowDeep = 0;
    }
    props.push({ asset: asset.id, at: [round(x + wide / 2), round(y + deep / 2)], turn: FACING_SOUTH[asset.model.front] ?? 0 });
    x += wide + GAP;
    widest = Math.max(widest, x - GAP);
    rowDeep = Math.max(rowDeep, deep);
  }
  return { area: { name: words(name), box: [0, round(top), round(widest), round(y + rowDeep)] }, props, bottom: round(y + rowDeep) };
}

export function showroom(catalogue) {
  const shown = [...catalogue].filter((asset) => asset.box && (asset.modelled || asset.status === 'made'));
  const families = [...new Set(shown.map((asset) => asset.family?.split('/')[0] ?? 'unsorted'))].sort();
  const areas = [], props = [];
  let top = 0;
  for (const family of families) {
    const assets = shown.filter((asset) => (asset.family?.split('/')[0] ?? 'unsorted') === family).sort((a, b) => (a.family ?? '').localeCompare(b.family ?? '') || a.id.localeCompare(b.id));
    const laid = areaOf(family, assets, top);
    areas.push(laid.area);
    props.push(...laid.props);
    top = round(laid.bottom + BETWEEN_AREAS);
  }
  const east = Math.max(...areas.map((area) => area.box[2]));
  return {
    format: SCENE_FORMAT,
    name: 'Showroom',
    note: 'Every modelled prop of the catalogue, by family; remade by studio showroom, never by hand',
    ground: { box: [-MARGIN, -MARGIN, round(east + MARGIN), round(top - BETWEEN_AREAS + MARGIN)] },
    areas,
    props,
  };
}

readCommand({ name: 'showroom', usage: 'usage: studio showroom\n  lays every modelled prop of the catalogue out by family into <content>/scenes/showroom.json' });
const scene = showroom(catalogueAt(PROJECT.content));
const file = join(PROJECT.content, 'scenes', `${ID}.json`);
writeJsonAtomic(file, scene);
console.log(`showroom: ${scene.props.length} props in ${scene.areas.length} areas -> ${inProject(PROJECT, file)}`);
