import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT, inProject, studioCommand } from '../config.mjs';
import { clock, cleanItem, frameOf, isMark, nextId, slug, timeOf } from '../pages/study/format.js';
import { NO_FFMPEG, hasFfmpeg, streamFrames } from '../pages/study/media.mjs';
import { detect } from '../pages/study/detect.mjs';
import { NO_STUDIES, STUDIES, addTake, describe, factsFor, folderOf, mediaFor, newStudy, readJson, readProposals, readStage, readTimeline, readTracks, studyNames, takesOf, writeProposals, writeStage, writeTimeline, writeTracks } from '../pages/study/store.mjs';
import { cameraAt, cameraKeysOf, cameraRounded, figuresOf, fitInput, fitSummary, lensOf, lensWords, lockOf, oneSentence, placesOfFit, shotAt, shotsOf } from '../pages/study/keys.js';
import { figureJoints, savePoses } from '../pages/study/motion.mjs';
import { fit, relativeTo } from '../engine/figure/cameraFit.js';
import { captioned, contactSheet, writePng } from './png.mjs';
import { flag, listOf, numberAs, readCommand } from './cli.mjs';

const SHEET_COLUMNS = 4;
const SHEET_WIDTH = 320;
const SHEET_MOST = 120;
const whole = (words) => numberAs(words, (n) => Number.isInteger(n) && n > 0);
const takeFlag = flag('--take <file>', "which take of the study (default: the first by name)");
const jsonFlag = flag('--json', 'as JSON');
const itemFlags = [flag('--kind <word>', "a word of the track's list (a new word is added to it)"), flag('--label <words>', 'a short label'), flag('--note <words>', 'a longer note')];
const needs = (count, words) => (options) => {
  if (options.args.length < count) throw new Error(words);
  return options;
};

