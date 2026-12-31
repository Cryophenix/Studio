import { Matrix4, Vector3 } from 'three';
import { keep, kept } from './keep.js';

const ROUTE = '/api/models/head';
const ASK_AGAIN = 1000;
const LATELY = 60;
const STEP = { metres: 0.001, long: 0.005, size: 0.005 };
const REACH = 0.08;
const SIZES = [0.7, 1.7];
const HANDLE = 6, NEAR = 14, ROOM = 0.25;
const SEEN = 0.4, MOST_CLOSE = 8;
const COLOUR = '#4ff5ea', HALO = 'rgb(10 12 16 / .75)';
const SLIDERS = [
  { id: 'scale', title: 'Size', tip: 'Size around the neck (+ and -)', low: SIZES[0], high: SIZES[1], step: 0.005, read: (fit) => fit.scale, shown: (value) => `${(value * 100).toFixed(1).replace(/\.0$/, '')} %` },
  ...[['Sideways', 'To the character\'s left'], ['Up', 'Up or down'], ['Forward', 'Forward or back']].map(([title, tip], axis) => ({
    id: `move${axis}`, title, tip, axis, low: -REACH, high: REACH, step: 0.0005, read: (fit) => fit.move[axis], shown: (value) => `${(value * 1000).toFixed(1).replace(/\.0$/, '')} mm`,
  })),
];
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
const GROW = { Equal: 1, NumpadAdd: 1, Minus: -1, NumpadSubtract: -1 };

const clamped = (value, low, high) => Math.min(high, Math.max(low, value));
const rounded = (value, places) => Number(value.toFixed(places)) || 0;
const tidy = ({ scale, move }) => ({ scale: rounded(clamped(scale, ...SIZES), 3), move: move.map((part) => rounded(clamped(part, -REACH, REACH), 4)) });
const same = (a, b) => Boolean(a && b) && a.scale === b.scale && a.move.every((part, k) => part === b.move[k]);

export const HEAD_FOOT = `
<div class="fit">
  ${SLIDERS.map(({ id, title, tip, low, high, step }) => `<label title="${tip}"><span>${title}</span><input type="range" data-slide="${id}" min="${low}" max="${high}" step="${step}"><output></output></label>`).join('')}
  <span class="built" role="status"></span>
  <button type="button" class="reset" title="Back to the saved head">Reset</button>
  <button type="button" class="build" title="Write the head and rebuild the body">Save the head</button>
</div>`;

