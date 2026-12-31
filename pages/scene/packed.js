import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { arrived as mark, countArrivalsOf } from '../../engine/shared/arrival.js';
import { paceFrames, slowly } from '../../engine/render/pace.js';
import { countDrawnFrame, jumpedForShot, startDrawing } from '../../engine/shared/shot.js';
import { readWorld } from '../../engine/world/format.js';
import { contextOf } from '../../engine/world/gl.js';
import { createReader } from '../../engine/world/reading.js';
import { STAGE, createStreaming } from '../../engine/world/streaming.js';
import { createWalking } from '../../engine/world/walking.js';
import { World } from '../../engine/world/world.js';
import { chosenTier, createPacing } from './pacing.js';
import { EYE_LENS, onFoot, standingFrom, standingOf } from './onfoot.js';
import { createWalker } from './walker.js';
import { BODY } from './body.js';
import places from 'virtual:studio-places';

const $ = (id) => document.getElementById(id);
const DEG = 180 / Math.PI;
const ADDRESS_SETTLES_MS = 400;
const REDRAW_MS = 250;
const REDRAW_SHARE = 4;
const COPIED_MS = 1200;
const LONGEST_STEP = 0.1;
const MOST_DOTS = 2;
const ALL_TILES = 16;
const SHOT_AGES_MS = 1000;
const MOST_REMADE = 8;
const MOVING = ['water'];
const TYPING = 'input,textarea,select,[contenteditable]';
const MARKS = { [STAGE.seen]: 'seen complete', [STAGE.near]: 'all loaded' };

const rounded = (value) => Math.round(value * 100) / 100;
const titled = (path) => path.split('/').slice(-1)[0].replace(/-/g, ' ').replace(/^./, (letter) => letter.toUpperCase());

async function readFrom(url) {
  const answer = await fetch(url, { cache: 'no-cache' });
  if (!answer.ok) throw new Error(`${url}: HTTP ${answer.status}`);
  return { url: answer.url, read: await answer.json() };
}

