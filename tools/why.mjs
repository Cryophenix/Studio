import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Scene } from 'three';
import { PROJECT } from '../config.mjs';
import { gltfLoader } from '../engine/shared/gltf.js';
import { blamePose, measurePose } from '../labs/rig-bench/measure.js';
import { motionSource } from '../labs/rig-bench/follow.js';
import { MOVES, pose, stand } from '../labs/rig-bench/stand.js';

export const LAB = PROJECT.benchFolder;
export const NO_LAB = 'the project config names no bench { folder }: the rig bench has no entries here';
const MOTIONS = join(PROJECT.content, 'kit', 'motions');
const SHOWN = 6;
const GLB_JSON = 0x4e4f534a;

function withoutPictures(file) {
  const glb = readFileSync(file);
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
  for (const key of ['images', 'textures', 'samplers']) delete json[key];
  for (const material of json.materials ?? []) {
    for (const key of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete material[key];
    for (const key of ['baseColorTexture', 'metallicRoughnessTexture']) delete material.pbrMetallicRoughness?.[key];
  }
  const text = Buffer.from(JSON.stringify(json));
  const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = glb.subarray(20 + jsonLength);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(glb.readUInt32LE(0), 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + padded.length + rest.length, 8);
  head.writeUInt32LE(padded.length, 12);
  head.writeUInt32LE(GLB_JSON, 16);
  return Buffer.concat([head, padded, rest]);
}

const load = (file) => new Promise((done, failed) => {
  const glb = withoutPictures(file);
  gltfLoader().parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '', done, failed);
});

async function motionsFor(name) {
  const body = await load(join(MOTIONS, `${name}.glb`));
  const extra = await Promise.all(readdirSync(MOTIONS).filter((file) => file.endsWith('.glb') && !file.startsWith('body-')).map((file) => load(join(MOTIONS, file))));
  return motionSource(body.scene, [...body.animations, ...extra.flatMap((each) => each.animations)]);
}

export async function why(id, moves) {
  if (!LAB) throw new Error(NO_LAB);
  const entry = JSON.parse(readFileSync(join(LAB, 'entries', `${id}.json`), 'utf8'));
  if (!entry.rigged) throw new Error(`${id} has no rigged file: --why reads rigged entries only`);
  const model = await load(join(LAB, 'rigged', entry.rigged));
  const bench = stand(entry, model.scene, await motionsFor(entry.motions ?? 'body-female'), new Scene());
  console.log(`${id}${bench.rig.unmapped.length ? ` (unmapped: ${bench.rig.unmapped.join(' ')})` : ''}`);
  for (const move of moves) {
    const clip = MOVES[move]?.clip;
    if (clip && !bench.source.clips.some((each) => each.name === clip)) {
      console.log(`  ${move.padEnd(6)} skipped: the kit motions have no clip ${clip}`);
      continue;
    }
    pose(bench, move);
    const measured = measurePose(bench.meshes, bench.rest);
    const blame = blamePose(bench.meshes, bench.rest);
    const stretched = blame.stretched.slice(0, SHOWN).map(({ bone, share }) => `${bone} ${(share * 100).toFixed(2)}`).join(', ');
    const under = blame.under.slice(0, SHOWN).map(({ bone, lowest }) => `${bone} ${(lowest * 100).toFixed(1)} cm`).join(', ');
    console.log(`  ${move.padEnd(6)} ${(measured.stretchedShare * 100).toFixed(2)} % x${measured.worstStretch}, lowest ${(measured.lowest * 100).toFixed(1)} cm`);
    console.log(`         stretched, by the bone that holds it (% of the surface): ${stretched || 'nothing'}`);
    console.log(`         under the floor: ${under || 'nothing'}`);
  }
}
