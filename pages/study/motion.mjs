import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Bone, Quaternion, Vector3 } from 'three';
import { PROJECT, inProject, studioUrl } from '../../config.mjs';
import { openGlb } from '../../pipeline/export/glb.mjs';
import { writeModel } from '../../pipeline/rig/gltf.js';
import { derived, joints, localsOf, skeletonOf } from '../../engine/figure/pose.js';
import { figuresOf } from './keys.js';
import { folderOf, readJson, readStage } from './store.mjs';

export const run = promisify(execFile);
export const BODY = 'kit/motions/body-female.glb';
const POSE_FPS = 60;
const NO_SAM = 'SAM 3D Body is not set up: the project config names no study { sam, python, lock, tools }';

let body = null;
export function bodySkeleton() {
  if (body) return body;
  const file = join(PROJECT.content, BODY);
  if (!existsSync(file)) throw new Error(`no ${inProject(PROJECT, file)}: the Studio skeleton's body the poses are made on`);
  const { json } = openGlb(file);
  const bones = json.nodes.map((node) => {
    const bone = new Bone();
    bone.name = node.name;
    if (node.translation) bone.position.fromArray(node.translation);
    if (node.rotation) bone.quaternion.fromArray(node.rotation);
    return bone;
  });
  json.nodes.forEach((node, i) => (node.children ?? []).forEach((child) => bones[i].add(bones[child])));
  const hips = bones.find((bone) => bone.name === 'Hips');
  if (!hips) throw new Error(`${BODY} has no Hips: it is not on the Studio skeleton`);
  const list = [];
  hips.traverse((bone) => list.push(bone));
  const skeleton = skeletonOf(list);
  const top = derived(skeleton).restAt[derived(skeleton).index.get('HeadTop_End') ?? derived(skeleton).index.get('Head')].y;
  body = { skeleton, top };
  return body;
}

export function figureJoints(pose, height) {
  const { skeleton, top } = bodySkeleton();
  const scale = height / top;
  return Object.fromEntries(Object.entries(joints(skeleton, pose)).map(([name, at]) => [name, at.map((v) => v * scale)]));
}

export async function lift({ name, take, id, png, box }) {
  const folder = folderOf(name);
  if (!/^[a-z0-9-]+$/i.test(id ?? '')) throw new Error('a lift names the pose key it is for');
  const { sam, python, lock, threads = 6 } = PROJECT.config.study;
  if (!sam || !python || !lock || !PROJECT.motionTools) throw new Error(NO_SAM);
  const [samDir, samPython, heavyLock] = [sam, python, lock].map((path) => resolve(PROJECT.root, path));
  if (!existsSync(samDir) || !existsSync(samPython)) throw new Error(`SAM 3D Body is not on this machine (looked for ${samDir} and ${samPython}, from study in the project config)`);
  const frames = join(folder, 'frames', take), lifts = join(folder, 'lifts', take);
  for (const sub of [frames, lifts]) mkdirSync(sub, { recursive: true });
  const frame = join(frames, `${id}.png`);
  writeFileSync(frame, Buffer.from(png.replace(/^data:image\/png;base64,/, ''), 'base64'));
  const jointsFile = join(lifts, `${id}.joints.json`);
  const began = Date.now();
  const args = [heavyLock, samPython, join(PROJECT.motionTools, 'sam3d', 'lift.py'), frame, jointsFile, '--turn=0', `--threads=${threads}`];
  if (box) args.push(`--box=${box.map((v) => Math.round(v)).join(',')}`);
  await run('flock', args, { cwd: samDir, env: { ...process.env, CUDA_VISIBLE_DEVICES: '', PYTHONPATH: '.' }, maxBuffer: 64 * 1024 * 1024 });
  const glb = join(lifts, `${id}.glb`);
  await run('node', [join(PROJECT.motionTools, 'joints-to-clip.mjs'), jointsFile, `--out=${glb}`, `--name=pose-${id}`, '--smooth=0'], { cwd: PROJECT.root, maxBuffer: 64 * 1024 * 1024 });
  return { file: `lifts/${take}/${id}.glb`, seconds: Math.round((Date.now() - began) / 1000) };
}

export function poseOfGlb(file) {
  const { skeleton } = bodySkeleton();
  const source = openGlb(file);
  const animation = source.json.animations?.[0];
  if (!animation) throw new Error(`${file} holds no clip`);
  const turns = {};
  let hips = null;
  for (const channel of animation.channels) {
    const name = source.json.nodes[channel.target.node].name.replace(/^mixamorig:?/, '');
    const values = source.read(animation.samplers[channel.sampler].output).values;
    if (channel.target.path === 'rotation') turns[name] = Array.from(values.slice(0, 4));
    if (channel.target.path === 'translation' && name === 'Hips') hips = Array.from(values.slice(0, 3));
  }
  return { hips: hips ?? skeleton.offsets[derived(skeleton).root], turns };
}

