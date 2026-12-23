import { outUrl } from '../../engine/shared/project.js';

const asked = new URLSearchParams(location.search);
const PACKED = 'play';

const isJson = (answer) => answer.ok && answer.headers.get('content-type')?.includes('json');

async function packOf(node) {
  const answer = await fetch(outUrl('world/places.json'), { cache: 'no-cache' }), places = isJson(answer) ? await answer.json() : {}, parts = node.split('/');
  const path = parts.map((_, k) => parts.slice(0, parts.length - k).join('/')).find((name) => places[name]);
  if (!path) return null;
  const { folder, place } = places[path], url = outUrl(`world/${folder}/index.json`);
  return { url, found: await fetch(url), covers: Object.keys(places).filter((name) => places[name].place === place) };
}

const node = asked.get('node'), packed = node && (asked.get('profile') ?? PACKED) === PACKED && !asked.has('perf') ? await packOf(node) : null;
if (packed) await (await import('./packed.js')).openPacked(packed, asked);
else await import('./live.js');
