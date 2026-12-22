import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeAtomic } from '../../tools/atomic.mjs';
import { MADE_KEYS, OPEN_WORD, OPEN_WORDS, STATUSES, plannedModels } from './cells.js';

const PLAN_KEYS = ['tables'];
const TABLE_KEYS = ['id', 'title', 'columns', 'rows'];
const COLUMN_KEYS = ['id', 'title', 'open', 'model', 'rough'];
const ROW_KEYS = ['id', 'title', 'group', 'cells'];
const CELL_KEYS = ['status', 'file', 'note', 'clips', 'picture'];
const FILE_KEYS = ['file', 'clips', 'picture'];

export const readPlan = (paths) => (existsSync(paths.plan) ? JSON.parse(readFileSync(paths.plan, 'utf8')) : null);
export const plannedFiles = (plan) => plannedModels(plan).map((item) => item.file).filter(Boolean);
const planName = (paths) => relative(paths.root, paths.plan);

const list = (key, values, indent) => `${indent}${JSON.stringify(key)}: [\n${values.map((value) => `${indent}  ${JSON.stringify(value)}`).join(',\n')}\n${indent}]`;

export function planText(plan) {
  const tables = plan.tables.map(({ columns, rows, ...table }) => [
    '    {',
    [...Object.entries(table).map(([key, value]) => `      ${JSON.stringify(key)}: ${JSON.stringify(value)}`), list('columns', columns, '      '), list('rows', rows, '      ')].join(',\n'),
    '    }',
  ].join('\n'));
  return `{\n  "tables": [\n${tables.join(',\n')}\n  ]\n}\n`;
}

function placeOf(plan, { table: tableId, row: rowId, column: columnId }) {
  const table = plan.tables.find((one) => one.id === tableId);
  if (!table) throw new Error(`no table "${tableId}" in the plan (${plan.tables.map((one) => one.id).join(', ')})`);
  const column = table.columns.find((one) => one.id === columnId);
  if (!column) throw new Error(`no column "${columnId}" in ${table.id} (${table.columns.map((one) => one.id).join(', ')})`);
  const row = table.rows.find((one) => one.id === rowId);
  if (!row) throw new Error(`no row "${rowId}" in ${table.id}`);
  return { table, column, row };
}

export function setPlanStatus(paths, { status, file, ...asked }) {
  const plan = readPlan(paths);
  if (!plan) throw new Error(`no plan: ${planName(paths)} does not exist`);
  const { table, column, row } = placeOf(plan, asked);
  if (!STATUSES.includes(status)) throw new Error(`a status is ${STATUSES.join(', ')}`);
  if (status === 'pending' && file) throw new Error('a pending cell names no file');
  row.cells[column.id] ??= {};
  const cell = row.cells[column.id];
  cell.status = status;
  if (file) cell.file = file;
  if (status === 'pending') for (const key of MADE_KEYS) delete cell[key];
  const problems = cellProblems(paths, `${table.id}/${row.id}/${column.id}`, cell);
  if (problems.length) throw new Error(problems.join('; '));
  writeAtomic(paths.plan, planText(plan));
  return { table: table.id, row: row.id, column: column.id, ...cell };
}

const unknownKeys = (where, object, known) => Object.keys(object).filter((key) => !known.includes(key)).map((key) => `${where} has an unknown key ${key} (known: ${known.join(', ')})`);
const missingKeys = (where, object, needed) => needed.filter((key) => !object[key]).map((key) => `${where} has no ${key}`);
const twice = (where, ids) => [...new Set(ids.filter((id, n) => ids.indexOf(id) !== n))].map((id) => `${where}: ${id} is there twice`);

function cellProblems(paths, where, cell) {
  if (!cell) return [`${where} has no cell`];
  const made = MADE_KEYS.filter((key) => cell[key]);
  return [
    ...unknownKeys(where, cell, CELL_KEYS),
    ...(STATUSES.includes(cell.status) ? [] : [`${where}: a status is ${STATUSES.join(', ')}`]),
    ...FILE_KEYS.filter((key) => cell[key] && !existsSync(join(paths.root, cell[key]))).map((key) => `${where}: no ${key} ${cell[key]}`),
    ...(cell.status !== 'pending' && STATUSES.includes(cell.status) && !cell.file ? [`${where} is ${cell.status} and names no file`] : []),
    ...(cell.status === 'pending' && made.length ? [`${where} is pending and names a ${made.join(' and ')}: pending is nothing made`] : []),
  ];
}

function columnProblems(where, column) {
  const words = [...(column.open ?? '').matchAll(OPEN_WORD)].map(([, word]) => word).filter((word) => !OPEN_WORDS.includes(word));
  return [...unknownKeys(where, column, COLUMN_KEYS), ...missingKeys(where, column, ['id', 'title']), ...words.map((word) => `${where}: open fills only ${OPEN_WORDS.map((one) => `{${one}}`).join(' and ')}, not {${word}}`)];
}

function tableProblems(paths, table) {
  const columns = table.columns ?? [], rows = table.rows ?? [];
  return [
    ...unknownKeys(table.id, table, TABLE_KEYS),
    ...missingKeys(table.id ?? 'a table', table, TABLE_KEYS),
    ...twice(`${table.id} columns`, columns.map((column) => column.id)),
    ...twice(`${table.id} rows`, rows.map((row) => row.id)),
    ...columns.flatMap((column) => columnProblems(`${table.id}/${column.id}`, column)),
    ...rows.flatMap((row) => {
      const where = `${table.id}/${row.id}`;
      return [
        ...unknownKeys(where, row, ROW_KEYS),
        ...missingKeys(where, row, ['id', 'title', 'cells']),
        ...Object.keys(row.cells ?? {}).filter((id) => !columns.some((column) => column.id === id)).map((id) => `${where} has a cell for ${id}, which is no column of ${table.id}`),
        ...columns.flatMap((column) => cellProblems(paths, `${where}/${column.id}`, row.cells?.[column.id])),
      ];
    }),
  ];
}

async function rowListProblems(paths, plan) {
  if (!paths.planRows) return [];
  const lists = (await import(pathToFileURL(paths.planRows).href)).default;
  const listed = relative(paths.root, paths.planRows);
  return Object.entries(lists).flatMap(([tableId, ids]) => {
    const table = plan.tables.find((one) => one.id === tableId);
    if (!table) return [`${listed} lists rows for ${tableId}, a table the plan does not have`];
    const held = table.rows.map((row) => row.id);
    return [
      ...ids.filter((id) => !held.includes(id)).map((id) => `${tableId} has no row ${id}, which ${listed} lists`),
      ...held.filter((id) => !ids.includes(id)).map((id) => `${tableId}/${id} is a row ${listed} does not list`),
    ];
  });
}

export async function planProblems(paths) {
  const plan = readPlan(paths);
  if (!plan) return [];
  const tables = plan.tables ?? [];
  const shape = [...unknownKeys(planName(paths), plan, PLAN_KEYS), ...twice('tables', tables.map((table) => table.id)), ...tables.flatMap((table) => tableProblems(paths, table))];
  if (tables.some((table) => !Array.isArray(table.columns) || !Array.isArray(table.rows))) return shape;
  return [...shape, ...twice('the model rows of every table', plannedModels(plan).map((item) => item.id)), ...(await rowListProblems(paths, plan))];
}
