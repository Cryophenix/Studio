export const KINDS = ['scenes', 'models', 'vfx', 'motions', 'ui'];
export const COLLECTION_ID = /^[a-z0-9][a-z0-9-]*$/;

const SPECIAL = /[.+?^${}()|[\]\\]/g;
const shapeOf = (glob) => new RegExp(`^${glob.replace(SPECIAL, '\\$&').replaceAll('*', '.*')}$`);

export function holds(collection) {
  const listed = new Set(collection.items ?? []), shapes = (collection.match ?? []).map(shapeOf);
  return (item) => listed.has(item) || shapes.some((shape) => shape.test(item));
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
  for (const key of Object.keys(collection ?? {})) if (!['title', 'note', 'items', 'match'].includes(key)) problems.push(`unknown key "${key}"`);
  return problems;
}

export function changed(collection, { title, note, add = [], remove = [], match } = {}) {
  const gone = new Set(remove);
  const items = [...new Set([...(collection?.items ?? []), ...add])].filter((item) => !gone.has(item)).sort();
  const next = { title: title ?? collection?.title, note: note ?? collection?.note, items, match: match ?? collection?.match };
  if (!next.note) delete next.note;
  if (!next.match?.length) delete next.match;
  return next;
}
