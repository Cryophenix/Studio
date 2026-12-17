import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { PROJECT } from '../config.mjs';
import { writeAtomic, writeJsonAtomic } from './atomic.mjs';
import { flag, readCommand } from './cli.mjs';
import { readJson } from './files.mjs';
import { convertScene } from '../engine/scene/convert.mjs';
import { assetSizeOf, checkScenes, isolationOnDisk, sceneOnDisk, sceneText } from '../engine/scene/disk.mjs';
import { checkScene, isProp, levelOf, nameOf } from '../engine/scene/nodes.js';
import { assetAt, modelOf } from '../engine/catalogue/files.mjs';
import { assetIdOf } from '../engine/catalogue/piece.js';
import { codeKindOf } from '../engine/catalogue/source.mjs';
import { checkPlaceGeometry, dataOnDisk, geometryOnDisk } from '../engine/scene/places.mjs';
import { layersOf, trianglesOf } from '../engine/scene/places.js';
import { hitsAlong, hitsNear, setOfSlot, surfacesOf } from '../pipeline/probe/hit.mjs';
import { cameraTree, camerasFor } from '../engine/shared/cameras.js';
import { viewsOnDisk } from '../engine/scene/disk.mjs';
import { EYE_LENS } from '../pages/scene/onfoot.js';
import { PROFILES, pickFeatures } from '../engine/render/features.js';
import { checkProfile } from '../engine/render/switches.js';
import { slotProblems } from '../engine/render/slots.js';

const PICTURE = [1600, 1000];
const REACH = 0.05;
const RAD = Math.PI / 180;

function profileOn(name) {
  if (!PROFILES[name]) throw new Error(`no profile ${name}: ${Object.keys(PROFILES).sort().join(', ')}`);
  const problems = checkProfile(name, PROFILES[name]);
  if (problems.length) throw new Error(`profile ${problems.join('; ')}`);
  const { on } = pickFeatures(PROFILES[name].switches.fx);
  return (id) => on.has(id);
}

const said = (file) => (relative(process.cwd(), file).startsWith('..') ? file : relative(process.cwd(), file));
const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

const SUBS = {
  convert: {
    help: 'scene/1 files to scene/2, once, with their cameras',
    command: {
      name: 'scene convert',
      usage: `usage: studio scene convert <scene file>... [--views <folder>] [--dry-run]
  each scene/1 file rewritten as scene/2 in place: the ground box on the root node, each area a node under it, each prop under the
  smallest area holding it (else the root), glows and spots likewise; its cameras (<views>/<name>.json) get under as a node path`,
      flags: [
        flag('--views <folder>', 'the folder of the cameras (default: views/ beside the scenes folder)'),
        flag('--dry-run', 'prints the counts and writes nothing'),
      ],
      check: (options) => {
        if (!options.args.length) throw new Error('give a scene file');
        return options;
      },
    },
    job: convert,
  },
  check: {
    help: "every scene of the content and its cameras: parents, ids, boxes, sees, cameras, assets",
    command: {
      name: 'scene check',
      usage: `usage: studio scene check [--quiet]
  every scene/2 file of <content>/scenes and its sub-files, the cameras of <content>/views, the place geometry, the slots and swaps: exit 1 on a problem; warnings do not fail`,
      flags: [flag('--quiet', 'prints the problems and the last line only')],
    },
    job: check,
  },
  load: {
    help: 'what the node loader reads and builds for a node path, without drawing',
    command: {
      name: 'scene load',
      usage: `usage: studio scene load <path>... [--props]
  for each node path: the scene files read, the places and props built (the node, everything under it, and the nodes it sees with
  everything under them), the assets fetched and their bytes`,
      flags: [flag('--props', 'lists every prop too')],
      check: (options) => {
        if (!options.args.length) throw new Error('give a node path, such as yard or yard/court');
        return options;
      },
    },
    job: load,
  },
  at: {
    help: 'what stands at a point or under a pixel of a camera, as the inspector (key I) says on a page',
    command: {
      name: 'scene at',
      usage: `usage: studio scene at <node path> (--point x,y,h | --camera <camera> --pixel x,y [--size WxH] [--lens <degrees>]) [--reach <m>] [--through] [--profile <name>] [--json]
  loads the node as a page isolates it (the node, what it sees, the places under them) and reads its props' models and its places' own
  geometry; --point: every prop or place mesh whose surface comes within --reach of that plan point at that height; --pixel: the first
  surface the camera's ray through that pixel of a picture of --size meets (every one with --through); prints its node path, asset,
  family, part, material, slot and the slot's material set (the one --profile swaps to, else the slot's own)`,
      flags: [
        flag('--point <x,y,h>', 'a plan point and its height in metres', { as: (text) => text.split(',').map(Number) }),
        flag('--camera <camera>', 'a camera path or name, as look takes it'),
        flag('--pixel <x,y>', 'a pixel of the picture, from its top left corner', { as: (text) => text.split(',').map(Number) }),
        flag('--size <WxH>', `the picture's size (default ${PICTURE.join('x')})`, { as: (text) => text.split('x').map(Number) }),
        flag('--lens <degrees>', `the camera's vertical field of view (default the camera's own lens, else ${EYE_LENS}, the scene page's walking lens)`, { as: Number }),
        flag('--reach <m>', `how far from the point a surface may be (default ${REACH})`, { as: Number }),
        flag('--through', 'every surface along the ray, not only the first'),
        flag('--profile <name>', 'reads the material set of a slot as that profile draws it'),
        flag('--json', 'as JSON'),
      ],
      check: (options) => {
        if (options.args.length !== 1) throw new Error('give one node path, such as yard/court');
        if (Boolean(options.point) === Boolean(options.camera)) throw new Error('give --point x,y,h or --camera <camera> --pixel x,y');
        if (options.point && (options.point.length !== 3 || options.point.some((v) => !Number.isFinite(v)))) throw new Error('--point is x,y,h');
        if (options.camera && !(options.pixel?.length === 2 && options.pixel.every(Number.isFinite))) throw new Error('--camera needs --pixel x,y');
        return options;
      },
    },
    job: at,
  },
};

