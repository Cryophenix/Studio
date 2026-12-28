import { join } from 'node:path';
import { INBOX, waitingNotes } from './entries.mjs';
import { studioCommand } from '../../config.mjs';
import { NODE } from '../../engine/scene/address.js';

const HEADED = ['id', 'at', 'text', 'page', 'where', 'picture', 'crop', 'marks', 'eye', 'size', 'url'];
const WIDTH = 11;
const AGAIN_LONGEST_SIDE = 1600;

const row = (name, value) => `  ${name.padEnd(WIDTH)}${value}`;

function markText(mark) {
  if (!mark) return 'nothing under it';
  if (mark.at) return `${mark.object ? `${mark.object}${mark.copy === undefined ? '' : ` (copy ${mark.copy}${mark.node ? `, ${mark.node}` : ''})`}, ` : ''}plan ${mark.at.join(',')} at height ${mark.height}, ${mark.away} m away`;
  if ('part' in mark) return `${mark.object ? `${mark.object} ` : ''}part ${mark.part} (${mark.material})`;
  return JSON.stringify(mark);
}

function cropText(crop) {
  const [left, top, right, bottom] = crop.map((part) => `${Math.round(part * 100)}%`);
  return `the view from ${left},${top} (left, top) to ${right},${bottom}`;
}

function eyeText(eye, size) {
  const picture = size ? `, picture ${size.join('x')}` : '';
  if (eye.at) return `plan ${eye.at.join(',')} at height ${eye.height}, heading ${eye.heading}, pitch ${eye.pitch}, lens ${eye.lens}${picture}`;
  return `yaw ${eye.yaw}, pitch ${eye.pitch}, ${eye.distance} m from ${eye.target.join(',')}, lens ${eye.lens}${picture}`;
}

function againText({ view, size, profile, url }) {
  const scale = Math.min(1, AGAIN_LONGEST_SIDE / Math.max(...size));
  const sized = `--size ${size.map((side) => Math.round(side * scale)).join('x')}`;
  const address = new URL(url);
  if (!view) return `${studioCommand('look')} "page:${address.pathname.slice(1)}${address.search}${address.hash}" ${sized}`;
  const node = address.searchParams.get(NODE);
  const places = node ? [`--scene "${node}"`, ...(node.includes('/') ? ['--isolate'] : [])] : [];
  return [`${studioCommand('look')} ${view}`, sized, ...(profile ? [`--profile ${profile}`] : []), ...places].join(' ');
}

export function noteLines(note) {
  const facts = Object.entries(note).filter(([name, value]) => !HEADED.includes(name) && value !== '');
  return [
    `${note.id}  ${[note.page, note.where].filter(Boolean).join(' · ')}`,
    ...note.text.split('\n').map((line) => `  > ${line}`),
    row('picture', join(INBOX, note.picture)),
    ...(note.crop ? [row('crop', cropText(note.crop))] : []),
    ...(note.marks ?? []).map((mark, k) => row(`mark ${k + 1}`, markText(mark))),
    ...(note.eye ? [row('eye', eyeText(note.eye, note.size))] : []),
    ...(note.url ? [row('address', note.url)] : []),
    ...(note.url && new URL(note.url).searchParams.get(NODE) ? [row('node', new URL(note.url).searchParams.get(NODE))] : []),
    ...(note.url && note.size ? [row('again', againText(note))] : []),
    ...facts.map(([name, value]) => row(name, typeof value === 'string' ? value : JSON.stringify(value))),
  ];
}

export function assetNoteLines(id) {
  const notes = waitingNotes().filter((note) => note.asset === id);
  if (!notes.length) return [`${id}  no note about it waits in the inbox`];
  return [`${id}  ${notes.length} note${notes.length > 1 ? 's' : ''} about it wait${notes.length > 1 ? '' : 's'} in the inbox:`, ...notes.flatMap(noteLines).map((line) => `  ${line}`)];
}
