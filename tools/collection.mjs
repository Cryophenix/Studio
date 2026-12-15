import { PROJECT } from '../config.mjs';
import { changeCollection, readCollections } from '../pipeline/collections.mjs';
import { KINDS, holds, holdsUnder, treeOf } from '../engine/shared/collectionRules.js';
import { flag, listOf, readCommand } from './cli.mjs';

const WHATS = ['list', 'set', 'add', 'remove', 'drop'];

const COLLECTION = {
  name: 'collection',
  usage: `usage: studio collection list [<kind>] [--json]
       studio collection set <kind> <id> [--title "<words>"] [--note "<words>"] [--match <pattern>,<pattern>] [--in <id>]
       studio collection add <kind> <id> <item>...
       studio collection remove <kind> <id> <item>...
       studio collection drop <kind> <id>
  a collection is a named list of items of one kind (${KINDS.join(', ')}), kept in <content>/collections/<kind>.json
  an item is what its page lists: a scene or place path, a prop id or a model file, an effect id, a motion case id
  set makes a collection or changes its words; match adds every item a pattern fits (* is any run of characters), "" clears it
  a collection may sit in another of its kind (--in, "" takes it out): picking the outer one shows what it and everything in it holds
  drop refuses a collection that holds others`,
  flags: [flag('--title <words>', 'set: the name shown in the pages'), flag('--note <words>', 'set: what the collection is for'), flag('--match <patterns>', 'set: patterns of items that belong without being listed'), flag('--in <id>', 'set: the collection this one sits in, "" for none'), flag('--json', 'list: as JSON')],
  check: (options) => {
    const [what, kind, id, ...items] = options.args;
    if (!WHATS.includes(what)) throw new Error(`takes ${WHATS.join(', ')}`);
    if (kind && !KINDS.includes(kind)) throw new Error(`no kind "${kind}": ${KINDS.join(', ')}`);
    if (what !== 'list' && !(kind && id)) throw new Error(`${what} takes a kind and a collection id`);
    if ((what === 'add' || what === 'remove') && !items.length) throw new Error(`${what} takes at least one item`);
    return { ...options, what, kind, id, items };
  },
};

const options = readCommand(COLLECTION);
const { what, kind, id, items } = options;
if (what === 'list') {
  const all = readCollections(PROJECT);
  if (options.json) console.log(JSON.stringify(kind ? all[kind] : all, null, 1));
  else for (const each of kind ? [kind] : KINDS) {
    const tree = treeOf(all[each]);
    console.log(`${each}: ${tree.length ? '' : 'no collection'}`);
    for (const { id: name, depth } of tree) {
      const collection = all[each][name];
      console.log(`  ${`${'  '.repeat(depth)}${name}`.padEnd(18)} ${collection.title}: ${(collection.items ?? []).length} listed${collection.match ? `, match ${collection.match.join(' ')}` : ''}${collection.note ? ` (${collection.note})` : ''}`);
    }
  }
} else {
  const existing = readCollections(PROJECT)[kind][id];
  if (what !== 'set' && !existing) throw new Error(`no ${kind} collection "${id}": studio collection set ${kind} ${id} --title "<words>"`);
  const change = what === 'drop' ? { drop: true } : what === 'add' ? { add: items } : what === 'remove' ? { remove: items } : { title: options.title ?? existing?.title ?? id, note: options.note, match: options.match === undefined ? undefined : listOf(options.match), in: options.in };
  let collections;
  try {
    collections = changeCollection(PROJECT, { kind, id, ...change })[kind];
  } catch (error) {
    console.error(`collection: ${error.message}`);
    process.exit(1);
  }
  const after = collections[id];
  if (what === 'remove') for (const item of items.filter((item) => holdsUnder(collections, id)(item))) console.log(`${item} still belongs: ${holds(after)(item) ? 'a pattern of match fits it' : `a collection in ${id} holds it`}`);
  console.log(after ? `${kind}/${id}: ${after.title}, ${(after.items ?? []).length} listed${after.match ? `, match ${after.match.join(' ')}` : ''}${after.in ? `, in ${after.in}` : ''}` : `${kind}/${id} dropped`);
}
