import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { checkoutFile } from '../../tools/files.mjs';
import { readJsonFiles } from '../../tools/atomic.mjs';

const PLAIN = [1, 1, 1];

export function openSets(paths) {
  const listing = JSON.parse(readFileSync(join(paths.baked, 'textures.json'), 'utf8')), materials = join(paths.content, 'materials'), sets = new Map();
  const { read } = existsSync(materials) ? readJsonFiles(materials, readdirSync(materials).filter((name) => name.endsWith('.json')).sort()) : { read: {} };
  for (const [id, note] of Object.entries(read)) {
    const entries = { colour: listing.materials[`${id}.png`], normal: note.normal && listing.materials[note.normal], orm: note.orm && listing.materials[note.orm] };
    if (!entries.colour) continue;
    const [width, height] = entries.colour.size, wide = note.tile || 1;
    sets.set(id, { tile: [wide, (wide * height) / width], veins: note.veins ?? 1, slide: note.slide, mean: entries.colour.mean, ormMean: entries.orm?.mean ?? PLAIN, files: Object.fromEntries(Object.entries({ colour: `${id}.png`, normal: note.normal, orm: note.orm }).filter(([kind]) => entries[kind]).map(([kind, name]) => [kind, { file: checkoutFile(relative(paths.root, join(materials, name))), print: entries[kind].file }])) });
  }

  return {
    notes: sets,
    ofImages(json, material) {
      const uriOf = (slot) => slot && json.images[json.textures[slot.index].source].uri, { baseColorTexture, metallicRoughnessTexture } = material.pbrMetallicRoughness ?? {};
      const uris = { colour: uriOf(baseColorTexture), normal: uriOf(material.normalTexture), orm: uriOf(metallicRoughnessTexture) };
      if (!uris.colour) return null;
      const id = `image/${uris.colour.split('.')[1]}`;
      if (!sets.has(id)) sets.set(id, { tile: [1, 1], veins: 1, cut: material.alphaMode === 'MASK', mean: listing.images[uris.colour]?.mean ?? PLAIN, ormMean: listing.images[uris.orm]?.mean ?? PLAIN, files: Object.fromEntries(Object.entries(uris).filter(([, uri]) => uri).map(([kind, uri]) => [kind, { file: join(paths.baked, uri), print: uri }])) });
      return id;
    },
  };
}