function writeKeys(file, poses) {
  const { skeleton } = bodySkeleton();
  const d = derived(skeleton);
  const nodes = skeleton.names.map((name, i) => ({ name, translation: skeleton.offsets[i], rotation: skeleton.rest[i], ...(d.children[i].length ? { children: d.children[i] } : {}) }));
  const times = Float32Array.from(poses.map((_, k) => k + 1));
  const locals = poses.map((pose) => localsOf(skeleton, pose));
  const channels = skeleton.names.map((_, i) => ({ node: i, path: 'rotation', times, values: Float32Array.from(locals.flatMap((each) => each[i].toArray())) }));
  channels.push({ node: d.root, path: 'translation', times, values: Float32Array.from(poses.flatMap((pose) => pose.hips)) });
  writeModel(file, { generator: 'studio study pose save', roots: [d.root], nodes, meshes: [], skins: [], animations: [{ name: 'keys', channels }] });
}

export async function savePoses(name, take, figureId) {
  const folder = folderOf(name);
  const study = readJson(join(folder, 'study.json'), {});
  const figure = figuresOf(study).find((each) => each.id === figureId);
  if (!figure) throw new Error(`${name} has no figure ${figureId} (it has: ${figuresOf(study).map((each) => each.id).join(', ')})`);
  const stage = readStage(folder, take);
  const facts = readJson(join(folder, 'timeline', `${take}.json`), {}).facts;
  if (!facts) throw new Error(`the take's facts are not read yet: studio study show ${name} reads them`);
  const keys = stage.poses.filter((key) => key.figure === figureId).sort((a, b) => a.frame - b.frame);
  if (!keys.length) throw new Error(`${name} / ${take} has no pose key for figure ${figureId}: make them on the page, Stage on`);
  const out = join(folder, 'motion', figureId);
  mkdirSync(out, { recursive: true });
  const { skeleton } = bodySkeleton();
  const hipsWorld = (key) => {
    const facing = ((key.place?.facing ?? 0) * Math.PI) / 180;
    const at = new Vector3(...key.pose.hips).applyQuaternion(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), facing));
    return [at.x + (key.place?.at?.[0] ?? 0), at.y, at.z + (key.place?.at?.[1] ?? 0)];
  };
  writeKeys(join(out, 'keys.glb'), keys.map((key) => key.pose));
  const written = [inProject(PROJECT, join(out, 'keys.glb'))];
  const poses = keys.map((key, k) => ({ from: `keys.glb@${k + 1}`, root: hipsWorld(key).map((v) => Number(v.toFixed(4))), ...(key.place?.facing ? { turn: key.place.facing } : {}) }));
  writeFileSync(join(out, 'poses.json'), `${JSON.stringify({ poses }, null, 1)}\n`);
  written.push(inProject(PROJECT, join(out, 'poses.json')));
  const start = keys[0].frame / facts.fps;
  const seconds = (key) => Number((key.frame / facts.fps - start).toFixed(3));
  const trackName = `${name}-${figureId.toLowerCase()}`;
  const track = {
    name: trackName,
    fps: POSE_FPS,
    duration: seconds(keys.at(-1)),
    path: keys.map((key) => [seconds(key), Number(hipsWorld(key)[0].toFixed(3)), Number(hipsWorld(key)[2].toFixed(3))]),
    keys: keys.map((key, k) => {
      const edge = k === 0 || k === keys.length - 1;
      return { t: seconds(key), from: edge && figure.anchor ? figure.anchor : `poses.glb@${k + 1}` };
    }),
    plants: {},
  };
  const trackFile = existsSync(join(out, 'track.json')) ? 'track.from-page.json' : 'track.json';
  writeFileSync(join(out, trackFile), `${JSON.stringify(track, null, 1)}\n`);
  written.push(inProject(PROJECT, join(out, trackFile)));
  const tools = PROJECT.motionTools;
  if (!tools || !existsSync(join(tools, 'kimodo', 'poses.mjs'))) return { written, note: `poses.glb needs the motion tools folder's kimodo/poses.mjs (study { tools } in the project config), not on this machine`, keys: keys.length, joints: skeleton.names.length };
  await run('node', [join(tools, 'kimodo', 'poses.mjs'), join(out, 'poses.json'), `--out=${join(out, 'poses.glb')}`], { cwd: PROJECT.root, maxBuffer: 64 * 1024 * 1024 });
  written.push(inProject(PROJECT, join(out, 'poses.glb')));
  const moveFolder = inProject(PROJECT, out);
  return { written, keys: keys.length, build: `node ${inProject(PROJECT, join(tools, 'program', 'pose-track.mjs'))} ${moveFolder}/${trackFile} --out=${moveFolder}/${trackName}.glb`, bench: `/${studioUrl(PROJECT)}labs/motion-bench/?key=${moveFolder}/${trackName}.glb` };
}