function rayOf(camera, [px, py], [width, height], lens) {
  const tall = Math.tan((lens * RAD) / 2), x = (2 * px) / width - 1, y = 1 - (2 * py) / height;
  const local = [x * tall * (width / height), y * tall, -1];
  const pitch = camera.pitch * RAD, heading = -camera.yaw * RAD;
  const tilted = [local[0], local[1] * Math.cos(pitch) - local[2] * Math.sin(pitch), local[1] * Math.sin(pitch) + local[2] * Math.cos(pitch)];
  const turned = [tilted[0] * Math.cos(heading) + tilted[2] * Math.sin(heading), tilted[1], -tilted[0] * Math.sin(heading) + tilted[2] * Math.cos(heading)];
  const length = Math.hypot(...turned);
  return { origin: [camera.at[0], camera.z, camera.at[1]], direction: turned.map((v) => v / length) };
}

function cameraNamed(path, spec) {
  const id = path.split('/')[0];
  const tree = cameraTree({ scenes: { [id]: sceneOnDisk(id).scene }, files: { [id]: viewsOnDisk()[id] ?? [] } });
  const [found] = camerasFor(tree, spec);
  if (!found) throw new Error(`no camera ${spec} in the scene ${id}`);
  return found;
}

const metres = (values) => values.map((v) => v.toFixed(2)).join(', ');