const SUBS = {
  list: {
    help: 'every study: its takes, their facts, how many items and proposals',
    command: { name: 'study list', usage: 'usage: studio study list [--json]', flags: [jsonFlag] },
    job: list,
  },
  new: {
    help: 'a new study: its folder, study.json, the default tracks; --take copies a video in as its first take',
    command: { name: 'study new', usage: 'usage: studio study new <name> [--take <video file>] [--title <words>] [--note <words>]\n  also: studio study new <name> --take <file> on a study that exists adds the take', flags: [flag('--take <file>', 'a video copied into takes/'), flag('--title <words>', 'the title (default the name)'), flag('--note <words>', 'what the study is about')], check: needs(1, 'give the study a name') },
    job: make,
  },
  detect: {
    help: 'finds cuts, holds, flashes and loud sounds in a take and writes them as proposals; the take\'s facts and real cadence',
    command: { name: 'study detect', usage: 'usage: studio study detect <name> [--take <file>] [--json]', flags: [takeFlag, jsonFlag], check: needs(1, 'give a study') },
    job: find,
  },
  show: {
    help: 'the timeline as text: the take\'s facts, then one item a line by time, proposals marked',
    command: { name: 'study show', usage: 'usage: studio study show <name> [--take <file>] [--track <t>] [--from <t>] [--to <t>] [--json]\n  a time is seconds (12.4) or a frame (f372)', flags: [takeFlag, flag('--track <track>', 'only this track (its id or name)'), flag('--from <time>', 'only what ends after this'), flag('--to <time>', 'only what starts before this'), jsonFlag], check: needs(1, 'give a study') },
    job: show,
  },
  add: {
    help: 'adds a span (from and to) or a mark (from alone) on a track, as the page does',
    command: { name: 'study add', usage: 'usage: studio study add <name> <track> <from> [<to>] [--kind <word>] [--label <words>] [--note <words>] [--take <file>]\n  a time is seconds (12.4) or a frame (f372); times land on whole frames', flags: [takeFlag, ...itemFlags], check: needs(3, 'give a study, a track and a time') },
    job: add,
  },
  set: {
    help: 'changes an item: its track, times, kind, label or note',
    command: { name: 'study set', usage: 'usage: studio study set <name> <id> [--track <t>] [--from <t>] [--to <t>|none] [--kind <word>] [--label <words>] [--note <words>] [--take <file>]\n  --to none makes a span a mark', flags: [takeFlag, flag('--track <track>', 'moves it to another track'), flag('--from <time>', 'its start'), flag('--to <time>', 'its end, or none'), ...itemFlags], check: needs(2, 'give a study and an item id') },
    job: change,
  },
  drop: {
    help: 'removes items or proposals by id',
    command: { name: 'study drop', usage: 'usage: studio study drop <name> <id>... [--take <file>]', flags: [takeFlag], check: needs(2, 'give a study and one id or more') },
    job: drop,
  },
  accept: {
    help: 'turns proposals into items: those named, else every one of --track, else all',
    command: { name: 'study accept', usage: 'usage: studio study accept <name> [<id>...] [--track <t>] [--take <file>]', flags: [takeFlag, flag('--track <track>', 'every proposal of this track')], check: needs(1, 'give a study') },
    job: accept,
  },
  sheet: {
    help: "a contact sheet of the take's frames, each labelled with its frame and time, under <out>/shots/",
    command: {
      name: 'study sheet',
      usage: 'usage: studio study sheet <name> [--take <file>] (--from <t> --to <t> [--every <n>] | --at <track> | --times <t,t,...>) [--columns <n>] [--width <px>] [--name <name>]\n  a time is seconds (12.4) or a frame (f372); the frame shown is the one that time falls in',
      flags: [
        takeFlag,
        flag('--from <time>', 'the first frame'),
        flag('--to <time>', 'the last frame'),
        flag('--every <n>', 'one frame in n between --from and --to (default 1)', { as: whole('takes a whole number from 1') }),
        flag('--at <track>', "a picture at each item's start (or each mark) of a track, proposals too"),
        flag('--times <list>', 'pictures at these times', { as: listOf }),
        flag('--columns <n>', `pictures a row (default ${SHEET_COLUMNS})`, { as: whole('takes a whole number from 1') }),
        flag('--width <px>', `pixels of one picture (default ${SHEET_WIDTH})`, { as: whole('takes whole pixels') }),
        flag('--name <name>', 'the sheet written, <out>/shots/<name>.png'),
      ],
      check: (options) => {
        needs(1, 'give a study')(options);
        const ways = [options.from !== undefined || options.to !== undefined, Boolean(options.at), Boolean(options.times)].filter(Boolean).length;
        if (ways !== 1) throw new Error('give one of --from and --to, --at or --times');
        if ((options.from === undefined) !== (options.to === undefined)) throw new Error('--from and --to go together');
        return options;
      },
    },
    job: sheet,
  },
  shot: {
    help: 'makes the filmstrip and waveform if missing, then prints the look command for the page at a frame',
    command: {
      name: 'study shot',
      usage: 'usage: studio study shot <name> [--take <file>] [--at <time>] [--select <id,...>] [--zoom <px a second>] [--scroll <seconds>] [--inspector off] [--stage] [--handle <name>] [--second] [--above off]\n  prints the command; under the shot service the page reads the study without the dev server',
      flags: [takeFlag, flag('--at <time>', 'the frame shown (default the first)'), flag('--select <ids>', 'items selected (a camera or pose key selects its tools)'), flag('--zoom <px>', 'pixels a second on the timeline (default: the whole take)'), flag('--scroll <seconds>', 'the time at the left edge of the timeline'), flag('--inspector <off>', 'off closes the inspector'), flag('--stage', 'the stage drawn over the take'), flag('--handle <name>', 'with a pose key selected: the handle chosen (hips, chest, head, LeftHand, LeftKnee...)'), flag('--second', 'with a pose key selected: the second view, which orbits'), flag('--above <off>', 'off closes the view from above')],
      check: needs(1, 'give a study'),
    },
    job: shot,
  },
  camera: {
    help: 'the camera found in each shot: its lens angle and where it came from, each key in fight-camera terms, the path sampled; also camera fit and camera drop',
    command: { name: 'study camera', usage: 'usage: studio study camera <name> [--take <file>] [--shot <n>] [--step <frames>] [--json]', flags: [takeFlag, flag('--shot <n>', 'only this shot', { as: whole('takes a shot number from 1') }), flag('--step <frames>', 'samples the path every n frames (default: at the keys only)', { as: whole('takes a whole number of frames') }), jsonFlag], check: needs(1, 'give a study') },
    job: cameraList,
  },
  'camera fit': {
    help: 'the fit the page runs, from points clicked on a frame, written as a camera key at that frame',
    command: {
      name: 'study camera fit',
      usage: 'usage: studio study camera fit <name> --frame <f> --point A.feet=<x>,<y> --point A.head=<x>,<y> ... [--standing A,B] [--lens <deg>] [--find-lens] [--height A=<m>] [--take <file>] [--json]\n  a point is <figure>.<feet|head|Joint>=<x>,<y> in the take\'s pixels; a figure left out of --standing uses its joints (of its pose key at or before the frame) and not its head',
      flags: [takeFlag, flag('--frame <time>', 'the frame (f12 or seconds)'), flag('--point <figure.part=x,y>', 'a point, repeatable', { many: true }), flag('--standing <figures>', 'the figures standing (default all)', { as: listOf }), flag('--lens <deg>', "holds the lens angle for the shot, as set by hand (default: the shot's own, else carried, else assumed)", { as: numberAs('takes degrees', (n) => n > 1 && n < 170) }), flag('--find-lens', "frees the lens angle; when the fit is decided it becomes the shot's, found"), flag('--height <figure=m>', "a figure's standing height when the page has not measured it, repeatable", { many: true }), flag('--camera-height <m>', "holds the camera's height over the ground, when the fit asks to lock the height", { as: numberAs('takes metres', (n) => n > 0) }), jsonFlag],
      check: (options) => {
        needs(1, 'give a study')(options);
        if (options.frame === undefined) throw new Error('give --frame');
        if (!options.point?.length) throw new Error('give the points with --point');
        return options;
      },
    },
    job: cameraFit,
  },
  'camera drop': {
    help: 'removes camera keys, by id or frame (f12)',
    command: { name: 'study camera drop', usage: 'usage: studio study camera drop <name> <id|frame>... [--take <file>]', flags: [takeFlag], check: needs(2, 'give a study and a key') },
    job: (options) => dropKeys(options, 'cameras'),
  },
  pose: {
    help: 'list | show | drop | save: the pose keys of the figures, one of them, removing them, and the files the motion tools build a clip from',
    command: { name: 'study pose', usage: 'usage: studio study pose list|show|drop|save <name> ...' },
    job: () => {
      throw new Error('give list, show, drop or save: studio study pose list <name>');
    },
  },
  'pose list': {
    help: 'the pose keys, figure by figure',
    command: { name: 'study pose list', usage: 'usage: studio study pose list <name> [--take <file>] [--json]', flags: [takeFlag, jsonFlag], check: needs(1, 'give a study') },
    job: poseList,
  },
  'pose show': {
    help: 'one pose key: its place, the bones it turns, its pins and hand shapes',
    command: { name: 'study pose show', usage: 'usage: studio study pose show <name> <id> [--take <file>] [--json]', flags: [takeFlag, jsonFlag], check: needs(2, 'give a study and a key') },
    job: poseShow,
  },
  'pose drop': {
    help: 'removes pose keys, by id',
    command: { name: 'study pose drop', usage: 'usage: studio study pose drop <name> <id>... [--take <file>]', flags: [takeFlag], check: needs(2, 'give a study and a key') },
    job: (options) => dropKeys(options, 'poses'),
  },
  'pose save': {
    help: "a figure's pose keys for the motion tools: keys.glb, poses.json, poses.glb (kimodo/poses.mjs), track.json, in <study>/motion/<figure>/",
    command: { name: 'study pose save', usage: 'usage: studio study pose save <name> [--figure <A>] [--take <file>]\n  prints the command that builds the clip and its motion bench address', flags: [takeFlag, flag('--figure <id>', 'the figure (default A)')], check: needs(1, 'give a study') },
    job: poseSave,
  },
};