async function asked(query, body) {
  const response = await fetch(`${ROUTE}${query}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

export function headMode({ box, button, repaint, onRebuilt }) {
  const $ = (selector) => box.querySelector(selector), slides = SLIDERS.map((slider) => ({ ...slider, input: $(`[data-slide=${slider.id}]`) }));
  const drafts = kept('heads', {});
  let character = null, saved = null, fit = null, drape, history = [], figure = null, held = null, sliding = false, worn = null;
  let job = null, timer = 0, request = 0, said = '', bad = false;

  const building = () => job?.state === 'building';
  const free = () => Boolean(figure && fit && !building());

  function show() {
    for (const { input, read, shown } of slides) {
      const value = fit ? read(fit) : 0;
      input.value = value;
      input.disabled = !free();
      input.nextElementSibling.textContent = fit ? shown(value) : '';
    }
    $('.reset').disabled = !free() || same(fit, saved);
    $('.build').disabled = !free() || same(fit, saved);
    $('.built').textContent = building() ? `Building… ${job.seconds} s` : said;
    $('.built').title = building() ? job.step : said;
    $('.built').classList.toggle('bad', bad && !building());
  }

  function wear(next) {
    fit = tidy(next);
    if (same(fit, saved)) delete drafts[character];
    else drafts[character] = fit;
    keep('heads', drafts);
    said = '';
    bad = false;
    show();
    repaint();
  }

  function dress() {
    if (!figure || worn === fit) return;
    figure.wear({ ...fit, drape });
    worn = fit;
  }

  function change(next, goesOn = false) {
    if (!free() || same(tidy(next), fit)) return false;
    if (!goesOn) history.push(fit);
    wear(next);
    return true;
  }

  function undo() {
    if (!free() || held || !history.length) return;
    wear(history.pop());
  }

  async function watch() {
    clearTimeout(timer);
    const mine = request;
    try {
      const answer = await asked(`?character=${encodeURIComponent(character)}`);
      if (mine === request) heard(answer);
    } catch (error) {
      if (mine !== request) return;
      job = { ...job, step: `Waiting for the dev server (${error.message})` };
      show();
      timer = setTimeout(watch, ASK_AGAIN);
    }
  }

  function heard(answer) {
    const before = job;
    job = answer.job;
    ({ drape } = answer.fit);
    if (building()) timer = setTimeout(watch, ASK_AGAIN);
    else {
      saved = tidy(answer.fit);
      const over = before?.state === 'building';
      if (job && (over || job.ago < LATELY)) {
        bad = job.state === 'failed';
        said = bad ? `Not built: ${job.error}` : 'Saved and built';
      }
      if (over && !bad) {
        delete drafts[character];
        keep('heads', drafts);
        fit = saved;
        history = [];
        onRebuilt();
      }
    }
    show();
    repaint();
  }

  async function save() {
    if ($('.build').disabled) return;
    job = { state: 'building', step: 'Saving', seconds: 0 };
    show();
    try {
      heard(await asked('', { character, ...fit }));
    } catch (error) {
      job = null;
      said = `Not saved: ${error.message}`;
      bad = true;
      show();
      repaint();
    }
  }

  function forget() {
    figure = held = worn = null;
    history = [];
  }

  function release() {
    if (figure && !same(fit, saved)) figure.wear({ ...saved, drape });
    forget();
    show();
  }

  async function follow(next) {
    clearTimeout(timer);
    forget();
    const mine = ++request, again = next === character;
    character = next;
    button.hidden = true;
    if (!again) {
      job = saved = fit = null;
      said = '';
    }
    show();
    const answer = next && (await asked(`?character=${encodeURIComponent(next)}`).catch(() => null));
    if (mine !== request) return false;
    button.hidden = !answer;
    if (!answer) return false;
    heard(answer);
    saved ??= tidy(answer.fit);
    fit = drafts[character] ?? saved;
    show();
    return true;
  }

  function hold(next) {
    figure = next;
    worn = null;
    dress();
    show();
  }

  const place = (point, camera) => {
    const { x, y } = point.clone().project(camera);
    return [(x + 1) / 2, (1 - y) / 2];
  };

  function outlined(camera) {
    const { outline, neck } = figure.grip();
    const at = outline.map((point) => place(point, camera)), across = at.map(([u]) => u), down = at.map(([, v]) => v);
    return { left: Math.min(...across), right: Math.max(...across), top: Math.min(...down), bottom: Math.max(...down), neck: place(neck, camera) };
  }

  function closeUp(camera) {
    const { left, right, top, bottom, neck } = outlined(camera), tall = Math.max(bottom - top, right - left, 1e-3);
    return { x: (left + right) / 2, y: (top + Math.max(bottom, neck[1])) / 2 + tall * 0.2, zoom: clamped(SEEN / tall, 1, MOST_CLOSE) };
  }

  const handlesOf = ({ left, right, top, bottom }) => {
    const wide = (right - left) * ROOM, tall = (bottom - top) * ROOM;
    return { left: left - wide, right: right + wide, top: top - tall, bottom: bottom + tall * 0.5 };
  };

  function partAt([x, y], camera, onScreen, near) {
    if (!free()) return null;
    const { left, right, top, bottom } = handlesOf(outlined(camera)), [[x0, y0], [x1, y1]] = [onScreen([left, top]), onScreen([right, bottom])];
    if (Math.min(Math.hypot(x - x0, y - y0), Math.hypot(x - x1, y - y0)) <= NEAR * near) return Math.abs(x - x0) < Math.abs(x - x1) ? 'left' : 'right';
    return x >= x0 && x <= x1 && y >= y0 && y <= y1 ? 'head' : null;
  }

  function grab(part, at, camera, aspect) {
    const { carried, neck } = figure.grip();
    held = { part, at, camera, aspect, from: fit, back: carried.clone().invert(), deep: neck.clone().project(camera).z, neck: place(neck, camera), moved: false };
  }

  const across = ({ back, camera, deep }, [u, v]) => new Vector3(u * 2 - 1, 1 - v * 2, deep).unproject(camera).applyMatrix4(back);

  function drag(at) {
    const { part, from, neck, aspect } = held;
    let next;
    if (part === 'head') {
      const way = across(held, at).sub(across(held, held.at));
      next = { scale: from.scale, move: from.move.map((value, axis) => value + way.getComponent(axis)) };
    } else {
      const far = ([u, v]) => Math.hypot((u - neck[0]) * aspect, v - neck[1]);
      next = { ...from, scale: from.scale * (far(at) / Math.max(far(held.at), 1e-3)) };
    }
    if (change(next, held.moved)) held.moved = true;
  }

  const drop = () => { held = null; };

  function draw(into, { camera }, onScreen, scale) {
    if (!free()) return;
    const found = outlined(camera), { left, right, top, bottom } = handlesOf(found);
    const [x0, y0] = onScreen([left, top]), [x1, y1] = onScreen([right, bottom]), [x, y] = onScreen(found.neck), arm = 7 * scale;
    for (const [ink, wide] of [[HALO, 3], [COLOUR, 1]]) {
      into.strokeStyle = ink;
      into.lineWidth = wide * scale;
      into.strokeRect(x0, y0, x1 - x0, y1 - y0);
      into.beginPath();
      into.moveTo(x - arm, y);
      into.lineTo(x + arm, y);
      into.moveTo(x, y - arm);
      into.lineTo(x, y + arm);
      into.stroke();
    }
    for (const corner of [x0, x1]) {
      into.beginPath();
      into.arc(corner, y0, HANDLE * scale, 0, Math.PI * 2);
      into.fillStyle = COLOUR;
      into.fill();
      into.strokeStyle = HALO;
      into.stroke();
    }
  }

  function key(event, camera) {
    const arrow = ARROWS[event.code], grow = GROW[event.code];
    if (!free() || held || !(arrow || grow)) return false;
    if (grow) change({ ...fit, scale: fit.scale + grow * STEP.size }, event.repeat);
    else {
      const [right, up] = arrow, long = event.shiftKey ? STEP.long : STEP.metres;
      const back = figure.grip().carried.clone().invert().multiply(new Matrix4().extractRotation(camera.matrixWorld));
      const way = new Vector3(right, up, 0).transformDirection(back).multiplyScalar(long);
      change({ ...fit, move: fit.move.map((value, axis) => value + way.getComponent(axis)) }, event.repeat);
    }
    return true;
  }

  for (const { input, axis } of slides) {
    input.addEventListener('input', () => {
      const value = Number(input.value);
      if (change(axis === undefined ? { ...fit, scale: value } : { ...fit, move: fit.move.map((part, k) => (k === axis ? value : part)) }, sliding)) sliding = true;
    });
    input.addEventListener('change', () => { sliding = false; });
    input.addEventListener('pointerup', () => input.blur());
  }
  $('.reset').addEventListener('click', () => change(saved));
  $('.build').addEventListener('click', save);

  return { follow, hold, release, dress, undo, partAt, grab, drag, drop, draw, key, closeUp, get held() { return held?.part ?? null; }, get undoable() { return free() && history.length > 0; } };
}
