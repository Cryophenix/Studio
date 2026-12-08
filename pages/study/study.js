import { timeline } from '../../engine/timeline/timeline.js';
import { retractablePanel } from '../../engine/shared/panel.js';
import { PLACES, outUrl, projectUrl } from '../../engine/shared/project.js';
import { countDrawnFrame, drawnAfter } from '../../engine/shared/shot.js';
import { clock, frameOf, isMark, timeOf } from './format.js';
import { figuresOf, isStageTrack, itemsOfStage, stageOfItems, stageTracks } from './keys.js';

const API = '/api/study';
const SAVE_AFTER_MS = 700;
const ADDRESS_AFTER_MS = 250;
const SPEEDS = [0.1, 0.25, 0.5, 1];
const FILMSTRIP_ROW = 50;
const WAVE_ROW = 36;
const BIG_STEP = 10;
const ZOOM_STEP = 1.25;
const ZOOM_LEAST = 0.1;
const ZOOM_MOST = 16;

const $ = (id) => document.getElementById(id);
const esc = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const asked = new URLSearchParams(location.search);
const name = asked.get('study');

const probe = await fetch(`${API}/list`).catch(() => null);
const live = Boolean(probe?.ok && probe.headers.get('Content-Type')?.includes('json'));

async function api(path, payload) {
  const response = await fetch(`${API}${path}`, payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : undefined);
  const answer = await response.json().catch(() => ({ error: `the desk answered HTTP ${response.status}` }));
  if (!response.ok) throw new Error(answer.error ?? response.statusText);
  return answer;
}

if (!name) {
  const { showList } = await import('./list.js');
  const studies = live ? await probe.json() : (await import('./read.js')).listStudies();
  await showList({ studies, live, api });
} else {
  await openPage();
}