function list({ json }) {
  const found = studyNames().map(describe);
  if (json) console.log(JSON.stringify(found, null, 1));
  else if (!STUDIES) console.log(NO_STUDIES);
  else if (!found.length) console.log(`no study in ${inProject(PROJECT, STUDIES)}: studio study new <name> --take <video> makes one`);
  else for (const study of found) {
    console.log(`${study.name}  ${study.title !== study.name ? `"${study.title}"  ` : ''}${study.takes.length} takes`);
    for (const take of study.takes) console.log(`  ${take.file}  ${take.facts ? factsLine(take.facts) : 'facts not read yet'}  ${take.items} items, ${take.proposals} proposals`);
  }
  return 0;
}

function make({ args: [name], take, title, note }) {
  const folder = folderOf(name, { made: false });
  if (existsSync(join(folder, 'study.json'))) {
    if (!take) throw new Error(`the study "${name}" is already there; --take adds a take to it`);
    console.log(`added ${addTake(name, take)}`);
    return 0;
  }
  for (const file of newStudy(name, { take, title, note })) console.log(`wrote ${file}`);
  return 0;
}

function pickTake(name, take) {
  const takes = takesOf(folderOf(name));
  if (take) {
    if (!takes.includes(take)) throw new Error(`${name} has no take ${take} (it has: ${takes.join(', ') || 'none'})`);
    return take;
  }
  if (!takes.length) throw new Error(`${name} has no take yet: put a video in ${inProject(PROJECT, join(folderOf(name), 'takes'))}/ or run studio study new ${name} --take <file>`);
  return takes[0];
}

function factsLine(facts) {
  return `${facts.width}x${facts.height}, ${facts.fps} a second, ${facts.frames} frames, ${facts.seconds} s, ${facts.sound ? 'sound' : 'no sound'}`;
}

function timeIn(text, fps) {
  const word = String(text).trim();
  const frame = /^f(\d+)$/i.exec(word);
  if (frame) return Number(frame[1]);
  const seconds = Number(word);
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error(`a time is seconds (12.4) or a frame (f372): "${text}"`);
  return Math.floor(seconds * fps + 1e-6);
}

function trackOf(tracks, word) {
  const found = tracks.find((track) => track.id === word) ?? tracks.find((track) => track.name.toLowerCase() === String(word).toLowerCase()) ?? tracks.find((track) => track.id === slug(word));
  if (!found) throw new Error(`no track "${word}" (the tracks: ${tracks.map((track) => track.id).join(', ')})`);
  return found;
}

function opened(name, take) {
  const folder = folderOf(name);
  const chosen = pickTake(name, take);
  const facts = factsFor(name, chosen);
  return { folder, take: chosen, facts, tracks: readTracks(folder), timeline: readTimeline(folder, chosen), proposed: readProposals(folder, chosen) };
}

