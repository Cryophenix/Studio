import { graphicsMemory } from '../../engine/render/gpumemory.js';
import { STAGE } from '../../engine/world/streaming.js';
import { TIERS } from '../../engine/world/tiers.js';

const MB = 1048576;
const TURN_A_FRAME = 1.5 / 57.3;
const POLL_MS = 50;
const LARGEST = 5;
const SPOT_MS = 12000;
const SPOT_SETTLES_MS = 120;
const HEADING_STEP = 37;
const HIGHEST_GROUND = 20;

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const heapMB = () => (performance.memory?.usedJSHeapSize ?? 0) / MB;

function pageFacts({ world, streaming }) {
  const { gl } = world.context, { totalMB, peakMB, largest } = graphicsMemory(gl, LARGEST), { bytes, requests } = streaming.facts();
  return { tier: TIERS[world.name].label, size: [world.canvas.width, world.canvas.height], heapMB: heapMB(), graphicsMB: totalMB, graphicsPeakMB: peakMB, largest, fetchedMB: bytes / MB, requests, programs: world.programCount };
}

const drawnNow = ({ world: { facts, ease, chosen } }) => ({ draws: facts.draws, triangles: facts.triangles, ease, detail: chosen.detail });

async function arrivedAt(hash) {
  if (location.hash === `#${hash}` && window.drawnFrames) return;
  const before = window.drawnFrames ?? 0;
  location.hash = hash;
  while (!(window.drawnFrames > before)) await pause(POLL_MS);
}

export async function measured(page, hash, seconds) {
  await arrivedAt(hash);
  const stands = drawnNow(page), still = await page.timed(seconds, 0), turning = await page.timed(seconds, TURN_A_FRAME);
  return { ...stands, still, turning, page: pageFacts(page) };
}

export async function toured(page, every) {
  const { index, streaming, world } = page, spots = [], scripts = [];
  const watching = new PerformanceObserver((list) => { for (const frame of list.getEntries()) for (const { startTime, duration, invoker } of frame.scripts) scripts.push({ startTime, duration, invoker }); });
  watching.observe({ type: 'long-animation-frame' });
  for (let k = 0; k < index.cells.length; k += every) {
    const { box, kind, path } = index.cells[k], level = kind === 'room' ? box[1] : Math.min(box[1] + 1, HIGHEST_GROUND), began = performance.now();
    location.hash = [(box[0] + box[3]) / 2, (box[2] + box[5]) / 2, level, (k * HEADING_STEP) % 360, 0].map((v) => v.toFixed(1)).join(',');
    await pause(SPOT_SETTLES_MS);
    while ((streaming.stage < STAGE.done || !world.settled) && performance.now() - began < SPOT_MS) await pause(POLL_MS);
    spots.push({ path, hash: location.hash.slice(1), ms: performance.now() - began, isWhole: streaming.stage === STAGE.done && world.settled, ...drawnNow(page), heapMB: heapMB(), graphicsMB: graphicsMemory(world.context.gl).totalMB });
  }
  await pause(POLL_MS);
  watching.disconnect();
  const { duration = 0, invoker = '' } = scripts.reduce((most, one) => (one.duration > (most.duration ?? 0) ? one : most), {});
  return { spots, longest: { ms: duration, invoker }, page: pageFacts(page) };
}
