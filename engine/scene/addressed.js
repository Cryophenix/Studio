import SCENE_FILES from 'virtual:studio-lazy/{content}/scenes/*.json';
import VIEW_FILES from 'virtual:studio-files/{content}/views/*.json';
import { openAddressed } from './address.js';
import { catalogue, fetchSceneFile } from '../catalogue/listing.js';
import { assetIdOf } from '../catalogue/piece.js';

const nameOf = (file) => file.split('/').pop().slice(0, -'.json'.length);
const byName = (files) => Object.fromEntries(Object.entries(files).map(([file, json]) => [nameOf(file), json]));

export const SCENE_IDS = Object.keys(byName(SCENE_FILES));
export const VIEWS = byName(VIEW_FILES);

export async function openAddressedPlace(query, { anyScene = false } = {}) {
  const known = await catalogue();
  return openAddressed(query, { sceneIds: anyScene ? SCENE_IDS : [], read: fetchSceneFile, views: VIEWS, sizeOf: (id) => known.get(assetIdOf(id))?.box ?? null });
}
