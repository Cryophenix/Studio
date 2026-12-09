const SEARCH_FROM = 8;
const GAP = 6;

const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
};

let shown = null;

function close() {
  shown?.remove();
  shown = null;
}

addEventListener('pointerdown', (event) => {
  if (shown && !shown.contains(event.target) && !event.target.closest('[data-chooser]')) close();
});
addEventListener('keydown', (event) => {
  if (shown && event.key === 'Escape') close();
}, true);

export function chooser(button, { items, onPick, placeholder = 'find' }) {
  button.dataset.chooser = '';
  button.setAttribute('aria-haspopup', 'listbox');
  button.addEventListener('click', () => {
    if (shown?.owner === button) return close();
    close();
    const all = items();
    const find = element('input', { type: 'search', placeholder, className: 'find' });
    const list = element('ul', { className: 'list' });
    const fill = () => {
      const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
      const found = all.filter((item) => words.every((word) => `${item.label} ${item.note ?? ''} ${item.value}`.toLowerCase().includes(word)));
      list.replaceChildren(...found.map((item) => {
        const row = element('li', { title: item.title ?? item.value }, element('span', { textContent: item.label }), element('small', { textContent: item.note ?? '' }));
        row.classList.toggle('on', Boolean(item.on));
        row.addEventListener('click', () => {
          close();
          onPick(item.value);
        });
        return row;
      }));
      return found;
    };
    find.addEventListener('input', fill);
    find.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      const [first] = fill();
      if (!first) return;
      close();
      onPick(first.value);
    });
    shown = element('div', { className: 'chooser' });
    shown.owner = button;
    if (all.length >= SEARCH_FROM) shown.append(find);
    shown.append(list);
    fill();
    document.body.append(shown);
    const box = button.getBoundingClientRect();
    const below = innerHeight - box.bottom, above = box.top;
    shown.style.left = `${Math.max(GAP, Math.min(box.left, innerWidth - shown.offsetWidth - GAP))}px`;
    if (below >= above) Object.assign(shown.style, { top: `${box.bottom + GAP}px`, maxHeight: `${below - GAP * 2}px` });
    else Object.assign(shown.style, { bottom: `${innerHeight - box.top + GAP}px`, maxHeight: `${above - GAP * 2}px` });
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    if (all.length >= SEARCH_FROM) find.focus();
  });
}
