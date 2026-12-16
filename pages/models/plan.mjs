import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from '../../tools/atomic.mjs';
import { STATUSES } from './statuses.js';

const KIND_KEYS = ['id', 'title', 'items'];
const ITEM_KEYS = ['id', 'title', 'note', 'group', 'status', 'file', 'clips', 'picture'];

export const readPlan = (paths) => (paths.plan ? JSON.parse(readFileSync(paths.plan, 'utf8')) : null);

const itemsOf = (plan) => plan.kinds.flatMap((kind) => kind.items);
export const plannedFiles = (plan) => itemsOf(plan).map((item) => item.file).filter(Boolean);

export function planText(plan) {
  const kinds = plan.kinds.map(({ items, ...kind }) => `    {\n${Object.entries(kind).map(([key, value]) => `      ${JSON.stringify(key)}: ${JSON.stringify(value)},\n`).join('')}      "items": [\n${items.map((item) => `        ${JSON.stringify(item)}`).join(',\n')}\n      ]\n    }`);
  return `{\n  "kinds": [\n${kinds.join(',\n')}\n  ]\n}\n`;
}

export function setPlanStatus(paths, { id, status, file }) {
  const plan = readPlan(paths);
  if (!plan) throw new Error('no plan: models.plan in studio.config.mjs names its file');
  const item = itemsOf(plan).find((one) => one.id === id);
  if (!item) throw new Error(`no "${id}" in the plan`);
  if (!STATUSES.includes(status)) throw new Error(`a status is ${STATUSES.join(', ')}`);
  if (file) item.file = file;
  item.status = status;
  const problems = itemProblems(paths, item);
  if (problems.length) throw new Error(problems.join('; '));
  writeAtomic(paths.plan, planText(plan));
  return item;
}

function itemProblems(paths, item) {
  const missing = ['id', 'title', 'status'].filter((key) => !item[key]).map((key) => `${item.id ?? item.title ?? 'an item'} has no ${key}`);
  const unknown = Object.keys(item).filter((key) => !ITEM_KEYS.includes(key)).map((key) => `${item.id} has an unknown key ${key} (known: ${ITEM_KEYS.join(', ')})`);
  const status = STATUSES.includes(item.status) ? [] : [`${item.id}: a status is ${STATUSES.join(', ')}`];
  const gone = ['file', 'clips', 'picture'].filter((key) => item[key] && !existsSync(join(paths.root, item[key]))).map((key) => `${item.id}: no ${key} ${item[key]}`);
  const unmade = item.status !== 'waiting' && !item.file ? [`${item.id} is ${item.status} and names no file`] : [];
  return [...missing, ...unknown, ...status, ...gone, ...unmade];
}

export function planProblems(paths) {
  const plan = readPlan(paths);
  if (!plan) return [];
  const ids = itemsOf(plan).map((item) => item.id);
  return [
    ...plan.kinds.flatMap((kind) => Object.keys(kind).filter((key) => !KIND_KEYS.includes(key)).map((key) => `${kind.id} has an unknown key ${key} (known: ${KIND_KEYS.join(', ')})`)),
    ...[...new Set(ids.filter((id, n) => ids.indexOf(id) !== n))].map((id) => `${id} is in the plan twice`),
    ...itemsOf(plan).flatMap((item) => itemProblems(paths, item)),
  ];
}