export async function openPacked({ shared, places: opened }, asked) {
  const shot = asked.has('shot'), node = asked.get('node'), { tell, step, ready } = window.trouble;
  if (shot) document.body.classList.add('shot');
  step(`Loading ${titled(node)}`);
  const say = (error) => {
    console.error(error);
    tell('Part of the page failed', String(error.message ?? error));
  };

  const canvas = document.createElement('canvas');
  $('view').append(canvas);
  const fit = () => {
    const dots = Math.min(MOST_DOTS, devicePixelRatio), width = Math.max(1, Math.round(canvas.clientWidth * dots)), height = Math.max(1, Math.round(canvas.clientHeight * dots));
    if (canvas.width === width && canvas.height === height) return false;
    Object.assign(canvas, { width, height });
    return true;
  };
  fit();
  const [tables, ...files] = await Promise.all([readFrom(shared), ...opened.map(({ url }) => readFrom(url)), MeshoptDecoder.ready]), index = readWorld(tables, files.slice(0, -1));
  const { name: tier, isHeld } = chosenTier(asked, contextOf(canvas).card), world = new World(canvas, index, { tier, quick: !shot }), { gl } = world.context;
  countArrivalsOf({ gl, programs: () => world.programCount });
  if (asked.has('stats')) import('./arrivals.js').then(({ showArrivals }) => showArrivals($('arrivals')));
  mark('code ready');
  step('Loading what is in view');

  const reader = createReader(index.packs), walking = createWalking(), walker = createWalker(walking.terrain), { at } = walker;
  let lens = EYE_LENS, dirty = true, begun = false, stands = false, arrivedNew = false, drawnAt = 0, drawnMs = 0, last = 0, ownHash = location.hash, addressTimer = 0, settling = 0, walks = false, cameras = null, steering = null, timing = null, onCard = null;
  const waiting = [], drawnOnce = [];

  const reached = (stage) => new Promise((done) => { if (streaming.stage > stage) done(); else waiting.push({ stage, done }); });
  const frameDrawn = () => new Promise((done) => {
    drawnOnce.push(done);
    dirty = true;
  });
  const streaming = createStreaming({
    index, reader, decoder: MeshoptDecoder, drawing: world, walking, exact: shot, failed: say,
    arrived(stage) {
      world.castAgain();
      dirty = true;
      for (const one of waiting.splice(0)) if (one.stage <= stage) one.done(); else waiting.push(one);
    },
  });
  if (index.grade) reader.read(index.grade).then((bytes) => createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none' })).then((table) => {
    world.picture.graded(table);
    dirty = true;
  }, say);

  function writeAddress() {
    if (location.hash !== ownHash) return;
    history.replaceState(null, '', `#${standingOf(at, lens)}`);
    ownHash = location.hash;
  }
  function moved() {
    dirty = true;
    const here = streaming.placeAt([at.x, at.eye, at.y]);
    $('where').textContent = [titled(node), here !== null && titled(index.cells[here].path)].filter(Boolean).join(' · ');
    clearTimeout(addressTimer);
    addressTimer = setTimeout(writeAddress, ADDRESS_SETTLES_MS);
  }

  const left = [];
  const feet = onFoot(canvas, walker, { moved, touched: () => { for (const leave of left) leave(); }, active: () => walks, ignored: TYPING, arrowsTaken: () => Boolean(cameras?.active()) });

  const pacing = createPacing({
    world, isHeld, asked, panel: $('meters'), tell, stops: index.tour,
    stand({ x, y, level, heading, pitch }) {
      walks = false;
      walker.place(x, y, level, heading / DEG, pitch / DEG);
      moved();
    },
    stopped() { walks = true; },
    redraw() { dirty = true; },
  });
  canvas.addEventListener('webglcontextlost', () => {
    pacing.pause(true);
    tell('The graphics card stopped drawing this page', "The browser lost the graphics card's context, most often because its memory is full. Close other programs, open a smaller part, or a lighter drawing.", [['Reload the page', () => location.reload()]]);
  });

  async function standAt({ x, y, level, heading, pitch, lens: asksLens }) {
    const mine = ++settling;
    jumpedForShot();
    lens = asksLens ?? EYE_LENS;
    walks = false;
    walker.place(x, y, level ?? 0, heading, pitch);
    streaming.jump();
    world.jump();
    await reached(STAGE.first);
    if (mine !== settling) return;
    if (level === null) walker.alight(x, y);
    else walker.place(x, y, level, heading, pitch);
    walks = stands = true;
    moved();
    await frameDrawn();
    ready();
    await mark('first image', { drawn: true });
    world.refine();
    for (const stage of [STAGE.seen, STAGE.near]) {
      await reached(stage);
      if (mine !== settling) return;
      while (!world.settled) await frameDrawn();
      await frameDrawn();
      await mark(MARKS[stage], { drawn: true });
    }
    if (mine !== settling) return;
    globalThis.shotFacts.drawn = { draws: world.facts.draws, triangles: world.facts.triangles, ease: world.ease };
    countDrawnFrame();
    pacing.ready();
  }

  const timed = (seconds, turn) => new Promise((done) => {
    const until = performance.now() + seconds * 1000, script = [], whole = [];
    let draws = 0, triangles = 0;
    timing = {
      move() {
        walker.turn(turn, 0);
        moved();
      },
      drawn(started) {
        script.push(performance.now() - started);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        whole.push(performance.now() - started);
        draws = Math.max(draws, world.facts.draws);
        triangles = Math.max(triangles, world.facts.triangles);
        if (performance.now() < until) return;
        timing = null;
        done({ script, whole, draws, triangles });
      },
    };
  });

  const flows = (now) => !shot && !onCard && streaming.stage > STAGE.near && MOVING.some((name) => world.main.programs[name].size) && slowly('water', now);

  function frame(now) {
    if (pacing.paused) return false;
    const started = performance.now(), frameMs = now - last, isMoving = walks && feet.walk(Math.min(LONGEST_STEP, frameMs / 1000));
    if (onCard && gl.getSyncParameter(onCard, gl.SYNC_STATUS) === gl.SIGNALED) {
      gl.deleteSync(onCard);
      onCard = null;
      drawnMs = now - drawnAt;
    }
    last = now;
    pacing.move(now);
    timing?.move();
    if (fit() || (shot && (now < drawnAt || now - drawnAt > SHOT_AGES_MS))) dirty = true;
    world.look({ eye: [at.x, at.eye, at.y], heading: at.heading, pitch: at.pitch, lens });
    streaming.look(world.looks);
    if (streaming.tick(frameMs)) arrivedNew = true;
    if (arrivedNew && !onCard && now - drawnAt > Math.max(REDRAW_MS, drawnMs * REDRAW_SHARE)) dirty = true;
    walking.tick();
    if ((shot || !begun) && !(stands && streaming.stage > (shot ? STAGE.near : STAGE.first) && world.ready)) return false;
    if (begun && world.first) return false;
    const alone = !dirty && !isMoving && world.settled;
    if (alone && !flows(now)) {
      pacing.after(now, false);
      return false;
    }
    const whole = !begun || (!walks && !pacing.touring) || drawnOnce.length;
    begun = true;
    dirty = arrivedNew = false;
    drawnAt = now;
    pacing.before();
    world.draw({ tiles: whole ? ALL_TILES : 1 });
    onCard ??= gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    timing?.drawn(started);
    pacing.after(now, true, { alone });
    for (const done of drawnOnce.splice(0)) done();
    return true;
  }

  const standAtView = ({ at: [x, y], z, yaw, pitch, lens: own = null }) => standAt({ x, y, level: z - BODY.eye, heading: yaw / DEG, pitch: pitch / DEG, lens: own }).catch(say);
  const steer = () => (steering ??= import('./steering.js').then(({ steerByCameras }) => steerByCameras(asked, opened.map(({ path }) => path), { standAtView, onManual: (leave) => left.push(leave) })).then((mode) => (cameras = mode)));
  async function fromAddress() {
    ownHash = location.hash;
    const standing = standingFrom(location.hash.slice(1).split('&')[0]);
    if (standing) return standAt(standing);
    if (asked.has('camera') && !shot && (await steer()).active()) return;
    standAtView((await (await import('./views.js')).openViews(asked)).first);
  }
  async function firstCameras(event) {
    if (cameras || event.target.closest?.(TYPING)) return;
    event.stopImmediatePropagation();
    await steer();
    $('cameras').click();
  }
  $('cameras').addEventListener('click', (event) => { firstCameras(event).catch(say); }, true);
  window.addEventListener('keydown', (event) => { if (event.code === 'KeyC' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) firstCameras(event).catch(say); });
  $('copyLook').addEventListener('click', async () => {
    await navigator.clipboard.writeText(`node ${places.studio}bin/studio.mjs look ${standingOf(at, lens)} --scene ${node} --isolate`);
    $('copyLook').textContent = 'Copied';
    setTimeout(() => { $('copyLook').textContent = 'Copy look'; }, COPIED_MS);
  });
  window.addEventListener('hashchange', () => { fromAddress().catch(say); });
  import.meta.hot?.on('studio:baked', ({ remade, failed }) => (failed
    ? tell('The bake of the changed models failed', failed)
    : tell('Models changed since this page opened', `${remade.length} made again: ${remade.slice(0, MOST_REMADE).join(', ')}`, [['Reload to see them', () => location.reload()]])));
  const page = { world, streaming, index, at, timed };
  window.studioWorld = { ...page, measured: async (hash, seconds) => (await import('./measure.js')).measured(page, hash, seconds), toured: async (every) => (await import('./measure.js')).toured(page, every) };
  window.studioNote = {
    page: 'live',
    letGo: feet.letGo,
    async snapshot() {
      await frameDrawn();
      return createImageBitmap(canvas);
    },
    seen() {
      writeAddress();
      const eye = [at.x, at.eye, at.y], { heading, pitch } = at, stood = { eye, heading, pitch, lens, wide: canvas.width / canvas.height };
      return {
        where: $('where').textContent,
        facts: { view: standingOf(at, lens), eye: { at: [at.x, at.y].map(rounded), height: rounded(at.eye), heading: rounded(heading * DEG), pitch: rounded(pitch * DEG), lens }, tier },
        pointAt: async (u, v) => (await import('./pointing.js')).createPointing({ index, reader, streaming })(stood)(u, v),
      };
    },
  };
  startDrawing();
  paceFrames(frame);
  fromAddress().catch(say);
}
