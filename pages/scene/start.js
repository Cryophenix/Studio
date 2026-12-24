import { outUrl } from '../../engine/shared/project.js';
import { openPacked } from './packed.js';

const asked = new URLSearchParams(location.search);

const isJson = (answer) => answer.ok && answer.headers.get('content-type')?.includes('json');
const within = (path, node) => path === node || path.startsWith(`${node}/`);

const answer = await fetch(outUrl('world/places.json'), { cache: 'no-cache' }), packed = Object.entries(isJson(answer) ? await answer.json() : {});
if (!asked.has('node') && packed.length) asked.set('node', packed[0][0].split('/')[0]);
const nodes = [asked.get('node'), ...(asked.get('with')?.split(',') ?? [])], places = packed.filter(([path]) => nodes.some((node) => within(path, node) || within(node, path)));
if (places.length) await openPacked({ shared: outUrl('world/shared.json'), places: places.map(([path, folder]) => ({ path, url: outUrl(`world/${folder}/index.json`) })) }, asked);
else {
  const words = `no packed place at ${asked.get('node') ?? 'this address'}: studio bake packs them`;
  document.getElementById('status').textContent = words;
  console.error(words);
}
