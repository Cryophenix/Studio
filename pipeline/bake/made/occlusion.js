import { runKernel } from '../kernels/kernels.mjs';

const RAYS = 16;
const GOLDEN = 2.399963;
const AROUND = Float32Array.from({ length: RAYS * 3 }, (_, i) => {
  const ray = Math.floor(i / 3), out = Math.sqrt((ray + 0.5) / RAYS), turn = ray * GOLDEN;
  return [out * Math.cos(turn), out * Math.sin(turn), Math.sqrt(1 - out * out)][i % 3];
});
const UNSHADED = new Set(['glass', 'flame']);

export function bakeOcclusion(position, normal, index, groups, reach) {
  const count = position.length / 3, shaded = groups.filter(({ material }) => !UNSHADED.has(material)), open = new Float32Array(count);
  if (!reach || !count) return open.fill(1);
  const triangles = new Uint32Array(shaded.reduce((sum, group) => sum + group.count, 0));
  let at = 0;
  for (const { start, count: corners } of shaded) {
    triangles.set(index.subarray(start, start + corners), at);
    at += corners;
  }
  return runKernel('occlusion', position, normal, count, triangles, at / 3, AROUND, reach, open);
}

function regionsOf({ position, index, groups }, names) {
  const out = new Int32Array(position.length / 3).fill(-1);
  for (const { material, start, count } of groups) for (let k = start, region = names.indexOf(material); k < start + count; k++) out[index[k]] = region;
  return out;
}

export function carriedOcclusion(position, normal, index, groups, finer, reach) {
  const count = position.length / 3, open = new Float32Array(count);
  if (!reach || !count) return open.fill(1);
  const names = [...new Set([...finer.groups, ...groups].map(({ material }) => material))];
  return runKernel('carried', position, normal, regionsOf({ position, index, groups }, names), count, finer.position, finer.normal, regionsOf(finer, names), finer.bare, finer.position.length / 3, reach, open);
}
