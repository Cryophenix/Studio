import { slugOf } from '../shared/cameras.js';
import { PROP, SCENE_FORMAT, SCENE_KIND, boxArea, pathOf } from './nodes.js';

export const OLD_FORMAT = 'scene/1';
const AREA = 'area';
const GROUP = 'group';
const GATHERED = ['glows', 'spots'];

const inBox = ([x0, y0, x1, y1], [x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const wordsOf = (slug) => slug.charAt(0).toUpperCase() + slug.slice(1).replace(/-/g, ' ');

function idMaker() {
  const taken = new Map();
  return (parent, wanted, numbered) => {
    const ids = taken.get(parent) ?? new Set();
    taken.set(parent, ids);
    let n = 1, id = numbered ? `${wanted}-1` : wanted;
    while (ids.has(id)) id = `${wanted}-${++n}`;
    ids.add(id);
    return id;
  };
}

export function convertScene(id, old, cameras = []) {
  if (old?.format !== OLD_FORMAT) throw new Error(`format is ${JSON.stringify(old?.format)}, not ${OLD_FORMAT}`);
  if (!old.ground?.box) throw new Error('has no ground box');
  const { format: _format, name, note, ground, areas = [], props = [], ...rest } = old;
  const idOf = idMaker();
  const root = { id, ...(name && { name }), kind: SCENE_KIND, box: ground.box, ...(note && { note }), ...Object.fromEntries(Object.entries(rest).filter(([key]) => !GATHERED.includes(key))) };
  idOf(null, id);
  const places = areas.map((area) => ({ id: idOf(id, slugOf(area.name) || AREA), name: area.name, kind: AREA, parent: id, box: area.box }));
  const holderOf = (at) => places.filter((place) => inBox(place.box, at)).sort((a, b) => boxArea(a.box) - boxArea(b.box))[0] ?? root;
  for (const key of GATHERED) for (const item of old[key] ?? []) (holderOf(item.at)[key] ??= []).push(item);
  const propNodes = props.map(({ asset, at, ...more }) => {
    const holder = holderOf(at), parent = holder === root ? id : pathOf(id, holder.id);
    return { id: idOf(parent, slugOf(asset), true), kind: PROP, parent, asset, at, ...more };
  });
  const groups = [];
  const nodeAt = (parent, child) => [...places, ...groups].find((node) => node.parent === parent && node.id === child);
  const views = cameras.map(({ name: cameraName, under, scene: _scene, ...view }) => {
    let path = id;
    for (const slug of String(under ?? '').split('/').map(slugOf).filter(Boolean)) {
      if (!nodeAt(path, slug)) groups.push({ id: idOf(path, slug), name: wordsOf(slug), kind: GROUP, parent: path });
      path = pathOf(path, slug);
    }
    return { name: cameraName, under: path, ...view };
  });
  const counts = (list) => list.reduce((sum, node) => sum + (node.kind === PROP ? 1 : 0), 0);
  return {
    scene: { format: SCENE_FORMAT, nodes: [root, ...places, ...groups, ...propNodes] },
    views,
    report: {
      before: { props: props.length, areas: areas.length, cameras: cameras.length, glows: old.glows?.length ?? 0, spots: old.spots?.length ?? 0 },
      after: {
        props: counts(propNodes),
        areas: places.length,
        cameras: views.length,
        glows: [root, ...places].reduce((sum, node) => sum + (node.glows?.length ?? 0), 0),
        spots: [root, ...places].reduce((sum, node) => sum + (node.spots?.length ?? 0), 0),
      },
      atRoot: propNodes.filter((node) => node.parent === id).length,
      byPlace: Object.fromEntries(places.map((place) => [place.id, propNodes.filter((node) => node.parent === pathOf(id, place.id)).length])),
      groups: groups.map((group) => pathOf(group.parent, group.id)),
    },
  };
}
