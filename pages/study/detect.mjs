import { join } from 'node:path';
import { cleanItem, frameOf, nextId, timeOf } from './format.js';
import { SOUND_RATE, soundOf, streamFrames } from './media.mjs';
import { factsFor, folderOf, readTimeline, takeName, writeProposals, writeTimeline } from './store.mjs';

export const GREY_WIDTH = 64;
export const REPEAT = 0.6;
export const HOLD_TIMES = 2;
export const HOLD_SECONDS = 0.1;
export const CUT_CHANGE = 12;
export const CUT_OVER_MOTION = 4;
export const CUT_FULL = 64;
export const FLASH_CUT_OVER_MOTION = 1.5;
export const MOTION_FRAMES = 6;
export const FLASH_JUMP = 30;
export const FLASH_SECONDS = 0.3;
export const SOUND_WINDOW_SECONDS = 0.01;
export const SOUND_FLOOR_DB = -35;
export const SOUND_RISE_DB = 15;
export const SOUND_LOOK_BACK_SECONDS = 0.3;
export const SOUND_GAP_SECONDS = 0.15;

const two = (value) => Number(Math.min(1, Math.max(0, value)).toFixed(2));

function cadenceOf(changes) {
  const gaps = new Map();
  let lastNew = 0;
  for (let i = 1; i < changes.length; i++) {
    if (changes[i] < REPEAT) continue;
    const gap = i - lastNew;
    if (gap <= 8) gaps.set(gap, (gaps.get(gap) ?? 0) + 1);
    lastNew = i;
  }
  return [...gaps.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 1;
}

function flashesOf(means, fps) {
  const most = Math.max(2, Math.round(FLASH_SECONDS * fps));
  const flashes = [];
  for (let i = 1; i < means.length; i++) {
    const base = means[i - 1];
    if (means[i] - base < FLASH_JUMP) continue;
    let end = -1, peak = means[i];
    for (let j = i + 1; j <= Math.min(means.length - 1, i + most); j++) {
      peak = Math.max(peak, means[j]);
      if (means[j] <= base + FLASH_JUMP / 2) {
        end = j;
        break;
      }
    }
    if (end < 0) continue;
    flashes.push({ from: i, to: end, strength: two((peak - base) / Math.max(1, 255 - base)) });
    i = end;
  }
  return flashes;
}

function cutsOf(changes, flashes, before) {
  const inFlash = (i) => flashes.some((flash) => i >= flash.from && i <= flash.to);
  const motionNear = (i) => {
    const near = [];
    for (let j = Math.max(1, i - MOTION_FRAMES); j <= Math.min(changes.length - 1, i + MOTION_FRAMES); j++) if (j !== i && !inFlash(j) && changes[j] >= REPEAT) near.push(changes[j]);
    near.sort((a, b) => a - b);
    return near.length ? near[Math.floor(near.length / 2)] : 0;
  };
  const isCut = (change, i) => change >= CUT_CHANGE && change >= CUT_OVER_MOTION * motionNear(i);
  const cuts = [];
  for (const flash of flashes) {
    const change = before(flash.from - 1, flash.to);
    const span = flash.to - flash.from + 1;
    const moving = Math.min(before(Math.max(0, flash.from - 1 - span), flash.from - 1), before(flash.to, Math.min(changes.length - 1, flash.to + span)));
    if (change >= CUT_CHANGE && change >= FLASH_CUT_OVER_MOTION * moving) cuts.push({ at: flash.from, kind: 'flash cut', strength: two(change / CUT_FULL) });
  }
  for (let i = 1; i < changes.length; i++) {
    if (inFlash(i) || !isCut(changes[i], i)) continue;
    cuts.push({ at: i, kind: 'cut', strength: two(changes[i] / CUT_FULL) });
  }
  return cuts.sort((a, b) => a.at - b.at);
}

function holdsOf(changes, every, fps, flashes) {
  const least = Math.max(every * HOLD_TIMES + 1, Math.round(HOLD_SECONDS * fps));
  const holds = [];
  let start = 0;
  for (let i = 1; i <= changes.length; i++) {
    if (i < changes.length && changes[i] < REPEAT) continue;
    const length = i - start;
    const overFlash = flashes.some((flash) => start < flash.to && i > flash.from);
    if (length >= least && !overFlash) holds.push({ from: start, to: i, strength: two(length / (every * 10)) });
    start = i;
  }
  return holds;
}

function soundsOf(samples, rate = SOUND_RATE) {
  if (!samples?.length) return [];
  const size = Math.round(SOUND_WINDOW_SECONDS * rate);
  const levels = [];
  for (let start = 0; start + size <= samples.length; start += size) {
    let sum = 0;
    for (let i = start; i < start + size; i++) sum += samples[i] * samples[i];
    levels.push(20 * Math.log10(Math.max(1e-9, Math.sqrt(sum / size) / 32768)));
  }
  const back = Math.round(SOUND_LOOK_BACK_SECONDS / SOUND_WINDOW_SECONDS), gap = Math.round(SOUND_GAP_SECONDS / SOUND_WINDOW_SECONDS);
  const sounds = [];
  let last = -Infinity;
  for (let k = 1; k < levels.length; k++) {
    if (levels[k] < SOUND_FLOOR_DB || k - last < gap) continue;
    const quiet = Math.min(...levels.slice(Math.max(0, k - back), k));
    const rise = levels[k] - quiet;
    if (rise < SOUND_RISE_DB) continue;
    sounds.push({ at: k * SOUND_WINDOW_SECONDS, strength: two(rise / 60) });
    last = k;
  }
  return sounds;
}

export async function findIn(file, facts) {
  const width = GREY_WIDTH, height = Math.max(2, Math.round((GREY_WIDTH * facts.height) / Math.max(1, facts.width) / 2) * 2);
  const means = [], changes = [], kept = [];
  let last = null;
  const count = await streamFrames(file, {
    width,
    height,
    onFrame(frame) {
      let sum = 0, change = 0;
      for (let i = 0; i < frame.length; i++) {
        sum += frame[i];
        if (last) change += Math.abs(frame[i] - last[i]);
      }
      means.push(sum / frame.length);
      changes.push(last ? change / frame.length : 0);
      last = Uint8Array.from(frame);
      kept.push(last);
    },
  });
  const before = (a, b) => {
    if (a < 0 || b >= kept.length) return 0;
    let change = 0;
    for (let i = 0; i < kept[a].length; i++) change += Math.abs(kept[a][i] - kept[b][i]);
    return change / kept[a].length;
  };
  const fps = facts.fps;
  const every = cadenceOf(changes);
  const flashes = flashesOf(means, fps);
  const cuts = cutsOf(changes, flashes, before);
  const holds = holdsOf(changes, every, fps, flashes);
  const sounds = facts.sound ? soundsOf(soundOf(file)) : [];
  return { frames: count, every, drawn: Number((fps / every).toFixed(3)), cuts, holds, flashes, sounds };
}

export function proposalsFrom(found, fps) {
  const at = (frame) => timeOf(frame, fps);
  const proposals = [];
  const edges = [{ at: 0, kind: '', strength: 0 }, ...found.cuts.filter((cut) => cut.at > 0)];
  edges.forEach((edge, k) => {
    const end = edges[k + 1]?.at ?? found.frames;
    if (end > edge.at) proposals.push({ track: 'shots', from: at(edge.at), to: at(end), kind: edge.kind, label: `shot ${k + 1}`, frame: edge.at, strength: edge.strength });
  });
  for (const hold of found.holds) proposals.push({ track: 'time', from: at(hold.from), to: at(hold.to), kind: 'hold', label: `held ${hold.to - hold.from} frames`, frame: hold.from, strength: hold.strength });
  for (const flash of found.flashes) proposals.push({ track: 'effects', from: at(flash.from), to: at(flash.to), kind: 'flash', label: 'flash', frame: flash.from, strength: flash.strength });
  for (const sound of found.sounds) {
    const frame = frameOf(sound.at, fps);
    proposals.push({ track: 'sound', from: at(frame), kind: '', label: 'loud sound starts', frame, strength: sound.strength });
  }
  return proposals;
}

export async function detect(name, take) {
  const folder = folderOf(name);
  takeName(take);
  const facts = factsFor(name, take);
  const file = join(folder, 'takes', take);
  const found = await findIn(file, facts);
  const timeline = readTimeline(folder, take);
  const kept = { ...facts, frames: found.frames, seconds: Number((found.frames / facts.fps).toFixed(3)) };
  writeTimeline(folder, take, { facts: kept, items: timeline.items });
  const same = (a, b) => a.track === b.track && a.from === b.from && (a.to ?? null) === (b.to ?? null);
  const fresh = proposalsFrom(found, facts.fps).filter((proposal) => !timeline.items.some((item) => same(item, proposal)));
  const proposals = [];
  for (const proposal of fresh) proposals.push(cleanItem({ id: nextId('p', timeline.items, proposals), ...proposal }));
  const summary = { frames: found.frames, every: found.every, drawn: found.drawn, cuts: found.cuts.length, holds: found.holds.length, flashes: found.flashes.length, sounds: found.sounds.length };
  writeProposals(folder, take, { found: summary, proposals });
  return { facts: kept, found: summary, proposals, raw: found };
}
