export const STATUSES = ['pending', 'proposed', 'done'];
export const SHOWN_STATUSES = ['done', 'proposed', 'pending'];
export const STATUS_TITLES = { done: 'Done', proposed: 'Proposed', pending: 'Pending' };
export const STATUS_WORDS = { done: 'accepted', proposed: 'waits for you', pending: 'nothing yet' };
export const MADE_KEYS = ['file', 'clips'];
export const OPEN_WORDS = ['row', 'file'];
export const OPEN_WORD = /\{(\w+)\}/g;

export const plannedModels = (plan) => plan.tables.flatMap((table) => table.columns.filter((column) => column.model).flatMap((column) => table.rows.map((row) => ({
  ...row.cells[column.id], id: row.id, title: row.title, group: row.group, table: table.id, column: column.id,
}))));

export function countsOf(table, column) {
  const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  for (const row of table.rows) {
    const status = row.cells[column.id]?.status;
    if (status in counts) counts[status] += 1;
  }
  return counts;
}

export function openedAt(column, row, cell) {
  if (!column.open || (cell.status === 'pending' && !column.rough)) return null;
  const words = { row: encodeURIComponent(row.id), file: cell.file && encodeURI(cell.file) };
  const missing = [...column.open.matchAll(OPEN_WORD)].some(([, word]) => !words[word]);
  return missing ? null : column.open.replace(OPEN_WORD, (_, word) => words[word]);
}
