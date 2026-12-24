import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arrivals } from './arrivals.mjs';
import { flag, millisecondsOf, need, numberAs, readCommand } from './cli.mjs';
import { fileName } from './files.mjs';
import { ISOLATE_FLAG, viewsOfScene } from './look.mjs';
import { eachOf, perfPages } from './pagePerf.mjs';
import { scenePerf, sceneTour } from './scenePerf.mjs';
import { TIER_FLAG } from './sheets.mjs';
import { PAGE_VIEW } from './views.mjs';

const PERF = {
  name: 'perf',
  usage: `usage: studio perf <view>... [flags]
  <view>  views of the scene page as look takes them (a saved camera's path or name, <path>/*, x,y,level,heading,pitch[,lens] in --scene),
          or page:<path> views of any page, Studio or project, measured by the flags marked page: (frame times standing still and moving, GL counts, GPU timer, bench and spend hooks, load)`,
  flags: [
    flag('--scene <path>', 'a scene of the content\'s scenes, or a place in one by its node path, that the raw views stand in; alone, its cameras'),
    ISOLATE_FLAG,
    TIER_FLAG,
    flag('--seconds <n>', 'scene: seconds each view is timed standing still, then turning (default 3)', { as: numberAs('takes seconds', (n) => n > 0) }),
    flag('--arrival', "scene: how the page arrives instead of what it costs: starts studio dev twice and times its second first answer, then opens each view there with an empty browser cache and gives time, bytes, files, programs, graphics memory, heap and the longest script at 'code ready', 'first image' (drawn and one can walk), 'seen complete' and 'all loaded': the marks ?stats=1 shows on the page"),
    flag('--tour', 'scene: jumps through the whole place on one page, the middle of every fifth cell (--every), and gives the most draws, triangles, heap and graphics memory met, the longest script and the spots that were not all loaded in 12 s'),
    flag('--every <n>', 'scene: with --tour, one stop in every n cells (default 5)', { as: numberAs('takes a whole number', (n) => Number.isInteger(n) && n > 0) }),
    flag('--name <name>', 'the run written, <out>/shots/perf-<name>.json (default from the scene or the first view)'),
    flag('--size <WxH>', 'pixels of one view (default 1280x720 for the scene page, 800x500 for a page)', { as: (text) => need(text.split('x').map(Number), (size) => size.length === 2 && size.every((n) => n > 0), 'takes WxH') }),
    flag('--budget <file.json>', 'limits to compare with, { "<measure>": most } or { "<view>/<measure>": most }; exit 1 over any; a limit whose measure was not taken is a warning (scene measures: draws, triangles, programs, heapMB, graphicsMB, still.* and turning.* (script.* and frame.*: mean, p95, worst; draws, triangles), with --tour also script; page measures: load.ms, load.mb, still.* and moving.* (mean, p50, p95, p99, worst, gpu, calls, draws, triangles), allocations.*, bench.<pass>, spend.<effect>.<figure>; budgetMeasures in tools/pagePerf.mjs)', { as: (text) => need(resolve(text), existsSync, `finds no budget file ${resolve(text)}`) }),
    flag('--dpr <n>', 'the device pixel ratio of the page (default 1)', { as: numberAs('takes a ratio such as 1.5', (n) => n > 0) }),
    flag('--gpu', 'draws on the graphics card (default shots.gpu in studio.config.mjs); a page: is measured with vsync and the frame limit off'),
    flag('--headed', 'a visible window instead of a hidden one'),
    flag('--view <name>', 'page: a named view of a project page (pages.<name>.views), repeatable; default every view the page names', { many: true }),
    flag('--query <query>', "page: words added to the page's address after its base query and the view's own"),
    flag('--ready <signal>', "page: when the page is ready, in place of its pages entry's ready (forms in the Studio's README.md, Project pages)"),
    flag('--no-query', "page: leaves out the page's base query (pages.<name>.query), for its live state rather than its test state"),
    flag('--forget <storage key>', "page: removes that key from the page's localStorage before it loads, repeatable", { many: true }),
    flag('--read <selector>', "page: prints the text of that element after the timing, such as the page's own frame meter, repeatable", { many: true }),
    flag('--each <key=a,b,c>', 'page: a fresh page per value, the key added to the query (q=high,medium,low), each with its own load time', { as: eachOf }),
    flag('--capped', "page: keeps vsync, Chrome's frame limit and the page's own frame cap, which perf otherwise lifts so the card runs at full clock"),
    flag('--pictures', 'page: also a picture of each view after its measure, into <out>/shots/perf-<name>/'),
    flag('--frames <n>', 'page: frame intervals timed standing still, and again along --move (default 120)', { as: numberAs('takes a whole number of frames', (n) => Number.isInteger(n) && n > 1) }),
    flag('--warm <seconds>', 'page: seconds the page draws before the timing begins (default 1)', { as: numberAs('takes seconds', (n) => n >= 0) }),
    flag('--move <name>', "page: a camera move the page exposes, timed after standing still: pages.<name>.hooks.moves.<move> ({ keys } held, or { call } given the seconds), else window.studioMoves[<move>](seconds)"),
    flag('--cpu-profile', "page: also traces Chrome's threads (the GPU process's busy share) and samples the page's CPU (own time by function and by file)"),
    flag('--snapshot <file.json>', "page: saves the page state its state hook gives (hooks.state, else window.studioState: save() and restore(saved)), with its address and size"),
    flag('--replay <file.json>', 'page: restores a saved page state before measuring, at its address and size unless --query or --size say otherwise'),
    flag('--ab <git ref>', 'page: measures this tree and another commit (a temporary worktree, removed after) in turn, A B then B A, and prints each difference with its spread'),
    flag('--rounds <n>', 'page: rounds of --ab (default 3)', { as: numberAs('takes a whole number', (n) => Number.isInteger(n) && n > 0) }),
    flag('--json', 'page: prints the whole result as JSON instead of lines'),
    flag('--dry-run', 'page: prints the browser command, the addresses and what is measured, and measures nothing'),
    flag('--timeout <seconds>', 'seconds one page may take (default 400 for the scene page, longer for a page of many frames)', { key: 'timeoutMs', as: millisecondsOf }),
  ],
  notes: 'scene views of one place share one page: each gives its draws and triangles, the script and the whole of a frame until the card has drawn it, standing still and turning 1.5 degrees a frame, then programs, heap and graphics memory',
  check: checkPerf,
};

