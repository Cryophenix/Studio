import { projectUrl } from '../../engine/shared/project.js';
import { retractableList } from '../../engine/shared/sidebar.js';
import { countDrawnFrame } from '../../engine/shared/shot.js';
import './gallery.css';

const galleryLink = entry => '?gallery=' + encodeURIComponent(entry.id);
const takeName = entry => entry.take ? entry.title + ' · ' + entry.take : entry.title;
const get = id => document.getElementById(id);
const make = (tag, props, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export function gallery(entries, entry) {
  const query = new URLSearchParams(location.search);
  const opening = entry.openings?.find(item => item.id === query.get('opening')) ?? (!entry.reference && entry.openings?.[0]);
  const app = document.querySelector('.app');
  const name = opening ? entry.title + ' · ' + opening.label : takeName(entry);
  document.title = name + ' · Gallery · Studio';
  app.classList.add('gallery');
  get('inspector').remove();
  get('files').classList.add('plan');
  const search = get('find');
  search.placeholder = 'Search gallery';
  const address = item => '?item=' + encodeURIComponent(item);
  const title = make('div', { className: 'title' }, make('span', {}, name), make('small', {}, opening ? 'Opening candidate' : entry.equipment));
  const top = app.querySelector('.top');
  top.replaceChildren(title, search,
    make('a', { href: address(entry.character) }, 'Character model'),
    make('a', { href: address(entry.weapon) }, 'Weapon model'));
  const menu = entries.find(row => row.character === entry.character && row.menu);
  if (menu) top.insertBefore(make('a', { className: 'study-link', href: galleryLink(menu) + '&tab=class' }, menu.take), search);
  retractableList();

  function list() {
    const words = search.value.toLowerCase().split(/\s+/);
    const files = get('files');
    files.replaceChildren();
    function group(title, rows) {
      const matches = rows.filter(row => words.every(word => (row.name + ' ' + row.note).toLowerCase().includes(word)));
      if (!matches.length) return;
      files.append(make('h2', {}, title, make('span', {}, matches.length)));
      for (const row of matches) {
        const link = make('a', { href: row.href, className: 'file' },
          make('img', { alt: '', loading: 'lazy', src: projectUrl(row.image) }),
          make('div', {}, make('b', {}, row.name), make('small', {}, row.note)));
        if (row.active) link.setAttribute('aria-current', 'page');
        files.append(link);
      }
    }
    group('Gallery', entries.filter(row => row.reference).map(row => ({
      name: takeName(row), note: row.equipment, image: row.folder + (row.thumbnail ?? row.reference),
      href: galleryLink(row), active: row === entry && !opening,
    })));
    group('Opening candidates', entries.flatMap(row => (row.openings ?? []).map(item => ({
      name: item.label, note: row.title + ' · ' + row.equipment, image: row.folder + item.image,
      href: galleryLink(row) + '&opening=' + encodeURIComponent(item.id), active: item === opening,
    }))));
    if (!files.children.length) files.append(make('p', { className: 'say' }, 'No matches'));
  }
  search.oninput = list;
  search.onkeydown = event => {
    if (event.key === 'Enter') get('files').querySelector('a')?.click();
    if (event.key === 'Escape') { search.value = ''; list(); search.blur(); }
  };
  list();

  const stage = app.querySelector('.stage');
  const owner = entry.studyOf ? entries.find(row => row.id === entry.studyOf) : entry;
  if (!opening && owner?.study) {
    const link = galleryLink(entry);
    const studying = new URLSearchParams(location.search).has('study');
    top.insertBefore(make('a', { className: 'study-link', href: studying ? link : link + '&study=source' }, studying ? 'Back to gallery' : 'Studies'), search);
    if (studying) return showStudy(stage, owner, entries.filter(row => row.studyOf === owner.id), link);
  }
  const url = file => projectUrl(entry.folder + file);
  const start = make('img', { alt: name, src: url(opening?.image ?? entry.reference) });
  const image = make('div', { className: 'projection' }, start);
  const controls = get('time');
  stage.replaceChildren(image, controls);
  top.append(make('a', { href: start.src, download: (opening?.id ?? entry.id) + '.png' }, opening ? 'Download PNG' : entry.shots ? 'Poster' : 'Starting image'));
  if (opening && entry.reference) top.insertBefore(make('a', { className: 'study-link', href: galleryLink(entry) }, entry.take), search);
  else if (entry.shots) top.append(make('a', { href: url(entry.shots), target: '_blank', rel: 'noopener' }, 'Shot data'));
  else if (entry.prompt) top.append(make('a', { href: url(entry.prompt), target: '_blank', rel: 'noopener' }, 'Prompt'));
  start.decode().then(() => requestAnimationFrame(countDrawnFrame), () => {
    image.replaceChildren(make('p', { className: 'bad' }, 'Starting image unavailable'));
  });
  if (opening || !entry.video) return;

  const video = make('video', { src: url(entry.video), muted: true, playsInline: true, loop: true, preload: 'auto', hidden: true });
  image.append(video);
  top.append(make('a', { href: video.src, download: entry.id + '.mp4' }, 'Video'));
  const transport = controls.querySelector('.transport');
  const scrub = make('input', { type: 'range', min: 0, value: 0, step: 1 });
  scrub.setAttribute('aria-label', 'Video frame');
  const speed = get('speed'), loop = get('loop'), clock = get('clock'), play = get('play');
  transport.replaceChildren(transport.querySelector('.set'), clock, scrub, speed, loop);
  const strip = make('div', { className: 'poses', title: 'Up and Down select poses. Left and Right step one frame.' });
  controls.replaceChildren(transport, strip);
  const fps = entry.fps;
  const others = (entry.compare ?? []).map(id => entries.find(row => row.id === id && row.video)).filter(Boolean);
  const compare = others.length ? comparison(image, video, transport, entry, others) : null;
  const preview = entries.find(row => row.compare?.includes(entry.id));
  if (preview) {
    transport.append(make('button', { type: 'button', onclick: () => {
      const frame = Math.floor(video.currentTime * preview.fps);
      location.href = galleryLink(preview) + '&compare=' + encodeURIComponent(entry.id) + '&frame=' + frame;
    } }, 'Compare with ' + preview.take));
  }
  const markers = [-1, ...(entry.poses ?? []).map(pose => pose.frame)];
  let last = 0, current = -1;
  function paint() {
    const frame = start.hidden ? Math.min(last, Math.floor(video.currentTime * fps + 0.0001)) : -1;
    if (frame === current && clock.textContent) return;
    current = frame;
    scrub.value = Math.max(0, current);
    clock.textContent = current < 0 ? 'Starting image' : 'f' + current + ' · ' + (current / fps).toFixed(2) + ' s';
    const active = entry.shots ? markers.findLast(frame => frame <= current) : current;
    for (const button of strip.children) button.setAttribute('aria-pressed', String(Number(button.dataset.frame) === active));
  }
  function remember() {
    const location = new URL(window.location.href);
    if (current < 0) location.searchParams.delete('frame');
    else location.searchParams.set('frame', String(current));
    if (location.href !== window.location.href) history.replaceState(null, '', location);
  }
  function show(frame) {
    video.pause();
    start.hidden = frame >= 0;
    video.hidden = !start.hidden;
    video.currentTime = frame < 0 ? 0 : (Math.min(last, frame) + .5) / fps;
    compare?.seek();
    paint();
    remember();
  }
  function thumbnail(file, label, frame) {
    const button = make('button', { type: 'button', onclick: () => show(frame) },
      file ? make('img', { src: url(file), alt: '' }) : make('small', {}, 'f' + frame + ' · ' + (frame / fps).toFixed(2) + ' s'),
      make('span', {}, label));
    button.dataset.frame = frame;
    if (frame >= 0) button.title = 'Frame ' + frame + ' · ' + (frame / fps).toFixed(2) + ' s';
    strip.append(button);
  }
  if (entry.shots) strip.classList.add('shots');
  else thumbnail(entry.reference, 'Starting image', -1);
  for (const pose of entry.poses ?? []) thumbnail(pose.image, pose.label, pose.frame);
  video.onloadedmetadata = () => {
    last = Math.max(0, Math.round(video.duration * fps) - 1);
    scrub.max = last;
    controls.hidden = false;
    const frame = query.get('frame') ?? (entry.shots ? '0' : null);
    if (frame !== null && /^\d+$/.test(frame)) show(Number(frame));
    else paint();
    if (query.has('compare')) compare?.select(query.get('compare'));
  };
  video.onerror = () => {
    start.hidden = false;
    video.hidden = true;
    controls.hidden = true;
    image.after(make('p', { className: 'bad' }, 'Video unavailable. Download the file to open it in a local player.'));
  };
  const step = delta => show(Math.max(0, current + delta));
  get('back').onclick = () => step(-1);
  get('next').onclick = () => step(1);
  scrub.oninput = () => show(Number(scrub.value));
  loop.onclick = () => loop.setAttribute('aria-pressed', String(video.loop = !video.loop));
  speed.onchange = () => { video.playbackRate = Number(speed.value); };
  const playPath = play.querySelector('path');
  const triangle = playPath.getAttribute('d');
  let animation;
  function tick() {
    paint();
    compare?.follow();
    animation = requestAnimationFrame(tick);
  }
  video.onplay = () => {
    playPath.setAttribute('d', 'M6 5h4v14H6zM14 5h4v14h-4z');
    tick();
  };
  video.onpause = () => {
    cancelAnimationFrame(animation);
    playPath.setAttribute('d', triangle);
    paint();
    remember();
  };
  play.onclick = () => {
    if (!video.paused) return video.pause();
    start.hidden = true;
    video.hidden = false;
    video.play();
  };
  image.onclick = () => { if (!controls.hidden) play.click(); };
  function jump(frame) {
    if (frame == null || (entry.shots && frame < 0)) return;
    show(frame);
    strip.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  addEventListener('keydown', event => {
    if (event.target.closest('input[type=search],select') || event.metaKey || event.ctrlKey || controls.hidden) return;
    if (event.key === ' ' && !event.target.closest('.top, a')) play.click();
    else if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowUp') jump(markers.findLast(frame => frame < current));
    else if (event.key === 'ArrowDown') jump(markers.find(frame => frame > current));
    else if (event.key === '/') search.focus();
    else return;
    event.preventDefault();
  });
}

// The main take owns the transport. Keep the second clip on the same
// elapsed seconds even if the captures have different frame counts.
function comparison(image, video, transport, entry, others) {
  const menu = make('select', { ariaLabel: 'Compare with' }, new Option('Compare…', ''), ...others.map(row => new Option(row.take, row.id)));
  transport.append(menu);
  const side = make('video', { muted: true, playsInline: true, hidden: true });
  image.dataset.main = entry.take;
  let other;
  function seek() {
    if (other) side.currentTime = video.currentTime;
  }
  function follow() {
    if (!other || side.seeking) return;
    if (Math.abs(side.currentTime - video.currentTime) > 1 / other.fps) seek();
  }
  function sync() {
    if (!other || video.paused) side.pause();
    else {
      side.playbackRate = video.playbackRate;
      side.play().catch(error => { if (error.name !== 'AbortError') select(''); });
    }
    seek();
  }
  function select(id) {
    other = id === '1' ? others[0] : others.find(row => row.id === id);
    menu.value = other?.id ?? '';
    side.hidden = !other;
    image.classList.toggle('comparing', Boolean(other));
    const url = new URL(location.href);
    if (other) {
      image.dataset.other = other.take;
      side.src = projectUrl(other.folder + other.video);
      image.append(side);
      url.searchParams.set('compare', other.id);
    } else url.searchParams.delete('compare');
    history.replaceState(null, '', url);
    sync();
  }
  side.onloadedmetadata = seek;
  video.addEventListener('play', sync);
  video.addEventListener('seeked', sync);
  video.addEventListener('pause', sync);
  video.addEventListener('ratechange', sync);
  menu.onchange = () => { select(menu.value); menu.blur(); };
  return { seek, follow, select };
}

// Excerpt frames are local. Link YouTube to the whole second containing
// each cut, then give the precise time for stepping through the transition.
function showStudy(stage, entry, takes, link) {
  const study = entry.study;
  const url = new URL(location.href);
  const proposed = url.searchParams.get('study') === 'direction' && Boolean(study.direction);
  const { beats, start = 0, duration, fps, title, summary } = proposed ? study.direction : study;
  const offset = frame => frame * fps[1] / fps[0];
  const stamp = time => Math.floor(time / 60) + ':' + String(Math.floor(time % 60)).padStart(2, '0');
  const precise = time => stamp(time) + time.toFixed(3).slice(-4);
  const end = i => beats[i + 1] ? offset(beats[i + 1].frame) : duration;
  const strip = make('div', { className: 'beat-strip' });
  const detail = make('div', { className: 'comparison' });
  const marker = make('strong', {});
  const caption = make('div', { className: 'study-range' }, marker, make('span', {}, '← →  Change beat'));
  const tabs = make('nav', { className: 'study-tabs' },
    make('a', { href: link + '&study=source', className: proposed ? '' : 'current' }, 'Source timing'));
  if (study.direction) tabs.append(make('a', { href: link + '&study=direction', className: proposed ? 'current' : '' }, entry.title + ' · Proposed shot'));
  const range = (proposed ? 'Original direction' : 'YouTube') + ' · ' + stamp(start) + '–' + stamp(start + duration) +
    ' · ' + Number((fps[0] / fps[1]).toFixed(2)) + ' fps';
  const notes = make('article', { className: 'timing-study' },
    make('div', { className: 'study-range' }, tabs, range),
    make('h1', {}, title),
    make('p', {}, summary), strip, caption, detail);
  if (proposed && study.direction.prompt) {
    const prompt = projectUrl(entry.folder + study.direction.prompt);
    const copy = make('button', { type: 'button' }, 'Copy prompt');
    const status = make('span', { role: 'status' });
    const text = make('textarea', { hidden: true, readOnly: true, rows: 6, ariaLabel: 'Generation prompt' });
    copy.onclick = async () => {
      try {
        const response = await fetch(prompt);
        if (!response.ok) throw new Error();
        text.value = await response.text();
        await navigator.clipboard.writeText(text.value);
        status.textContent = 'Copied';
      } catch {
        if (!text.value) { status.textContent = 'Open the text file to copy the prompt.'; return; }
        text.hidden = false;
        text.select();
        status.textContent = 'Text selected. Use your keyboard to copy.';
      }
    };
    notes.append(make('div', { className: 'study-prompt' }, copy, make('a', { href: prompt, target: '_blank', rel: 'noopener' }, 'Open prompt ↗'), status, text));
  }
  stage.replaceChildren(notes);
  function select(index) {
    const beat = beats[index];
    const time = start + offset(beat.frame);
    Array.from(strip.children).forEach((item, i) => item.setAttribute('aria-pressed', String(i === index)));
    const last = (beats[index + 1]?.frame ?? Math.ceil(duration * fps[0] / fps[1])) - 1;
    marker.textContent = beat.label + ' · f' + beat.frame + '–' + last +
      ' · ' + precise(time) + '–' + precise(start + end(index)) + ' · ' + (end(index) - offset(beat.frame)).toFixed(3) + ' s';
    const note = make('section', {},
      make('h2', {}, proposed ? 'Proposed action' : 'Source observation'),
      make('p', {}, beat.note));
    if (proposed) {
      const pose = entry.poses?.find(pose => pose.frame === beat.compare);
      if (pose) note.append(make('a', { href: galleryLink(entry) + '&frame=' + pose.frame }, 'First take · ' + pose.label + ' · f' + pose.frame));
      for (const take of takes) {
        const match = take.poses?.find(item => item.beat === beat.frame);
        const frame = match ? '&frame=' + match.frame : '';
        const label = match ? ' · ' + match.label + ' · f' + match.frame : ' · View take';
        note.append(make('a', { href: galleryLink(take) + frame }, (take.take ?? take.title) + label));
      }
    } else {
      const source = 'https://www.youtube.com/watch?v=' + encodeURIComponent(study.youtube) + '&t=' + Math.floor(time) + 's';
      note.append(make('a', { target: '_blank', rel: 'noopener', href: source }, 'Watch from ' + stamp(time) + ' on YouTube ↗'));
    }
    const cues = make('section', {}, make('h2', {}, proposed ? 'Staging' : 'Timing and framing'));
    for (const [label, text] of beat.cues) cues.append(make('div', { className: 'study-cue' }, make('small', {}, label), text));
    detail.replaceChildren(note, cues);
    url.searchParams.set('beat', String(index + 1));
    if (location.href !== url.href) history.replaceState(null, '', url);
  }
  beats.forEach((beat, i) => {
    const button = make('button', { type: 'button', onclick: () => select(i) },
      make('small', {}, 'f' + beat.frame), make('span', {}, beat.label));
    button.style.flexGrow = end(i) - offset(beat.frame);
    strip.append(button);
  });
  const initial = Number(url.searchParams.get('beat')) - 1;
  select(beats[initial] ? initial : 0);
  addEventListener('keydown', event => {
    if (event.target.closest('input,select,textarea') || event.metaKey || event.ctrlKey || event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const index = Number(url.searchParams.get('beat')) - 1;
    const next = strip.children[index + (event.key === 'ArrowRight' ? 1 : -1)];
    if (next) { next.focus(); next.click(); }
    event.preventDefault();
  });
  requestAnimationFrame(countDrawnFrame);
}
