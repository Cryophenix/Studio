import { relative, resolve } from 'node:path';
import { PROJECT, inProject } from '../config.mjs';
import { planProblems, readPlan, setPlanStatus } from '../pages/models/plan.mjs';
import { STATUSES, countsOf } from '../pages/models/cells.js';
import { flag, readCommand } from './cli.mjs';

const LETTERS = { done: 'D', proposed: 'P', pending: '.' };
const LEGEND = STATUSES.toReversed().map((status) => `${LETTERS[status]} ${status}`).join(', ');

const PLAN = {
  name: 'plan',
  usage: `usage: studio plan [<table>]                                  every table, or one: counts per column, then a letter per cell (${LEGEND})
       studio plan status <table> <row> <column> ${STATUSES.join('|')} [--file <path>]
                                                             moves one cell: proposed and done name a file, pending drops it; done only on the user's word
       studio plan check                                     exit 1 when a proposed or done cell names a missing file, a pending one names a file, or a table's rows differ from the lists plan.rows gives`,
  flags: [flag('--file <path>', 'with status: what was made for the cell, a path from the project root')],
  notes: "the plan is <content>/plan.json; the Overview shows it as a grid and the Characters and weapons page its model columns, and their Accept and Refuse write the same status",
};

function tableLines(table) {
  const width = Math.max(...table.columns.map((column) => column.id.length));
  const rowWidth = Math.max(...table.rows.map((row) => row.id.length));
  const counts = table.columns.map((column) => {
    const count = countsOf(table, column);
    return `  ${column.id.padEnd(width)}  ${STATUSES.toReversed().map((status) => `${String(count[status]).padStart(3)} ${status}`).join('  ')}`;
  });
  const groups = [...new Set(table.rows.map((row) => row.group ?? ''))];
  const rows = groups.flatMap((group) => [
    ...(group ? [`  ${group}`] : []),
    ...table.rows.filter((row) => (row.group ?? '') === group).map((row) => `    ${row.id.padEnd(rowWidth)}  ${table.columns.map((column) => LETTERS[row.cells[column.id]?.status] ?? '?').join(' ')}  ${row.title}`),
  ]);
  return [`${table.title} (${table.id}): ${table.rows.length} rows; columns ${table.columns.map((column) => column.id).join(', ')}`, ...counts, ...rows];
}

function show(plan, tableId) {
  const tables = tableId ? plan.tables.filter((table) => table.id === tableId) : plan.tables;
  if (!tables.length) throw new Error(`no table "${tableId}" in the plan (${plan.tables.map((table) => table.id).join(', ')})`);
  console.log([`${relative(PROJECT.root, PROJECT.plan)}: ${LEGEND}`, ...tables.flatMap((table) => ['', ...tableLines(table)])].join('\n'));
}

async function run({ args: [verb, ...words], file }) {
  const plan = readPlan(PROJECT);
  if (!plan) throw new Error(`no plan: ${relative(PROJECT.root, PROJECT.plan)} does not exist`);
  if (verb === 'status') {
    const [table, row, column, status] = words;
    if (!status) throw new Error(`status takes <table> <row> <column> ${STATUSES.join('|')}`);
    const cell = setPlanStatus(PROJECT, { table, row, column, status, file: file && inProject(PROJECT, resolve(file)) });
    return console.log(`${cell.table}/${cell.row}/${cell.column}: ${cell.status}${cell.file ? `, ${cell.file}` : ''}`);
  }
  if (verb === 'check') {
    const problems = await planProblems(PROJECT);
    if (problems.length) throw new Error(`${relative(PROJECT.root, PROJECT.plan)}\n  ${problems.join('\n  ')}`);
    return console.log(`plan: ${plan.tables.map((table) => `${table.rows.length} ${table.title.toLowerCase()}`).join(', ')}, no problem`);
  }
  if (words.length) throw new Error(`one table at most, or status, or check`);
  return show(plan, verb);
}

try {
  await run(readCommand(PLAN));
} catch (error) {
  console.error(`plan: ${error.message}`);
  process.exit(1);
}