const PAGE_ONLY = ['view', 'query', 'ready', 'noQuery', 'forget', 'read', 'capped', 'pictures', 'each', 'frames', 'warm', 'move', 'cpuProfile', 'snapshot', 'replay', 'ab', 'rounds', 'json', 'dryRun'];
const SCENE_ONLY = ['isolate', 'tier', 'seconds', 'arrival', 'tour', 'every'];

const given = (options, keys) => keys.filter((key) => options[key] !== undefined && options[key] !== false).map((key) => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`).join(', ');

function checkPerf(options) {
  options.views = viewsOfScene(options);
  if (!options.views.length && !options.replay) throw new Error('give a view');
  const pages = options.views.filter((view) => view.startsWith(PAGE_VIEW)), page = pages.length > 0 || !options.views.length;
  if (page && pages.length !== options.views.length) throw new Error('page: views and scene views are measured apart: give one kind');
  const wrong = given(options, page ? SCENE_ONLY : PAGE_ONLY);
  if (wrong) throw new Error(page ? `${wrong} measure the scene page, not a page: view` : `${wrong} measure page: views`);
  if (options.arrival && options.tour) throw new Error('--arrival and --tour are two measures: take one');
  return { ...options, page };
}

export async function perf(options, log = console.log) {
  if (options.page) return perfPages(options, log);
  const name = fileName(options.name ?? `${options.scene ?? options.views[0]}${options.isolate ? ' isolated' : ''}`, 'perf');
  return (options.arrival ? arrivals : options.tour ? sceneTour : scenePerf)(options, name, log);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  perf(readCommand(PERF)).catch((error) => {
    console.error(`perf: ${error.message}`);
    process.exit(1);
  });
}
