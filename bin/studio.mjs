#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUDIO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = 'studio.config.mjs';
const PYTHON = process.platform === 'win32' ? 'python' : 'python3';
const DRY_RUN = '--dry-run';

const node = (file) => [process.execPath, join(STUDIO, file)];
const python = (file) => [PYTHON, join(STUDIO, file)];

async function configOf(root) {
  const { projectConfig } = await import(pathToFileURL(join(STUDIO, 'config.mjs')).href);
  return projectConfig(root);
}

async function boardArgs(root, rest) {
  const { board = 'board' } = await configOf(root);
  const { cards, out = 'BOARD.md', later } = typeof board === 'string' ? { cards: board } : board;
  return ['--cards', resolve(root, cards), '--out', resolve(root, out), ...(later ? ['--later', resolve(root, later)] : []), ...rest];
}

async function cardArgs(root, rest) {
  const { board = 'board' } = await configOf(root);
  return ['--cards', resolve(root, typeof board === 'string' ? board : board.cards), ...rest];
}

async function wikiArgs(root, rest) {
  const { wiki } = await configOf(root);
  if (!wiki) throw new Error(`${CONFIG} names no wiki folder (wiki: '<folder>')`);
  return ['--wiki', resolve(root, wiki), '--root', root, ...rest];
}

function claudeSyncArgs(root, rest) {
  return rest.includes('--project') || root === STUDIO ? rest : ['--project', root, ...rest];
}

