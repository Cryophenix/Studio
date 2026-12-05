import { UNSORTED } from '../../engine/catalogue/asset.js';
import { reviewWords } from '../../engine/catalogue/review.js';

const byName = (a, b) => (a.name === UNSORTED) - (b.name === UNSORTED) || a.name.localeCompare(b.name);
const byLabel = (a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id);

export function familyTree(assets) {
  const root = { path: '', name: '', folders: new Map(), assets: [], count: 0 };
  for (const asset of assets) {
    let folder = root;
    folder.count++;
    for (const name of (asset.family || UNSORTED).split('/')) {
      const path = folder.path ? `${folder.path}/${name}` : name;
      if (!folder.folders.has(name)) folder.folders.set(name, { path, name, folders: new Map(), assets: [], count: 0 });
      folder = folder.folders.get(name);
      folder.count++;
    }
    folder.assets.push(asset);
  }
  const settle = (folder) => ({ ...folder, folders: [...folder.folders.values()].sort(byName).map(settle), assets: folder.assets.sort(byLabel) });
  return settle(root);
}

export function ancestorsOf(family) {
  const names = (family || UNSORTED).split('/');
  return names.map((_, i) => names.slice(0, i + 1).join('/'));
}

export function assetTags(asset, listed, hasModel) {
  const tags = [asset.code ? 'code' : hasModel ? 'model' : listed?.status === 'wanted' ? 'wanted' : 'stand-in', ...(asset.tags ?? [])];
  for (const look of listed?.looks ?? []) if (!tags.includes(look)) tags.push(look);
  if (listed?.concept) tags.push('concept');
  if (listed) tags.push(reviewWords(listed.review));
  return tags;
}
