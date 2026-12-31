(() => {
  const PAINT_MS = 30, TICK_MS = 1000, MOST_LINES = 12;
  const panel = document.getElementById('trouble'), list = panel.querySelector('div'), status = document.getElementById('status'), sections = new Map();
  let doing = 'Opening the page', began = performance.now(), ticking = 0;

  const make = (name, text, parent) => {
    const element = document.createElement(name);
    element.textContent = text;
    parent.append(element);
    return element;
  };

  function sectionOf(what) {
    if (!sections.has(what)) {
      const section = document.createElement('section');
      make('h2', what, section);
      list.append(section);
      sections.set(what, { section, lines: new Set(), more: null });
    }
    return sections.get(what);
  }

  function tell(what, why = '', choices = []) {
    const kept = sectionOf(what), { section, lines } = kept;
    panel.hidden = false;
    if (lines.has(why)) return;
    lines.add(why);
    if (lines.size > MOST_LINES) (kept.more ??= make('p', '', section)).textContent = `and ${lines.size - MOST_LINES} more, in the browser's console`;
    else if (why) make('p', why, section);
    for (const [label, act] of choices) {
      make('button', label, section).addEventListener('click', () => {
        act();
        section.remove();
        sections.delete(what);
        panel.hidden = !sections.size;
      });
    }
  }

  const say = () => { status.textContent = `${doing} (${Math.round((performance.now() - began) / 1000)} s)`; };
  function step(text) {
    doing = text;
    clearInterval(ticking);
    ticking = setInterval(say, TICK_MS);
    say();
    return new Promise((painted) => setTimeout(painted, PAINT_MS));
  }
  function ready() {
    doing = '';
    clearInterval(ticking);
    status.textContent = '';
  }

  function failed(error) {
    const why = String(error?.message ?? error);
    if (!doing) return tell('Something in the page failed', why);
    clearInterval(ticking);
    status.textContent = '';
    tell('The scene did not load', `While ${doing.charAt(0).toLowerCase()}${doing.slice(1)}: ${why}`, [['Reload the page', () => location.reload()]]);
  }

  window.addEventListener('error', ({ target, error }) => {
    if (target instanceof HTMLScriptElement) failed(`${target.src}, or a file it imports, did not load; the dev server's window says which`);
    else if (error) failed(error);
  }, true);
  window.addEventListener('unhandledrejection', ({ reason }) => failed(reason));
  window.addEventListener('studio:problem', ({ detail }) => tell(detail.what, detail.why));
  window.addEventListener('studio:progress', ({ detail }) => { doing &&= detail; });
  panel.querySelector('button').addEventListener('click', () => { panel.hidden = true; });
  say();

  window.trouble = { tell, step, ready };
})();
