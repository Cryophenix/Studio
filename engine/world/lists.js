import { PROGRAMS } from './format.js';
import { Table } from './gl.js';

export const PIECE_WORDS = 6;
const MET_WORDS = 3;
const NEAREST = 0.3;
const JOINS = 3;
const FOLDS = 2.5;
const WITHIN = 0.4;

export const awayOf = (distance, radius) => Math.max(distance - radius, distance * WITHIN, NEAREST);

export function piecesOf(pieces, models, row) {
  const count = pieces.length, spheres = new Float32Array(count * PIECE_WORDS), model = new Uint16Array(count), parts = new Uint8Array(count), blocks = new Uint8Array(count);
  pieces.forEach((piece, k) => {
    const { box } = models[piece.model], turn = -piece.turn * Math.PI / 180, c = Math.cos(turn), s = Math.sin(turn), [x, y, z] = [0, 1, 2].map((a) => (box[a] + box[a + 3]) / 2 * piece.scale[a]);
    const radius = Math.hypot(...[0, 1, 2].map((a) => (box[a + 3] - box[a]) / 2 * piece.scale[a]));
    spheres.set([piece.at[0] + x * c + z * s, piece.at[1] + y, piece.at[2] - x * s + z * c, radius, Math.max(...piece.scale)], k * PIECE_WORDS);
    model[k] = piece.model;
    parts[k] = models[piece.model].parts ?? 0;
    blocks[k] = Number(models[piece.model].id.includes('#'));
  });
  return { count, spheres, model, parts, blocks, row };
}

export class Lists {
  constructor(gl, slots) {
    this.gl = gl;
    this.order = new Table(gl, 'whole', 4096);
    this.draws = new Table(gl, 'pair', 1024);
    this.counts = new Uint32Array(slots);
    this.nearest = new Float32Array(slots);
    this.starts = new Uint32Array(slots);
    this.held = new Array(slots).fill(null);
    this.used = [];
    this.chosen = new Uint32Array(1024);
    this.rows = new Uint32Array(1024);
    this.found = 0;
    this.calls = 0;
    this.programs = Object.fromEntries(PROGRAMS.map((name) => [name, { first: 0, size: 0, triangles: 0, counts: new Int32Array(64), offsets: new Int32Array(64), copies: new Int32Array(64) }]));
  }

  begin() {
    for (const slot of this.used) this.counts[slot] = 0;
    this.used.length = 0;
    this.found = 0;
  }

  add(held, row, distance) {
    const { slot } = held;
    if (slot >= this.counts.length) this.widen(slot);
    if (!this.counts[slot]) {
      this.used.push(slot);
      this.held[slot] = held;
      this.nearest[slot] = distance;
    } else if (distance < this.nearest[slot]) this.nearest[slot] = distance;
    this.counts[slot]++;
    if (this.found === this.chosen.length) this.chosen = doubled(this.chosen), this.rows = doubled(this.rows);
    this.chosen[this.found] = slot;
    this.rows[this.found++] = row;
  }

  widen(slot) {
    const size = Math.max(slot + 1, this.counts.length * 2);
    for (const name of ['counts', 'nearest', 'starts']) {
      const next = new this[name].constructor(size);
      next.set(this[name]);
      this[name] = next;
    }
  }

  end() {
    const { used, nearest, starts, counts, order, draws } = this;
    used.sort((a, b) => nearest[a] - nearest[b]);
    let at = 0;
    for (const slot of used) {
      starts[slot] = at;
      at += counts[slot];
    }
    order.grown(at);
    for (let k = 0; k < this.found; k++) order.values[starts[this.chosen[k]]++] = this.rows[k];
    order.touched(0, at);
    let row = 0;
    this.calls = 0;
    this.triangles = 0;
    for (const name of PROGRAMS) {
      const list = this.programs[name];
      list.first = row;
      list.size = 0;
      for (const slot of used) {
        const range = this.held[slot].ranges[name];
        if (!range) continue;
        if (list.size === list.counts.length) for (const key of ['counts', 'offsets', 'copies']) list[key] = doubled(list[key]);
        list.counts[list.size] = range.count;
        list.offsets[list.size] = range.offset;
        list.copies[list.size++] = counts[slot];
        draws.grown(row + 1);
        draws.values[row * 2] = slot;
        draws.values[row * 2 + 1] = starts[slot] - counts[slot];
        row++;
        this.calls++;
        this.triangles += range.count / 3 * counts[slot];
      }
    }
    draws.touched(0, row);
    order.send();
    draws.send();
  }

  draw(program, name, extension) {
    const { gl } = this, list = this.programs[name];
    if (!list.size) return;
    program.set('uOrder', this.order.texture).set('uDraws', this.draws.texture).whole('uFirst', list.first);
    if (extension) extension.multiDrawElementsInstancedWEBGL(gl.TRIANGLES, list.counts, 0, gl.UNSIGNED_INT, list.offsets, 0, list.copies, 0, list.size);
    else for (let k = 0; k < list.size; k++) {
      program.whole('uDraw', k);
      gl.drawElementsInstanced(gl.TRIANGLES, list.counts[k], gl.UNSIGNED_INT, list.offsets[k], list.copies[k]);
    }
  }
}

