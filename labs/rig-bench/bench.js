import { PerspectiveCamera, WebGLRenderer } from 'three';
import { countDrawnFrame, drawnAfter } from '../../engine/shared/shot.js';
import { NO_BENCH, defaultEntry, entries, motionsFor, ownClip, stem, targetFor } from '../../engine/figure/load.js';
import { measurePose } from '../../engine/figure/measure.js';
import { FOV, MARGIN, SIDES, dress, frameOn, placeReady, stage } from '../../engine/figure/stage.js';
import { MOVES, pose, stand } from '../../engine/figure/stand.js';
import VIDEOS from 'virtual:studio-urls/{bench}/video/*.mp4';

const asked = new URLSearchParams(location.search);
const hashOf = () => new URLSearchParams(location.hash.slice(1));
const videoUrl = Object.entries(VIDEOS).find(([path]) => stem(path) === hashOf().get('video'))?.[1];
const video = videoUrl && Object.assign(document.createElement('video'), { src: videoUrl, muted: true, playsInline: true, preload: 'auto' });
if (video) {
  video.style.cssText = 'position:fixed;left:0;top:0;width:50vw;height:100vh;object-fit:contain';
  document.body.append(video);
}
const viewWidth = () => innerWidth * (video ? 0.5 : 1);
const seek = (seconds) => new Promise((done) => {
  if (!video) return done();
  video.addEventListener('seeked', done, { once: true });
  video.currentTime = Math.min(seconds, (video.duration || 99) - 0.02);
});

const renderer = dress(new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, reversedDepthBuffer: true }));
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(viewWidth(), innerHeight);
if (video) renderer.domElement.style.marginLeft = '50vw';
document.body.append(renderer.domElement);

const scene = stage();
const camera = new PerspectiveCamera(FOV, viewWidth() / innerHeight, 0.05, 50);

const status = document.getElementById('status');
const say = (text) => { status.textContent = text; };

const frame = (height, side) => frameOn(camera, height, SIDES[side] ?? 0, Number(hashOf().get('room') ?? MARGIN));

async function open() {
  const id = asked.get('entry') ?? defaultEntry('entry');
  const entry = entries[id];
  if (!entry) throw new Error(Object.keys(entries).length ? `no bench entry "${id}": ${Object.keys(entries).join(', ')}` : NO_BENCH);
  const target = await targetFor(entry);
  const source = await motionsFor(entry.motions ?? target.body);
  const own = ownClip(target.root, target.clips, entry.own);
  return { id, ...stand(entry, target.root, source, scene), own };
}

function show(bench) {
  const hash = hashOf();
  const move = hash.get('move') ?? 'rest';
  if (!(move in MOVES)) throw new Error(`no move "${move}": ${Object.keys(MOVES).join(', ')}`);
  const side = hash.get('side') ?? 'front';
  const at = hash.has('at') ? Number(hash.get('at')) : undefined;
  pose(bench, move, at);
  frame(bench.height, side);
  const measured = measurePose(bench.meshes, bench.rest);
  window.benchFacts = { entry: bench.id, move, side, height: Number(bench.height.toFixed(3)), unmapped: bench.rig.unmapped, swung: bench.sway?.swung.length ?? 0, sourceLowestJoint: Number(bench.source.lowestJoint().toFixed(3)), lowestJoint: Number(bench.rig.lowestJoint().toFixed(3)), ...measured };
  say(`${bench.id} · ${move} · ${side} · stretched ${(measured.stretchedShare * 100).toFixed(2)} % · worst ${measured.worstStretch}${measured.sinks ? ' · sinks into the floor' : ''}${bench.rig.unmapped.length ? ` · unmapped: ${bench.rig.unmapped.join(' ')}` : ''}`);
  const spec = MOVES[move];
  seek(at ?? (typeof spec?.at === 'number' ? spec.at : 0)).then(() => {
    renderer.render(scene, camera);
    countDrawnFrame();
  });
}

function play(bench) {
  const move = hashOf().get('move') ?? 'run';
  const spec = MOVES[move];
  if (!spec?.own) bench.own?.stop();
  const clip = spec?.own ? bench.own : spec && bench.source.clips.find((each) => each.name === spec.clip);
  const began = performance.now();
  let last = began;
  if (video) Object.assign(video, { loop: true }).play();
  const tick = () => {
    if (!hashOf().has('play')) return show(bench);
    if (clip) {
      const now = performance.now();
      const seconds = video ? video.currentTime : ((now - began) / 1000) % clip.duration;
      if (spec.own) bench.own.pose(seconds);
      else {
        bench.source.pose(clip.name, seconds);
        bench.rig.follow();
      }
      bench.sway?.step(Math.min(0.05, (now - last) / 1000));
      last = now;
    }
    frame(bench.height, hashOf().get('side') ?? 'three');
    renderer.render(scene, camera);
    countDrawnFrame();
    requestAnimationFrame(tick);
  };
  tick();
}

const opening = open();
drawnAfter(opening);
opening.then((bench) => {
  window.bench = bench;
  const go = () => {
    try {
      if (hashOf().has('play')) play(bench);
      else show(bench);
    } catch (error) {
      say(String(error.message ?? error));
      window.benchFacts = { error: String(error.message ?? error) };
      renderer.render(scene, camera);
      countDrawnFrame();
    }
  };
  addEventListener('hashchange', go);
  addEventListener('resize', () => {
    renderer.setSize(viewWidth(), innerHeight);
    camera.aspect = viewWidth() / innerHeight;
    camera.updateProjectionMatrix();
    go();
  });
  camera.aspect = viewWidth() / innerHeight;
  camera.updateProjectionMatrix();
  placeReady().catch(() => null).then(go);
}, (error) => {
  say(String(error.message ?? error));
  window.benchFacts = { error: String(error.message ?? error) };
  window.drawnFrames = 1;
  throw error;
});
