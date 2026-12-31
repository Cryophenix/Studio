import { outUrl } from '../../engine/shared/project.js';
import { openPacked } from './packed.js';

const asked = new URLSearchParams(location.search);

const isJson = (answer) => answer.ok && answer.headers.get('content-type')?.includes('json');
const within = (path, node) => path === node || path.startsWith(`${node}/`);

const answer = await fetch(outUrl('world/places.json'), { cache: 'no-cache' }), packed = Object.entries(isJson(answer) ? await answer.json() : {});
if (!asked.has('node') && packed.length) asked.set('node', packed[0][0].split('/')[0]);
const nodes = [asked.get('node'), ...(asked.get('with')?.split(',').filter(Boolean) ?? [])], placesAt = (node) => (node ? packed.filter(([path]) => within(path, node) || within(node, path)) : []);
const unknown = nodes.filter((node) => !placesAt(node).length);
if (!unknown.length) {
  const places = new Map(nodes.flatMap(placesAt));
  await openPacked({ shared: outUrl('world/shared.json'), places: [...places].map(([path, folder]) => ({ path, url: outUrl(`world/${folder}/index.json`) })) }, asked);
} else {
  const words = packed.length ? unknown.map((node) => {
    const [name] = node.split('/').reverse(), near = packed.map(([path]) => path).filter((path) => path.split('/').includes(name));
    return `no place is called ${node}${near.length ? `; its whole path is ${near.join(' or ')}` : `; the places are ${packed.map(([path]) => path).join(', ')}`}`;
  }).join('. ') : 'no place is packed: studio bake packs them';
  window.trouble.ready();
  window.trouble.tell('This place cannot be opened', words);
  console.error(words);
}
