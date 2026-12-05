import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic } from '../atomic.mjs';
import { PROJECT } from '../../config.mjs';
import { assetFile } from '../../engine/catalogue/files.mjs';
import { waitingNotes } from '../../pages/feedback/entries.mjs';

const DESIGN = PROJECT.content;
export const PASS = join(DESIGN, 'props-pass');
export const BATCHES = join(PASS, 'batches.json');

const today = () => new Date().toISOString().slice(0, 10);

export const readBatches = () => (existsSync(BATCHES) ? JSON.parse(readFileSync(BATCHES, 'utf8')) : { batches: [] });

const writeBatches = (record) => writeJsonAtomic(BATCHES, { batches: [...record.batches].sort((a, b) => a.number - b.number) });

function readEntry(id) {
  const file = assetFile(DESIGN, id);
  if (!existsSync(file)) throw new Error(`no catalogue/${id}.json in the content folder`);
  return { file, note: JSON.parse(readFileSync(file, 'utf8')) };
}

export function setReview(id, review) {
  const { file, note } = readEntry(id);
  if (note.review === review) return false;
  note.review = review;
  writeJsonAtomic(file, note);
  return true;
}

export function openBatch(number, ids) {
  const record = readBatches();
  if (record.batches.some((batch) => batch.number === number)) throw new Error(`batch ${number} exists already`);
  if (!ids.length) throw new Error('a batch needs the catalogue ids of its props');
  for (const id of ids) readEntry(id);
  const elsewhere = ids.filter((id) => record.batches.some((batch) => !batch.closed && batch.props.includes(id)));
  if (elsewhere.length) throw new Error(`already in an open batch: ${elsewhere.join(', ')}`);
  const props = [...new Set(ids)];
  for (const id of props) setReview(id, 'pending');
  record.batches.push({ number, props, opened: today(), closed: null });
  writeBatches(record);
  return props;
}

export const notedProps = () => new Set(waitingNotes().map((note) => note.asset).filter(Boolean));

export function closeBatch(number) {
  const record = readBatches(), batch = record.batches.find((b) => b.number === number);
  if (!batch) throw new Error(`no batch ${number}`);
  if (batch.closed) throw new Error(`batch ${number} closed on ${batch.closed}`);
  const noted = notedProps(), accepted = batch.props.filter((id) => !noted.has(id)), returned = batch.props.filter((id) => noted.has(id));
  for (const id of accepted) setReview(id, 'accepted');
  for (const id of returned) setReview(id, 'created');
  Object.assign(batch, { closed: today(), accepted, returned });
  writeBatches(record);
  return { accepted, returned };
}
