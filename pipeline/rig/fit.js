import { FAMILIES, decide, mapOf, normal, problems, skeleton } from './contract.js';
import { bonesOf, withParents } from './source.js';

const SHOWN = 6;
export const HUMANOID_REQUIRED = 10;
const required = skeleton.bones.filter((bone) => bone.required).map((bone) => bone.name);

function tryFamily(family, bones, generator) {
  const map = mapOf(family);
  const own = withParents(map, bones.map((bone) => ({ ...bone })));
  const stripped = new Set(own.map((bone) => normal(bone.name)).map((name) => (map.test.prefix ? name.replace(map.test.prefix, '') : name)));
  const kinds = decide(map, own);
  const { out, sourceOf } = problems(map, own, kinds);
  const count = (kind) => [...kinds.values()].filter((result) => result.kind === kind).length;
  return {
    family,
    generator: !map.test.generator || map.test.generator.test(generator ?? ''),
    detected: map.detect.bones.every((name) => stripped.has(name)),
    body: sourceOf.size,
    required: required.filter((name) => sourceOf.has(name)).length,
    folded: count('fold'),
    extra: count('extra'),
    sockets: count('socket'),
    refused: count('refused'),
    faults: out.length,
    first: out.slice(0, SHOWN),
  };
}

export function fitOf(json) {
  const { bones } = bonesOf(json);
  const generator = json.asset?.generator;
  const families = FAMILIES.map((family) => tryFamily(family, bones, generator));
  const chosen = families.find((one) => one.generator && one.detected) ?? null;
  const closest = [...families].sort((a, b) => a.faults - b.faults || b.body - a.body)[0];
  const humanoid = families.some((one) => one.required >= HUMANOID_REQUIRED);
  return { bones: bones.length, humanoid, chosen: chosen?.family ?? null, clean: Boolean(chosen && !chosen.faults), closest: closest.family, families };
}

export function intakeCommand(file, fit, { clips, studio = 'node studio/bin/studio.mjs' }) {
  if (!fit.humanoid) return null;
  const family = fit.chosen ?? fit.closest;
  const out = file.replace(/(\.glb)?$/i, '.studio.glb');
  const height = mapOf(family).traps.includes('height_normalised') ? ' --height <metres>' : '';
  return `${studio} rig intake ${file} --out ${out}${fit.chosen ? '' : ` --family ${family}`}${height}${clips ? ' --keep-clips' : ''}`;
}
