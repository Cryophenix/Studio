import './timeline.css';

const RULER = 40;
const GROUP = 22;
const TRACK = 30;
const TRACK_FOUND = 52;
const END_ROW = 38;
const SNAP_PX = 8;
const EDGE_PX = 5;
const CLICK_PX = 3;
const MARK_PX = 6;
const MARK_LABEL_PX = 150;
const MARK_LABEL_LEAST_PX = 20;
const FRAME_MOST_PX = 48;
const ZOOM_STEP = 1.6;
const HISTORY = 400;
const SECOND_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const FRAME_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const SECOND_GAP_PX = 74;
const FRAME_GAP_PX = 46;
const FONT = '11px Inter, system-ui, sans-serif';
const MONO = '10.5px "JetBrains Mono", ui-monospace, monospace';
const INK = '#E9ECF1', SOFT = '#A3ACBA', DIM = '#5C6573', ACCENT = '#F2A33A', LANE = '#13161B', LANE_ALT = '#161A20', GRID = '#232831';
const ICONS = {
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  shut: 'M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3 3.5M6.6 6.6C3.8 8.4 2 12 2 12s4 6 10 6a9.7 9.7 0 0 0 5.4-1.6',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  open: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  remove: 'M6 6l12 12M18 6L6 18',
};

let clipboard = null;

const esc = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const clone = (value) => JSON.parse(JSON.stringify(value));
const isMark = (item) => item.to === undefined || item.to === null;

