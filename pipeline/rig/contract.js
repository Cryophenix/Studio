import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const FAMILIES = ['tripo', 'mixamo', 'bip001', 'unreal', 'rigify', 'quaternius'];
export const EXACT = new Set(['LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg']);
export const INSERTABLE = new Set(['Spine', 'Spine1', 'Spine2', 'Neck']);

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

export const skeleton = readJson(join(HERE, 'skeleton.json'));
export const body = new Map(skeleton.bones.map((bone) => [bone.name, bone]));
export const children = new Map(skeleton.bones.map((bone) => [bone.name, skeleton.bones.filter((other) => other.parent === bone.name).map((other) => other.name)]));

const maps = new Map();
export function mapOf(family) {
  if (!FAMILIES.includes(family)) throw new Error(`no family "${family}" (${FAMILIES.join(', ')})`);
  if (!maps.has(family)) {
    const map = readJson(join(HERE, 'maps', `${family}.json`));
    map.test = {
      prefix: map.prefix ? new RegExp(map.prefix) : null,
      fold: map.fold.map((pattern) => new RegExp(pattern)),
      drop: map.drop.map((pattern) => new RegExp(pattern)),
      extras: map.extras.map((pattern) => new RegExp(pattern)),
      generator: map.detect.generator ? new RegExp(map.detect.generator) : null,
    };
    maps.set(family, map);
  }
  return maps.get(family);
}

export const normal = (name) => (name ?? '').replace(/[.:/[\]]/g, '').replace(/\s+/g, '_');
const stripped = (map, name) => (map.test.prefix ? name.replace(map.test.prefix, '') : name);

const tagOf = (text) => {
  let hash = 0x811c9dc5;
  for (const character of text) hash = Math.imul(hash ^ character.codePointAt(0), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, '0').slice(0, 6);
};

export function studioName(name) {
  const plain = normal(name).normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const kept = plain.replace(/[^A-Za-z0-9_-]+/g, '_');
  const safe = kept === plain ? kept : [kept.replace(/_{2,}/g, '_').replace(/^_+|_+$/g, ''), tagOf(name)].filter(Boolean).join('_');
  return /^[A-Za-z]/.test(safe) ? safe : `x${safe}`;
}

export function uniqueNames(names, taken = new Set()) {
  const used = new Set(taken);
  return names.map((name) => {
    let out = name;
    for (let k = 2; used.has(out); k++) out = `${name}_${k}`;
    used.add(out);
    return out;
  });
}

export function detect(names, generator) {
  const normals = names.map(normal);
  for (const family of FAMILIES) {
    const map = mapOf(family);
    if (map.test.generator && !map.test.generator.test(generator ?? '')) continue;
    const have = new Set(normals.map((name) => stripped(map, name)));
    if (map.detect.bones.every((name) => have.has(name))) return map;
  }
  return null;
}

