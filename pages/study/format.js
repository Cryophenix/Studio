export const ITEM_KEYS = ['id', 'track', 'from', 'to', 'kind', 'label', 'note', 'frame', 'strength'];
export const TRACK_KEYS = ['id', 'name', 'group', 'colour', 'words', 'hidden', 'locked'];
export const TAKE_TYPES = /\.(mp4|webm|mov|mkv)$/i;
export const NAME = /^[a-z0-9][a-z0-9-]*$/;
export const DECIMALS = 4;

export const DEFAULT_TRACKS = [
  { id: 'shots', name: 'Shots', group: 'Camera', colour: '#6cb6ff', words: ['cut', 'fade', 'flash cut'] },
  { id: 'camera-move', name: 'Camera move', group: 'Camera', colour: '#4fb3a9', words: ['still', 'pan', 'tilt', 'track', 'push in', 'pull out', 'orbit', 'crane', 'follow', 'whip'] },
  { id: 'camera-effect', name: 'Camera effect', group: 'Camera', colour: '#8f9fe8', words: ['shake', 'roll', 'zoom', 'blur', 'focus'] },
  { id: 'figure-a', name: 'Figure A', group: 'Figures', colour: '#f2a33a', words: ['ready', 'approach', 'wind-up', 'strike', 'follow-through', 'recover', 'return', 'hit', 'dodge', 'block', 'fall', 'pose', 'contact', 'release', 'step'] },
  { id: 'figure-b', name: 'Figure B', group: 'Figures', colour: '#e0703c', words: ['ready', 'approach', 'wind-up', 'strike', 'follow-through', 'recover', 'return', 'hit', 'dodge', 'block', 'fall', 'pose', 'contact', 'release', 'step'] },
  { id: 'effects', name: 'Effects', group: 'Picture', colour: '#e8c36a', words: ['trail', 'flash', 'sparks', 'dust', 'glow', 'tint', 'lines'] },
  { id: 'time', name: 'Time', group: 'Picture', colour: '#d9c8ff', words: ['hold', 'slow', 'fast'] },
  { id: 'sound', name: 'Sound', group: 'Sound', colour: '#5fd08a', words: ['whoosh', 'impact', 'voice', 'music'] },
  { id: 'interface', name: 'Interface', group: 'Other', colour: '#a3acba', words: ['number', 'bar', 'name', 'portrait'] },
  { id: 'notes', name: 'Notes', group: 'Other', colour: '#c9cfd8', words: [] },
];

export const rounded = (seconds) => Number(seconds.toFixed(DECIMALS));
export const frameOf = (seconds, fps) => Math.round(seconds * fps);
export const timeOf = (frame, fps) => rounded(frame / fps);
export const isMark = (item) => item.to === undefined || item.to === null;

export function ordered(value, keys) {
  const out = {};
  for (const key of keys) if (value[key] !== undefined && value[key] !== null && value[key] !== '' && value[key] !== false) out[key] = value[key];
  return out;
}

export const cleanItem = (item) => ordered(item, ITEM_KEYS);
export const cleanTrack = (track) => ordered({ ...track, words: track.words ?? [] }, TRACK_KEYS);

export function byTime(a, b) {
  return a.from - b.from || (a.to ?? a.from) - (b.to ?? b.from) || String(a.track).localeCompare(String(b.track)) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
}

export function nextId(prefix, ...lists) {
  let most = 0;
  for (const list of lists) for (const each of list) {
    const found = new RegExp(`^${prefix}(\\d+)$`).exec(each.id ?? '');
    if (found) most = Math.max(most, Number(found[1]));
  }
  return `${prefix}${most + 1}`;
}

export function slug(words) {
  return String(words).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'track';
}

export function writtenJson(value, listKeys = []) {
  const lines = ['{'];
  const entries = Object.entries(value).filter(([, each]) => each !== undefined);
  entries.forEach(([key, each], k) => {
    const comma = k < entries.length - 1 ? ',' : '';
    if (listKeys.includes(key) && Array.isArray(each)) {
      if (!each.length) lines.push(` ${JSON.stringify(key)}: []${comma}`);
      else lines.push(` ${JSON.stringify(key)}: [`, ...each.map((one, n) => `  ${JSON.stringify(one)}${n < each.length - 1 ? ',' : ''}`), ` ]${comma}`);
    } else lines.push(` ${JSON.stringify(key)}: ${JSON.stringify(each)}${comma}`);
  });
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

export function clock(seconds) {
  const sign = seconds < 0 ? '-' : '';
  const whole = Math.abs(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole - minutes * 60;
  return minutes ? `${sign}${minutes}:${rest.toFixed(3).padStart(6, '0')}` : `${sign}${rest.toFixed(3)}`;
}
