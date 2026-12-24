#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUDIO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = 'studio.config.mjs';
const PYTHON = process.platform === 'win32' ? 'python' : 'python3';
const DRY_RUN = '--dry-run';
const PASSED_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

const node = (file) => [process.execPath, join(STUDIO, file)];
const python = (file) => [PYTHON, join(STUDIO, file)];

const config = () => import(pathToFileURL(join(STUDIO, 'config.mjs')).href);
const pathsOf = async (root) => (await config()).projectPaths(root);

async function boardArgs(root, rest) {
  const paths = await pathsOf(root);
  const { board } = paths;
  return ['--cards', board.cards, '--out', board.out, '--scene-page', (await config()).devPage(paths, 'pages/scene'), ...(board.later ? ['--later', board.later] : []), ...rest];
}

async function cardArgs(root, rest) {
  return ['--cards', (await pathsOf(root)).board.cards, ...rest];
}

async function wikiArgs(root, rest) {
  const { wiki } = await pathsOf(root);
  if (!existsSync(wiki)) throw new Error(`no wiki folder ${wiki} (wiki: '<folder>' in ${CONFIG})`);
  return ['--wiki', wiki, '--root', root, ...rest];
}

const VERBS = [
  { verb: 'dev', tool: node('vite.mjs'), help: 'the start page and every page with live reload, for people; tools never use it' },
  { verb: 'bake prop', tool: node('tools/bakeProp.mjs'), help: 'one generated model to a light game-ready GLB: welded, cut, maps chosen, textures shrunk, geometry packed' },
  { verb: 'bake', tool: node('pipeline/bake/bake.mjs'), help: "every model's levels of detail and compressed textures into <out>/baked/" },
  { verb: 'world', tool: node('pipeline/world/world.mjs'), help: 'packs places for the scene page into <out>/world/, only what changed: cells, models, materials, pictures' },
  { verb: 'verify', tool: node('tools/verify.mjs'), help: "checks imports, bakes, runs the project's own checks; last line verify: ok" },
  { verb: 'look', tool: node('tools/look.mjs'), help: 'a labelled contact sheet of named views; --tree lists them' },
  { verb: 'mcp', tool: node('tools/mcp.mjs'), help: 'the Studio as an MCP server over stdio: look, cameras, measure, queue (started by Claude Code from .mcp.json, not by hand)' },
  { verb: 'shots serve', tool: node('tools/service.mjs'), help: 'the shot service; --stop stops it' },
  { verb: 'shots gpu', tool: node('tools/shotsGpu.mjs'), help: "which graphics card and renderer the shot service's Chrome reports; --gpu for the card, --dry-run for the command" },
  { verb: 'perf', tool: node('tools/perf.mjs'), help: 'scene views: draws, triangles, script and frame time, still and turning, the arrival or a tour of the place; page: views: frame times, GL counts, GPU time, bench and spend hooks' },
  { verb: 'same', tool: node('tools/same.mjs'), help: 'compares two pictures; exit 1 when they differ; --sheet writes them side by side' },
  { verb: 'sheet', tool: node('tools/sheet.mjs'), help: 'one contact sheet of pictures already taken' },
  { verb: 'prop-shot', tool: node('tools/propShot.mjs'), help: 'a contact sheet of assets from the props page' },
  { verb: 'prop-pictures', tool: node('tools/propPictures.mjs'), help: "the props page's small pictures" },
  { verb: 'scene-pictures', tool: node('tools/scenePictures.mjs'), help: "the scenes page's small pictures: each place from its first camera, each saved camera" },
  { verb: 'scene', tool: node('tools/scene.mjs'), help: 'convert | check | load | at: scene/1 files to scene/2 once, the check of every scene and its cameras, what the node loader builds for a path, what stands at a point or under a pixel' },
  { verb: 'study', tool: node('tools/study.mjs'), help: 'list | new | detect | show | add | set | drop | accept | sheet | shot | camera | pose: studies of recorded takes, their timelines as text, the edits the Study page makes, contact sheets of exact frames, the look command, the camera found from key points or set by hand (camera, camera fit, refit, set, drop), the pose keys and their files for the motion tools' },
  { verb: 'plan', tool: node('tools/plan.mjs'), help: "[<table>] | status | check: what is left to make, table by table, each cell pending, proposed or done; the Overview's grid as text" },
  { verb: 'model-pictures', tool: node('tools/modelPictures.mjs'), help: "the Models page's small pictures: every model the plan names, or every .glb of the content folder when there is no plan; a character standing" },
  { verb: 'showroom', tool: node('tools/showroom.mjs'), help: 'rewrites the showroom scene, every modelled prop by family' },
  { verb: 'inbox', tool: node('tools/inbox.mjs'), help: 'the notes the user sent from the browser; done <id>... removes them' },
  { verb: 'take-download', tool: node('tools/takeDownload.mjs'), help: 'takes a downloaded file out of Downloads for the intake' },
  { verb: 'intake', tool: node('tools/intake.mjs'), help: 'a Tripo model into the content folder, lightened and fitted to its box' },
  { verb: 'regions', tool: node('tools/regions.mjs'), help: 'cuts a model into parts with shared materials, and corrects the cut' },
  { verb: 'before-after', tool: node('tools/beforeAfter.mjs'), help: 'models shot before and after a round of work, on one page' },
  { verb: 'compose', tool: node('tools/compose.mjs'), help: 'builds props made from parts' },
  { verb: 'plants', tool: node('tools/plants.mjs'), help: 'grows plants, then runs the intake' },
  { verb: 'pieces', tool: node('tools/pieces.mjs'), help: 'makes stone pieces, then runs the intake' },
  { verb: 'props', tool: node('tools/props.mjs'), help: 'list | proposals | accept | drop | variant: the assets by tag, proposals settled, variant records' },
  { verb: 'props-pass', tool: node('tools/propsPass.mjs'), help: 'the review pass over every prop' },
  { verb: 'bench', tool: node('tools/bench.mjs'), help: 'rig bench entries shot and measured' },
  { verb: 'picture', tool: node('tools/picture.mjs'), help: 'one paid picture through OpenRouter, when Tripo refuses' },
  { verb: 'pbr', tool: node('tools/pbr.mjs'), help: 'build | set | tint | audit: material maps from a colour picture or a CC0 set, and their audit' },
  { verb: 'audio', tool: node('tools/audio.mjs'), help: 'search | music | voice | effects | add | edit | keep | process | loop | synth | check: sounds into the content folder and its manifest' },
  { verb: 'worktree-ready', tool: node('tools/worktreeReady.mjs'), help: 'brings an agent worktree up to a ref' },
  { verb: 'merge-agent', tool: node('tools/mergeAgent.mjs'), help: "stages an agent's branch as one squashed change and verifies" },
  { verb: 'board', tool: python('tools/board.py'), args: boardArgs, help: 'rebuilds the board page from the cards' },
  { verb: 'card', tool: python('tools/card.py'), args: cardArgs, help: 'new "<title>" --status <s> | log <n> "<text>" | status <n> <s>' },
  { verb: 'wiki', tool: python('tools/wiki.py'), args: wikiArgs, help: "writes the wiki's gathered pages and checks every page" },
  { verb: 'stats', tool: node('tools/stats.mjs'), help: 'hours and tokens per project and kind of work' },
  { verb: 'claude sync', tool: node('tools/claudeSync.mjs'), help: "copies the Studio's agents and skills into the project; --check reports drift" },
  { verb: 'update', tool: node('tools/update.mjs'), help: 'moves studio/ to the newest Studio main, verifies, commits it in the project' },
  { verb: 'export code', tool: node('tools/exportCode.mjs'), help: 'copies Studio code and what it imports into the game; --check reports drift' },
  { verb: 'export ue', tool: node('tools/exportUe.mjs'), help: 'GLBs, or a project builder, to GLBs Unreal imports cleanly (Nanite-ready), with a report line per mesh' },
  { verb: 'probe', tool: node('tools/probe.mjs'), help: 'geometric checks of a model before any picture: floating' },
  { verb: 'shader-patches', tool: node('tools/shaderPatches.mjs'), help: "runs every material and effect shader patch Node can build against three.js's own chunks; exit 1 when a chunk is gone" },
  { verb: 'rig check', tool: node('tools/rigCheck.mjs'), help: 'passes only when each glb is on the Studio skeleton; one line per fault' },
  { verb: 'rig intake', tool: node('tools/rigIntake.mjs'), help: 'a rig of a known family into a character on the Studio skeleton' },
  { verb: 'rig clips', tool: node('tools/rigClips.mjs'), help: "a source rig's clips, once, into clips on the Studio skeleton for one character" },
  { verb: 'rig report', tool: node('tools/rigReport.mjs'), help: "what the Models page shows of a file: its counts, and for a rigged one the rig check, each clip's marks and distances, or the family map that fits and the intake command; --clip one clip's marks, --list the page's file list" },
  { verb: 'rig attach', tool: node('tools/rigAttach.mjs'), help: 'a still model hung on a socket of a character, following it in every clip, in one GLB' },
  { verb: 'export unit', tool: node('tools/exportUnit.mjs'), help: 'a skinned character with chosen clips packed for a game: keys resampled and quantised, meshopt, textures capped, a size report' },
  { verb: 'rig chains', tool: node('tools/rigChains.mjs'), help: 'tail, hair, coat and sleeve chains added to a character from a short JSON' },
  { verb: 'marks', tool: node('tools/marks.mjs'), help: "each clip's blows, plants, travel, loop, holds and twos into <clip>.marks.json" },
  { verb: 'clips', tool: node('tools/clips.mjs'), help: 'list | merge | distance | teardown: an index of clips, clips into one file, which clip can follow which, the timing figures of one clip' },
  { verb: 'fx list', tool: node('tools/fx.mjs'), args: async (root, rest) => ['list', ...rest], help: "every feature, effect and profile, the Studio's and the project's, and the problems of their notes" },
  { verb: 'collection', tool: node('tools/collection.mjs'), help: 'list | set | add | remove | drop: the collections of scenes, models, vfx and motions the pages filter by' },
  { verb: 'vfx', tool: node('tools/vfx.mjs'), help: 'VFX on the neutral stage: list; strip (pictures over time with their numbers, a sweep of one setting, the replay proof, a video); budget (peaks against a kept file, a rise fails)' },
  { verb: 'lab serve', tool: node('tools/labServe.mjs'), help: "one lab of <content>/labs/ on a server of its own, on the port given as PORT; the Studio's page starts it when the lab is opened" },
  { verb: 'lab', tool: node('tools/lab.mjs'), help: 'new | list: an isolated look lab with its brief, the effects contract and its page; the labs and their kept sets' },
  { verb: 'motion graph', tool: node('tools/motionGraph.mjs'), help: 'check | case: a graph of states checked (clips, reach, every blend through the pop test), one of its cases printed as a sequence' },
  { verb: 'motion audit', tool: node('tools/motionAudit.mjs'), help: 'plays a sequence of clips through its blends; exit 1 when a change pops' },
];

