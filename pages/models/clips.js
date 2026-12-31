const STAND = ['idle', 'stand', 'pose', 'rest', 'breath', 'wait', 'guard'];
const MOVE = ['walk', 'run', 'jog', 'sprint', 'roll', 'jump', 'dodge', 'dash', 'crawl', 'climb', 'swim', 'strafe', 'step', 'turn', 'fall', 'land', 'sneak'];
const BLOW = ['punch', 'kick', 'slash', 'attack', 'strike', 'stab', 'swing', 'jab', 'chop', 'smash', 'bash'];
const GROUPS = ['Stand', 'Move', 'Blows', 'Other'];
const GROUP_FROM = 8;
const FIND_FROM = 8;

const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
};

const tokens = (name) => name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const has = (name, words) => tokens(name).some((token) => words.some((word) => token.startsWith(word)));

function groupOf(name, marks) {
  if (marks ? marks.strikes?.length : has(name, BLOW)) return 'Blows';
  if (has(name, STAND)) return 'Stand';
  if (has(name, MOVE)) return 'Move';
  return 'Other';
}

export function clipGroups(names, marksOf, sets = []) {
  if (sets.length) return [...sets, { name: 'Moves', clips: names.filter((name) => !sets.some(({ clips }) => clips.includes(name))) }].map((group) => ({ ...group, clips: group.clips.filter((name) => names.includes(name)) })).filter((group) => group.clips.length);
  const groups = GROUPS.map((name) => ({ name, clips: names.filter((clip) => groupOf(clip, marksOf(clip)) === name) })).filter((group) => group.clips.length);
  const other = groups.find((group) => group.name === 'Other')?.clips.length ?? 0;
  return names.length < GROUP_FROM || groups.length < 2 || other * 2 > names.length ? [{ name: '', clips: names }] : groups;
}

export function standingClip(names) {
  const standing = names.filter((name) => has(name, STAND));
  const idle = standing.filter((name) => tokens(name).includes('idle')).sort((a, b) => tokens(a).length - tokens(b).length || a.length - b.length);
  return idle[0] ?? standing[0] ?? names[0] ?? '';
}

export function clipFacts(length, marks) {
  const main = marks?.strikes?.find((strike) => strike.main);
  return { seconds: length ? `${length.toFixed(2)} s` : '', loops: Boolean(marks?.loop), blow: main ? `${main.limb.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} ${main.contact.at.toFixed(2)}` : '' };
}

export function clipList({ box, find, count, onPick }) {
  const state = { names: [], sets: [], current: '', marksOf: () => null, factsOf: () => ({ seconds: '', loops: false, blow: '' }) };

  function draw() {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = state.names.filter((name) => words.every((word) => name.toLowerCase().includes(word)));
    const groups = words.length ? [{ name: '', clips: found }] : clipGroups(found, state.marksOf, state.sets);
    const rows = [];
    for (const group of groups) {
      if (group.name) rows.push(element('h3', { textContent: group.name }));
      rows.push(element('ul', { className: 'list' }, ...group.clips.map((name) => {
        const facts = state.factsOf(name);
        const row = element('li', { title: [name, facts.seconds, facts.loops && 'loops', facts.blow && `contact: ${facts.blow} s`].filter(Boolean).join(' · ') }, element('span', { textContent: name }));
        if (facts.blow) row.append(element('em', { className: 'hit', textContent: facts.blow }));
        if (facts.loops) row.append(element('em', { textContent: 'loops' }));
        row.append(element('small', { textContent: facts.seconds }));
        row.dataset.clip = name;
        row.classList.toggle('on', name === state.current);
        row.addEventListener('click', () => onPick(name));
        return row;
      })));
    }
    if (!found.length) rows.push(element('p', { className: 'say', textContent: 'No clip found.' }));
    const scrolled = box.scrollTop;
    box.replaceChildren(...rows);
    box.scrollTop = scrolled;
    count.textContent = String(state.names.length);
    find.hidden = state.names.length < FIND_FROM;
  }

  find.addEventListener('input', draw);
  find.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') box.querySelector('li')?.click();
    if (event.key === 'Escape') {
      find.value = '';
      draw();
      find.blur();
    }
  });

  return {
    show({ names, sets, current, marksOf, factsOf }) {
      const moved = current !== state.current || names.length !== state.names.length;
      Object.assign(state, { names, sets, current, marksOf, factsOf });
      draw();
      if (moved) box.querySelector('li.on')?.scrollIntoView({ block: 'nearest' });
    },
  };
}