function itemLine(item, fps, tracks, proposed) {
  const from = frameOf(item.from, fps);
  const name = tracks.find((track) => track.id === item.track)?.name ?? item.track;
  const lastFrame = isMark(item) ? from : frameOf(item.to, fps) - 1;
  const length = `${lastFrame - from + 1} f, ${(timeOf(lastFrame + 1, fps) - item.from).toFixed(3)} s`;
  const when = isMark(item) ? `${clock(item.from).padStart(8)} s  f${String(from).padEnd(6)}${' '.repeat(37)}` : `${clock(item.from).padStart(8)} s  f${String(from).padEnd(6)}to ${clock(timeOf(lastFrame, fps)).padStart(8)} s  f${String(lastFrame).padEnd(6)}${length.padStart(17)}`;
  const words = [item.kind && `${item.kind}`, item.label && `"${item.label}"`, item.note && `(${item.note})`].filter(Boolean).join('  ');
  return `${item.id.padEnd(5)} ${when}  ${name.padEnd(14)} ${isMark(item) ? 'mark ' : 'span '} ${words}${proposed ? `  [proposal, strength ${item.strength ?? 0}]` : ''}`;
}

function show({ args: [name], take, track, from, to, json }) {
  const study = opened(name, take);
  const { fps } = study.facts;
  const wanted = track ? trackOf(study.tracks, track).id : null;
  const after = from === undefined ? -Infinity : timeIn(from, fps), before = to === undefined ? Infinity : timeIn(to, fps);
  const keep = (item) => (!wanted || item.track === wanted) && frameOf(item.to ?? item.from, fps) >= after && frameOf(item.from, fps) <= before;
  const rows = [...study.timeline.items.map((item) => ({ item, proposed: false })), ...study.proposed.proposals.map((item) => ({ item, proposed: true }))].filter(({ item }) => keep(item)).sort((a, b) => a.item.from - b.item.from || (a.item.to ?? a.item.from) - (b.item.to ?? b.item.from));
  if (json) {
    console.log(JSON.stringify({ take: study.take, facts: study.facts, found: study.proposed.found, items: rows.map(({ item, proposed }) => ({ ...item, fromFrame: frameOf(item.from, fps), ...(isMark(item) ? {} : { toFrame: frameOf(item.to, fps) }), ...(proposed ? { proposed } : {}) })) }, null, 1));
    return 0;
  }
  console.log(`${name} / ${study.take}: ${factsLine(study.facts)}`);
  const found = study.proposed.found;
  if (found) console.log(`  drawn ${found.every === 1 ? 'on every frame' : `every ${found.every} frames`} (${found.drawn} a second); found ${found.cuts} cuts, ${found.holds} holds, ${found.flashes} flashes, ${found.sounds} loud sounds`);
  else console.log('  not looked through yet: studio study detect finds cuts, holds, flashes and sounds');
  if (!rows.length) console.log('  nothing on the timeline here');
  for (const { item, proposed } of rows) console.log(`  ${itemLine(item, fps, study.tracks, proposed)}`);
  return 0;
}

function save(study) {
  writeTracks(study.folder, study.tracks);
  writeTimeline(study.folder, study.take, { facts: study.facts, items: study.timeline.items });
  writeProposals(study.folder, study.take, { found: study.proposed.found, proposals: study.proposed.proposals });
}

function learnWord(track, kind) {
  if (kind && !track.words.includes(kind)) track.words.push(kind);
}

function add({ args: [name, trackWord, fromText, toText], take, kind, label, note }) {
  const study = opened(name, take);
  const { fps } = study.facts;
  const track = trackOf(study.tracks, trackWord);
  const a = timeIn(fromText, fps);
  const item = cleanItem({ id: nextId('i', study.timeline.items, study.proposed.proposals), track: track.id, from: timeOf(a, fps), kind, label, note });
  if (toText !== undefined) {
    const b = timeIn(toText, fps) + 1;
    if (b <= a) throw new Error('a span ends after it starts');
    item.to = timeOf(b, fps);
  }
  learnWord(track, kind);
  study.timeline.items.push(cleanItem(item));
  save(study);
  console.log(`added ${itemLine(cleanItem(item), fps, study.tracks, false)}`);
  return 0;
}

function findItem(study, id) {
  const inItems = study.timeline.items.find((item) => item.id === id);
  const inProposals = study.proposed.proposals.find((item) => item.id === id);
  if (!inItems && !inProposals) throw new Error(`no item ${id} in ${study.take}`);
  return { item: inItems ?? inProposals, proposed: !inItems };
}

function change({ args: [name, id], take, track, from, to, kind, label, note }) {
  const study = opened(name, take);
  const { fps } = study.facts;
  const { item, proposed } = findItem(study, id);
  if (track !== undefined) item.track = trackOf(study.tracks, track).id;
  if (from !== undefined) item.from = timeOf(timeIn(from, fps), fps);
  if (to === 'none') delete item.to;
  else if (to !== undefined) item.to = timeOf(timeIn(to, fps) + 1, fps);
  if (!isMark(item) && item.to <= item.from) throw new Error('a span ends after it starts');
  for (const [key, value] of Object.entries({ kind, label, note })) if (value !== undefined) item[key] = value;
  learnWord(trackOf(study.tracks, item.track), kind);
  const list = proposed ? study.proposed.proposals : study.timeline.items;
  list.splice(list.indexOf(item), 1, cleanItem(item));
  save(study);
  console.log(`set ${itemLine(cleanItem(item), fps, study.tracks, proposed)}`);
  return 0;
}

