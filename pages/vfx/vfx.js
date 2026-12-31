import '../../engine/shared/bench.css';
import { collectionsOf } from '../../engine/shared/collections.js';
import cast from 'virtual:studio-vfx';
import liveModules from 'virtual:studio-modules/{vfx}/*.js';
import archivedModules from 'virtual:studio-modules/{vfxArchive}/*.js';
import { paceFrames } from '../../engine/render/pace.js';
import { retractablePanel } from '../../engine/shared/panel.js';
import { retractableList } from '../../engine/shared/sidebar.js';
import { projectUrl } from '../../engine/shared/project.js';
import { countDrawnFrame } from '../../engine/shared/shot.js';
import { arenaAsked, arenaIn, arenaRow } from '../../engine/shared/arena.js';
import { settingsMenu, toggle } from '../shell/settings.js';
import { SEED } from '../../engine/vfx/host.js';
import { TIMES_AT_MOST } from '../../engine/vfx/stage/check.js';
import { createStage } from '../../engine/vfx/stage/stage.js';

const FRAME = 1 / 60;
const TURN_PER_PIXEL = 0.006;
const ZOOM_PER_WHEEL_UNIT = 0.001;
const NUMBERS_EVERY_MS = 250;
const SETTINGS_BEFORE_A_FINDER = 24;
const GROUP_OPEN_UP_TO = 12;
const KEYS = { Space: 'play', ArrowLeft: 'back', ArrowRight: 'on', KeyL: 'loop', KeyB: 'bloom', KeyS: 'soft', KeyN: 'count' };
const FLOORS = [{ id: 'dark', name: 'Dark floor' }, { id: 'bright', name: 'Bright floor' }];
const VIEW_KEYS = { Digit1: 'battle', Digit2: 'close', Digit3: 'own' };

const ask = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const idOf = (path) => path.split('/').pop().replace(/\.js$/, '');
const byId = (modules) => Object.fromEntries(Object.entries(modules).map(([path, load]) => [idOf(path), load]));
const live = byId(liveModules), archived = byId(archivedModules);
const effects = { ...archived, ...live };
const ids = Object.keys(effects).sort();
const urlOf = (path) => (path ? projectUrl(path) : null);
const made = (tag, given = {}, ...inside) => {
  const element = Object.assign(document.createElement(tag), given);
  element.append(...inside);
  return element;
};

function writtenSettings() {
  return Object.fromEntries(ask.getAll('set').map((word) => {
    const cut = word.indexOf('=');
    if (cut < 1) throw new Error(`set takes <path>=<value>, not ${word}`);
    return [word.slice(0, cut), word.slice(cut + 1)];
  }));
}

function report(error) {
  window.vfxFailed = true;
  $('error').hidden = false;
  $('error').textContent = error?.message ?? String(error);
  console.error(error?.stack ?? error);
}

