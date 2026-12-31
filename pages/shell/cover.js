const STEPS = ['Code', 'Models', 'Shaders', 'First picture'];
const LEARNT = 'studio.loads';
const learnt = () => JSON.parse(localStorage.getItem(LEARNT) ?? '{}');

export function loadingCover(box) {
  let shown = null;

  function build(page) {
    box.innerHTML = '<b></b><div class="bar"><i></i></div><ol></ol>';
    box.querySelector('ol').append(...STEPS.map((name) => {
      const row = document.createElement('li');
      row.append(Object.assign(document.createElement('span'), { textContent: name }), document.createElement('span'));
      return row;
    }));
    shown = page;
  }

  function draw({ title, path, step }) {
    const at = Math.max(0, STEPS.indexOf(step?.name)), total = step?.total || learnt()[path]?.[step?.name];
    box.querySelector('b').textContent = title ? `Opening ${title.replace(/ · Studio$/, '')}` : 'Opening';
    box.querySelectorAll('li').forEach((row, n) => {
      row.className = n < at ? 'done' : n === at ? 'now' : '';
      row.lastChild.textContent = n < at ? 'done' : n === at && step?.done ? `${step.done}${total ? ` of ${Math.max(total, step.done)}` : ''}` : '';
    });
  }

  return {
    show(page) {
      if (shown !== page) build(page);
      draw(page);
      box.hidden = false;
    },
    hide() {
      shown = null;
      box.hidden = true;
    },
    learn(path, counted) {
      localStorage.setItem(LEARNT, JSON.stringify({ ...learnt(), [path]: counted }));
    },
  };
}
