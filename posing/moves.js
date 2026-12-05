const list = document.getElementById('moves');
document.getElementById('bar').style.display = 'none';
document.getElementById('help').style.display = 'none';
list.style.display = 'block';
const response = await fetch('/api/posing/moves');
const known = await response.json().catch(() => null);
list.innerHTML = '<h2>Posing: pick a move</h2>';
if (!known) list.append('The list of moves comes from the posing desk of studio dev, which this server does not run.');
else if (!response.ok) list.append(known.error ?? response.statusText);
else if (!known.length) list.append('No move yet: a move is a folder in the posing moves folder of the project config, with its move.json and its takes.');
else for (const each of known) {
  const link = Object.assign(document.createElement('a'), { href: `?move=${encodeURIComponent(each.name)}`, textContent: each.name });
  link.append(Object.assign(document.createElement('small'), { textContent: `${each.takes.length} takes · ${each.marks?.marks.length ?? 0} marks · ${each.lifted.length} lifted${each.move.note ? ` · ${each.move.note}` : ''}` }));
  list.append(link);
}
window.drawnFrames = 1;