const doubled = (held) => {
  const next = new held.constructor(held.length * 2);
  next.set(held);
  return next;
};

const levelFor = (levels, most) => {
  let found = -1;
  for (let k = 0; k < levels.length; k++) if (levels[k]) {
    found = k;
    if (levels[k].error > most) break;
  }
  if (found > 0 && levels[found].error > most) for (let k = found - 1; k >= 0; k--) if (levels[k]) return k;
  return found;
};

export const asOne = (levels, most) => {
  const first = levels.findIndex(Boolean);
  return first >= 0 && levels[first].error <= most;
};

export class Met {
  constructor() {
    this.size = 0;
    this.sorts = new Map();
    this.picked = [];
    this.levels = [];
    this.parts = new Uint16Array(4096);
    this.rows = new Uint32Array(4096);
    this.green = new Uint8Array(4096);
    this.words = new Float32Array(4096 * MET_WORDS);
  }

  add(levels, row, distance, per, width, isGreen) {
    if (this.size === this.rows.length) this.parts = doubled(this.parts), this.rows = doubled(this.rows), this.green = doubled(this.green), this.words = doubled(this.words);
    const at = this.size * MET_WORDS;
    this.levels[this.size] = levels;
    this.parts[this.size] = 0;
    this.green[this.size] = isGreen;
    this.rows[this.size++] = row;
    this.words[at] = distance;
    this.words[at + 1] = per;
    this.words[at + 2] = width;
  }

  gather(loaded, models, sight, { planes, eye, metres }) {
    this.size = 0;
    const [ex, ey, ez] = eye;
    for (const cell of loaded) {
      if (!sight.seen[cell.k]) continue;
      const { box, levels, pieces, row } = cell, rect = cell.k * 4, cut = planes(sight.rects[rect], sight.rects[rect + 1], sight.rects[rect + 2], sight.rects[rect + 3]);
      let out = false;
      for (let p = 0; p < 20 && !out; p += 4) out = cut[p] * (cut[p] > 0 ? box[3] : box[0]) + cut[p + 1] * (cut[p + 1] > 0 ? box[4] : box[1]) + cut[p + 2] * (cut[p + 2] > 0 ? box[5] : box[2]) + cut[p + 3] < 0;
      if (out) continue;
      const far = Math.max(Math.hypot(Math.max(box[0] - ex, 0, ex - box[3]), Math.max(box[1] - ey, 0, ey - box[4]), Math.max(box[2] - ez, 0, ez - box[5])), sight.beyond[cell.k]);
      this.add(levels, row, far, Math.max(far, 0.5) * metres, Infinity, 0);
      const { count, spheres, model, parts, row: first } = pieces;
      let block = -1, until = 0;
      next: for (let k = 0; k < count; k++) {
        const at = k * PIECE_WORDS, x = spheres[at], y = spheres[at + 1], z = spheres[at + 2], r = spheres[at + 3];
        for (let p = 0; p < 20; p += 4) if (cut[p] * x + cut[p + 1] * y + cut[p + 2] * z + cut[p + 3] < -r) continue next;
        if (k < until) this.parts[block]++;
        else if (parts[k]) {
          block = this.size;
          until = k + parts[k] + 1;
        }
        const d = Math.sqrt((x - ex) * (x - ex) + (y - ey) * (y - ey) + (z - ez) * (z - ez)), per = awayOf(d, r) * metres;
        this.add(models[model[k]].held, first + k, d, per / spheres[at + 4], (r * 2) / per, models[model[k]].green);
      }
    }
  }

  each({ still, green, joined }, use) {
    const { words, levels, parts } = this;
    for (let k = 0; k < this.size; k++) {
      const at = k * MET_WORDS, { errorPixels, leastPixels } = this.green[k] ? green : still, most = errorPixels * words[at + 1];
      if (words[at + 2] < leastPixels) continue;
      const few = parts[k];
      if (few && !asOne(levels[k], joined ? most * JOINS : most) && this.hasParts(k)) continue;
      const kind = levelFor(levels[k], most);
      if (kind < 0) continue;
      use(levels[k][kind], k, at, kind);
      k += few;
    }
  }

  hasParts(k) {
    for (let n = k + 1; n <= k + this.parts[k]; n++) if (!this.levels[n].some(Boolean)) return false;
    return true;
  }

  trianglesAt(asked) {
    let still = 0, green = 0;
    this.each(asked, (held, k) => {
      if (this.green[k]) green += held.triangles;
      else still += held.triangles;
    });
    return { still, green, all: still + green };
  }

