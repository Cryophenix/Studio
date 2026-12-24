import { Catalogue } from './asset.js';

const HERE = import.meta.url;
const API = new URL('../../api/props/', HERE);

export const designFile = (path) => new URL(`file/${path}`, API).href;
export const fetchSceneFile = (file) => fetch(designFile(`scenes/${file}`), { cache: 'no-cache' }).then((response) => (response.ok ? response.json() : null)).catch(() => null);
export const deskUrl = (path) => new URL(path, API).href;
export const bakedUrl = (name) => new URL(`baked/${name}`, API).href;

const REGIONS = bakedUrl('regions.json');

export async function readListing({ cuts = 'baked' } = {}) {
  const [response, regions] = await Promise.all([fetch(deskUrl('listing')), fetch(REGIONS, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))]);
  if (!response.ok) throw new Error(`listing: HTTP ${response.status}`);
  const listing = await response.json();
  return { ...listing, catalogue: new Catalogue(listing.notes, listing.unreadable ?? [], cuts === 'written' ? listing.regions ?? {} : regions) };
}

let first = null;

export function catalogue() {
  first ??= readListing().then(({ catalogue: read }) => read, (error) => {
    console.warn('no catalogue listing: every asset is drawn as its stand-in', error);
    return new Catalogue();
  });
  return first;
}
