export const KINDS = ['scenes', 'models', 'vfx', 'motions', 'ui'];
export const COLLECTION_ID = /^[a-z0-9][a-z0-9-]*$/;

const KEYS = ['title', 'note', 'items', 'match', 'in'];
const SPECIAL = /[.+?^${}()|[\]\\]/g;
const shapeOf = (glob) => new RegExp(`^${glob.replace(SPECIAL, '\\$&').replaceAll('*', '.*')}$`);

export function holds(collection) {
  const listed = new Set(collection.items ?? []), shapes = (collection.match ?? []).map(shapeOf);
  return (item) => listed.has(item) || shapes.some((shape) => shape.test(item));
}

export const childrenOf = (all, id) => Object.keys(all).filter((child) => all[child].in === id);

export function underOf(all, id, seen = new Set()) {
  if (seen.has(id)) return [];
  seen.add(id);
  return [id, ...childrenOf(all, id).flatMap((child) => underOf(all, child, seen))];
}

export function holdsUnder(all, id) {
  const tests = underOf(all, id).map((each) => holds(all[each]));
  return (item) => tests.some((test) => test(item));
}

export function treeOf(all) {
  const walk = (id, depth) => [{ id, depth }, ...childrenOf(all, id).flatMap((child) => walk(child, depth + 1))];
  return Object.keys(all).filter((id) => !all[all[id].in]).flatMap((id) => walk(id, 0));
}

export function treeProblems(all) {
  const looped = new Set();
  return Object.entries(all).flatMap(([id, { in: parent }]) => {
    if (typeof parent !== 'string' || !parent || looped.has(id)) return [];
    if (!all[parent]) return [`${id} is in ${parent}, which is no collection of this kind`];
    const path = [id];
    for (let at = parent; at && all[at]; at = all[at].in) {
      path.push(at);
      if (at === id) {
        for (const each of path) looped.add(each);
        return [`${id} is inside itself: ${path.join(' in ')}`];
      }
      if (path.length > Object.keys(all).length) break;
    }
    return [];
  });
}

export function collectionProblems(kind, id, collection) {
  const problems = [];
  const strings = (list) => Array.isArray(list) && list.every((each) => typeof each === 'string' && each);
  if (!KINDS.includes(kind)) problems.push(`no kind "${kind}": ${KINDS.join(', ')}`);
  if (!COLLECTION_ID.test(id)) problems.push(`"${id}" is not a collection id: lower-case letters, digits and dashes`);
  if (typeof collection?.title !== 'string' || !collection.title) problems.push('a collection has a title');
  if (collection?.note !== undefined && typeof collection.note !== 'string') problems.push('note is words');
  if (collection?.items !== undefined && !strings(collection.items)) problems.push('items is a list of item names');
  if (collection?.match !== undefined && !strings(collection.match)) problems.push('match is a list of patterns, * for any run of characters');
  if (collection?.in !== undefined && !COLLECTION_ID.test(collection.in)) problems.push('in is the id of the collection it sits in');
  for (const key of Object.keys(collection ?? {})) if (!KEYS.includes(key)) problems.push(`unknown key "${key}"; a collection takes ${KEYS.join(', ')}`);
  return problems;
}

export function changed(collection, { title, note, add = [], remove = [], match, in: parent } = {}) {
  const gone = new Set(remove);
  const items = [...new Set([...(collection?.items ?? []), ...add])].filter((item) => !gone.has(item)).sort();
  const next = { title: title ?? collection?.title, note: note ?? collection?.note, items, match: match ?? collection?.match, in: parent ?? collection?.in };
  if (!next.note) delete next.note;
  if (!next.match?.length) delete next.match;
  if (!next.in) delete next.in;
  return next;
}