async function openPage() {
  const app = $('app');
  app.hidden = false;
  const video = $('viewer').querySelector('video');
  const empty = $('empty');
  const statusBox = $('status');
  const opened = await (live ? api(`/open?name=${encodeURIComponent(name)}`) : import('./read.js').then((read) => read.openStudy(name, asked.get('take')))).catch((error) => ({ error: error.message }));

  function setStatus(kind, words) {
    statusBox.className = kind;
    statusBox.querySelector('span').textContent = words;
    statusBox.title = words;
  }

  function showEmpty(title, words) {
    empty.hidden = false;
    empty.innerHTML = `<b>${esc(title)}</b><span>${esc(words)}</span>`;
  }

  function bare() {
    for (const id of ['transport', 'split', 'timeline', 'inspector', 'detect']) $(id).hidden = true;
    app.style.gridTemplateColumns = 'minmax(0,1fr)';
    app.querySelector('.stage').style.gridTemplateRows = 'auto minmax(0,1fr)';
  }

  if (opened.error) {
    $('title').textContent = name;
    bare();
    showEmpty('This study does not open', opened.error);
    setStatus('unsaved', 'not open');
    window.drawnFrames = 1;
    return;
  }

  const study = opened.study ?? {};
  document.title = `${study.title ?? name} · Study · Studio`;
  $('title').textContent = study.title ?? name;
  const takes = Object.keys(opened.takes).sort();
  const take = takes.includes(asked.get('take')) ? asked.get('take') : takes[0];
  const picker = $('take');
  picker.hidden = takes.length < 2;
  picker.innerHTML = takes.map((file) => `<option${file === take ? ' selected' : ''}>${esc(file)}</option>`).join('');
  picker.addEventListener('change', () => {
    const query = new URLSearchParams(location.search);
    query.set('take', picker.value);
    location.href = `?${query}`;
  });
  $('detect').hidden = !live;

  if (!take) {
    bare();
    showEmpty('No take yet', `Put a video in ${PLACES.studies}/${name}/takes/, then open this page again.`);
    setStatus(live ? 'saved' : '', live ? 'nothing to save' : 'read only');
    window.drawnFrames = 1;
    return;
  }

  retractablePanel(app);
  const shown = opened.takes[take];
  const facts = shown.facts ?? { fps: 30, frames: 0, seconds: 0, width: 0, height: 0, sound: false };
  const fps = facts.fps;
  const total = () => Math.max(1, facts.frames);
  const state = { frame: 0, playing: false, speed: 1, loop: false, muted: false, asked: null, media: null, strip: null, saving: null, dirty: false, problem: null };

  const keyItems = itemsOfStage(shown.stage, fps);
  const items = [...shown.items, ...shown.proposals.map((item) => ({ ...item, proposed: true })), ...keyItems];
  const rows = [{ id: 'filmstrip', name: 'Pictures', note: 'Small pictures along the take, made once by the desk with ffmpeg', height: FILMSTRIP_ROW, draw: drawFilmstrip }];
  if (facts.sound) rows.push({ id: 'sound', name: 'Sound', note: "The sound's loudness along the take", height: WAVE_ROW, draw: drawWave });
  const keyTracks = stageTracks(figuresOf(study));
  const missingTracks = keyTracks.filter((track) => !opened.tracks.some((each) => each.id === track.id));
  const cameraEnd = opened.tracks.findLastIndex((track) => track.group === 'Camera') + 1;
  const tracks = keyItems.length && missingTracks.length ? [...opened.tracks.slice(0, cameraEnd), ...missingTracks, ...opened.tracks.slice(cameraEnd)] : opened.tracks;

  let stage = null;
  const tl = timeline($('timeline'), {
    length: facts.seconds || 1,
    fps,
    tracks,
    items,
    rows,
    readOnly: !live,
    onSeek: (frame) => seek(frame),
    onSelect: (ids) => {
      const picked = ids?.length === 1 ? tl.item(ids[0]) : null;
      if (stage?.on && stage.owns(picked) && frameOf(picked.from, fps) !== state.frame) seek(frameOf(picked.from, fps));
      inspect();
      address();
      stage?.render();
    },
    onChange: (data, why) => {
      if (stage?.on) tl.addTracks(keyTracks, { afterGroup: 'Camera' });
      inspect();
      changed(why);
      trackList();
      stage?.render();
    },
    onTrack: () => trackList(),
    onView: () => address(),
  });

  function drawFilmstrip(g, view) {
    const strip = state.strip, media = state.media?.strip;
    if (!strip || !media) {
      g.fillStyle = '#5C6573';
      g.font = '11px Inter, system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.fillText(live ? 'making the pictures...' : 'no pictures yet: studio study shot or detect makes them', 8, view.height / 2);
      return;
    }
    const h = view.height, w = (media.width * h) / media.height;
    const each = (index, x, width) => {
      const col = index % media.columns, row = Math.floor(index / media.columns);
      g.drawImage(strip, col * media.width, row * media.height, media.width, media.height, x, 0, width, h);
    };
    const perPicture = (media.every / fps) * view.zoom;
    if (perPicture >= w) {
      const first = Math.max(0, Math.floor((view.start * fps) / media.every)), last = Math.min(media.count - 1, Math.ceil((view.end * fps) / media.every));
      for (let index = first; index <= last; index++) each(index, view.x((index * media.every) / fps), Math.min(w, perPicture));
    } else {
      for (let x = 0; x < view.width; x += w) {
        const seconds = view.seconds(x);
        if (seconds < 0 || seconds >= facts.seconds) continue;
        const frame = Math.min(total() - 1, Math.floor(view.seconds(x + w / 2) * fps));
        each(Math.min(media.count - 1, Math.floor(frame / media.every)), x, w);
      }
    }
  }

  function drawWave(g, view) {
    const peaks = state.media?.peaks;
    if (!peaks) return;
    const rate = state.media.peaksPerSecond, mid = view.height / 2;
    g.fillStyle = 'rgba(95,208,138,.85)';
    for (let x = 0; x < view.width; x++) {
      const a = Math.max(0, Math.floor(view.seconds(x) * rate)), b = Math.min(peaks.length, Math.max(a + 1, Math.ceil(view.seconds(x + 1) * rate)));
      if (a >= peaks.length) break;
      let most = 0;
      for (let k = a; k < b; k++) most = Math.max(most, peaks[k]);
      const half = Math.max(0.5, (most / 255) * (mid - 2));
      g.fillRect(x, mid - half, 1, half * 2);
    }
  }

  async function loadMedia() {
    const fetched = live ? api(`/media?name=${encodeURIComponent(name)}&take=${encodeURIComponent(take)}`) : fetch(outUrl(`study/${name}/${take}/media.json`)).then((response) => (response.ok ? response.json() : null));
    const media = await fetched.catch((error) => {
      tl.tell(`no filmstrip: ${error.message}`, true);
      return null;
    });
    if (!media) return tl.draw();
    state.media = media;
    const strip = new Image();
    strip.src = outUrl(`study/${name}/${take}/${media.strip.picture}`);
    await strip.decode().then(() => (state.strip = strip), () => null);
    tl.draw();
  }
  const mediaReady = loadMedia();
  drawnAfter(mediaReady);

  video.src = projectUrl(`${PLACES.studies}/${name}/takes/${encodeURIComponent(take)}`);

  const viewer = $('viewer');
  const picture = { fit: true, zoom: 1, cx: 0, cy: 0, watchers: [], pan: null, space: false, panned: false };
  const pictureSize = () => [video.videoWidth || facts.width || 1, video.videoHeight || facts.height || 1];
  const screenScale = () => 1 / (devicePixelRatio || 1);

  function pictureRect() {
    const [w, h] = pictureSize();
    const vw = viewer.clientWidth, vh = viewer.clientHeight;
    if (picture.fit) {
      const scale = Math.min(vw / w, vh / h);
      return { left: (vw - w * scale) / 2, top: (vh - h * scale) / 2, width: w * scale, height: h * scale, scale, size: [w, h] };
    }
    const scale = picture.zoom * screenScale();
    const width = w * scale, height = h * scale;
    const along = (room, length, wanted) => (length <= room ? (room - length) / 2 : Math.min(0, Math.max(room - length, wanted)));
    const left = along(vw, width, vw / 2 - picture.cx * scale), top = along(vh, height, vh / 2 - picture.cy * scale);
    picture.cx = (vw / 2 - left) / scale;
    picture.cy = (vh / 2 - top) / scale;
    return { left, top, width, height, scale, size: [w, h] };
  }

  function showPicture() {
    const box = pictureRect();
    viewer.classList.add('placed');
    Object.assign(video.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    $('fit').setAttribute('aria-pressed', picture.fit);
    $('zoomShown').textContent = `${Math.round((box.scale / screenScale()) * 100)}%`;
    for (const watcher of picture.watchers) watcher(box);
  }

  function zoomTo(zoom, at = null) {
    const before = pictureRect();
    const [x, y] = at ?? [viewer.clientWidth / 2, viewer.clientHeight / 2];
    const takeX = (x - before.left) / before.scale, takeY = (y - before.top) / before.scale;
    picture.fit = false;
    picture.zoom = Math.max(ZOOM_LEAST, Math.min(ZOOM_MOST, zoom));
    const scale = picture.zoom * screenScale();
    picture.cx = takeX + (viewer.clientWidth / 2 - x) / scale;
    picture.cy = takeY + (viewer.clientHeight / 2 - y) / scale;
    showPicture();
    address();
  }

  function fitPicture(on) {
    if (on) picture.fit = true;
    else {
      const [w, h] = pictureSize();
      picture.fit = false;
      picture.zoom = 1;
      picture.cx = w / 2;
      picture.cy = h / 2;
    }
    showPicture();
    address();
  }

  const zoomNow = () => pictureRect().scale / screenScale();
  const pictureActions = {
    fit: () => fitPicture(!picture.fit),
    real: () => fitPicture(false),
    in: () => zoomTo(zoomNow() * ZOOM_STEP),
    out: () => zoomTo(zoomNow() / ZOOM_STEP),
  };

  viewer.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const box = viewer.getBoundingClientRect();
    zoomTo(zoomNow() * (event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP), [event.clientX - box.left, event.clientY - box.top]);
  }, { passive: false });
  viewer.addEventListener('pointerdown', (event) => {
    if (picture.fit || !(event.button === 1 || (event.button === 0 && picture.space))) return;
    event.preventDefault();
    event.stopPropagation();
    picture.pan = { x: event.clientX, y: event.clientY, cx: picture.cx, cy: picture.cy };
    picture.panned = true;
    viewer.classList.add('panning');
    viewer.setPointerCapture(event.pointerId);
  }, { capture: true });
  viewer.addEventListener('pointermove', (event) => {
    if (!picture.pan) return;
    const scale = pictureRect().scale;
    picture.cx = picture.pan.cx - (event.clientX - picture.pan.x) / scale;
    picture.cy = picture.pan.cy - (event.clientY - picture.pan.y) / scale;
    showPicture();
  });
  const endPan = () => {
    if (!picture.pan) return;
    picture.pan = null;
    viewer.classList.remove('panning');
    address();
  };
  viewer.addEventListener('pointerup', endPan);
  viewer.addEventListener('pointercancel', endPan);
  viewer.addEventListener('mousedown', (event) => {
    if (event.button === 1) event.preventDefault();
  });
  new ResizeObserver(() => showPicture()).observe(viewer);
  video.addEventListener('loadedmetadata', () => showPicture());

  function trackList() {
    const select = $('track');
    const tracks = tl.tracks();
    const html = tracks.map((track) => `<option value="${esc(track.id)}"${track.id === tl.track ? ' selected' : ''}>${esc(track.name)}</option>`).join('');
    if (select.innerHTML !== html) select.innerHTML = html;
    select.value = tl.track ?? '';
  }
  $('track').addEventListener('change', (event) => tl.chooseTrack(event.target.value));

  function showClock() {
    $('clock').innerHTML = `f${state.frame}<small>/${total() - 1}</small>${clock(state.frame / fps)} s<small>/${clock(facts.seconds)}</small>`;
  }

  function seek(frame) {
    const to = Math.max(0, Math.min(total() - 1, frame));
    if (state.playing) pause();
    state.frame = to;
    video.currentTime = Math.min((to + 0.5) / fps, Math.max(0, (video.duration || facts.seconds) - 0.25 / fps));
    tl.playhead(to, { follow: true });
    showClock();
    address();
    if (stage?.on) inspect();
    stage?.render();
  }

  function play() {
    if (!video.src) return;
    state.playing = true;
    const span = loopSpan();
    if (span && (state.frame < frameOf(span.from, fps) || state.frame >= frameOf(span.to, fps) - 1)) video.currentTime = (frameOf(span.from, fps) + 0.5) / fps;
    video.playbackRate = state.speed;
    sound();
    video.play().catch((error) => tl.tell(`the take does not play: ${error.message}`, true));
    playButton();
    requestAnimationFrame(follow);
  }

  function pause() {
    state.playing = false;
    video.pause();
    playButton();
  }

  function follow() {
    if (!state.playing) return;
    const span = loopSpan();
    if (span && video.currentTime >= span.to) video.currentTime = (frameOf(span.from, fps) + 0.5) / fps;
    const frame = Math.min(total() - 1, Math.floor(video.currentTime * fps + 1e-4));
    if (frame !== state.frame) {
      state.frame = frame;
      tl.playhead(frame, { follow: true });
      showClock();
      stage?.render();
    }
    requestAnimationFrame(follow);
  }

  function loopSpan() {
    if (!state.loop) return null;
    return tl.selected.map((id) => tl.item(id)).find((item) => item && !isMark(item)) ?? null;
  }

  function playButton() {
    const button = $('play');
    button.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
    button.innerHTML = state.playing ? '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>';
    button.setAttribute('aria-pressed', state.playing);
  }

  function sound() {
    video.muted = state.muted || state.speed !== 1 || !facts.sound;
    const mute = $('mute');
    mute.disabled = !facts.sound;
    mute.textContent = !facts.sound ? 'No sound' : state.muted ? 'Sound off' : 'Sound on';
    mute.setAttribute('aria-pressed', facts.sound && !state.muted);
    mute.title = facts.sound ? 'Sound on or off; sound plays at speed 1 only (V)' : 'This take has no sound';
  }

  function setSpeed(speed) {
    state.speed = speed;
    video.playbackRate = speed;
    for (const button of $('speeds').querySelectorAll('button')) button.setAttribute('aria-pressed', Number(button.dataset.speed) === speed);
    sound();
  }

  function setLoop(on) {
    state.loop = on;
    $('loop').setAttribute('aria-pressed', on);
    if (on && !loopSpan()) tl.tell('select a span to loop it');
  }

  function edge(step) {
    const edges = tl.edges();
    const next = step > 0 ? edges.find((frame) => frame > state.frame) : edges.findLast((frame) => frame < state.frame);
    if (next !== undefined) seek(Math.min(total() - 1, next));
  }

  const actions = {
    start: () => seek(0),
    end: () => seek(total() - 1),
    back: () => seek(state.frame - 1),
    on: () => seek(state.frame + 1),
    edgeBack: () => edge(-1),
    edgeOn: () => edge(1),
    play: () => (state.playing ? pause() : play()),
    spanStart: () => tl.startAt(tl.track, state.frame),
    spanEnd: () => tl.endAt(tl.track, state.frame),
    mark: () => tl.markAt(tl.track, state.frame),
  };
  $('transport').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.do) actions[button.dataset.do]();
    else if (button.dataset.picture) pictureActions[button.dataset.picture]();
    else if (button.id === 'stageOn') setStage(!stage?.on);
    else if (button.dataset.speed) setSpeed(Number(button.dataset.speed));
    else if (button.id === 'loop') setLoop(!state.loop);
    else if (button.id === 'mute') {
      state.muted = !state.muted;
      sound();
    }
  });

  function changed() {
    if (!live) return;
    state.dirty = true;
    setStatus('unsaved', 'not saved: waiting a moment');
    clearTimeout(state.saving);
    state.saving = setTimeout(save, SAVE_AFTER_MS);
  }

  async function save() {
    state.dirty = false;
    setStatus('saving', 'saving');
    const { tracks, items: every } = tl.data();
    const all = stage ? stage.defaults(every) : every;
    const keyed = all.filter((item) => isStageTrack(item.track) && item.key);
    const items = all.filter((item) => !item.proposed && !keyed.includes(item));
    const proposals = all.filter((item) => item.proposed).map(({ proposed, ...item }) => item);
    const figures = stage?.stageOf() ?? shown.stage?.figures ?? null;
    const stageNow = keyed.length || shown.stage ? stageOfItems(keyed, fps, figures) : null;
    try {
      await api('/save', { name, take, tracks, items, proposals, stage: stageNow });
      if (!state.dirty) setStatus('saved', 'saved');
    } catch (error) {
      setStatus('unsaved', `not saved: ${error.message}`);
    }
  }

  addEventListener('beforeunload', (event) => {
    if (state.dirty) event.preventDefault();
  });

  $('detect').addEventListener('click', async () => {
    const button = $('detect');
    button.disabled = true;
    tl.tell('looking through the take: about a second for each minute of video');
    try {
      const found = await api('/detect', { name, take });
      tl.replaceItems('found', (all) => [...all.filter((item) => !item.proposed), ...found.proposals.map((item) => ({ ...item, proposed: true }))]);
      const { cuts, holds, flashes, sounds, every, drawn } = found.found;
      tl.tell(`found ${cuts} cuts, ${holds} holds, ${flashes} flashes, ${sounds} loud sounds; drawn ${every === 1 ? 'on every frame' : `every ${every} frames (${drawn} a second)`}. Click a hollow one to keep it.`);
      state.cadence = found.found;
      inspect();
    } catch (error) {
      tl.tell(error.message, true);
    }
    button.disabled = false;
  });

  const keysBox = $('keys');
  $('keysOpen').addEventListener('click', () => keysBox.showModal());

  function factsHtml() {
    const found = state.cadence ?? shown.found;
    const rows = [
      ['Take', take],
      ['Size', facts.width ? `${facts.width} x ${facts.height}` : 'not known'],
      ['Frame rate', `${fps} a second`],
      ['Drawn', found ? (found.every === 1 ? 'on every frame' : `every ${found.every} frames, ${found.drawn} a second`) : 'not looked at yet'],
      ['Length', `${clock(facts.seconds)} s, ${facts.frames} frames`],
      ['Sound', facts.sound ? 'yes' : 'none'],
    ];
    return `<dl>${rows.map(([key, value]) => `<dt>${key}</dt><dd>${esc(value)}</dd>`).join('')}</dl>`;
  }

  function inspect() {
    const box = $('itemPanel');
    const picked = tl.selected.map((id) => tl.item(id)).filter(Boolean);
    const stagePanel = $('stagePanel');
    stagePanel.hidden = !stage?.on;
    if (stage?.on) stage.panel(stagePanel);
    const keyPicked = Boolean(stage?.on && picked.length === 1 && stage.owns(picked[0]));
    box.hidden = keyPicked;
    if (keyPicked) {
      box.dataset.item = '';
      return;
    }
    if (box.contains(document.activeElement) && document.activeElement.matches('input,textarea,select') && picked.length === 1 && box.dataset.item === picked[0].id) return;
    if (picked.length > 1) {
      box.dataset.item = '';
      box.innerHTML = `<h2>${picked.length} selected</h2><p>${picked.map((item) => esc(`${item.id} ${item.kind ?? ''}`)).join(', ')}</p>${live ? '<div class="row"><button type="button" class="ghost" data-act="duplicate">Duplicate</button><button type="button" class="ghost" data-act="remove">Delete</button></div>' : ''}`;
      return;
    }
    if (!picked.length) {
      box.dataset.item = '';
      box.innerHTML = `<h2>The take</h2>${factsHtml()}<h2>The study</h2><p class="note">${esc(study.note || 'No note yet: write one in study.json.')}</p><div class="hint">${live ? 'Drag on an empty part of a track to draw a span; double-click for a mark. Click an item to see it here. While watching: choose a track under the picture, then Start, End or Mark.' : 'Read only: this server has no desk, so nothing can change here. Run studio dev to edit.'}</div>`;
      return;
    }
    const item = picked[0];
    const track = tl.trackOf(item.track);
    const span = !isMark(item);
    const from = frameOf(item.from, fps), last = span ? frameOf(item.to, fps) - 1 : from;
    const off = live && track && !track.locked ? '' : ' disabled';
    box.dataset.item = item.id;
    box.innerHTML = `<h2>${span ? 'Span' : 'Mark'} ${esc(item.id)}${item.proposed ? ' <span class="pill proposal" title="Found by the tool: click it on the timeline, or Keep, to keep it">proposal</span>' : ''}${track?.locked ? ' <span class="pill">locked track</span>' : ''}</h2>
<label class="field"><span>Track</span><select data-f="track"${off}>${tl.tracks().map((each) => `<option value="${esc(each.id)}"${each.id === item.track ? ' selected' : ''}>${esc(each.name)}</option>`).join('')}</select></label>
<label class="field"><span>Kind</span><input data-f="kind" list="words" value="${esc(item.kind)}" placeholder="a word of the track, or a new one" title="A word of the track's list; a new word typed here is added to it"${off}></label>
<datalist id="words">${(track?.words ?? []).map((word) => `<option value="${esc(word)}">`).join('')}</datalist>
<label class="field"><span>Label</span><input data-f="label" value="${esc(item.label)}" placeholder="a few words"${off}></label>
<div class="field"><span>${span ? 'From' : 'At'}</span><div class="pair"><input type="number" step="any" min="0" data-f="fromSeconds" value="${item.from}" title="Seconds"${off}><small>s</small><input type="number" step="1" min="0" data-f="fromFrame" value="${from}" title="Frame"${off}><small>f</small></div></div>
${span ? `<div class="field"><span>To</span><div class="pair"><input type="number" step="any" min="0" data-f="toSeconds" value="${timeOf(last, fps)}" title="The start of its last frame, in seconds"${off}><small>s</small><input type="number" step="1" min="0" data-f="toFrame" value="${last}" title="Its last frame, included"${off}><small>f</small></div></div>
<div class="field"><span>Length</span><div class="pair"><input type="number" step="any" min="0" data-f="lengthSeconds" value="${timeOf(last + 1 - from, fps)}" title="Seconds"${off}><small>s</small><input type="number" step="1" min="1" data-f="lengthFrames" value="${last + 1 - from}" title="Frames"${off}><small>f</small></div></div>` : ''}
<label class="field" style="align-items:start"><span>Note</span><textarea data-f="note" placeholder="what happens here, why it works"${off}>${esc(item.note)}</textarea></label>
${item.strength !== undefined ? `<p>Found with a strength of ${item.strength} (0 to 1).</p>` : ''}
<div class="row"><button type="button" class="ghost" data-act="goto" title="Move the playhead to its first frame">Go to it</button>${live ? `${item.proposed ? '<button type="button" class="ghost" data-act="keep" title="Keep this proposal">Keep</button>' : ''}<button type="button" class="ghost" data-act="shape" title="${span ? 'Make it a mark at its first frame' : 'Make it a span of one frame'}"${off}>${span ? 'Make it a mark' : 'Make it a span'}</button><button type="button" class="ghost" data-act="duplicate"${off}>Duplicate</button><button type="button" class="ghost" data-act="remove"${off}>Delete</button>` : ''}</div>`;
  }

  $('inspector').addEventListener('change', (event) => {
    const field = event.target.dataset.f;
    const id = $('itemPanel').dataset.item;
    const item = id && tl.item(id);
    if (!field || !item) return;
    const value = event.target.value;
    const number = Number(value);
    const from = frameOf(item.from, fps), span = !isMark(item), last = span ? frameOf(item.to, fps) - 1 : from;
    const length = last + 1 - from;
    const frameIn = (seconds) => Math.floor(seconds * fps + 1e-6);
    const fields = {};
    if (['track', 'kind', 'label', 'note'].includes(field)) fields[field] = value.trim();
    else if (!Number.isFinite(number) || number < 0) return inspect();
    else if (field === 'fromSeconds' || field === 'fromFrame') {
      const start = Math.min(total() - 1, field === 'fromFrame' ? Math.round(number) : frameIn(number));
      fields.from = timeOf(start, fps);
      if (span) fields.to = timeOf(Math.min(total(), start + length), fps);
    } else if (field === 'toSeconds' || field === 'toFrame') fields.to = timeOf(Math.min(total(), Math.max(from, field === 'toFrame' ? Math.round(number) : frameIn(number)) + 1), fps);
    else if (field === 'lengthSeconds' || field === 'lengthFrames') fields.to = timeOf(Math.min(total(), from + Math.max(1, field === 'lengthFrames' ? Math.round(number) : Math.round(number * fps))), fps);
    tl.change(id, fields);
    inspect();
  });
  $('inspector').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.matches('input')) event.target.blur();
  });
  $('inspector').addEventListener('click', (event) => {
    const act = event.target.closest('button')?.dataset.act;
    const id = $('itemPanel').dataset.item;
    const item = id && tl.item(id);
    if (act === 'remove') tl.remove();
    else if (act === 'duplicate') tl.duplicate();
    else if (act === 'goto' && item) seek(frameOf(item.from, fps));
    else if (act === 'keep' && item) tl.accept([id]);
    else if (act === 'shape' && item) tl.change(id, isMark(item) ? { to: timeOf(frameOf(item.from, fps) + 1, fps) } : { to: null });
  });

  let addressTimer = null;
  function address() {
    clearTimeout(addressTimer);
    addressTimer = setTimeout(() => {
      const view = tl.view();
      const hash = new URLSearchParams();
      hash.set('f', state.frame);
      if (tl.selected.length) hash.set('sel', tl.selected.join(','));
      if (!view.fit) {
        hash.set('zoom', view.zoom);
        hash.set('x', view.start);
      }
      if (app.classList.contains('panel-closed')) hash.set('inspector', 'off');
      if (!picture.fit) hash.set('picture', [Number(picture.zoom.toFixed(4)), Number(picture.cx.toFixed(1)), Number(picture.cy.toFixed(1))].join(','));
      if (stage?.on) {
        hash.set('stage', 'on');
        if (stage.chosen) hash.set('handle', stage.chosen);
        if (stage.second) hash.set('second', 'on');
        if (!stage.above) hash.set('above', 'off');
      }
      const words = `#${hash.toString().replace(/%2C/g, ',')}`;
      if (words !== location.hash) history.replaceState(null, '', words);
    }, ADDRESS_AFTER_MS);
  }

  function fromAddress() {
    const hash = new URLSearchParams(location.hash.slice(1));
    const frame = Math.max(0, Math.min(total() - 1, Number(hash.get('f') ?? 0) || 0));
    if (hash.has('sel')) tl.select(hash.get('sel').split(',').filter(Boolean));
    if (hash.has('zoom') || hash.has('x')) tl.setView({ zoom: hash.has('zoom') ? Number(hash.get('zoom')) : undefined, start: hash.has('x') ? Number(hash.get('x')) : undefined });
    if (hash.get('inspector') === 'off') {
      app.classList.add('panel-closed');
      app.querySelector('#panelToggle')?.setAttribute('aria-expanded', false);
    }
    const zoomed = (hash.get('picture') ?? '').split(',').map(Number);
    if (zoomed.length === 3 && zoomed.every(Number.isFinite) && zoomed[0] > 0) Object.assign(picture, { fit: false, zoom: Math.max(ZOOM_LEAST, Math.min(ZOOM_MOST, zoomed[0])), cx: zoomed[1], cy: zoomed[2] });
    else picture.fit = true;
    showPicture();
    state.asked = frame;
    seek(frame);
    if (hash.get('stage') === 'on' || stage?.on) state.staging = setStage(hash.get('stage') === 'on', { chosen: hash.get('handle') || null, second: hash.get('second') === 'on', above: hash.get('above') !== 'off' });
  }

  async function setStage(on, config = {}) {
    if (on && !stage) {
      const { createStage } = await import('./stage.js');
      stage = createStage({
        host: $('stagePanel'), viewer, video, tl, facts, study, live, api, name, take, readOnly: !live,
        say: (words, bad = false) => tl.tell(words, bad),
        seek,
        frameNow: () => state.frame,
        onInspect: () => inspect(),
        onAddress: () => address(),
        pictureRect,
      });
      picture.watchers.push(() => stage.render());
      stage.loaded.then(() => {
        inspect();
        stage.render();
        if (JSON.stringify(stage.stageOf()) !== JSON.stringify(shown.stage?.figures ?? null) && tl.data().items.some((item) => item.key)) changed('figures measured');
      });
    }
    if (!stage) return;
    stage.configure(config);
    stage.setOn(on);
    if (on) tl.addTracks(keyTracks, { afterGroup: 'Camera' });
    $('stageOn').setAttribute('aria-pressed', on);
    inspect();
    address();
  }

  document.addEventListener('click', (event) => {
    if (event.target.closest('#panelToggle')) address();
  });

  function drawn() {
    tl.drawNow();
    if (state.asked !== null && Math.floor(video.currentTime * fps + 1e-4) !== state.asked) return;
    if (video.readyState < 2 || video.seeking) return;
    if (state.staging && !stage) return void state.staging.then(drawn);
    if (stage?.on && !stage.ready()) return void stage.loaded.then(drawn);
    stage?.render();
    requestAnimationFrame(() => countDrawnFrame());
  }
  video.addEventListener('seeked', () => {
    showClock();
    mediaReady.then(drawn);
  });
  video.addEventListener('loadeddata', () => mediaReady.then(drawn));
  video.addEventListener('error', () => {
    showEmpty('The take does not play here', `${take}: this browser cannot read it. A take in mp4 (H.264) or webm plays everywhere.`);
    window.drawnFrames = 1;
  });
  video.addEventListener('ended', () => {
    state.playing = false;
    playButton();
  });

  const split = $('split');
  split.addEventListener('pointerdown', (event) => {
    split.setPointerCapture(event.pointerId);
    const stage = app.querySelector('.stage');
    const move = (moved) => {
      const box = stage.getBoundingClientRect();
      const share = Math.max(18, Math.min(80, ((box.bottom - moved.clientY) / box.height) * 100));
      stage.style.setProperty('--timeline', `${share}%`);
    };
    split.addEventListener('pointermove', move);
    split.addEventListener('pointerup', () => split.removeEventListener('pointermove', move), { once: true });
  });

  addEventListener('keyup', (event) => {
    if (event.key !== ' ' || !picture.space) return;
    picture.space = false;
    if (!picture.panned && !event.target.closest?.('input,textarea,select,dialog')) actions.play();
    picture.panned = false;
  });

  addEventListener('keydown', (event) => {
    if (event.target.closest?.('input,textarea,select,dialog')) {
      if (event.key === 'Escape') event.target.blur?.();
      return;
    }
    const key = event.key, ctrl = event.ctrlKey || event.metaKey;
    const lower = key.toLowerCase();
    if (ctrl && lower === 'z') event.shiftKey ? tl.redo() : tl.undo();
    else if (ctrl && lower === 'y') tl.redo();
    else if (ctrl && lower === 'd') tl.duplicate();
    else if (ctrl && lower === 'c') tl.copy();
    else if (ctrl && lower === 'v') tl.paste();
    else if (ctrl) return;
    else if (key === ' ') {
      if (!event.repeat) Object.assign(picture, { space: true, panned: false });
    } else if (key === '0' || key === ')') fitPicture(!(event.shiftKey || key === ')'));
    else if (key === 'ArrowLeft') seek(state.frame - (event.shiftKey ? BIG_STEP : 1));
    else if (key === 'ArrowRight') seek(state.frame + (event.shiftKey ? BIG_STEP : 1));
    else if (key === 'ArrowUp') edge(-1);
    else if (key === 'ArrowDown') edge(1);
    else if (key === 'Home') actions.start();
    else if (key === 'End') actions.end();
    else if (['1', '2', '3', '4'].includes(key)) setSpeed(SPEEDS[Number(key) - 1]);
    else if (lower === 'l') setLoop(!state.loop);
    else if (lower === 'v') $('mute').click();
    else if (lower === 'i') actions.spanStart();
    else if (lower === 'o') actions.spanEnd();
    else if (lower === 'm') actions.mark();
    else if (lower === 't') {
      const tracks = tl.tracks();
      const k = tracks.findIndex((track) => track.id === tl.track);
      tl.chooseTrack(tracks[(k + (event.shiftKey ? -1 : 1) + tracks.length) % tracks.length].id);
    } else if (key === 'Delete' || key === 'Backspace') tl.remove();
    else if (key === 'Escape') {
      stage?.escape();
      tl.select([]);
    } else if (lower === 's') setStage(!stage?.on);
    else if (lower === 'f') tl.fit();
    else if (key === '+' || key === '=') tl.zoomIn();
    else if (key === '-') tl.zoomOut();
    else if (key === '?') keysBox.showModal();
    else return;
    event.preventDefault();
  });

  setStatus(live ? 'saved' : '', live ? 'saved' : 'read only: no desk here, run studio dev to edit');
  if (!shown.facts) tl.tell(shown.problem ?? 'the take\'s facts are not read yet: studio study show reads them; until then the frame rate is taken as 30', true);
  setSpeed(1);
  setLoop(false);
  sound();
  playButton();
  trackList();
  inspect();
  showClock();
  addEventListener('hashchange', fromAddress);
  fromAddress();
}