async function at({ args: [path], point, camera: spec, pixel, size = PICTURE, lens, reach = REACH, through, profile, json }) {
  const isOn = profile ? profileOn(profile) : () => false;
  const { isolation, surfaces } = await surfacesOf(path);
  const camera = spec ? cameraNamed(isolation.path, spec) : null;
  const ray = camera && rayOf(camera, pixel, size, lens ?? camera.lens ?? EYE_LENS);
  const found = ray ? hitsAlong(surfaces, ray.origin, ray.direction) : hitsNear(surfaces, [point[0], point[2], point[1]], reach);
  const hits = (ray && !through ? found.slice(0, 1) : found).map(({ surface, distance, point: where }) => {
    const set = setOfSlot(surface.slot, isOn);
    return { kind: surface.kind, node: surface.node, asset: surface.asset, family: surface.family, part: surface.part, material: surface.material, slot: surface.slot, set: set?.set ?? null, swappedBy: set?.by ?? null, at: [where[0], where[2], where[1]], distance, ...(surface.boxOnly && { box: surface.boxOnly }) };
  });
  const asked = ray ? `camera ${camera.path} pixel ${pixel.join(',')} of ${size.join('x')}` : `point ${point.join(',')}`;
  if (json) console.log(JSON.stringify({ node: isolation.path, asked, hits }, null, 1));
  else {
    console.log(`${isolation.path}  ${asked}: ${hits.length ? `${hits.length} hit${hits.length === 1 ? '' : 's'}` : 'nothing there'}  (${surfaces.length} surfaces read)`);
    for (const hit of hits) {
      const what = hit.kind === 'prop' ? `prop ${hit.node}  asset ${hit.asset}${hit.family ? ` (${hit.family})` : ''}` : `place mesh ${hit.node}`;
      const part = hit.box ? `its box (${hit.box})` : `part ${hit.part}  material ${hit.material}`;
      console.log(`  ${what}  ${part}  slot ${hit.slot ?? 'none'}  set ${hit.set ?? 'none'}${hit.swappedBy ? ` (swapped by ${hit.swappedBy})` : ''}  at ${metres(hit.at)}  ${ray ? `${hit.distance.toFixed(2)} m from the eye` : `${hit.distance.toFixed(3)} m away`}`);
    }
  }
  return 0;
}

function convert({ args, views, dryRun }) {
  let failed = 0;
  for (const given of args) {
    const file = resolve(given), id = basename(file, '.json'), scenes = dirname(file);
    const viewsFolder = views ? resolve(views) : join(dirname(scenes), 'views');
    const viewsFile = join(viewsFolder, `${id}.json`);
    try {
      const { scene, views: cameras, report } = convertScene(id, readJson(file), existsSync(viewsFile) ? readJson(viewsFile) : []);
      const { before, after } = report;
      const line = (counts) => `${counts.props} props, ${counts.areas} areas, ${counts.cameras} cameras, ${counts.glows} glows, ${counts.spots} spots`;
      console.log(`${said(file)}\n  before: ${line(before)}\n  after:  ${line(after)}; ${report.atRoot} props under the root, ${Object.entries(report.byPlace).map(([place, n]) => `${place} ${n}`).join(', ') || 'no area'}${report.groups.length ? `\n  made groups for cameras under no area: ${report.groups.join(', ')}` : ''}`);
      if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('the counts differ before and after');
      if (dryRun) continue;
      writeAtomic(file, sceneText(scene));
      if (existsSync(viewsFile) || cameras.length) writeJsonAtomic(viewsFile, cameras);
      const { scene: read, entries } = sceneOnDisk(id, scenes);
      const checked = checkScene(read, entries, { assetSize: assetSizeOf(dirname(scenes)), cameras: cameras.map((camera) => ({ file: id, camera })) });
      for (const problem of checked.problems) console.log(`  problem: ${problem}`);
      console.log(`  written; check: ${checked.problems.length} problems, ${checked.warnings.length} warnings`);
      if (checked.problems.length) failed++;
    } catch (error) {
      console.log(`  ${said(file)}: ${error.message}`);
      failed++;
    }
  }
  return failed ? 1 : 0;
}

async function check({ quiet }) {
  const { problems, warnings, counts } = checkScenes(), own = await checkPlaceGeometry();
  problems.push(...own.problems, ...slotProblems());
  warnings.push(...own.warnings);
  if (!quiet) {
    for (const { id, nodes, props, files, cameras } of counts) console.log(`${id}: ${nodes} nodes (${props} props) in ${files} file${files === 1 ? '' : 's'}, ${cameras} cameras`);
    if (own.counts.places) console.log(`place geometry: ${own.counts.places} places, ${own.counts.meshes} meshes, ${own.counts.triangles} triangles`);
    for (const warning of warnings) console.log(`warning: ${warning}`);
  }
  for (const problem of problems) console.log(`problem: ${problem}`);
  const scenes = counts.length;
  console.log(problems.length ? `scene check: ${problems.length} problems in ${scenes} scenes` : `scene check: ok, ${scenes} scene${scenes === 1 ? '' : 's'}, ${counts.reduce((sum, c) => sum + c.nodes, 0)} nodes, ${counts.reduce((sum, c) => sum + c.cameras, 0)} cameras, ${warnings.length} warnings`);
  return problems.length ? 1 : 0;
}