export function timeline(host, options = {}) {
  const say = options.say ?? (() => {});
  const state = {
    length: options.length ?? 1,
    fps: options.fps ?? 30,
    tracks: clone(options.tracks ?? []),
    items: clone(options.items ?? []),
    rows: options.rows ?? [],
    readOnly: Boolean(options.readOnly),
    zoom: 0,
    start: 0,
    fitted: true,
    frame: 0,
    selected: new Set(),
    current: options.tracks?.[0]?.id ?? null,
    pending: null,
    snap: true,
    past: [],
    future: [],
    drag: null,
    shape: '',
  };

  host.classList.add('tl');
  host.innerHTML = `
<div class="tl-tools">
  <div class="tl-set"><button type="button" data-act="fit" title="Show the whole take (F)">Fit</button><button type="button" data-act="out" title="Zoom out (minus key, or Ctrl and the wheel)">&minus;</button><button type="button" data-act="in" title="Zoom in, down to single frames (plus key, or Ctrl and the wheel)">+</button><span class="tl-zoom"></span></div>
  <div class="tl-set tl-edit"><button type="button" data-act="mark" title="A mark at the playhead, on the chosen track (M)">Mark</button><button type="button" data-act="duplicate" title="Duplicate the selection, right after it (Ctrl+D)">Duplicate</button><button type="button" data-act="copy" title="Copy the selection (Ctrl+C)">Copy</button><button type="button" data-act="paste" title="Paste at the playhead (Ctrl+V)">Paste</button><button type="button" data-act="remove" title="Delete the selection (Delete)">Delete</button></div>
  <div class="tl-set tl-edit"><button type="button" data-act="undo" title="Undo (Ctrl+Z)">Undo</button><button type="button" data-act="redo" title="Redo (Ctrl+Shift+Z)">Redo</button><button type="button" data-act="snap" title="Snap to the playhead and to the edges of other items; hold Alt while dragging to turn it off for a moment">Snap</button></div>
  <span class="tl-say"></span>
</div>
<div class="tl-top"><div class="tl-names"><div class="tl-now" style="height:${RULER}px"></div></div><div class="tl-ruler"><canvas></canvas></div></div>
<div class="tl-body"><div class="tl-heads"></div><div class="tl-lanes"><canvas></canvas></div></div>
<div class="tl-scroll" title="Scroll along the take (or Shift and the wheel)"><div></div></div>`;
  const $ = (selector) => host.querySelector(selector);
  const names = $('.tl-names'), now = $('.tl-now'), top = $('.tl-ruler canvas'), body = $('.tl-body'), heads = $('.tl-heads'), lanesBox = $('.tl-lanes'), lanes = $('.tl-lanes canvas'), scroller = $('.tl-scroll'), spacer = $('.tl-scroll div'), zoomText = $('.tl-zoom'), sayBox = $('.tl-say');
  const tell = (text, bad = false) => {
    sayBox.textContent = text;
    sayBox.title = text;
    sayBox.classList.toggle('bad', bad);
    say(text, bad);
  };

  const frames = () => Math.max(1, Math.round(state.length * state.fps));
  const timeOf = (frame) => Number((frame / state.fps).toFixed(4));
  const frameOf = (seconds) => Math.round(seconds * state.fps);
  const width = () => lanes.clientWidth || top.clientWidth || 1;
  const fitZoom = () => width() / Math.max(state.length, 1 / state.fps);
  const mostZoom = () => state.fps * FRAME_MOST_PX;
  const xOf = (seconds) => (seconds - state.start) * state.zoom;
  const secondsAt = (x) => state.start + x / state.zoom;
  const edgeAt = (x) => Math.max(0, Math.min(frames(), Math.round(secondsAt(x) * state.fps)));
  const cellAt = (x) => Math.max(0, Math.min(frames() - 1, Math.floor(secondsAt(x) * state.fps)));
  const trackById = (id) => state.tracks.find((track) => track.id === id);
  const itemById = (id) => state.items.find((item) => item.id === id);

  function groupsOf() {
    const groups = [];
    for (const track of state.tracks) {
      const name = track.group ?? '';
      let group = groups.find((each) => each.name === name);
      if (!group) groups.push((group = { name, tracks: [] }));
      group.tracks.push(track);
    }
    return groups;
  }

  const found = (track) => state.items.filter((item) => item.track === track.id && item.proposed).length;

  function layout() {
    const rows = [];
    let y = 0;
    for (const group of groupsOf()) {
      rows.push({ kind: 'group', name: group.name, y, h: GROUP });
      y += GROUP;
      for (const track of group.tracks) {
        const h = found(track) ? TRACK_FOUND : TRACK;
        rows.push({ kind: 'track', track, y, h });
        y += h;
      }
    }
    rows.push({ kind: 'end', y, h: END_ROW });
    return { rows, height: y + END_ROW };
  }

  function snapshot() {
    return JSON.stringify({ tracks: state.tracks, items: state.items });
  }

  function emit(why) {
    options.onChange?.(data(), why);
  }

  function commit(before, why) {
    if (before === snapshot()) return;
    state.past.push(before);
    if (state.past.length > HISTORY) state.past.shift();
    state.future = [];
    refresh();
    emit(why);
  }

  function edit(why, change) {
    if (state.readOnly) return tell('read only: nothing can change here', true);
    const before = snapshot();
    const result = change();
    commit(before, why);
    return result;
  }

  function restore(text) {
    const kept = JSON.parse(text);
    state.tracks = kept.tracks;
    state.items = kept.items;
    for (const id of [...state.selected]) if (!itemById(id)) state.selected.delete(id);
    if (!trackById(state.current)) state.current = state.tracks[0]?.id ?? null;
    refresh();
    options.onSelect?.([...state.selected]);
  }

  function undo() {
    if (state.readOnly || !state.past.length) return;
    state.future.push(snapshot());
    restore(state.past.pop());
    emit('undo');
  }

  function redo() {
    if (state.readOnly || !state.future.length) return;
    state.past.push(snapshot());
    restore(state.future.pop());
    emit('redo');
  }

  function nextId(prefix = 'i') {
    let most = 0;
    for (const item of state.items) {
      const found = new RegExp(`^${prefix}(\\d+)$`).exec(item.id);
      if (found) most = Math.max(most, Number(found[1]));
    }
    return `${prefix}${most + 1}`;
  }

  function data() {
    return { tracks: clone(state.tracks), items: clone(state.items) };
  }

  function select(ids, { add = false } = {}) {
    if (!add) state.selected.clear();
    for (const id of ids) if (itemById(id)) state.selected.add(id);
    draw();
    options.onSelect?.([...state.selected]);
  }

  const editable = (item) => {
    const track = trackById(item.track);
    return track && !track.locked && !track.hidden;
  };

  function learn(track, kind) {
    if (kind && !track.words?.includes(kind)) track.words = [...(track.words ?? []), kind];
  }

  function add(fields) {
    const track = trackById(fields.track ?? state.current);
    if (!track) return tell('no track to put it on: add a track first', true);
    if (track.locked) return tell(`${track.name} is locked`, true);
    return edit('add', () => {
      const item = { id: nextId(), ...fields, track: track.id };
      learn(track, item.kind);
      state.items.push(item);
      state.selected = new Set([item.id]);
      options.onSelect?.([item.id]);
      return item.id;
    });
  }

  function change(id, fields) {
    const item = itemById(id);
    if (!item) return;
    edit('change', () => {
      Object.assign(item, fields);
      for (const [key, value] of Object.entries(fields)) if (value === undefined || value === null || value === '') delete item[key];
      if (!isMark(item) && item.to <= item.from) item.to = timeOf(frameOf(item.from) + 1);
      learn(trackById(item.track), item.kind);
    });
  }

  function remove(ids = [...state.selected]) {
    const gone = ids.map(itemById).filter((item) => item && editable(item));
    if (!gone.length) return;
    edit('remove', () => {
      state.items = state.items.filter((item) => !gone.includes(item));
      for (const item of gone) state.selected.delete(item.id);
      options.onSelect?.([...state.selected]);
    });
  }

  const chosen = () => state.items.filter((item) => state.selected.has(item.id));
  const lastFrameOf = (item) => frameOf(isMark(item) ? item.from : item.to);

  function placeCopies(copies, shift) {
    return edit('paste', () => {
      const made = [];
      for (const copy of copies) {
        const track = trackById(copy.track);
        if (!track || track.locked) continue;
        const from = frameOf(copy.from) + shift;
        const item = { ...copy, id: nextId(), from: timeOf(from) };
        delete item.proposed;
        if (!isMark(copy)) item.to = timeOf(frameOf(copy.to) + shift);
        if (from < 0 || lastFrameOf(item) > frames()) continue;
        state.items.push(item);
        made.push(item.id);
      }
      state.selected = new Set(made);
      options.onSelect?.(made);
      return made;
    });
  }

  function duplicate() {
    const picked = chosen();
    if (!picked.length) return tell('select something to duplicate');
    const first = Math.min(...picked.map((item) => frameOf(item.from)));
    const last = Math.max(...picked.map((item) => Math.max(frameOf(item.from) + 1, lastFrameOf(item))));
    placeCopies(picked.map(clone), last - first);
  }

  function copy() {
    const picked = chosen();
    if (!picked.length) return tell('select something to copy');
    clipboard = picked.map(clone);
    tell(`${picked.length} copied: Paste puts them at the playhead`);
  }

  function paste() {
    if (!clipboard?.length) return tell('nothing copied yet');
    const first = Math.min(...clipboard.map((item) => frameOf(item.from)));
    placeCopies(clipboard, state.frame - first);
  }

  function accept(ids) {
    edit('accept', () => {
      for (const id of ids) delete itemById(id)?.proposed;
    });
  }

  function acceptAll(trackId) {
    const ids = state.items.filter((item) => item.proposed && item.track === trackId).map((item) => item.id);
    if (ids.length) accept(ids);
  }

  function dismissAll(trackId) {
    edit('dismiss', () => {
      state.items = state.items.filter((item) => !(item.proposed && item.track === trackId));
      for (const id of [...state.selected]) if (!itemById(id)) state.selected.delete(id);
    });
  }

  function markAt(trackId = state.current, frame = state.frame) {
    return add({ track: trackId, from: timeOf(frame) });
  }

  function startAt(trackId = state.current, frame = state.frame) {
    if (!trackById(trackId)) return tell('choose a track first', true);
    state.pending = { track: trackId, frame };
    draw();
    tell(`span started at f${frame} on ${trackById(trackId).name}: step to its last frame, then End`);
  }

  function endAt(trackId = state.current, frame = state.frame) {
    const pending = state.pending;
    if (!pending || pending.track !== trackId) return tell('press Start first, on this track', true);
    state.pending = null;
    const a = Math.min(pending.frame, frame), b = Math.max(pending.frame, frame) + 1;
    return add({ track: trackId, from: timeOf(a), to: timeOf(b) });
  }

  function trackEdit(trackId, change) {
    const track = trackById(trackId);
    if (track) edit('track', () => change(track));
  }

  function moveTrack(trackId, step) {
    trackEdit(trackId, (track) => {
      const group = groupsOf().find((each) => each.tracks.includes(track));
      const k = group.tracks.indexOf(track), other = group.tracks[k + step];
      if (!other) return;
      const a = state.tracks.indexOf(track), b = state.tracks.indexOf(other);
      [state.tracks[a], state.tracks[b]] = [state.tracks[b], state.tracks[a]];
    });
  }

  function addTrack(group) {
    edit('track', () => {
      let n = state.tracks.length + 1, id;
      do id = `track-${n++}`;
      while (trackById(id));
      const colours = ['#6cb6ff', '#5fd08a', '#f2a33a', '#d9c8ff', '#e8c36a', '#ff8573', '#4fb3a9'];
      const track = { id, name: 'New track', group, colour: colours[state.tracks.length % colours.length], words: [] };
      const lastOfGroup = state.tracks.findLastIndex((each) => (each.group ?? '') === group);
      state.tracks.splice(lastOfGroup < 0 ? state.tracks.length : lastOfGroup + 1, 0, track);
      state.current = id;
    });
    requestAnimationFrame(() => heads.querySelector(`[data-track="${state.current}"] .tl-name`)?.select());
  }

  function removeTrack(trackId) {
    const track = trackById(trackId);
    const count = state.items.filter((item) => item.track === trackId).length;
    if (count && !confirm(`Remove the track ${track.name} and its ${count} items? Undo brings them back.`)) return;
    edit('track', () => {
      state.tracks = state.tracks.filter((each) => each !== track);
      state.items = state.items.filter((item) => item.track !== trackId);
      if (state.current === trackId) state.current = state.tracks[0]?.id ?? null;
    });
  }

  function renameGroup(was, name) {
    edit('track', () => {
      for (const track of state.tracks) if ((track.group ?? '') === was) track.group = name;
    });
  }

  function chooseTrack(id) {
    if (!trackById(id) || state.current === id) return;
    state.current = id;
    refresh();
    options.onTrack?.(id);
  }

  function drawHeads() {
    const shape = JSON.stringify([state.tracks, state.tracks.map(found), state.readOnly]);
    for (const row of heads.querySelectorAll('[data-track]')) row.setAttribute('aria-current', row.dataset.track === state.current);
    if (shape === state.shape) return;
    state.shape = shape;
    const { rows } = layout();
    const lock = state.readOnly ? ' disabled' : '';
    heads.innerHTML = rows.map((row) => {
      if (row.kind === 'group') return `<div class="tl-grouphead" style="height:${row.h}px" data-group="${esc(row.name)}"><input value="${esc(row.name)}" title="The group's name: type to rename it" aria-label="Group name"${lock}><button type="button" data-g="add" title="Add a track to this group">+ Track</button></div>`;
      if (row.kind === 'end') return `<div class="tl-end" style="height:${row.h}px"><button type="button" data-act="group" title="Add a new group with one track">+ Group</button></div>`;
      const { track } = row;
      const count = found(track);
      return `<div class="tl-track" style="height:${row.h}px;--c:${esc(track.colour)}" data-track="${esc(track.id)}" aria-current="${track.id === state.current}" title="Click to choose this track for Mark, Start and End">
  <div class="tl-line"><input type="color" value="${esc(track.colour)}" title="The track's colour"${lock}><input class="tl-name" value="${esc(track.name)}" title="The track's name: type to rename it" aria-label="Track name"${lock}>
  <button type="button" data-t="hide" aria-pressed="${Boolean(track.hidden)}" title="${track.hidden ? 'Show its items' : 'Hide its items'}">${icon(track.hidden ? 'shut' : 'eye')}</button><button type="button" data-t="lock" aria-pressed="${Boolean(track.locked)}" title="${track.locked ? 'Unlock: its items can change again' : 'Lock: its items cannot change'}">${icon(track.locked ? 'lock' : 'open')}</button><button type="button" data-t="up" title="Move the track up">${icon('up')}</button><button type="button" data-t="down" title="Move the track down">${icon('down')}</button><button type="button" data-t="remove" title="Remove the track and its items">${icon('remove')}</button></div>
  ${count ? `<div class="tl-line tl-found"><span title="Found by the tool, drawn hollow: a click on one keeps it">${count} found</span><button type="button" data-t="accept" title="Keep every proposal of this track (a click on one keeps that one)">Accept all</button><button type="button" data-t="dismiss" title="Drop every proposal of this track">Dismiss all</button></div>` : ''}
</div>`;
    }).join('');
  }

  heads.addEventListener('click', (event) => {
    const row = event.target.closest('[data-track]'), group = event.target.closest('[data-group]');
    const act = event.target.closest('button')?.dataset;
    if (act?.act === 'group') return addTrack(`Group ${groupsOf().length + 1}`);
    if (group && act?.g === 'add') return addTrack(group.dataset.group);
    if (!row) return;
    const id = row.dataset.track;
    if (act?.t === 'hide') trackEdit(id, (track) => (track.hidden = !track.hidden));
    else if (act?.t === 'lock') trackEdit(id, (track) => (track.locked = !track.locked));
    else if (act?.t === 'up') moveTrack(id, -1);
    else if (act?.t === 'down') moveTrack(id, 1);
    else if (act?.t === 'remove') removeTrack(id);
    else if (act?.t === 'accept') acceptAll(id);
    else if (act?.t === 'dismiss') dismissAll(id);
    else chooseTrack(id);
  });
  heads.addEventListener('change', (event) => {
    const row = event.target.closest('[data-track]'), group = event.target.closest('[data-group]');
    if (group && event.target.tagName === 'INPUT') return renameGroup(group.dataset.group, event.target.value.trim());
    if (!row) return;
    if (event.target.type === 'color') trackEdit(row.dataset.track, (track) => (track.colour = event.target.value));
    else if (event.target.classList.contains('tl-name')) trackEdit(row.dataset.track, (track) => (track.name = event.target.value.trim() || track.name));
  });
  heads.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.target.blur();
    event.stopPropagation();
  });

  function drawRowNames() {
    const wanted = state.rows.map((row) => `${row.id}:${row.height}`).join('|');
    if (names.dataset.rows === wanted) return;
    names.dataset.rows = wanted;
    for (const old of names.querySelectorAll('.tl-rowname')) old.remove();
    for (const row of state.rows) names.append(Object.assign(document.createElement('div'), { className: 'tl-rowname', textContent: row.name, title: row.note ?? '', style: `height:${row.height}px` }));
  }

  function sized(canvas, height) {
    const ratio = devicePixelRatio || 1;
    const w = canvas.parentElement.clientWidth;
    canvas.style.height = `${height}px`;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(height * ratio)) Object.assign(canvas, { width: Math.round(w * ratio), height: Math.round(height * ratio) });
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, height);
    return { g, w };
  }

  const stepOf = (steps, unit, gap) => steps.find((step) => step * unit >= gap) ?? steps.at(-1);

  function drawRuler(g, w) {
    const perFrame = state.zoom / state.fps;
    g.fillStyle = '#101317';
    g.fillRect(0, 0, w, RULER);
    const end = secondsAt(w);
    const total = state.length;
    g.fillStyle = '#0B0D10';
    if (xOf(total) < w) g.fillRect(xOf(total), 0, w - xOf(total), RULER);
    if (perFrame >= 5) {
      g.strokeStyle = GRID;
      g.beginPath();
      for (let f = Math.max(0, Math.floor(state.start * state.fps)); f <= Math.min(frames(), Math.ceil(end * state.fps)); f++) {
        const x = Math.round(xOf(f / state.fps)) + 0.5;
        g.moveTo(x, RULER - 6);
        g.lineTo(x, RULER);
      }
      g.stroke();
    }
    const fromSeconds = (SECOND_STEPS.find((step) => step * state.zoom >= SECOND_GAP_PX && step * state.fps >= 1) ?? 600);
    const secondStep = perFrame * state.fps * 0.5 >= SECOND_GAP_PX ? 0.5 : fromSeconds;
    g.font = MONO;
    g.textBaseline = 'top';
    g.strokeStyle = '#3A414D';
    g.fillStyle = SOFT;
    g.beginPath();
    for (let s = Math.floor(state.start / secondStep) * secondStep; s <= Math.min(end, total); s += secondStep) {
      if (s < 0) continue;
      const x = Math.round(xOf(s)) + 0.5;
      g.moveTo(x, 0);
      g.lineTo(x, 16);
      g.fillText(`${Number(s.toFixed(2))} s`, x + 4, 3);
    }
    g.stroke();
    const frameStep = stepOf(FRAME_STEPS, perFrame, FRAME_GAP_PX);
    g.fillStyle = DIM;
    g.beginPath();
    for (let f = Math.floor((state.start * state.fps) / frameStep) * frameStep; f <= Math.min(end * state.fps, frames()); f += frameStep) {
      if (f < 0) continue;
      const x = Math.round(xOf(f / state.fps)) + 0.5;
      g.moveTo(x, 22);
      g.lineTo(x, RULER);
      g.fillText(`f${f}`, x + 4, 25);
    }
    g.stroke();
  }

  function drawPlayhead(g, height, handle) {
    const x = xOf(state.frame / state.fps), cell = state.zoom / state.fps;
    if (cell >= 4) {
      g.fillStyle = 'rgba(242,163,58,.16)';
      g.fillRect(x, 0, cell, height);
    }
    g.strokeStyle = ACCENT;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(Math.round(x), 0);
    g.lineTo(Math.round(x), height);
    g.stroke();
    g.lineWidth = 1;
    if (!handle) return;
    g.fillStyle = ACCENT;
    g.beginPath();
    g.moveTo(x - 6, 0);
    g.lineTo(x + 6, 0);
    g.lineTo(x + 6, 8);
    g.lineTo(x, 14);
    g.lineTo(x - 6, 8);
    g.closePath();
    g.fill();
  }

  function drawTop() {
    const height = RULER + state.rows.reduce((sum, row) => sum + row.height, 0);
    const { g, w } = sized(top, height);
    drawRuler(g, w);
    let y = RULER;
    const view = { start: state.start, end: secondsAt(w), zoom: state.zoom, fps: state.fps, width: w, x: xOf, seconds: secondsAt };
    for (const row of state.rows) {
      g.save();
      g.translate(0, y);
      g.beginPath();
      g.rect(0, 0, w, row.height);
      g.clip();
      g.fillStyle = '#0E1014';
      g.fillRect(0, 0, w, row.height);
      row.draw?.(g, { ...view, height: row.height });
      g.restore();
      g.fillStyle = '#20242C';
      g.fillRect(0, y, w, 1);
      y += row.height;
    }
    drawPlayhead(g, height, true);
    const frame = state.frame;
    now.innerHTML = `f${frame}<small>${(frame / state.fps).toFixed(3)} s</small>`;
    now.title = `The playhead: frame ${frame} of ${frames()}, ${(frame / state.fps).toFixed(3)} seconds`;
  }

  function itemBox(item, row) {
    const x0 = xOf(item.from);
    if (isMark(item)) return { x0: x0 - MARK_PX, x1: x0 + MARK_PX, mark: true, y0: row.y + 4, y1: row.y + TRACK - 4 };
    return { x0, x1: Math.max(x0 + 2, xOf(item.to)), mark: false, y0: row.y + 4, y1: row.y + TRACK - 4 };
  }

  function drawLanes() {
    const { rows, height } = layout();
    const { g, w } = sized(lanes, height);
    const perFrame = state.zoom / state.fps;
    const end = secondsAt(w);
    rows.forEach((row, k) => {
      if (row.kind === 'group') {
        g.fillStyle = '#161A20';
        g.fillRect(0, row.y, w, row.h);
        return;
      }
      if (row.kind === 'end') return;
      g.fillStyle = row.track.id === state.current ? '#1A1E25' : k % 2 ? LANE : LANE_ALT;
      g.fillRect(0, row.y, w, row.h);
      g.fillStyle = '#1C2027';
      g.fillRect(0, row.y, w, 1);
    });
    if (xOf(state.length) < w) {
      g.fillStyle = 'rgba(0,0,0,.45)';
      g.fillRect(xOf(state.length), 0, w, height);
    }
    if (perFrame >= 5) {
      g.strokeStyle = 'rgba(255,255,255,.04)';
      g.beginPath();
      for (let f = Math.max(0, Math.floor(state.start * state.fps)); f <= Math.min(frames(), Math.ceil(end * state.fps)); f++) {
        const x = Math.round(xOf(f / state.fps)) + 0.5;
        g.moveTo(x, 0);
        g.lineTo(x, height);
      }
      g.stroke();
    }
    g.font = FONT;
    g.textBaseline = 'middle';
    for (const row of rows) {
      if (row.kind !== 'track') continue;
      const { track } = row;
      if (track.hidden) {
        g.fillStyle = DIM;
        g.fillText('hidden', 8, row.y + TRACK / 2);
        continue;
      }
      const mine = state.items.filter((item) => item.track === track.id && (item.to ?? item.from) >= state.start - 1 / state.fps && item.from <= end);
      mine.sort((a, b) => Number(!isMark(b)) - Number(!isMark(a)) || a.from - b.from);
      mine.forEach((item, index) => {
        const next = mine[index + 1];
        drawItem(g, item, itemBox(item, row), track, w, isMark(item) && next ? xOf(next.from) - xOf(item.from) - MARK_PX * 2 - 6 : Infinity);
      });
      if (state.pending?.track === track.id) {
        const x = Math.round(xOf(state.pending.frame / state.fps)) + 0.5;
        g.strokeStyle = track.colour;
        g.setLineDash([3, 3]);
        g.beginPath();
        g.moveTo(x, row.y + 2);
        g.lineTo(x, row.y + TRACK - 2);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = track.colour;
        g.fillRect(x, row.y + 2, 8, 8);
      }
    }
    if (state.drag?.kind === 'draw' && state.drag.moved) {
      const row = rows.find((each) => each.kind === 'track' && each.track.id === state.drag.track);
      const a = Math.min(state.drag.from, state.drag.to), b = Math.max(state.drag.from, state.drag.to);
      g.fillStyle = 'rgba(255,255,255,.18)';
      g.fillRect(xOf(a / state.fps), row.y + 4, Math.max(2, xOf(b / state.fps) - xOf(a / state.fps)), TRACK - 8);
    }
    drawPlayhead(g, height, false);
  }

  function drawItem(g, item, box, track, w, gap = Infinity) {
    const selected = state.selected.has(item.id);
    const words = [item.kind, item.label].filter(Boolean).join(' · ');
    const colour = item.colour ?? track.colour;
    g.save();
    if (box.mark) {
      const x = (box.x0 + box.x1) / 2, y = (box.y0 + box.y1) / 2;
      g.beginPath();
      g.moveTo(x, y - 8);
      g.lineTo(x + 6, y);
      g.lineTo(x, y + 8);
      g.lineTo(x - 6, y);
      g.closePath();
      if (item.proposed) {
        g.setLineDash([2, 2]);
        g.strokeStyle = colour;
        g.lineWidth = 1.5;
        g.stroke();
      } else {
        g.fillStyle = colour;
        g.fill();
      }
      if (selected) {
        g.setLineDash([]);
        g.strokeStyle = '#fff';
        g.lineWidth = 2;
        g.stroke();
      }
      if (words && x + 10 < w && gap >= MARK_LABEL_LEAST_PX) {
        g.setLineDash([]);
        const shown = Math.min(MARK_LABEL_PX, g.measureText(words).width, gap);
        g.fillStyle = 'rgba(13,15,18,.82)';
        g.fillRect(x + 8, y - 8, shown + 6, 16);
        g.beginPath();
        g.rect(x + 8, y - 8, shown + 6, 16);
        g.clip();
        g.fillStyle = item.proposed ? colour : INK;
        g.fillText(words, x + 11, y);
      }
      g.restore();
      return;
    }
    const x0 = Math.max(-2, box.x0) + 1, x1 = Math.min(w + 2, box.x1), h = box.y1 - box.y0;
    if (item.proposed) {
      g.fillStyle = 'rgba(255,255,255,.04)';
      g.fillRect(x0, box.y0, x1 - x0, h);
      g.setLineDash([4, 3]);
      g.strokeStyle = colour;
      g.lineWidth = 1.5;
      g.strokeRect(x0 + 0.75, box.y0 + 0.75, Math.max(1, x1 - x0 - 1.5), h - 1.5);
    } else {
      g.globalAlpha = track.locked ? 0.55 : 0.9;
      g.fillStyle = colour;
      g.fillRect(x0, box.y0, Math.max(1, x1 - x0), h);
      g.globalAlpha = 1;
    }
    if (selected) {
      g.setLineDash([]);
      g.strokeStyle = '#fff';
      g.lineWidth = 2;
      g.strokeRect(x0 + 1, box.y0 + 1, Math.max(1, x1 - x0 - 2), h - 2);
    }
    const left = Math.max(0, x0), room = x1 - left - 8;
    if (words && room > 12) {
      g.beginPath();
      g.rect(left, box.y0, room + 4, h);
      g.clip();
      g.fillStyle = item.proposed ? colour : '#0D0F12';
      g.fillText(words, left + 5, box.y0 + h / 2);
    }
    g.restore();
  }

  let queued = false;
  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      drawNow();
    });
  }

  function drawNow() {
    if (!state.zoom) state.zoom = fitZoom();
    drawHeads();
    drawRowNames();
    drawTop();
    drawLanes();
    const total = Math.max(width(), state.length * state.zoom + 40);
    spacer.style.width = `${total}px`;
    if (Math.abs(scroller.scrollLeft - state.start * state.zoom) > 1) scroller.scrollLeft = state.start * state.zoom;
    const perFrame = state.zoom / state.fps;
    zoomText.textContent = perFrame >= 6 ? `${perFrame.toFixed(perFrame < 10 ? 1 : 0)} px a frame` : `${Math.round(state.zoom)} px a second`;
    for (const button of host.querySelectorAll('[data-act=undo]')) button.disabled = !state.past.length;
    for (const button of host.querySelectorAll('[data-act=redo]')) button.disabled = !state.future.length;
    host.querySelector('[data-act=snap]').setAttribute('aria-pressed', state.snap);
    host.classList.toggle('tl-read', state.readOnly);
    options.onView?.(view());
  }

  function refresh() {
    state.shape = '';
    draw();
  }

  function clampStart() {
    const most = Math.max(0, state.length - width() / state.zoom + 20 / state.zoom);
    state.start = Math.max(0, Math.min(most, state.start));
  }

  function setView({ zoom, start }) {
    if (zoom !== undefined) state.zoom = Math.max(Math.min(fitZoom(), mostZoom()), Math.min(mostZoom(), zoom));
    if (start !== undefined) state.start = start;
    clampStart();
    state.fitted = view().fit;
    draw();
  }

  function zoomAround(factor, x = null) {
    const at = x ?? (xOf(state.frame / state.fps) >= 0 && xOf(state.frame / state.fps) <= width() ? xOf(state.frame / state.fps) : width() / 2);
    const seconds = secondsAt(at);
    const zoom = Math.max(Math.min(fitZoom(), mostZoom()), Math.min(mostZoom(), state.zoom * factor));
    state.zoom = zoom;
    state.start = seconds - at / zoom;
    clampStart();
    state.fitted = view().fit;
    draw();
  }

  function fit() {
    state.zoom = fitZoom();
    state.start = 0;
    state.fitted = true;
    draw();
  }

  function view() {
    return { zoom: Number(state.zoom.toFixed(2)), start: Number(state.start.toFixed(3)), fit: Math.abs(state.zoom - fitZoom()) < 0.01 && state.start === 0 };
  }

  function playhead(frame, { follow = false } = {}) {
    state.frame = Math.max(0, Math.min(frames() - 1, frame));
    if (follow) {
      const x = xOf(state.frame / state.fps);
      if (x < 0 || x > width() - 20) {
        state.start = state.frame / state.fps - (width() * 0.1) / state.zoom;
        clampStart();
      }
    }
    draw();
  }

  function seekTo(frame) {
    state.frame = Math.max(0, Math.min(frames() - 1, frame));
    draw();
    options.onSeek?.(state.frame);
  }

  function edges() {
    const all = new Set([0, frames()]);
    for (const item of state.items) {
      if (trackById(item.track)?.hidden) continue;
      all.add(frameOf(item.from));
      if (!isMark(item)) all.add(frameOf(item.to));
    }
    return [...all].sort((a, b) => a - b);
  }

  function hit(x, y) {
    const row = layout().rows.find((each) => y >= each.y && y < each.y + each.h);
    if (!row || row.kind !== 'track') return { row };
    if (row.track.hidden || y > row.y + TRACK) return { row };
    const mine = state.items.filter((item) => item.track === row.track.id);
    for (const item of mine.filter(isMark)) {
      const box = itemBox(item, row);
      if (x >= box.x0 - 2 && x <= box.x1 + 2) return { row, item, part: 'move' };
    }
    const spans = mine.filter((item) => !isMark(item)).sort((a, b) => b.from - a.from);
    for (const item of spans) {
      const box = itemBox(item, row);
      if (x < box.x0 - EDGE_PX || x > box.x1 + EDGE_PX) continue;
      const wide = box.x1 - box.x0 > EDGE_PX * 3;
      if (wide && Math.abs(x - box.x0) <= EDGE_PX) return { row, item, part: 'from' };
      if (wide && Math.abs(x - box.x1) <= EDGE_PX) return { row, item, part: 'to' };
      if (x >= box.x0 && x <= box.x1) return { row, item, part: 'move' };
    }
    return { row };
  }

  function snapTargets(moving) {
    const targets = [state.frame];
    if (state.pending) targets.push(state.pending.frame);
    for (const item of state.items) {
      if (moving.has(item.id) || trackById(item.track)?.hidden) continue;
      targets.push(frameOf(item.from));
      if (!isMark(item)) targets.push(frameOf(item.to));
    }
    return targets;
  }

  function snapped(candidates, targets, free) {
    if (!state.snap || free) return 0;
    let best = null;
    for (const candidate of candidates) for (const target of targets) {
      const px = Math.abs(target - candidate) * (state.zoom / state.fps);
      if (px <= SNAP_PX && (!best || px < best.px)) best = { px, shift: target - candidate };
    }
    return best?.shift ?? 0;
  }

  const pointAt = (event, canvas) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  top.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    top.setPointerCapture(event.pointerId);
    state.drag = { kind: 'seek' };
    seekTo(cellAt(pointAt(event, top).x));
  });
  top.addEventListener('pointermove', (event) => {
    if (state.drag?.kind === 'seek') seekTo(cellAt(pointAt(event, top).x));
  });
  top.addEventListener('pointerup', () => (state.drag = null));

  lanes.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const { x, y } = pointAt(event, lanes);
    const found = hit(x, y);
    const start = { x, y };
    if (found.row?.kind === 'track') chooseTrack(found.row.track.id);
    if (found.item) {
      const { item } = found;
      if (item.proposed && !state.readOnly) {
        accept([item.id]);
        select([item.id]);
        tell(`kept ${item.kind || item.label || item.id}`);
        return;
      }
      const add = event.shiftKey || event.ctrlKey || event.metaKey;
      if (add && state.selected.has(item.id)) {
        state.selected.delete(item.id);
        select([...state.selected]);
        return;
      }
      if (!state.selected.has(item.id) || add) select([item.id], { add });
      if (state.readOnly || !editable(item)) return;
      const moving = found.part === 'move' ? chosen().filter(editable) : [item];
      state.drag = { kind: found.part, start, item: item.id, before: snapshot(), originals: moving.map(clone), targets: snapTargets(new Set(moving.map((each) => each.id))), moved: false };
    } else if (found.row?.kind === 'track' && !state.readOnly && !found.row.track.locked && !found.row.track.hidden) {
      state.drag = { kind: 'draw', start, track: found.row.track.id, from: edgeAt(x), to: edgeAt(x), moved: false, targets: snapTargets(new Set()) };
    } else state.drag = { kind: 'empty', start };
    lanes.setPointerCapture(event.pointerId);
  });

  lanes.addEventListener('pointermove', (event) => {
    const { x, y } = pointAt(event, lanes);
    const drag = state.drag;
    if (!drag) {
      const found = hit(x, y);
      lanesBox.classList.toggle('tl-on-item', Boolean(found.item) && found.part === 'move');
      lanesBox.classList.toggle('tl-on-edge', found.part === 'from' || found.part === 'to');
      lanes.title = found.item ? `${found.item.id}: ${[found.item.kind, found.item.label].filter(Boolean).join(' · ') || 'no kind yet'}${found.item.proposed ? ' (found by the tool: click to keep it)' : ''}` : '';
      return;
    }
    if (!drag.moved && Math.abs(x - drag.start.x) < CLICK_PX && Math.abs(y - drag.start.y) < CLICK_PX) return;
    drag.moved = true;
    const free = event.altKey;
    const perFrame = state.zoom / state.fps;
    if (drag.kind === 'draw') {
      drag.to = edgeAt(x);
      drag.to += snapped([drag.to], drag.targets, free);
      draw();
    } else if (drag.kind === 'move') {
      let shift = Math.round((x - drag.start.x) / perFrame);
      const lead = drag.originals.find((item) => item.id === drag.item);
      const candidates = [frameOf(lead.from) + shift, ...(isMark(lead) ? [] : [frameOf(lead.to) + shift])];
      shift += snapped(candidates, drag.targets, free);
      const least = Math.min(...drag.originals.map((item) => frameOf(item.from)));
      const most = Math.max(...drag.originals.map(lastFrameOf));
      shift = Math.max(-least, Math.min(frames() - most, shift));
      for (const original of drag.originals) {
        const item = itemById(original.id);
        item.from = timeOf(frameOf(original.from) + shift);
        if (!isMark(original)) item.to = timeOf(frameOf(original.to) + shift);
      }
      draw();
    } else if (drag.kind === 'from' || drag.kind === 'to') {
      const original = drag.originals[0], item = itemById(original.id);
      let edge = edgeAt(x);
      edge += snapped([edge], drag.targets, free);
      if (drag.kind === 'from') item.from = timeOf(Math.min(edge, frameOf(original.to) - 1));
      else item.to = timeOf(Math.max(edge, frameOf(original.from) + 1));
      draw();
    }
  });

  lanes.addEventListener('pointerup', (event) => {
    const drag = state.drag;
    state.drag = null;
    if (!drag) return;
    const { x } = pointAt(event, lanes);
    if (drag.kind === 'draw') {
      const a = Math.min(drag.from, drag.to), b = Math.max(drag.from, drag.to);
      if (drag.moved && b > a) add({ track: drag.track, from: timeOf(a), to: timeOf(b) });
      else {
        select([]);
        seekTo(cellAt(x));
      }
      draw();
    } else if (drag.kind === 'empty') {
      select([]);
      seekTo(cellAt(x));
    } else if (drag.moved) commit(drag.before, 'move');
  });

  lanes.addEventListener('dblclick', (event) => {
    const { x, y } = pointAt(event, lanes);
    const found = hit(x, y);
    if (found.item) {
      seekTo(frameOf(found.item.from));
      return;
    }
    if (found.row?.kind !== 'track' || state.readOnly || found.row.track.locked || found.row.track.hidden) return;
    markAt(found.row.track.id, cellAt(x));
  });

  const onWheel = (event) => {
    const box = lanes.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoomAround(event.deltaY < 0 ? 1.25 : 0.8, event.clientX - box.left);
    } else if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.currentTarget === top) {
      event.preventDefault();
      state.start += (event.deltaX || event.deltaY) / state.zoom;
      clampStart();
      state.fitted = view().fit;
      draw();
    }
  };
  lanes.addEventListener('wheel', onWheel, { passive: false });
  top.addEventListener('wheel', onWheel, { passive: false });
  scroller.addEventListener('scroll', () => {
    const start = scroller.scrollLeft / state.zoom;
    if (Math.abs(start - state.start) * state.zoom < 1) return;
    state.start = start;
    clampStart();
    state.fitted = view().fit;
    draw();
  });

  host.querySelector('.tl-tools').addEventListener('click', (event) => {
    const act = event.target.closest('button')?.dataset.act;
    if (act === 'fit') fit();
    else if (act === 'in') zoomAround(ZOOM_STEP);
    else if (act === 'out') zoomAround(1 / ZOOM_STEP);
    else if (act === 'mark') markAt();
    else if (act === 'duplicate') duplicate();
    else if (act === 'copy') copy();
    else if (act === 'paste') paste();
    else if (act === 'remove') remove();
    else if (act === 'undo') undo();
    else if (act === 'redo') redo();
    else if (act === 'snap') {
      state.snap = !state.snap;
      draw();
    }
  });

  new ResizeObserver(() => {
    if (!state.zoom || state.fitted) {
      state.zoom = fitZoom();
      state.start = 0;
    }
    clampStart();
    drawNow();
  }).observe(lanesBox);

  return {
    get frame() {
      return state.frame;
    },
    get track() {
      return state.current;
    },
    get selected() {
      return [...state.selected];
    },
    get readOnly() {
      return state.readOnly;
    },
    load({ length = state.length, fps = state.fps, tracks, items, rows, readOnly }) {
      Object.assign(state, { length, fps });
      if (tracks) state.tracks = clone(tracks);
      if (items) state.items = clone(items);
      if (rows) state.rows = rows;
      if (readOnly !== undefined) state.readOnly = readOnly;
      state.past = [];
      state.future = [];
      state.selected.clear();
      if (!trackById(state.current)) state.current = state.tracks[0]?.id ?? null;
      state.zoom = 0;
      state.start = 0;
      state.fitted = true;
      refresh();
    },
    addTracks(tracks, { afterGroup } = {}) {
      const missing = tracks.filter((track) => !trackById(track.id));
      if (!missing.length) return;
      const after = afterGroup ? state.tracks.findLastIndex((track) => track.group === afterGroup) : -1;
      state.tracks.splice(after < 0 ? state.tracks.length : after + 1, 0, ...clone(missing));
      refresh();
    },
    replaceItems(why, change) {
      return edit(why, () => {
        state.items = change(clone(state.items));
      });
    },
    data,
    item: (id) => (itemById(id) ? clone(itemById(id)) : null),
    trackOf: (id) => (trackById(id) ? clone(trackById(id)) : null),
    tracks: () => clone(state.tracks),
    draw,
    drawNow,
    playhead,
    seek: seekTo,
    step: (count) => {
      playhead(state.frame + count, { follow: true });
      options.onSeek?.(state.frame);
    },
    select,
    add,
    change,
    remove,
    duplicate,
    copy,
    paste,
    undo,
    redo,
    accept,
    acceptAll,
    dismissAll,
    markAt,
    startAt,
    endAt,
    chooseTrack,
    edges,
    fit,
    zoomIn: () => zoomAround(ZOOM_STEP),
    zoomOut: () => zoomAround(1 / ZOOM_STEP),
    setView,
    view,
    tell,
  };
}
