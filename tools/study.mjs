import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT, inProject, studioCommand } from '../config.mjs';
import { clock, cleanItem, frameOf, isMark, nextId, slug, timeOf } from '../pages/study/format.js';
import { NO_FFMPEG, hasFfmpeg, streamFrames } from '../pages/study/media.mjs';
import { detect } from '../pages/study/detect.mjs';
import { NO_STUDIES, STUDIES, addTake, describe, factsFor, folderOf, mediaFor, newStudy, readProposals, readTimeline, readTracks, studyNames, takesOf, writeProposals, writeTimeline, writeTracks } from '../pages/study/store.mjs';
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
      usage: 'usage: studio study shot <name> [--take <file>] [--at <time>] [--select <id,...>] [--zoom <px a second>] [--scroll <seconds>] [--inspector off]\n  prints the command; under the shot service the page reads the study without the dev server',
      flags: [takeFlag, flag('--at <time>', 'the frame shown (default the first)'), flag('--select <ids>', 'items selected'), flag('--zoom <px>', 'pixels a second on the timeline (default: the whole take)'), flag('--scroll <seconds>', 'the time at the left edge of the timeline'), flag('--inspector <off>', 'off closes the inspector')],
      check: needs(1, 'give a study'),
    },
    job: shot,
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

function shot({ args: [name], take, at, select, zoom, scroll, inspector }) {
  const study = opened(name, take);
  if (hasFfmpeg()) mediaFor(name, study.take);
  const hash = [`f=${at === undefined ? 0 : timeIn(at, study.facts.fps)}`, ...(select ? [`sel=${select}`] : []), ...(zoom ? [`zoom=${zoom}`] : []), ...(scroll ? [`x=${scroll}`] : []), ...(inspector === 'off' ? ['inspector=off'] : [])].join('&');
  console.log(`${studioCommand('look')} "page:pages/study/?study=${name}&take=${encodeURIComponent(study.take)}#${hash}" --interface`);
  return 0;
}

function usage() {
  const width = Math.max(...Object.keys(SUBS).map((sub) => sub.length));
  return ['usage: studio study <sub-verb> [arguments]; studio study <sub-verb> --help prints its flags', ...Object.entries(SUBS).map(([sub, { help }]) => `  ${sub.padEnd(width)}  ${help}`)].join('\n');
}

const [sub, ...rest] = process.argv.slice(2);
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