const modelFacts = (id) => {
  const { file, pointer } = modelOf(PROJECT, assetIdOf(id));
  const made = assetAt(PROJECT.content, assetIdOf(id))?.status === 'made';
  return { bytes: file ? statSync(file).size : 0, said: file ? kb(statSync(file).size) : pointer ? 'not fetched (a Git LFS pointer)' : made ? 'made by the bake' : codeKindOf(id) ? 'built by the prop source' : 'no model file' };
};

async function load({ args, props: listProps }) {
  for (const path of args) {
    const { scene, isolation } = isolationOnDisk(path);
    const { places, props, assets, files, tops, box } = isolation;
    const geometry = new Map(), data = new Map();
    for (const place of places) {
      geometry.set(place.path, await geometryOnDisk(place));
      data.set(place.path, await dataOnDisk(place));
    }
    const meshes = [...geometry.values()].flat();
    const bytes = assets.reduce((sum, id) => sum + modelFacts(id).bytes, 0), unfetched = assets.filter((id) => modelFacts(id).said.startsWith('not fetched')).length;
    console.log(`${isolation.path}: ${places.length} places, ${props.length} props, ${assets.length} assets (${kb(bytes)} of models${unfetched ? `, ${unfetched} not fetched` : ''}), ${files.length} scene file${files.length === 1 ? '' : 's'} read${meshes.length ? `, ${meshes.length} meshes of place geometry (${trianglesOf(meshes)} triangles)` : ''}`);
    console.log(`  from: ${tops.map((top) => top.path).join(', ')}${box ? `; ground box ${box.join(', ')}` : ''}`);
    console.log(`  files: ${files.join(', ')}`);
    for (const place of places) {
      const own = place.children.filter(isProp), mine = geometry.get(place.path), named = Object.keys(data.get(place.path));
      const layers = layersOf(mine).map((layer) => {
        const of = mine.filter((mesh) => mesh.layer === layer);
        const notes = [...new Set(of.flatMap((mesh) => [!mesh.solid && 'not solid', !mesh.drawn && 'not drawn', mesh.look && `look ${mesh.look}`, mesh.feature && `feature ${mesh.feature}`, ...Object.keys(mesh.attributes).map((name) => `attribute ${name}`)].filter(Boolean)))];
        return `${layer} ${trianglesOf(of)} triangles${notes.length ? ` (${notes.join(', ')})` : ''} [${[...new Set(of.map((mesh) => mesh.name))].join(', ')}]`;
      });
      console.log(`  ${place.path}  (${place.kind}, ${nameOf(place)})  ${own.length} props${layers.length ? `; layers: ${layers.join('; ')}` : ''}${named.length ? `; data: ${named.join(', ')}` : ''}`);
      if (listProps) for (const prop of own) console.log(`    ${prop.id}  ${prop.written.asset} at ${prop.written.at.join(', ')} level ${levelOf(prop) ?? 0}${prop.written.turn ? ` turn ${prop.written.turn}` : ''}`);
    }
    console.log(`  assets: ${assets.map((id) => `${id} ${modelFacts(id).said}`).join(', ') || 'none'}`);
    if (scene.problems.length) console.log(`  problems: ${scene.problems.join('; ')}`);
  }
  return 0;
}

function usage() {
  const width = Math.max(...Object.keys(SUBS).map((sub) => sub.length));
  return ['usage: studio scene <sub-verb> [arguments]; studio scene <sub-verb> --help prints its flags', ...Object.entries(SUBS).map(([sub, { help }]) => `  ${sub.padEnd(width)}  ${help}`)].join('\n');
}

const [sub, ...rest] = process.argv.slice(2);
if (!sub || ['help', '--help', '-h'].includes(sub)) console.log(usage());
else if (!SUBS[sub]) {
  console.error(`scene: no sub-verb ${sub}\n${usage()}`);
  process.exitCode = 1;
} else {
  try {
    process.exitCode = await SUBS[sub].job(readCommand(SUBS[sub].command, rest));
  } catch (error) {
    console.error(`scene ${sub}: ${error.message}`);
    process.exitCode = 1;
  }
}
