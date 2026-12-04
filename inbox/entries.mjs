import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic, writeJsonAtomic } from '../tools/atomic.mjs';
import { MAIN } from '../tools/checkout.mjs';

export const INBOX = join(MAIN, 'inbox');
const PICTURE = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/;

const noteFiles = () => (existsSync(INBOX) ? readdirSync(INBOX).filter((name) => name.endsWith('.json')).sort() : []);

function freeId(at) {
  const stamp = at.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '');
  for (let k = 1; ; k++) {
    const id = k === 1 ? stamp : `${stamp}-${k}`;
    if (!existsSync(join(INBOX, `${id}.json`))) return id;
  }
}

export function addNote({ text, picture, ...facts }) {
  const words = String(text ?? '').trim();
  if (!words) throw new Error('a note needs words');
  const drawn = PICTURE.exec(String(picture ?? ''));
  if (!drawn) throw new Error('a note needs its picture as a JPEG data URL');
  const at = new Date(), id = freeId(at);
  mkdirSync(INBOX, { recursive: true });
  writeAtomic(join(INBOX, `${id}.jpg`), Buffer.from(drawn[1], 'base64'));
  writeJsonAtomic(join(INBOX, `${id}.json`), { at: at.toISOString(), text: words, ...facts, picture: `${id}.jpg` });
  return { id, waiting: noteFiles().length };
}

export function waitingNotes() {
  return noteFiles().map((name) => ({ id: name.slice(0, -5), ...JSON.parse(readFileSync(join(INBOX, name), 'utf8')) }));
}

export function removeNote(id) {
  const file = join(INBOX, `${id}.json`);
  rmSync(join(INBOX, JSON.parse(readFileSync(file, 'utf8')).picture), { force: true });
  rmSync(file);
}