function drop({ args: [name, ...ids], take }) {
  const study = opened(name, take);
  for (const id of ids) {
    const { item, proposed } = findItem(study, id);
    const list = proposed ? study.proposed.proposals : study.timeline.items;
    list.splice(list.indexOf(item), 1);
    console.log(`dropped ${id}`);
  }
  save(study);
  return 0;
}

function accept({ args: [name, ...ids], take, track }) {
  const study = opened(name, take);
  const wanted = track ? trackOf(study.tracks, track).id : null;
  const chosen = study.proposed.proposals.filter((item) => (ids.length ? ids.includes(item.id) : !wanted || item.track === wanted));
  for (const id of ids) if (!chosen.some((item) => item.id === id)) throw new Error(`no proposal ${id} in ${study.take}`);
  study.proposed.proposals = study.proposed.proposals.filter((item) => !chosen.includes(item));
  study.timeline.items.push(...chosen);
  save(study);
  console.log(`accepted ${chosen.length}: ${chosen.map((item) => item.id).join(', ') || 'none'}`);
  return 0;
}

async function find({ args: [name], take, json }) {
  if (!hasFfmpeg()) throw new Error(NO_FFMPEG);
  const chosen = pickTake(name, take);
  const result = await detect(name, chosen);
  mediaFor(name, chosen);
  if (json) {
    console.log(JSON.stringify({ take: chosen, facts: result.facts, found: result.found, proposals: result.proposals }, null, 1));
    return 0;
  }
  const { found, facts } = result;
  console.log(`${name} / ${chosen}: ${factsLine(facts)}`);
  console.log(`  drawn ${found.every === 1 ? 'on every frame' : `every ${found.every} frames`} (${found.drawn} a second)`);
  const at = (frame) => `f${frame} (${clock(timeOf(frame, facts.fps))} s)`;
  console.log(`  cuts: ${result.raw.cuts.map((cut) => `${at(cut.at)}${cut.kind === 'flash cut' ? ' behind a flash' : ''}`).join(', ') || 'none'}`);
  console.log(`  holds: ${result.raw.holds.map((hold) => `${at(hold.from)} to f${hold.to}, ${hold.to - hold.from} frames`).join(', ') || 'none'}`);
  console.log(`  flashes: ${result.raw.flashes.map((flash) => `${at(flash.from)} to f${flash.to}`).join(', ') || 'none'}`);
  console.log(`  loud sounds start: ${result.raw.sounds.map((sound) => `${clock(sound.at)} s`).join(', ') || (facts.sound ? 'none' : 'no sound in this take')}`);
  console.log(`  ${result.proposals.length} proposals written; studio study show ${name} lists them, studio study accept ${name} keeps them`);
  return 0;
}

async function sheet({ args: [name], take, from, to, every = 1, at, times, columns = SHEET_COLUMNS, width = SHEET_WIDTH, name: sheetName }) {
  if (!hasFfmpeg()) throw new Error(NO_FFMPEG);
  const study = opened(name, take);
  const { fps } = study.facts;
  const captions = new Map();
  if (from !== undefined) for (let frame = timeIn(from, fps); frame <= timeIn(to, fps); frame += every) captions.set(frame, '');
  if (times) for (const time of times) captions.set(timeIn(time, fps), '');
  if (at) {
    const track = trackOf(study.tracks, at);
    for (const item of [...study.timeline.items, ...study.proposed.proposals].filter((each) => each.track === track.id)) captions.set(frameOf(item.from, fps), `${item.id} ${item.kind || item.label || ''}`.trim());
  }
  const frames = [...captions.keys()].filter((frame) => frame >= 0).sort((a, b) => a - b);
  if (!frames.length) throw new Error('no frame to show');
  if (frames.length > SHEET_MOST) throw new Error(`${frames.length} frames is too many for one sheet (at most ${SHEET_MOST}): use --every or a shorter span`);
  const height = Math.max(2, Math.round((width * study.facts.height) / study.facts.width / 2) * 2);
  const wanted = new Set(frames), pictures = new Map(), last = frames.at(-1);
  await streamFrames(join(study.folder, 'takes', study.take), {
    width,
    height,
    format: 'rgba',
    onFrame(frame, n) {
      if (wanted.has(n)) pictures.set(n, Buffer.from(frame));
      return n < last;
    },
  });
  const cells = frames.map((frame) => {
    const pixels = pictures.get(frame) ?? Buffer.alloc(width * height * 4);
    const words = `f${frame}  ${clock(timeOf(frame, fps))} s${pictures.has(frame) ? '' : '  past the end'}${captions.get(frame) ? `  ${captions.get(frame)}` : ''}`;
    return captioned({ width, height, pixels }, words);
  });
  const file = join(PROJECT.shots, `${sheetName ?? `study-${name}-${frames[0]}-${last}`}.png`);
  writePng(file, contactSheet(cells, Math.min(columns, cells.length), { width, height: cells[0].height }));
  console.log(file);
  return 0;
}