function helpText() {
  const width = Math.max(...VERBS.map(({ verb }) => verb.length));
  return [
    `usage: node studio/bin/studio.mjs [${DRY_RUN}] <verb> [arguments]`,
    `  ${DRY_RUN} prints the command, its folder and STUDIO_PROJECT instead of running it; <verb> --help prints the tool's own flags`,
    '',
    ...VERBS.map(({ verb, tool, help }) => `  ${verb.padEnd(width)}  ${tool ? help : `${help} (not built yet)`}`),
  ].join('\n');
}

const shown = (word) => (/[\s"']/.test(word) ? JSON.stringify(word) : word);

async function main(argv) {
  const dryRun = argv[0] === DRY_RUN;
  const words = dryRun ? argv.slice(1) : argv;
  if (!words.length || ['help', '--help', '-h'].includes(words[0])) {
    console.log(helpText());
    return 0;
  }
  const entry = VERBS.find(({ verb }) => verb === words.slice(0, verb.split(' ').length).join(' '));
  if (!entry) {
    console.error(`studio: no verb ${words[0]}\n\n${helpText()}`);
    return 1;
  }
  if (!entry.tool) {
    console.error(`studio: ${entry.verb} is not built yet`);
    return 1;
  }
  const root = (await config()).projectRoot();
  const rest = words.slice(entry.verb.split(' ').length);
  const [command, ...toolArgs] = entry.tool;
  const args = [...toolArgs, ...(entry.args ? await entry.args(root, rest) : rest)];
  const cwd = entry.cwd ?? process.cwd();
  const env = { ...process.env, STUDIO_PROJECT: root };
  if (dryRun) {
    console.log([`STUDIO_PROJECT=${root}`, `cwd ${cwd}`, [command, ...args].map(shown).join(' ')].join('\n'));
    return 0;
  }
  const child = spawn(command, args, { cwd, env, stdio: 'inherit' });
  for (const signal of PASSED_SIGNALS) process.on(signal, () => child.kill(signal));
  return new Promise((done, fail) => {
    child.on('error', fail);
    child.on('exit', (code) => done(code ?? 1));
  });
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`studio: ${error.message}`);
  process.exitCode = 1;
}
