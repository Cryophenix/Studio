import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalogueAt } from '../../engine/catalogue/files.mjs';
import { PROJECT } from '../../config.mjs';
import { propsOnDisk, scenesOnDisk } from '../../engine/scene/disk.mjs';
import { clashesIn } from '../../pipeline/probe/clash.mjs';

const BAKED = PROJECT.baked;
const DESIGN = PROJECT.content;
const OUTSIDE = 'outside';
const GROWN = 'nature/vegetation';
const baseId = (id) => id.split('~')[0];

function sourceOf(asset) {
  if (asset.status === 'made') return { source: 'code', made: 'at bake' };
  if (!asset.modelled) return { source: 'stand-in', made: null };
  if (asset.note.model?.parts) return { source: 'code', made: 'parts' };
  if (asset.model.tripo) return { source: 'Tripo', made: null };
  return { source: 'code', made: asset.family?.startsWith(`${GROWN}/`) ? 'grown plant' : 'piece' };
}

function bakedTriangles() {
  const file = join(BAKED, 'models.json');
  if (!existsSync(file)) return new Map();
  const triangles = new Map();
  for (const [id, model] of Object.entries(JSON.parse(readFileSync(file, 'utf8')).models ?? {})) {
    const top = model.triangles?.[0];
    if (Number.isFinite(top)) triangles.set(baseId(id), Math.max(triangles.get(baseId(id)) ?? 0, top));
  }
  return triangles;
}

async function clashingWith(assetAt) {
  const others = new Map();
  const note = (path, other) => {
    if (!assetAt.has(path)) return;
    const id = baseId(assetAt.get(path));
    others.set(id, (others.get(id) ?? new Set()).add(other));
  };
  for (const scene of scenesOnDisk().keys()) {
    for (const { a, b } of (await clashesIn(scene)).clashes) {
      note(a, b);
      note(b, a);
    }
  }
  return new Map([...others].map(([id, paths]) => [id, paths.size]));
}

const tallied = (map) => [...map].map(([where, copies]) => ({ where, copies })).sort((a, b) => b.copies - a.copies || a.where.localeCompare(b.where));

export async function inventory() {
  const catalogue = catalogueAt(DESIGN), triangles = bakedTriangles();
  const seen = new Map(), unlisted = new Map(), assetAt = new Map();
  for (const { scene: name, entry: node, prop } of propsOnDisk()) {
    const id = prop.asset;
    assetAt.set(node.path, id);
    if (!catalogue.get(id)) {
      unlisted.set(id, (unlisted.get(id) ?? 0) + 1);
      continue;
    }
    const entry = seen.get(id) ?? { copies: 0, places: new Map(), rooms: new Map() }, room = node.parent.parent ? node.parent.path : `${name}/${OUTSIDE}`;
    entry.copies++;
    entry.places.set(name, (entry.places.get(name) ?? 0) + 1);
    entry.rooms.set(room, (entry.rooms.get(room) ?? 0) + 1);
    seen.set(id, entry);
  }
  const clashing = await clashingWith(assetAt);
  const props = [...seen].map(([id, entry]) => {
    const asset = catalogue.get(id);
    return {
      id, label: asset.label, family: asset.family ?? 'unsorted', ...sourceOf(asset), review: asset.review,
      copies: entry.copies, places: tallied(entry.places), rooms: tallied(entry.rooms), clashes: clashing.get(id) ?? 0,
      triangles: triangles.get(id) ?? asset.model.triangles ?? null,
    };
  }).sort((a, b) => b.copies - a.copies || a.id.localeCompare(b.id));
  const unused = [...catalogue].filter((asset) => !seen.has(asset.id)).map((asset) => asset.id).sort();
  return { props, unused, unlisted: tallied(unlisted).map(({ where, copies }) => ({ id: where, copies })) };
}