function shot({ args: [name], take, at, select, zoom, scroll, inspector, stage, handle, second, above }) {
  const study = opened(name, take);
  if (hasFfmpeg()) mediaFor(name, study.take);
  const hash = [`f=${at === undefined ? 0 : timeIn(at, study.facts.fps)}`, ...(select ? [`sel=${select}`] : []), ...(zoom ? [`zoom=${zoom}`] : []), ...(scroll ? [`x=${scroll}`] : []), ...(inspector === 'off' ? ['inspector=off'] : []), ...(stage || handle || second ? ['stage=on'] : []), ...(handle ? [`handle=${handle}`] : []), ...(second ? ['second=on'] : []), ...(above === 'off' ? ['above=off'] : [])].join('&');
  console.log(`${studioCommand('look')} "page:pages/study/?study=${name}&take=${encodeURIComponent(study.take)}#${hash}" --interface`);
  return 0;
}

function staged(name, take) {
  const study = opened(name, take);
  const config = readJson(join(study.folder, 'study.json'), {});
  const figures = figuresOf(config);
  const stage = readStage(study.folder, study.take);
  const all = [...study.timeline.items, ...study.proposed.proposals];
  const shots = shotsOf(all, study.facts.fps, study.facts.frames);
  return { ...study, config, figures, stage, shots };
}

function heightsOf(study, given = []) {
  const heights = {};
  for (const figure of study.figures) heights[figure.id] = figure.height ?? study.stage.figures?.find((each) => each.id === figure.id)?.height;
  for (const text of given) {
    const [id, metres] = text.split('=');
    if (!(Number(metres) > 0)) throw new Error(`--height takes <figure>=<metres>: "${text}"`);
    heights[id] = Number(metres);
  }
  const missing = study.figures.filter((figure) => !(heights[figure.id] > 0)).map((figure) => figure.id);
  if (missing.length) throw new Error(`no standing height for ${missing.join(', ')}: open the study's page with the Stage on once (it measures each figure's bench entry), or give --height ${missing[0]}=<metres>`);
  return heights;
}

const degrees = (value) => `${value.toFixed(1)} deg`;

function relativeWords(key, figures, heights, size) {
  if (!key.camera) return 'no camera yet';
  const [a, b] = figures.map((figure) => ({ at: key.figures?.[figure.id]?.at ?? [0, 0], height: heights[figure.id] ?? 1.7 }));
  if (!b) return `at ${key.camera.at.map((v) => v.toFixed(2)).join(', ')} m, lens ${degrees(key.camera.fov)}`;
  const rel = relativeTo(key.camera, a, b, size);
  const frame = rel.frame.map((each, k) => `${figures[k].id} feet ${each.feet ? each.feet.map((v) => v.toFixed(2)).join(',') : 'behind'} head ${each.head ? each.head.map((v) => v.toFixed(2)).join(',') : 'behind'}`).join('; ');
  return `distance ${rel.distance.toFixed(2)} m, height ${rel.height.toFixed(2)} m, around ${degrees(rel.around)}, looks at ${rel.look.height.toFixed(2)} m high, ${rel.look.toward.toFixed(2)} of the way from A to B, lens ${degrees(rel.fov)}${Math.abs(rel.roll) > 0.05 ? `, roll ${degrees(rel.roll)}` : ''}; in the frame: ${frame}`;
}

function cameraList({ args: [name], take, shot: only, step, json }) {
  const study = staged(name, take);
  const { fps, width, height } = study.facts;
  const cameras = cameraKeysOf(study.stage);
  let heights = {};
  try {
    heights = heightsOf(study);
  } catch {
    heights = {};
  }
  const shots = study.shots.filter((each) => !only || each.n === only);
  if (only && !shots.length) throw new Error(`${name} has ${study.shots.length} shots`);
  const report = shots.map((each) => {
    const lens = lensOf(study.shots, cameras, each);
    const keys = cameras.filter((key) => key.frame >= each.from && key.frame < each.to);
    const sampled = step && keys.length ? Array.from({ length: Math.floor((each.to - 1 - each.from) / step) + 1 }, (_, k) => each.from + k * step).map((frame) => ({ frame, camera: cameraAt(study.shots, cameras, frame) })) : [];
    return { shot: each.n, from: each.from, to: each.to - 1, lens: { fov: lens.fov, how: lens.how, from: lens.from, words: lensWords(lens) }, keys: keys.map((key) => ({ id: key.id, frame: key.frame, hand: Boolean(key.hand), decided: key.fit?.cameraDecided ?? false, worst: key.fit?.worst ?? null, why: key.fit?.why ?? [], camera: key.camera ?? null, relative: key.camera && study.figures.length > 1 && heights.A ? relativeTo(key.camera, { at: key.figures?.A?.at ?? [0, 0], height: heights[study.figures[0].id] }, { at: key.figures?.[study.figures[1].id]?.at ?? [1, 0], height: heights[study.figures[1].id] }, [width, height]) : null, words: relativeWords(key, study.figures, heights, [width, height]) })), path: sampled };
  });
  if (json) {
    console.log(JSON.stringify({ take: study.take, shots: report }, null, 1));
    return 0;
  }
  console.log(`${name} / ${study.take}: ${study.shots.length} shot${study.shots.length === 1 ? '' : 's'}, ${cameras.length} camera keys`);
  for (const each of report) {
    console.log(`shot ${each.shot}  f${each.from} to f${each.to}  lens ${degrees(each.lens.fov)}, ${each.lens.words}`);
    if (!each.keys.length) console.log('  no camera key: click the feet and head of each figure on a frame, Stage on, or studio study camera fit');
    for (const key of each.keys) console.log(`  ${key.id.padEnd(5)} f${String(key.frame).padEnd(5)} ${key.hand ? 'by hand' : key.decided ? `decided, worst ${key.worst} px` : `not decided (left out of the path): ${key.why[0] ?? 'no fit'}`}\n        ${key.words}`);
    for (const sample of each.path) console.log(`    f${String(sample.frame).padEnd(5)} ${sample.camera ? `at ${sample.camera.at.map((v) => v.toFixed(2)).join(', ')}  yaw ${degrees(sample.camera.yaw)}  pitch ${degrees(sample.camera.pitch)}  lens ${degrees(sample.camera.fov)}` : 'no camera'}`);
  }
  return 0;
}

