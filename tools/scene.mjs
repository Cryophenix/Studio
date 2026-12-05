import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { PROJECT } from '../config.mjs';
import { writeAtomic, writeJsonAtomic } from './atomic.mjs';
import { flag, readCommand } from './cli.mjs';
import { readJson } from './files.mjs';
import { convertScene } from '../scene/convert.mjs';
import { assetSizeOf, checkScenes, isolationOnDisk, sceneOnDisk, sceneText } from '../scene/disk.mjs';
import { checkScene, isProp, levelOf, nameOf } from '../scene/nodes.js';
import { assetAt, modelOf } from '../catalogue/files.mjs';
import { assetIdOf } from '../catalogue/piece.js';
import { codeKindOf } from '../catalogue/source.mjs';
import { checkPlaceGeometry, dataOnDisk, geometryOnDisk } from '../scene/places.mjs';
import { layersOf, trianglesOf } from '../scene/places.js';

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
  every scene/2 file of <content>/scenes and its sub-files, and the cameras of <content>/views: exit 1 on a problem; warnings do not fail`,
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
};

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
  problems.push(...own.problems);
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
