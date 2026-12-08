import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { PROJECT, inProject } from '../../config.mjs';
import { DEFAULT_TRACKS, NAME, TAKE_TYPES, byTime, cleanItem, cleanTrack, writtenJson } from './format.js';
import { factsOf, makeMedia } from './media.mjs';

export const STUDIES = PROJECT.studies;
export const NO_STUDIES = 'the project config names no study { folder: <folder> }';

export const readJson = (file, otherwise) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : otherwise);

export function folderOf(name, { made = true } = {}) {
  if (!NAME.test(name ?? '')) throw new Error(`a study's name is lower-case letters, digits and dashes: "${name}"`);
  if (!STUDIES) throw new Error(NO_STUDIES);
  const folder = join(STUDIES, name);
  if (made && !existsSync(join(folder, 'study.json'))) throw new Error(`no study "${name}": studio study new ${name} makes one`);
  return folder;
}

export const takeName = (take) => {
  if (!take || basename(take) !== take || !TAKE_TYPES.test(take)) throw new Error(`a take is a video file name in takes/ (mp4, webm, mov or mkv): "${take}"`);
  return take;
};

export const takesOf = (folder) => (existsSync(join(folder, 'takes')) ? readdirSync(join(folder, 'takes')).filter((file) => TAKE_TYPES.test(file)).sort() : []);
export const mediaFolder = (name, take) => join(PROJECT.out, 'study', name, take);
export const studyNames = () => (STUDIES && existsSync(STUDIES) ? readdirSync(STUDIES, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(join(STUDIES, entry.name, 'study.json'))).map((entry) => entry.name).sort() : []);

const timelineFile = (folder, take) => join(folder, 'timeline', `${take}.json`);
const proposalsFile = (folder, take) => join(folder, 'proposals', `${take}.json`);
const stageFile = (folder, take) => join(folder, 'stage', `${take}.json`);

export function readStage(folder, take) {
  return readJson(stageFile(folder, take), { take, figures: null, cameras: [], poses: [] });
}

export function writeStage(folder, take, { figures, cameras, poses }) {
  mkdirSync(join(folder, 'stage'), { recursive: true });
  writeFileSync(stageFile(folder, take), writtenJson({ take, figures, cameras, poses }, ['cameras', 'poses']));
}

export function readTracks(folder) {
  return readJson(join(folder, 'tracks.json'), { tracks: DEFAULT_TRACKS }).tracks.map(cleanTrack);
}

export function writeTracks(folder, tracks) {
  writeFileSync(join(folder, 'tracks.json'), writtenJson({ tracks: tracks.map(cleanTrack) }, ['tracks']));
}

export function readTimeline(folder, take) {
  return readJson(timelineFile(folder, take), { take, facts: null, items: [] });
}

export function readProposals(folder, take) {
  return readJson(proposalsFile(folder, take), { take, found: null, proposals: [] });
}

export function writeTimeline(folder, take, { facts, items }) {
  mkdirSync(join(folder, 'timeline'), { recursive: true });
  writeFileSync(timelineFile(folder, take), writtenJson({ take, facts, items: items.map(cleanItem).sort(byTime) }, ['items']));
}

export function writeProposals(folder, take, { found, proposals }) {
  mkdirSync(join(folder, 'proposals'), { recursive: true });
  writeFileSync(proposalsFile(folder, take), writtenJson({ take, found, proposals: proposals.map(cleanItem).sort(byTime) }, ['proposals']));
}

export function factsFor(name, take) {
  const folder = folderOf(name);
  const timeline = readTimeline(folder, take);
  if (timeline.facts) return timeline.facts;
  const facts = factsOf(join(folder, 'takes', takeName(take)));
  writeTimeline(folder, take, { ...timeline, facts });
  return facts;
}

export function mediaFor(name, take) {
  const facts = factsFor(name, take);
  return makeMedia(join(folderOf(name), 'takes', take), mediaFolder(name, take), facts);
}

export function describe(name) {
  const folder = folderOf(name);
  const study = readJson(join(folder, 'study.json'), {});
  const takes = takesOf(folder).map((take) => {
    const { facts, items } = readTimeline(folder, take);
    return { file: take, facts, items: items.length, proposals: readProposals(folder, take).proposals.length };
  });
  return { name, title: study.title ?? name, note: study.note ?? '', takes };
}

export function openStudy(name) {
  const folder = folderOf(name);
  const study = readJson(join(folder, 'study.json'), {});
  const takes = {};
  for (const take of takesOf(folder)) {
    let facts = readTimeline(folder, take).facts, problem = null;
    if (!facts) {
      try {
        facts = factsFor(name, take);
      } catch (error) {
        problem = error.message;
      }
    }
    takes[take] = { ...readTimeline(folder, take), facts, problem, ...readProposals(folder, take), stage: readStage(folder, take) };
  }
  return { name, study, tracks: readTracks(folder), takes };
}

export function saveStudy({ name, take, tracks, items, proposals, stage }) {
  const folder = folderOf(name);
  takeName(take);
  if (!Array.isArray(tracks) || !Array.isArray(items) || !Array.isArray(proposals)) throw new Error('a save gives tracks, items and proposals as lists');
  const ids = new Set(tracks.map((track) => track.id));
  for (const item of [...items, ...proposals]) {
    if (!ids.has(item.track)) throw new Error(`item ${item.id} is on track ${item.track}, which the study does not have`);
    if (!Number.isFinite(item.from)) throw new Error(`item ${item.id} has no start`);
  }
  writeTracks(folder, tracks);
  writeTimeline(folder, take, { facts: readTimeline(folder, take).facts, items });
  writeProposals(folder, take, { found: readProposals(folder, take).found, proposals });
  if (stage) writeStage(folder, take, stage);
  return { saved: new Date().toISOString() };
}

export function newStudy(name, { take, title, note } = {}) {
  const folder = folderOf(name, { made: false });
  if (existsSync(join(folder, 'study.json'))) throw new Error(`the study "${name}" is already there`);
  mkdirSync(join(folder, 'takes'), { recursive: true });
  writeFileSync(join(folder, 'study.json'), `${JSON.stringify({ title: title ?? name, note: note ?? '' }, null, 1)}\n`);
  writeTracks(folder, DEFAULT_TRACKS);
  const written = [inProject(PROJECT, join(folder, 'study.json')), inProject(PROJECT, join(folder, 'tracks.json'))];
  if (take) written.push(addTake(name, take));
  return written;
}

export function addTake(name, file) {
  const folder = folderOf(name);
  if (!existsSync(file)) throw new Error(`no file ${file}`);
  const take = takeName(basename(file));
  const to = join(folder, 'takes', take);
  if (existsSync(to)) throw new Error(`${name} already has a take ${take}`);
  mkdirSync(join(folder, 'takes'), { recursive: true });
  copyFileSync(file, to);
  factsFor(name, take);
  return inProject(PROJECT, to);
}
