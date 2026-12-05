import { readCommand } from './cli.mjs';
import { notesAbout, removeNote, waitingNotes } from '../pages/feedback/entries.mjs';
import { noteLines } from '../pages/feedback/lines.mjs';

const DONE = 'done', ALL = 'all', ABOUT = 'about';

const command = {
  name: 'inbox',
  usage: [
    'usage: studio inbox                 every note the user sent from the browser (N on any page of studio dev), oldest first',
    '       studio inbox done <id>...    removes notes that are fixed or have become cards; "done all" removes every note (a note about an asset moves to <inbox>/done/, its history)',
    '       studio inbox about <asset id> every comment about an asset, waiting and dealt with, each with its seed and camera',
  ].join('\n'),
  notes: [
    'Read each picture: the red marks on it are the user\'s. "mark" lines give what lies under the centre of each mark, in the order drawn (on pages with a scene).',
    '"eye" is the camera the picture was taken from; "address" opens the page as it was; "again" shoots that whole view again, to look further than a cropped picture shows.',
  ].join('\n'),
  check(options) {
    const [verb, ...ids] = options.args;
    if (verb === undefined) return { remove: null };
    if (verb === ABOUT && ids.length === 1) return { about: ids[0] };
    if (verb !== DONE || !ids.length) throw new Error('takes nothing, done <id>... or about <asset id>');
    return { remove: ids };
  },
};

const { remove, about } = readCommand(command);
if (about) {
  const notes = notesAbout(about);
  console.log(notes.length ? `${notes.length} comment${notes.length > 1 ? 's' : ''} about ${about}, oldest first:` : `No comment about ${about}.`);
  for (const note of notes) console.log(`\n${note.done ? '(dealt with) ' : ''}${noteLines(note).join('\n')}`);
} else if (remove) {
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
