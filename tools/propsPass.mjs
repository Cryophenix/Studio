import { relative } from 'node:path';
import { PROJECT } from '../config.mjs';
import { readCommand } from './cli.mjs';
import { catalogueAt } from '../engine/catalogue/files.mjs';
import { REVIEWS, reviewWords } from '../engine/catalogue/review.js';
import { inventory } from './propsPass/inventory.mjs';
import { proposeBatches } from './propsPass/proposal.mjs';
import { writeInventory } from './propsPass/report.mjs';
import { BATCHES, PASS, closeBatch, notedProps, openBatch, readBatches, setReview } from './propsPass/batches.mjs';

const COMMAND = {
  name: 'props-pass',
  usage: `props-pass: the pass over every prop, its review states and batches in <content>/props-pass/.
  studio props-pass inventory          every catalogue id the scenes place: copies, scenes, areas, triangles, source, clash (props running into a copy, by probe clash); proposed batches; gives every catalogue entry without a review "created"
  studio props-pass open <n> <ids...>  opens batch n: its props become "pending review"
  studio props-pass close <n>          closes batch n: a prop with a note waiting in the inbox goes back to "created", every other one is accepted
  studio props-pass status             counts by review state, and each batch`,
};

const DESIGN = PROJECT.content;
const options = readCommand(COMMAND);
const [action, ...rest] = options.args;
const shown = (file) => relative(PROJECT.root, file).replaceAll('\\', '/');
const numberOf = (text) => {
  const number = Number(text);
  if (!Number.isInteger(number) || number < 1) throw new Error(`a batch number is a whole number from 1, not ${JSON.stringify(text)}`);
  return number;
};

function startReviews() {
  let given = 0;
  for (const asset of catalogueAt(DESIGN)) if (asset.note.review === undefined && setReview(asset.id, 'created')) given++;
  return given;
}

async function runInventory() {
  const given = startReviews();
  const found = await inventory(), proposed = proposeBatches(found.props);
  writeInventory(found, proposed);
  console.log(`${found.props.length} props in use, ${found.unused.length} catalogue ids placed nowhere, ${found.unlisted.length} placed ids made in code without a catalogue file${given ? `; ${given} entries given review "created"` : ''}`);
  console.log(`${proposed.length} batches proposed; written ${shown(PASS)}/inventory.md and inventory.json`);
}

function status() {
  const catalogue = [...catalogueAt(DESIGN)], noted = notedProps();
  const counts = REVIEWS.map((review) => `${catalogue.filter((a) => a.review === review).length} ${reviewWords(review)}`);
  console.log(`${catalogue.length} catalogue entries: ${counts.join(', ')}`);
  const { batches } = readBatches();
  if (!batches.length) return console.log(`no batch yet (${shown(BATCHES)})`);
  for (const batch of batches) {
    const notes = batch.props.filter((id) => noted.has(id));
    const state = batch.closed ? `closed ${batch.closed}: ${batch.accepted.length} accepted, ${batch.returned.length} back to created` : `open since ${batch.opened}, ${notes.length} with a note waiting${notes.length ? ` (${notes.join(', ')})` : ''}`;
    console.log(`batch ${batch.number}  ${batch.props.length} props, ${state}`);
  }
}

try {
  if (action === 'inventory') await runInventory();
  else if (action === 'open') {
    const props = openBatch(numberOf(rest[0]), rest.slice(1));
    console.log(`batch ${rest[0]} opened: ${props.length} props pending review; on the props page pick "Batch ${rest[0]}" to go through them`);
  } else if (action === 'close') {
    const { accepted, returned } = closeBatch(numberOf(rest[0]));
    console.log(`batch ${rest[0]} closed: ${accepted.length} accepted, ${returned.length} back to created${returned.length ? ` (${returned.join(', ')}; their notes stay in the inbox)` : ''}`);
  } else if (action === 'status') status();
  else throw new Error(`say inventory, open, close or status${action ? `, not ${action}` : ''}`);
} catch (error) {
  console.error(`props-pass: ${error.message}`);
  process.exit(1);
}
