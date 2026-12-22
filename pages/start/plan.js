import { SHOWN_STATUSES, STATUS_TITLES, STATUS_WORDS, countsOf, openedAt } from '../models/cells.js';
import { decide, readPlan } from '../models/planned.js';
import { projectUrl } from '../../engine/shared/project.js';
import './plan.css';

const STUDIO_PAGES = new URL('../', import.meta.url);
const LINES_PER_COLUMN = 16;
const LIST_COLUMN_PX = 214;
const HIDE_MS = 160;

const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children.filter((child) => child !== null));
  return made;
};
const hrefOf = (address) => (address.startsWith('/') ? projectUrl(address.slice(1)) : new URL(address, STUDIO_PAGES).href);
const groupsOf = (rows) => [...new Set(rows.map((row) => row.group ?? ''))];
const swatch = (status) => element('i', { className: `swatch ${status}` });
const legendItem = (status) => element('span', {}, swatch(status), element('span', {}, element('b', { textContent: STATUS_TITLES[status] }), `: ${STATUS_WORDS[status]}`));

function head(table, column) {
  const counts = countsOf(table, column);
  return element('div', { className: 'head', title: SHOWN_STATUSES.map((status) => `${counts[status]} ${status}`).join(', ') },
    element('b', { textContent: column.title }),
    element('span', { className: 'counts' }, ...SHOWN_STATUSES.map((status) => element('i', { className: status, textContent: String(counts[status]) }))),
    element('span', { className: 'meter' }, ...SHOWN_STATUSES.map((status) => element('i', { className: status, style: `flex-grow:${counts[status]}` }))));
}

export function planGrid(box, planned, onDrawn) {
  const tables = box.querySelector('.tables'), tip = element('div', { className: 'tip', hidden: true });
  let plan = planned, hiding = 0, shown = null;
  box.querySelector('header').append(element('span', { className: 'legend' }, ...SHOWN_STATUSES.map(legendItem)));
  box.append(tip);

  function cellOf(table, column, row) {
    const cell = row.cells[column.id];
    const address = openedAt(column, row, cell);
    const made = address ? element('a', { href: hrefOf(address) }) : element('span', { tabIndex: 0 });
    made.className = `cell ${cell.status}`;
    made.setAttribute('aria-label', `${row.title}, ${column.title}: ${cell.status}`);
    const show = () => showTip(made, { table, column, row, cell, address });
    made.addEventListener('mouseenter', show);
    made.addEventListener('focus', show);
    made.addEventListener('mouseleave', hideSoon);
    made.addEventListener('blur', hideSoon);
    return made;
  }

  function rowName(column, row) {
    const address = openedAt(column, row, row.cells[column.id]);
    const props = { className: 'name', textContent: row.title, title: row.title };
    return address ? element('a', { ...props, href: hrefOf(address) }) : element('span', props);
  }

  function matrix(table) {
    const grid = element('div', { className: 'grid', style: `grid-template-columns:minmax(120px,1fr) repeat(${table.columns.length},84px)` }, element('span'), ...table.columns.map((column) => head(table, column)));
    for (const group of groupsOf(table.rows)) {
      if (group) grid.append(element('h4', { textContent: group }));
      for (const row of table.rows.filter((one) => (one.group ?? '') === group)) grid.append(element('span', { className: 'name', textContent: row.title, title: row.title }), ...table.columns.map((column) => cellOf(table, column, row)));
    }
    return grid;
  }

  function list(table) {
    const [column] = table.columns;
    const rows = element('div', { className: 'rows' }, ...groupsOf(table.rows).map((group) => {
      const held = table.rows.filter((one) => (one.group ?? '') === group);
      return element('div', { className: held.length > LINES_PER_COLUMN ? 'group long' : 'group' },
        group ? element('h4', { textContent: group }) : null,
        ...held.map((row) => element('div', { className: 'row' }, cellOf(table, column, row), rowName(column, row))));
    }));
    return [head(table, column), rows];
  }

  function block(table) {
    const lines = table.rows.length + groupsOf(table.rows).filter(Boolean).length;
    const listed = table.columns.length === 1;
    return element('section', { className: `table ${listed ? 'list' : 'matrix'}`, style: listed ? `flex:${lines} 1 ${Math.ceil(lines / LINES_PER_COLUMN) * LIST_COLUMN_PX}px` : '' },
      element('h3', {}, table.title, element('small', { textContent: `${table.rows.length} ${table.rows.length === 1 ? 'row' : 'rows'}` })),
      ...(listed ? list(table) : [matrix(table)]));
  }

  function draw() {
    tables.replaceChildren(...plan.tables.map(block));
  }

  async function decided(cell, status) {
    try {
      await decide(cell, status);
      plan = (await readPlan()) ?? plan;
      tip.hidden = true;
      draw();
    } catch (error) {
      tip.querySelector('.said').textContent = error.message;
    }
  }

  function showTip(target, { table, column, row, cell, address }) {
    clearTimeout(hiding);
    shown = target;
    const place = { table: table.id, row: row.id, column: column.id };
    tip.replaceChildren(...[
      element('div', { className: 'what' }, element('b', { textContent: row.title }), ` · ${column.title}`),
      element('div', { className: 'status' }, swatch(cell.status), `${STATUS_TITLES[cell.status]}: ${STATUS_WORDS[cell.status]}`),
      cell.file ? element('div', { className: 'file', textContent: cell.file }) : null,
      cell.note ? element('div', { className: 'words', textContent: cell.note }) : null,
      address ? element('div', { className: 'words', textContent: 'Click the cell to open it.' }) : null,
      cell.status === 'proposed' ? element('div', { className: 'actions' },
        element('button', { type: 'button', className: 'accept', textContent: 'Accept', onclick: () => decided(place, 'done') }),
        element('button', { type: 'button', textContent: 'Refuse', onclick: () => decided(place, 'pending') })) : null,
      element('div', { className: 'said' }),
    ].filter(Boolean));
    tip.hidden = false;
    const at = target.getBoundingClientRect(), room = tip.getBoundingClientRect();
    const left = Math.min(Math.max(8, at.left + at.width / 2 - room.width / 2), innerWidth - room.width - 8);
    const below = at.bottom + 6 + room.height < innerHeight;
    tip.style.left = `${left}px`;
    tip.style.top = `${below ? at.bottom + 6 : at.top - 6 - room.height}px`;
  }

  function hideSoon() {
    clearTimeout(hiding);
    hiding = setTimeout(() => {
      if (tip.matches(':hover') || tip.contains(document.activeElement) || shown?.matches(':hover')) return;
      tip.hidden = true;
    }, HIDE_MS);
  }

  tip.addEventListener('mouseleave', hideSoon);
  tip.addEventListener('focusout', hideSoon);
  addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });
  addEventListener('focus', async () => {
    plan = (await readPlan()) ?? plan;
    draw();
  });
  draw();
  onDrawn();
}