const VERBS = [
  { verb: 'dev', tool: node('node_modules/vite/bin/vite.js'), cwd: STUDIO, args: (root, rest) => ['--open', ...rest], help: 'the start page and every page with live reload, for people; tools never use it' },
  { verb: 'bake', tool: node('bake/bake.mjs'), help: "every model's levels of detail and compressed textures into baked/" },
  { verb: 'verify', tool: node('tools/verify.mjs'), help: "checks imports, bakes, runs the project's own checks; last line verify: ok" },
  { verb: 'look', tool: node('tools/look.mjs'), help: 'a labelled contact sheet of named views; --tree lists them' },
  { verb: 'shots serve', tool: node('tools/service.mjs'), help: 'the shot service; --stop stops it' },
  { verb: 'perf', tool: node('tools/perf.mjs'), help: 'bytes, time to first picture and cost per feature of views' },
  { verb: 'same', tool: node('tools/same.mjs'), help: 'compares two pictures; exit 1 when they differ' },
  { verb: 'prop-shot', tool: node('tools/propShot.mjs'), help: 'a contact sheet of assets from the props page' },
  { verb: 'prop-pictures', tool: node('tools/propPictures.mjs'), help: "the props page's small pictures" },
  { verb: 'showroom', tool: node('tools/showroom.mjs'), help: 'rewrites the showroom scene, every modelled prop by family' },
  { verb: 'inbox', tool: node('tools/inbox.mjs'), help: 'the notes the user sent from the browser; done <id>... removes them' },
  { verb: 'take-download', tool: node('tools/takeDownload.mjs'), help: 'takes a downloaded file out of Downloads for the intake' },
  { verb: 'intake', tool: node('tools/intake.mjs'), help: 'a Tripo model into the content folder, lightened and fitted to its box' },
  { verb: 'regions', tool: node('tools/regions.mjs'), help: 'cuts a model into parts with shared materials, and corrects the cut' },
  { verb: 'before-after', tool: node('tools/beforeAfter.mjs'), help: 'models shot before and after a round of work, on one page' },
  { verb: 'compose', tool: node('tools/compose.mjs'), help: 'builds props made from parts' },
  { verb: 'plants', tool: node('tools/plants.mjs'), help: 'grows plants, then runs the intake' },
  { verb: 'pieces', tool: node('tools/pieces.mjs'), help: 'makes stone pieces, then runs the intake' },
  { verb: 'props-pass', tool: node('tools/propsPass.mjs'), help: 'the review pass over every prop' },
  { verb: 'bench', tool: node('tools/bench.mjs'), help: 'rig bench entries shot and measured' },
  { verb: 'picture', tool: node('tools/picture.mjs'), help: 'one paid picture through OpenRouter, when Tripo refuses' },
  { verb: 'sound', tool: node('tools/sound.mjs'), help: 'the missing sound cues through ElevenLabs (paid)' },
  { verb: 'pbr', tool: node('tools/pbr.mjs'), help: 'build | set | tint | audit: material maps from a colour picture or a CC0 set, and their audit' },
  { verb: 'audio', tool: node('tools/audio.mjs'), help: 'search | music | voice | add | edit | keep | process | loop | synth | check: sounds into the content folder and its manifest' },
  { verb: 'worktree-ready', tool: node('tools/worktreeReady.mjs'), help: 'brings an agent worktree up to a ref' },
  { verb: 'merge-agent', tool: node('tools/mergeAgent.mjs'), help: "merges an agent's branch without committing and verifies" },
  { verb: 'board', tool: python('tools/board.py'), args: boardArgs, help: 'rebuilds the board page from the cards' },
  { verb: 'card', tool: python('tools/card.py'), args: cardArgs, help: 'new "<title>" --status <s> | log <n> "<text>" | status <n> <s>' },
  { verb: 'wiki', tool: python('tools/wiki.py'), args: wikiArgs, help: "writes the wiki's gathered pages and checks every page" },
  { verb: 'stats', tool: node('tools/stats.mjs'), help: 'hours and tokens per project and kind of work' },
  { verb: 'claude sync', tool: node('tools/claudeSync.mjs'), args: claudeSyncArgs, help: "copies the Studio's agents and skills into the project; --check reports drift" },
  { verb: 'update', tool: node('tools/update.mjs'), help: 'moves studio/ to the newest Studio main, verifies, commits it in the project' },
  { verb: 'export code', tool: node('tools/exportCode.mjs'), help: 'copies Studio code and what it imports into the game; --check reports drift' },
  { verb: 'probe', tool: null, help: 'geometric probes of a scene' },
  { verb: 'rig check', tool: node('tools/rigCheck.mjs'), help: 'passes only when each glb is on the Studio skeleton; one line per fault' },
  { verb: 'rig intake', tool: node('tools/rigIntake.mjs'), help: 'a rig of a known family into a character on the Studio skeleton' },
  { verb: 'rig clips', tool: node('tools/rigClips.mjs'), help: "a source rig's clips, once, into clips on the Studio skeleton for one character" },
  { verb: 'rig chains', tool: node('tools/rigChains.mjs'), help: 'tail, hair, coat and sleeve chains added to a character from a short JSON' },
  { verb: 'marks', tool: node('tools/marks.mjs'), help: "each clip's blows, plants, travel, loop, holds and twos into <clip>.marks.json" },
  { verb: 'clips', tool: node('tools/clips.mjs'), help: 'list | merge | distance | teardown: an index of clips, clips into one file, which clip can follow which, the timing figures of one clip' },
  { verb: 'motion audit', tool: node('tools/motionAudit.mjs'), help: 'plays a sequence of clips through its blends; exit 1 when a change pops' },
];

function projectRoot(from) {
  if (from === STUDIO || from.startsWith(`${STUDIO}${sep}`)) return STUDIO;
  for (let folder = from; ; folder = dirname(folder)) {
    if (existsSync(join(folder, CONFIG))) return folder;
    if (dirname(folder) === folder) throw new Error(`no ${CONFIG} in ${from} or any folder above it`);
  }
}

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
  const root = projectRoot(process.cwd());
  const rest = words.slice(entry.verb.split(' ').length);
  const [command, ...toolArgs] = entry.tool;
  const args = [...toolArgs, ...(entry.args ? await entry.args(root, rest) : rest)];
  const cwd = entry.cwd ?? process.cwd();
  const env = { ...process.env, STUDIO_PROJECT: root };
  if (dryRun) {
    console.log([`STUDIO_PROJECT=${root}`, `cwd ${cwd}`, [command, ...args].map(shown).join(' ')].join('\n'));
    return 0;
  }
  const run = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (run.error) throw run.error;
  return run.status ?? 1;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`studio: ${error.message}`);
  process.exitCode = 1;
}