function pointOf(text) {
  const found = /^([A-Za-z0-9]+)\.([A-Za-z0-9_]+)=(-?[\d.]+),(-?[\d.]+)$/.exec(text.trim());
  if (!found) throw new Error(`a point is <figure>.<part>=<x>,<y>: "${text}"`);
  return { figure: found[1], part: found[2], px: [Number(found[3]), Number(found[4])] };
}

function saveStage(study) {
  writeStage(study.folder, study.take, { figures: study.stage.figures, cameras: study.stage.cameras, poses: study.stage.poses });
}

function cameraFit({ args: [name], take, frame: when, point, standing, lens: lensGiven, findLens, height, cameraHeight, json }) {
  const study = staged(name, take);
  const { fps, width, height: tall } = study.facts;
  const frame = timeIn(when, fps);
  const heights = heightsOf(study, height);
  const points = point.map(pointOf);
  for (const each of points) if (!study.figures.some((figure) => figure.id === each.figure)) throw new Error(`no figure ${each.figure} (the figures: ${study.figures.map((figure) => figure.id).join(', ')})`);
  const standingNow = Object.fromEntries(study.figures.map((figure) => [figure.id, standing ? standing.includes(figure.id) : true]));
  const shot = shotAt(study.shots, frame);
  const cameras = cameraKeysOf(study.stage).filter((key) => key.frame !== frame);
  const before = study.stage.cameras.find((each) => each.frame === frame);
  const lens = lensGiven ? { fov: lensGiven, how: 'set' } : ['found', 'set'].includes(before?.lens?.how) ? before.lens : lensOf(study.shots, cameras, shot);
  const joints = {};
  for (const figure of study.figures) {
    if (standingNow[figure.id]) continue;
    const key = study.stage.poses.filter((each) => each.figure === figure.id && each.frame <= frame).at(-1) ?? study.stage.poses.find((each) => each.figure === figure.id);
    if (!key) throw new Error(`${figure.id} is not standing, so its joints come from its pose: it has no pose key yet`);
    joints[figure.id] = figureJoints(key.pose, heights[figure.id]);
  }
  const key = { points, standing: standingNow, lens: { fov: lens.fov, how: lens.how }, ...(cameraHeight > 0 ? { hold: { height: cameraHeight } } : before?.hold ? { hold: before.hold } : {}) };
  const input = fitInput(key, study.figures, heights, joints);
  const result = fit({ size: [width, tall], ...input, lock: lockOf(key, { freeLens: findLens }) });
  if (findLens && result.cameraDecided) key.lens = { fov: Number(result.camera.fov.toFixed(3)), how: 'found' };
  const final = findLens && !result.cameraDecided ? fit({ size: [width, tall], ...input, lock: lockOf(key) }) : result;
  if (!final.camera) throw new Error(final.why[0] ?? 'no camera found');
  Object.assign(key, { camera: cameraRounded(final.camera), fit: fitSummary(final), figures: placesOfFit(final, study.figures), ...(Object.keys(joints).length ? { joints } : {}) });
  const old = before;
  const id = old?.id ?? nextId('i', study.timeline.items, study.proposed.proposals, study.stage.cameras, study.stage.poses);
  study.stage.cameras = [...study.stage.cameras.filter((each) => each !== old), { id, frame, ...key }].sort((a, b) => a.frame - b.frame);
  if (key.lens.how === 'found' || key.lens.how === 'set') for (const each of study.stage.cameras) if (each.frame >= shot.from && each.frame < shot.to) each.lens = key.lens;
  study.stage.figures = study.stage.figures ?? study.figures.map((figure) => ({ id: figure.id, entry: figure.entry ?? null, height: heights[figure.id] }));
  saveStage(study);
  if (json) {
    console.log(JSON.stringify({ id, frame, shot: shot.n, ...key, relative: relativeWords({ ...key }, study.figures, heights, [width, tall]) }, null, 1));
    return 0;
  }
  console.log(`${old ? 'replaced' : 'wrote'} camera key ${id} at f${frame} (shot ${shot.n}), lens ${degrees(key.lens.fov)}, ${lensWords(key.lens)}`);
  if (findLens) console.log(`  lens free: ${result.cameraDecided ? `found ${degrees(result.camera.fov)}` : `not decided (${result.why[0]}), so the shot's lens was kept`}`);
  console.log(`  ${oneSentence(key.fit)}`);
  const used = input.points;
  used.forEach((each, k) => console.log(`  ${study.figures[each.figure].id}.${each.part.padEnd(12)} ${final.errors[k].toFixed(1).padStart(6)} px${final.errors[k] === final.worst ? '  worst' : ''}`));
  console.log(`  ${relativeWords(key, study.figures, heights, [width, tall])}`);
  return 0;
}

function dropKeys({ args: [name, ...wanted], take }, list) {
  const study = staged(name, take);
  for (const word of wanted) {
    const frame = /^f\d+$/i.test(word) ? Number(word.slice(1)) : null;
    const found = study.stage[list].filter((key) => key.id === word || key.frame === frame);
    if (!found.length) throw new Error(`no ${list === 'cameras' ? 'camera' : 'pose'} key ${word} in ${study.take}`);
    study.stage[list] = study.stage[list].filter((key) => !found.includes(key));
    console.log(`dropped ${found.map((key) => `${key.id} (f${key.frame})`).join(', ')}`);
  }
  saveStage(study);
  return 0;
}

function poseWords(key) {
  const pins = Object.entries(key.handles ?? {}).filter(([, handle]) => handle?.pinned).map(([handle]) => handle);
  const shapes = Object.entries(key.handles ?? {}).filter(([, handle]) => handle?.shape).map(([handle, value]) => `${handle} ${value.shape}`);
  return `${Object.keys(key.pose.turns).length} bones turned, hips at ${key.pose.hips.map((v) => v.toFixed(2)).join(', ')}${key.place ? `, stands at ${key.place.at.map((v) => v.toFixed(2)).join(', ')} facing ${degrees(key.place.facing ?? 0)}` : ''}; pinned: ${pins.join(', ') || 'none'}${shapes.length ? `; hands: ${shapes.join(', ')}` : ''}${key.from ? `; started from ${key.from}` : ''}`;
}

function poseList({ args: [name], take, json }) {
  const study = staged(name, take);
  if (json) {
    console.log(JSON.stringify({ take: study.take, poses: study.stage.poses.map((key) => ({ id: key.id, figure: key.figure, frame: key.frame, place: key.place ?? null, from: key.from ?? null })) }, null, 1));
    return 0;
  }
  console.log(`${name} / ${study.take}: ${study.stage.poses.length} pose keys`);
  for (const figure of study.figures) {
    const keys = study.stage.poses.filter((key) => key.figure === figure.id);
    console.log(`figure ${figure.id}${figure.entry ? ` (${figure.entry})` : ''}: ${keys.length ? '' : 'no pose key'}`);
    for (const key of keys) console.log(`  ${key.id.padEnd(5)} f${String(key.frame).padEnd(5)} ${poseWords(key)}`);
  }
  return 0;
}

function poseShow({ args: [name, id], take, json }) {
  const study = staged(name, take);
  const key = study.stage.poses.find((each) => each.id === id);
  if (!key) throw new Error(`no pose key ${id} in ${study.take}`);
  if (json) console.log(JSON.stringify(key, null, 1));
  else {
    console.log(`${key.id}: figure ${key.figure} at f${key.frame}; ${poseWords(key)}`);
    for (const [bone, turn] of Object.entries(key.pose.turns)) console.log(`  ${bone.padEnd(20)} ${turn.map((v) => v.toFixed(4)).join(' ')}`);
  }
  return 0;
}

async function poseSave({ args: [name], take, figure = 'A' }) {
  const chosen = pickTake(name, take);
  const answer = await savePoses(name, chosen, figure);
  console.log(`${name} / ${chosen} / ${figure}: ${answer.keys} keys; wrote ${answer.written.join(', ')}${answer.note ? `; ${answer.note}` : ''}`);
  if (answer.build) console.log(`  build the clip: ${answer.build}\n  then look at it: ${answer.bench}`);
  return 0;
}

function usage() {
  const width = Math.max(...Object.keys(SUBS).map((sub) => sub.length));
  return ['usage: studio study <sub-verb> [arguments]; studio study <sub-verb> --help prints its flags', ...Object.entries(SUBS).map(([sub, { help }]) => `  ${sub.padEnd(width)}  ${help}`)].join('\n');
}

const [first, ...after] = process.argv.slice(2);
const sub = SUBS[`${first} ${after[0]}`] ? `${first} ${after[0]}` : first;
const rest = sub === first ? after : after.slice(1);
if (!sub || ['help', '--help', '-h'].includes(sub)) console.log(usage());
else if (!SUBS[sub]) {
  console.error(`study: no sub-verb ${sub}\n${usage()}`);
  process.exitCode = 1;
} else {
  try {
    process.exitCode = await SUBS[sub].job(readCommand(SUBS[sub].command, rest));
  } catch (error) {
    console.error(`study ${sub}: ${error.message}`);
    process.exitCode = 1;
  }
}
