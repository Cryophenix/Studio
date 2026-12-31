import { problem } from '../shared/problems.js';
import { Catalogue } from './asset.js';

const HERE = import.meta.url;
const API = new URL('../../api/props/', HERE);

export const designFile = (path) => new URL(`file/${path}`, API).href;
export const fetchSceneFile = (file) => fetch(designFile(`scenes/${file}`), { cache: 'no-cache' }).then((response) => (response.ok ? response.json() : null)).catch(() => null);
export const deskUrl = (path) => new URL(path, API).href;
export const bakedUrl = (name) => new URL(`baked/${name}`, API).href;

export const readBaked = (name) => fetch(bakedUrl(name), { cache: 'no-store' }).then((response) => {
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response.json();
}).catch((error) => {
  problem('Baked files are missing: stop the dev server and start it again, it bakes them first', error);
  return {};
});

let models = null;
export const bakedModels = () => (models ??= readBaked('models.json').then((listing) => listing.models ?? {}));

export async function readListing({ cuts = 'baked' } = {}) {
  const [response, regions] = await Promise.all([fetch(deskUrl('listing')), readBaked('regions.json')]);
  if (!response.ok) throw new Error(`listing: HTTP ${response.status}`);
  const listing = await response.json();
  return { ...listing, catalogue: new Catalogue(listing.notes, listing.unreadable ?? [], cuts === 'written' ? listing.regions ?? {} : regions) };
}

let first = null;

export function catalogue() {
  first ??= readListing().then(({ catalogue: read }) => read, (error) => {
    problem('The catalogue did not load: every model is drawn as a plain box', error);
    return new Catalogue();
  });
  return first;
}