  fill(lists, asked, { most, spare, narrow, plantPixels }) {
    const { sorts, picked } = this;
    let calls = 0, count = 0;
    sorts.clear();
    this.each(asked, (held, k, at, kind) => {
      const levels = this.levels[k], sort = sorts.get(levels) ?? sorts.set(levels, { counts: new Uint32Array(levels.length), to: Uint8Array.from(levels, (_, n) => n), may: new Float64Array(levels.length).fill(Infinity), wide: 0, covers: 0, isOut: false }).get(levels);
      if (!sort.counts[kind]++) calls += held.calls;
      if (this.green[k]) sort.may[kind] = Math.min(sort.may[kind], plantPixels * this.words[at + 1]);
      sort.wide = Math.max(sort.wide, this.words[at + 2]);
      sort.covers += this.words[at + 2] ** 2;
      const pick = picked[count] ??= { k: 0, kind: 0, sort: null };
      pick.k = k;
      pick.kind = kind;
      pick.sort = sort;
      count++;
    });
    if (calls > most) {
      const several = [...sorts].filter(([, { counts }]) => { let kinds = 0; for (const count of counts) if (count) kinds++; return kinds > 1; });
      while (calls > most) {
        let best = null;
        for (const [levels, sort] of several) for (let fine = -1, k = 0; k < levels.length; k++) {
          if (!sort.counts[k]) continue;
          if (fine >= 0) {
            const cost = sort.counts[k] * (levels[fine].triangles - levels[k].triangles), saved = levels[k].calls;
            if (cost <= spare && (!best || cost / saved < best.cost / best.saved)) best = { sort, fine, coarse: k, cost, saved };
          }
          fine = k;
        }
        if (!best) break;
        const { counts, to, may } = best.sort;
        counts[best.fine] += counts[best.coarse];
        counts[best.coarse] = 0;
        may[best.fine] = Math.min(may[best.fine], may[best.coarse]);
        to.forEach((level, k) => { if (level === best.coarse) to[k] = best.fine; });
        spare -= best.cost;
        calls -= best.saved;
      }
      while (calls > most) {
        let best = null;
        for (const [levels, sort] of several) for (let fine = -1, k = 0; k < levels.length; k++) {
          if (!sort.counts[k]) continue;
          if (fine >= 0) {
            const worse = levels[k].error / levels[fine].error;
            if (worse <= FOLDS && levels[k].error <= sort.may[fine] && (!best || worse < best.worse)) best = { sort, fine, coarse: k, worse, saved: levels[fine].calls };
          }
          fine = k;
        }
        if (!best) break;
        const { counts, to, may } = best.sort;
        counts[best.coarse] += counts[best.fine];
        counts[best.fine] = 0;
        may[best.coarse] = Math.min(may[best.coarse], may[best.fine]);
        to.forEach((level, k) => { if (level === best.fine) to[k] = best.coarse; });
        calls -= best.saved;
      }
      if (calls > most) for (const [levels, sort] of [...sorts].filter(([, { wide }]) => wide < narrow).sort(([, a], [, b]) => a.covers - b.covers)) {
        sort.isOut = true;
        sort.counts.forEach((held, k) => { if (held) calls -= levels[k].calls; });
        if (calls <= most) break;
      }
    }
    lists.begin();
    for (let n = 0; n < count; n++) {
      const { k, kind, sort } = picked[n];
      if (!sort.isOut) lists.add(this.levels[k][sort.to[kind]], this.rows[k], this.words[k * MET_WORDS]);
    }
    lists.end();
  }
}

const allHeld = (models, model, from, to) => {
  for (let k = from; k <= to; k++) if (!models[model[k]].held.some(Boolean)) return false;
  return true;
};

export function cast(lists, loaded, models, { centre, half, across, up }, { error: most, walls, least: small }) {
  lists.begin();
  const outside = (x, y, z, r) => Math.abs(x * across[0] + y * across[1] + z * across[2] - centre[0]) > half + r || Math.abs(x * up[0] + y * up[1] + z * up[2] - centre[1]) > half + r;
  for (const { box, levels, pieces, row } of loaded) {
    const r = Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2;
    if (outside((box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2, r)) continue;
    const level = levelFor(levels, walls);
    if (level >= 0) lists.add(levels[level], row, 0);
    const { count, spheres, model, parts, blocks, row: first } = pieces;
    for (let k = 0; k < count; k++) {
      const at = k * PIECE_WORDS, own = spheres[at + 3];
      if (own * 2 < small || outside(spheres[at], spheres[at + 1], spheres[at + 2], own)) continue;
      const held = models[model[k]].held, kind = levelFor(held, (blocks[k] ? walls : most) / spheres[at + 4]);
      if (parts[k] && !(kind >= 0 && held[kind].error <= walls) && allHeld(models, model, k + 1, k + parts[k])) continue;
      if (kind < 0) continue;
      lists.add(held[kind], first + k, 0);
      k += parts[k];
    }
  }
  lists.end();
}