export function decide(map, bones) {
  const byIndex = new Map(bones.map((bone) => [bone.index, bone]));
  const parentOf = (bone) => byIndex.get(bone.parent);
  const kinds = new Map();
  const isLeaf = (bone) => !bones.some((other) => other.parent === bone.index);
  const kindOf = (bone) => {
    if (kinds.has(bone.index)) return kinds.get(bone.index);
    const name = normal(bone.name);
    let result;
    if (map.sockets[name]) result = { kind: 'socket', to: map.sockets[name] };
    else if (map.bones[stripped(map, name)]) result = { kind: 'body', to: map.bones[stripped(map, name)] };
    else if (map.test.fold.some((pattern) => pattern.test(name))) result = { kind: 'fold' };
    else if (map.test.drop.some((pattern) => pattern.test(name))) result = { kind: 'drop' };
    else if (!bone.joint) result = { kind: isLeaf(bone) && parentOf(bone) && kindOf(parentOf(bone)).kind === 'extra' ? 'extra' : 'helper', to: studioName(bone.name) };
    else if (map.test.extras.some((pattern) => pattern.test(name))) result = { kind: 'extra', to: studioName(bone.name) };
    else result = { kind: 'refused' };
    kinds.set(bone.index, result);
    return result;
  };
  for (const bone of bones) kindOf(bone);
  const hips = bones.find((bone) => kinds.get(bone.index).to === 'Hips');
  if (hips) {
    const under = (bone) => {
      for (let at = bone; at; at = parentOf(at)) if (at === hips) return true;
      return false;
    };
    const above = new Set();
    for (let at = parentOf(hips); at; at = parentOf(at)) above.add(at.index);
    for (const bone of bones) {
      if (above.has(bone.index)) kinds.set(bone.index, { kind: 'above' });
      else if (!under(bone) && !['drop', 'helper'].includes(kinds.get(bone.index).kind)) kinds.set(bone.index, { kind: 'apart' });
    }
  }
  const extras = bones.filter((bone) => kinds.get(bone.index).kind === 'extra' && !body.has(kinds.get(bone.index).to));
  uniqueNames(extras.map((bone) => kinds.get(bone.index).to)).forEach((to, k) => (kinds.get(extras[k].index).to = to));
  const present = () => new Set([...kinds.values()].filter((result) => result.kind === 'body').map((result) => result.to));
  for (let changed = true; changed; ) {
    changed = false;
    const have = present();
    for (const [index, result] of kinds) {
      if (result.kind !== 'body') continue;
      const studio = body.get(result.to);
      if (studio.parent && !have.has(studio.parent) && !studio.required && !INSERTABLE.has(studio.parent)) {
        kinds.set(index, { kind: 'drop', to: result.to, orphan: true });
        changed = true;
      }
    }
  }
  return kinds;
}

export function problems(map, bones, kinds) {
  const out = [];
  const byIndex = new Map(bones.map((bone) => [bone.index, bone]));
  const keptAncestor = (bone) => {
    for (let at = byIndex.get(bone.parent); at; at = byIndex.get(at.parent)) {
      const result = kinds.get(at.index);
      if (['body', 'extra', 'socket'].includes(result.kind)) return { bone: at, result };
    }
    return null;
  };
  const sourceOf = new Map();
  for (const bone of bones) {
    const result = kinds.get(bone.index);
    if (result.kind === 'refused') out.push(`refused: ${bone.name} (no rule of the ${map.family} map takes it)`);
    if (result.kind === 'body') {
      if (sourceOf.has(result.to)) out.push(`two sources for ${result.to}: ${sourceOf.get(result.to).name} and ${bone.name}`);
      else sourceOf.set(result.to, bone);
    }
  }
  const present = new Set(sourceOf.keys());
  const nearestPresent = (name) => {
    for (let at = body.get(name).parent; at; at = body.get(at).parent) if (present.has(at)) return at;
    return null;
  };
  for (const bone of bones) {
    const result = kinds.get(bone.index);
    if (result.kind === 'body') {
      const want = nearestPresent(result.to);
      const got = keptAncestor(bone);
      const gotName = got ? (got.result.kind === 'body' ? got.result.to : got.bone.name) : null;
      if (want !== gotName) out.push(`${result.to} (${bone.name}) hangs on ${gotName ?? 'nothing'}, the skeleton wants ${want ?? 'nothing'}`);
    }
    if (result.kind === 'extra') {
      if (body.has(result.to)) out.push(`extra bone ${bone.name} takes a body bone's name`);
      else if (!new RegExp(skeleton.extras.name).test(result.to)) out.push(`extra bone ${bone.name}: the name ${result.to} breaks the extras rule`);
      if (!keptAncestor(bone)) out.push(`extra bone ${bone.name} hangs on no kept bone`);
    }
    if (result.kind === 'fold' && !keptAncestor(bone)) out.push(`folded bone ${bone.name} has no kept bone above it`);
  }
  for (const studio of skeleton.bones) {
    if (!studio.required || present.has(studio.name) || INSERTABLE.has(studio.name)) continue;
    out.push(`missing required bone ${studio.name}`);
  }
  return { out, sourceOf };
}
