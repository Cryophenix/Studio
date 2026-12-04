import places from 'virtual:studio-places';

const STUDIO_URL = new URL('../', import.meta.url);

export const PLACES = places;
export const projectUrl = (path) => new URL(`${places.root ? `${places.root}/` : ''}${path}`, STUDIO_URL).href;
export const outUrl = (path) => projectUrl(`${places.out}/${path}`);
