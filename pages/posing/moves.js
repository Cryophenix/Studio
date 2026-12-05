const list = document.getElementById('moves');
document.getElementById('bar').style.display = 'none';
document.getElementById('help').style.display = 'none';
list.style.display = 'block';
const response = await fetch('/api/posing/moves');
const known = await response.json().catch(() => null);
const asked = new URLSearchParams(location.search);
const node = asked.get('node');
list.innerHTML = '<h2>Posing: pick a move</h2>';
if (node) list.append(Object.assign(document.createElement('p'), { textContent: `The place ${node} is drawn around a move's figure, so it shows once a move is picked; each move below opens in it.` }));
const opened = (name) => {
  const query = new URLSearchParams(asked);
  query.set('move', name);
  return `?${query}`;
};
if (!known) list.append('The list of moves comes from the posing desk of studio dev, which this server does not run: add ?move=<name> to the address, a folder of the posing moves folder (studio posing list prints them).');
else if (!response.ok) list.append(known.error ?? response.statusText);
else if (!known.length) list.append('No move yet: a move is a folder in the posing moves folder of the project config, with its move.json and its takes.');
else for (const each of known) {
  const link = Object.assign(document.createElement('a'), { href: opened(each.name), textContent: each.name });
  link.append(Object.assign(document.createElement('small'), { textContent: `${each.takes.length} takes · ${each.marks?.marks.length ?? 0} marks · ${each.lifted.length} lifted${each.move.note ? ` · ${each.move.note}` : ''}` }));
  list.append(link);
}
window.drawnFrames = 1;
