import places from 'virtual:studio-places';

const HERE = import.meta.url;
const STUDIO_URL = new URL('../../', HERE);

export const PLACES = places;
export const projectUrl = (path) => new URL(`${places.root ? `${places.root}/` : ''}${path}`, STUDIO_URL).href;
export const outUrl = (path) => projectUrl(`${places.out}/${path}`);
