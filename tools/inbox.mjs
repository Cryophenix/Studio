import { readCommand } from './cli.mjs';
import { removeNote, waitingNotes } from '../inbox/entries.mjs';
import { noteLines } from '../inbox/lines.mjs';

const DONE = 'done', ALL = 'all';

const command = {
  name: 'inbox',
  usage: [
    'usage: pnpm inbox                   every note the user sent from the browser (N on the live Hold and the props page), oldest first',
    '       pnpm inbox -- done <id>...   removes notes that are fixed or have become cards; "done all" removes every note',
  ].join('\n'),
  notes: [
    'Read each picture: the red marks on it are the user\'s. "mark" lines give what lies under the centre of each mark, in the order drawn.',
    '"eye" is the camera the picture was taken from; "again" shoots that whole view again, to look further than a cropped picture shows.',
    'pnpm probe -- at <x> <y> says what stands at a mark.',
  ].join('\n'),
  check(options) {
    const [verb, ...ids] = options.args;
    if (verb === undefined) return { remove: null };
    if (verb !== DONE || !ids.length) throw new Error('takes nothing, or done <id>...');
    return { remove: ids };
  },
};

const { remove } = readCommand(command);
if (remove) {
  const waiting = waitingNotes().map((note) => note.id);
  const ids = remove.includes(ALL) ? waiting : remove;
  const unknown = ids.filter((id) => !waiting.includes(id));
  if (unknown.length) {
    console.error(`inbox: no note ${unknown.join(', ')}; waiting: ${waiting.join(', ') || 'none'}`);
    process.exit(1);
  }
  for (const id of ids) removeNote(id);
  console.log(`${ids.length} note${ids.length === 1 ? '' : 's'} removed, ${waitingNotes().length} waiting`);
} else {
  const notes = waitingNotes();
  console.log(notes.length ? `${notes.length} note${notes.length > 1 ? 's' : ''} in the inbox, oldest first:` : 'The inbox is empty.');
  for (const note of notes) console.log(`\n${noteLines(note).join('\n')}`);
  if (notes.length) console.log(`\n${command.notes}`);
}