async function main() {
  if (!ids.length) throw new Error('this project names no VFX: vfx.effects in studio.config.mjs is the folder of its <id>.js files');
  if (ask.has('bare')) document.body.classList.add('bare');
  else {
    retractablePanel();
    retractableList();
  }
  const canvas = $('picture'), first = arenaAsked(FLOORS);
  const stage = await createStage({
    canvas,
    cast: { caster: urlOf(cast.caster), weapon: urlOf(cast.weapon), target: urlOf(cast.target), clips: Object.fromEntries(cast.clips.map((path) => [path, projectUrl(path)])), stance: cast.stance },
    picture: cast.picture,
    arena: first,
    arenaIn: (scene, renderer) => arenaIn(scene, renderer, canvas.parentElement),
    view: ask.get('view') ?? undefined,
    times: ask.has('times') ? Number(ask.get('times')) : undefined,
    seed: ask.has('seed') ? Number(ask.get('seed')) : SEED,
  });
  const state = { playing: !ask.has('paused'), speed: Number(ask.get('speed') ?? 1), loop: ask.get('loop') !== 'off', bloom: ask.get('bloom') !== 'off', soft: ask.has('soft') ? ask.get('soft') !== 'off' : cast.picture.soft !== false, count: ask.has('numbers') };
  let sheet = null, wanted = null, writing = false, countedAt = 0;
  const arenaPlace = arenaRow({ own: FLOORS, value: first, onPick: (id) => showArena(id).catch(report) }), arenaChoice = arenaPlace.control;
  const switches = Object.fromEntries(['bloom', 'soft', 'count'].map((key) => [key, Object.assign(toggle(state[key], () => press[key]()), { id: key })]));
  const times = made('select', {}, ...Array.from({ length: TIMES_AT_MOST }, (_, n) => made('option', { value: n + 1, textContent: String(n + 1) })));

  function address() {
    const query = new URLSearchParams({ effect: sheet.id, view: sheet.view, arena: sheet.arena });
    if (sheet.repeat?.times > 1) query.set('times', sheet.repeat.times);
    if (state.speed !== 1) query.set('speed', state.speed);
    for (const [key, on] of [['loop', state.loop], ['bloom', state.bloom], ['soft', state.soft]]) if (!on) query.set(key, 'off');
    for (const [path, value] of Object.entries(stage.written)) query.append('set', `${path}=${value}`);
    history.replaceState(null, '', `?${query}${state.playing ? '' : '&paused'}${state.count ? '&numbers' : ''}${ask.has('bare') ? '&bare' : ''}`);
  }

  function numbers(now) {
    $('numbers').hidden = !state.count;
    if (!state.count || !stage.last || now - countedAt < NUMBERS_EVERY_MS) return;
    countedAt = now;
    const { counts, cpu, gpu } = stage.last;
    const own = Object.entries(counts.effects[sheet.id] ?? {}).filter(([, value]) => typeof value === 'number').map(([name, value]) => `${name} ${Number(value.toFixed(2))}`);
    gpu.then((ms) => {
      $('numbers').textContent = [
        `${counts.drawCalls} draw calls  ${counts.triangles} triangles`,
        `${counts.particles} particles  ${counts.decals} decals  ${counts.bursts} bursts`,
        ...(own.length ? [`the effect says: ${own.join('  ')}`] : []),
        `cpu ${cpu.toFixed(2)} ms  gpu ${ms === null ? 'not timed here' : `${ms.toFixed(2)} ms`}`,
      ].join('\n');
    });
  }

  function refresh() {
    const share = sheet.length ? stage.time / sheet.length : 0;
    $('played').style.width = $('head').style.left = `${share * 100}%`;
    $('clock').textContent = `${stage.time.toFixed(3)} / ${sheet.length.toFixed(3)} s`;
    $('play').textContent = state.playing ? 'Pause' : 'Play';
    for (const button of $('views').children) {
      button.setAttribute('aria-pressed', button.dataset.view === sheet.view);
      button.disabled = !sheet.views.includes(button.dataset.view);
    }
    times.disabled = !sheet.repeat;
    times.value = sheet.repeat?.times ?? 1;
    arenaChoice.value = sheet.arena;
    for (const button of $('speeds').children) button.setAttribute('aria-pressed', Number(button.dataset.speed) === state.speed);
    $('loop').setAttribute('aria-pressed', state.loop);
    for (const [key, box] of Object.entries(switches)) box.checked = state[key];
    numbers(performance.now());
  }

  function redraw() {
    if (!state.playing) stage.draw();
    countedAt = 0;
    refresh();
  }

  function beats() {
    for (const mark of [...$('bar').querySelectorAll('.beat')]) mark.remove();
    const laterReleases = sheet.releases.slice(1).map((at) => ['', at]);
    for (const [name, at] of [...Object.entries(sheet.beats), ...laterReleases]) {
      const mark = made('span', { className: 'beat', textContent: name });
      mark.style.left = `${(at / sheet.length) * 100}%`;
      $('bar').append(mark);
    }
  }

  function pause() {
    state.playing = false;
  }

  function goTo(seconds) {
    pause();
    stage.seek(seconds);
    redraw();
    address();
  }

  async function write() {
    if (writing) return;
    writing = true;
    try {
      while (wanted) {
        const written = wanted;
        wanted = null;
        sheet = await stage.write(written);
      }
    } finally {
      writing = false;
    }
    const values = new Map(sheet.settings.map((setting) => [setting.path, setting]));
    for (const row of $('tuning').querySelectorAll('.setting')) row.classList.toggle('changed', values.get(row.dataset.path).value !== values.get(row.dataset.path).initial);
    beats();
    redraw();
    address();
  }

  function change(path, value) {
    wanted = { ...(wanted ?? stage.written), [path]: value };
    write().catch(report);
  }

  function rowOf(setting) {
    const row = made('div', { className: `setting${setting.value === setting.initial ? '' : ' changed'}` }, made('span', { textContent: setting.label, title: setting.path }));
    row.dataset.path = setting.path;
    if (typeof setting.value === 'number') {
      const range = made('input', { type: 'range', min: setting.min, max: setting.max, step: setting.step, value: setting.value });
      const number = made('input', { type: 'number', step: setting.step, value: setting.value });
      const set = (value) => {
        range.value = number.value = value;
        change(setting.path, Number(value));
      };
      range.addEventListener('input', () => set(range.value));
      number.addEventListener('change', () => set(number.value));
      row.append(range, number);
    } else if (typeof setting.value === 'boolean') {
      const box = made('input', { type: 'checkbox', checked: setting.value });
      box.addEventListener('change', () => change(setting.path, box.checked));
      row.append(box);
    } else {
      const pick = made('input', { type: 'color', value: setting.value });
      pick.addEventListener('input', () => change(setting.path, pick.value));
      row.append(pick);
    }
    return row;
  }

  function panel() {
    const groups = new Map();
    for (const setting of sheet.settings) {
      const cut = setting.path.indexOf('.');
      const name = cut < 0 ? '' : setting.path.slice(0, cut);
      groups.set(name, [...(groups.get(name) ?? []), setting]);
    }
    $('tuning').replaceChildren(...[...groups].map(([name, settings]) => (name ? made('details', { open: settings.length <= GROUP_OPEN_UP_TO && sheet.settings.length <= SETTINGS_BEFORE_A_FINDER }, made('summary', { textContent: `${name} (${settings.length})` }), ...settings.map(rowOf)) : made('div', {}, ...settings.map(rowOf)))));
    $('find').hidden = sheet.settings.length <= SETTINGS_BEFORE_A_FINDER;
    $('find').value = '';
    about();
    listEffects();
    beats();
  }

  function about() {
    $('about').textContent = `${sheet.label}\n${sheet.length.toFixed(2)} s${sheet.clip ? `, clip ${sheet.clip}` : ''}${sheet.react ? `, the target plays ${sheet.react.clip}` : ''}${sheet.repeat ? `, released every ${sheet.repeat.every} s` : ''}`;
  }

  async function repeated(count) {
    sheet = await stage.times(count);
    about();
    beats();
    redraw();
    address();
  }

  function find() {
    const words = $('find').value.trim().toLowerCase();
    for (const row of $('tuning').querySelectorAll('.setting')) row.hidden = Boolean(words) && !`${row.dataset.path} ${row.firstChild.textContent}`.toLowerCase().includes(words);
    for (const group of $('tuning').querySelectorAll('details')) {
      group.hidden = Boolean(words) && !group.querySelector('.setting:not([hidden])');
      if (words) group.open = true;
    }
  }

  async function open(id, written = {}) {
    const load = effects[id];
    if (!load) throw new Error(`no VFX ${id}; there are: ${ids.join(', ')}`);
    sheet = await stage.open(id, (await load()).default, written);
    panel();
    redraw();
    address();
    return sheet;
  }

  function look(apply) {
    apply();
    sheet = stage.describe();
    redraw();
    address();
  }

  async function showArena(id) {
    const shown = stage.arena(id);
    look(() => {});
    await shown;
    redraw();
  }

  const press = {
    play() {
      if (!state.playing && stage.time > sheet.length - FRAME) stage.seek(0);
      state.playing = !state.playing;
      refresh();
      address();
    },
    back: () => goTo(stage.time - FRAME),
    on: () => goTo(stage.time + FRAME),
    loop: () => look(() => { state.loop = !state.loop; }),
    bloom: () => look(() => stage.bloom(state.bloom = !state.bloom)),
    soft: () => look(() => stage.soft(state.soft = !state.soft)),
    count: () => look(() => { state.count = !state.count; }),
  };

  const collections = await collectionsOf('vfx', { every: Object.keys(archived).length ? 'Every live effect' : 'Every collection' });
  const listed = (id) => (collections.picked ? collections.shows(id) : id in live);
  function effectRow(id, depth) {
    const row = made('button', { type: 'button', className: 'leaf', onclick: () => open(id).catch(report) }, made('span', { className: 'name', textContent: id }));
    row.style.setProperty('--depth', depth);
    row.setAttribute('aria-current', String(id === sheet?.id));
    return made('li', {}, row, collections.mark(made('button', { type: 'button', className: 'collect-button', title: 'The collections this effect belongs to', textContent: '+' }), id));
  }

  function headingRow(title, depth) {
    const row = made('li', { className: 'heading', textContent: title });
    row.style.setProperty('--depth', depth);
    return row;
  }

  function listEffects() {
    const shown = ids.filter(listed);
    const groups = collections.grouped(shown);
    const rows = groups ? groups.flatMap(({ title, depth, items }, n) => [...(n || depth ? [headingRow(title, depth - 1)] : []), ...items.map((id) => effectRow(id, Math.max(0, depth - 1)))]) : shown.map((id) => effectRow(id, 0));
    if (sheet && !listed(sheet.id)) rows.push(effectRow(sheet.id, 0));
    $('effects').replaceChildren(...rows);
    if (sheet) $('effect').textContent = sheet.id;
  }
  listEffects();
  const collection = made('select');
  collections.fill(collection);
  collections.onChange(() => {
    listEffects();
    $('settingsButton').classList.toggle('changed', Boolean(collections.picked));
  });
  settingsMenu([
    { title: 'List', rows: [{ label: 'Collection', title: 'Show only the effects of one collection: a named list you fill from the pages or with the collection verb', control: collection }] },
    { title: 'Play', rows: [{ label: 'Times', title: 'How many times a repeated effect is released', control: times }] },
    { title: 'Place', rows: [{ ...arenaPlace, title: 'The floor or the arena under the effect (G for the next)' }] },
    { title: 'Drawing', rows: [
      { label: 'Bloom', title: 'The bloom pass (B)', control: switches.bloom },
      { label: 'Soft', title: 'Particles fade where they meet the scene, read from a depth pass (S)', control: switches.soft },
    ] },
    { title: 'Numbers', rows: [{ label: 'Numbers', title: 'Draw calls, triangles, particles and frame times, in a card over the view (N)', control: switches.count }] },
  ], { title: 'What the effect plays on and how it is drawn: collection, times, floor, bloom, soft particles, numbers' });
  $('settingsButton').classList.toggle('changed', Boolean(collections.picked));
  $('defaults').addEventListener('click', () => open(sheet.id).catch(report));
  $('find').addEventListener('input', find);
  for (const key of ['play', 'back', 'on', 'loop']) $(key).addEventListener('click', press[key]);
  for (const button of $('views').children) button.addEventListener('click', () => look(() => stage.view(button.dataset.view)));
  times.addEventListener('change', () => {
    times.blur();
    repeated(Number(times.value)).catch(report);
  });
  for (const button of $('speeds').children) button.addEventListener('click', () => look(() => { state.speed = Number(button.dataset.speed); }));

  const scrub = (event) => {
    const box = $('bar').getBoundingClientRect();
    goTo(Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1) * sheet.length);
  };
  const orbit = (event) => {
    stage.turn(-event.movementX * TURN_PER_PIXEL, -event.movementY * TURN_PER_PIXEL);
    redraw();
  };
  const dragged = (element, move) => element.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    move(event);
    addEventListener('pointermove', move);
    addEventListener('pointerup', () => removeEventListener('pointermove', move), { once: true });
  });
  dragged($('bar'), scrub);
  dragged(canvas, orbit);
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    stage.zoom(Math.exp(event.deltaY * ZOOM_PER_WHEEL_UNIT));
    redraw();
  }, { passive: false });
  canvas.addEventListener('dblclick', () => {
    stage.home();
    redraw();
  });

  addEventListener('keydown', (event) => {
    if (event.target.matches('input:not([type=range]), select, textarea') || event.ctrlKey || event.metaKey || event.altKey) return;
    const view = VIEW_KEYS[event.code];
    if (view) {
      if (sheet.views.includes(view)) look(() => stage.view(view));
    }
    else if (event.code === 'KeyG') {
      arenaChoice.selectedIndex = (arenaChoice.selectedIndex + 1) % arenaChoice.options.length;
      arenaChoice.dispatchEvent(new Event('change'));
    }
    else if (event.code === 'Home') goTo(0);
    else if (KEYS[event.code]) press[KEYS[event.code]]();
    else return;
    event.preventDefault();
  });

  new ResizeObserver(() => {
    stage.resize();
    if (sheet) redraw();
  }).observe(canvas.parentElement);

  stage.bloom(state.bloom);
  stage.soft(state.soft);
  await open(ask.get('effect') ?? ids.find(listed) ?? ids[0], writtenSettings());
  if (ask.has('t')) await stage.show(Number(ask.get('t')));
  refresh();

  let before = performance.now();
  paceFrames((now) => {
    const passed = (now - before) / 1000;
    before = now;
    if (!state.playing || stage.building) return false;
    if (!stage.tick(passed * state.speed, state.loop)) pause();
    stage.draw();
    refresh();
    return true;
  });

  window.studioVfx = {
    effects: ids,
    state,
    open,
    time: () => stage.time,
    sheet: () => stage.describe(),
    show: (t, options) => stage.show(t, options),
    showShare: (share, from, to, options) => stage.show((from ?? 0) + share * ((to ?? stage.length) - (from ?? 0)), options),
    set: (path, value) => stage.set(path, value),
    trace: (options) => stage.trace(options),
    arena: showArena,
    view: (kind) => stage.view(kind),
    times: repeated,
    seed: (value) => stage.seed(value),
  };
  countDrawnFrame();
  window.vfxReady = true;
}

addEventListener('error', (event) => report(event.error ?? new Error(event.message)));
addEventListener('unhandledrejection', (event) => report(event.reason));
main().catch(report);
