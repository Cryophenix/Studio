const WORD = 'state';
const KEY = 'KeyT';
const KEYS_SAID = 'T goes to the next state, Shift T to the one before';

export function offerStates(states, group, { show }) {
  if (states.length < 2) return;
  const asked = new URLSearchParams(location.search).get(WORD);
  let shown = Math.max(0, states.findIndex(({ id }) => id === asked)), turn = Promise.resolve();
  const buttons = states.map(({ name, when }, index) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name, title: `${when}. ${KEYS_SAID}` });
    button.addEventListener('click', () => pick(index));
    return button;
  });
  const mark = () => buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === shown)));

  function pick(index) {
    shown = index;
    mark();
    const query = new URLSearchParams(location.search);
    query.set(WORD, states[index].id);
    history.replaceState(null, '', `${location.pathname}?${query}${location.hash}`);
    turn = turn.then(() => (index === shown ? show() : null));
  }

  window.addEventListener('keydown', (e) => {
    if (e.code !== KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
    pick((shown + (e.shiftKey ? -1 : 1) + states.length) % states.length);
  });
  group.replaceChildren(...buttons);
  group.hidden = false;
  mark();
}
