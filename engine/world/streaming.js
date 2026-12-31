import { createSight } from '../scene/visible.js';
import { OUTSIDE, decodeLight, decodeMesh, decodePieces, decodeSolid } from './format.js';
import { PIECE_WORDS, awayOf, piecesOf } from './lists.js';
import { wantedOf } from './blocks.js';
import { awayFrom, boxInside, sidesOf } from './maths.js';
import { Sight } from './sight.js';

export const STAGE = { first: 0, seen: 1, near: 2, done: 3 };
const LOOSER = [16, 1, 2];
const SOON = 16;
const LEAST_AWAY = 0.5;
const NEXT_DOOR = 25;
const FEET_AWAY = 6;
const MOVED = 1;
const TURNED = 0.25;
const BUDGET = { least: 5, most: 40, share: 0.3 };
const KEPT_BYTES = 24 * 1024 * 1024;
const KEPT_PACKED = /^(cell|model)\//;
const OF_A_CELL = new Set(['cell', 'light', 'pieces', 'mirror']);
const AWAY_OF_RANK = 1000;
const SMALL_PICTURE = { height: 128, metres: 1.5 };
const DIM = { size: [2, 2, 2], seen: 260, far: 400 };
const NAMES = new TextDecoder();

const levelFor = (levels, most) => {
  for (let k = levels.length - 1; k > 0; k--) if (levels[k][3] <= most) return k;
  return 0;
};

function allRound(index) {
  const paths = index.cells.map(({ path }) => path), entries = index.cells.map(({ path, kind, box: [x0, h0, y0, x1, , y1] }) => ({ path, kind, written: { box: [x0, y0, x1, y1], ...(kind === 'room' && { level: h0 }) } }));
  const openings = index.cells.flatMap(({ path, openings: ways }, k) => ways.filter(({ to, box }) => !box && (to === OUTSIDE || (to > k && index.cells[to].kind === 'room'))).map(({ to, quad }) => ({ between: [path, to === OUTSIDE ? null : paths[to]], line: quad && quad.slice(0, 4), foot: quad?.[4], top: quad?.[5] })));
  const sight = createSight(entries, openings);
  return ([x, height, y]) => [...sight.from([x, y, height])].map(([path, away]) => [index.cellAt.get(path), away]);
}

function dimLight(box, seen = DIM.seen) {
  const count = DIM.size[0] * DIM.size[1] * DIM.size[2];
  // three mantissas of nine bits and an exponent of five: 15 makes each a share of 512
  return { box, size: DIM.size, colour: new Uint32Array(count).fill(((seen << 9) | (15 << 27)) >>> 0), way: new Uint8Array(count * 4), nearest: new Uint16Array(count) };
}

export function createStreaming({ index, reader, decoder, drawing, walking, exact = false, arrived = () => {}, failed = (error) => { throw error; } }) {
  const { cells, models, sets } = index, around = allRound(index), ahead = new Sight(cells), { tier } = drawing, first = drawing.first ?? tier;
  const wanted = new Map(), held = new Map(), arrivals = [], placed = new Map(), waiting = new Map(), solids = new Map(), standing = new Set(), painted = new Map(), packed = new Map(), opened = new Set();
  let from = null, plannedFrom = null, stage = STAGE.first, stale = true, shows = false, plans = 0, geometry = 0, coarser = drawing.coarser;

  const rankOf = (key) => {
    const item = wanted.get(key);
    return item?.mark === plans ? item.rank : Infinity;
  };

  function want(key, at, away, range, make) {
    const rank = at + Math.min(away, AWAY_OF_RANK - 1) / AWAY_OF_RANK, now = wanted.get(key);
    if (!now) return wanted.set(key, { rank, mark: plans, range, make, asked: false });
    now.rank = now.mark === plans ? Math.min(now.rank, rank) : rank;
    now.mark = plans;
  }

  function ask(key, item) {
    item.asked = true;
    const known = packed.get(key);
    if (known) {
      arrivals.push({ key, bytes: known, item });
      return;
    }
    reader.read(item.range, () => rankOf(key)).then((bytes) => {
      if (bytes && KEPT_PACKED.test(key)) packed.set(key, bytes);
      if (bytes) arrivals.push({ key, bytes, item });
      else item.asked = false;
    }, failed);
  }

  const tierAt = (at) => (at === STAGE.first ? first : tier);
  const most = (looser, at, green = 0) => tierAt(at)[green ? 'plantError' : 'errorPixels'] * looser * from.metres * (exact ? 1 : coarser[green]);

  function wantPictures(set, away, at) {
    for (const [kind, sizes] of Object.entries(sets[set].pictures)) {
      if (!tierAt(at).kinds.includes(kind)) continue;
      const place = `picture/${set}/${kind}`, enough = sizes.findIndex((size) => size[4] >= drawing.pictures.sizeOf(kind)), full = enough < 0 ? sizes.length - 1 : enough;
      const size = at !== STAGE.first && (exact || away * from.metres < SMALL_PICTURE.metres / SMALL_PICTURE.height) ? full : 0;
      if (painted.get(place) >= size) continue;
      want(`${place}/${size}`, at, away, sizes[size], async (bytes) => {
        const image = await drawing.pictures.decoded(set, kind, bytes);
        if (!(painted.get(place) >= size)) {
          drawing.pictures.take(set, kind, image);
          painted.set(place, size);
        }
        image.close();
      });
    }
  }

  function wantModels(k, at, planes, looser) {
    const { spheres, model, parts, count } = placed.get(k).drawn, nearest = new Map(), [ex, ey, ez] = from.eye, least = from.least * looser * from.metres, off = [most(looser, at), most(looser, at, 1)], isWhole = exact && at === STAGE.seen;
    const near = (own, level, away) => {
      const key = `${own}/${level}`;
      if (!(nearest.get(key) <= away)) nearest.set(key, away);
    };
    next: for (let i = 0; i < count; i++) {
      const s = i * PIECE_WORDS, x = spheres[s], y = spheres[s + 1], z = spheres[s + 2], r = spheres[s + 3], away = awayOf(Math.hypot(x - ex, y - ey, z - ez), r);
      if (r * 2 < least * away) continue;
      if (planes) for (const [a, b, c, d] of planes) if (a * x + b * y + c * z + d < -r) continue next;
      const own = model[i], { levels } = models[own], asked = (off[drawing.models[own].green] * away) / spheres[s + 4], level = levelFor(levels, asked);
      if (isWhole) for (let l = level + 1; l < levels.length; l++) near(own, l, away);
      if (parts[i]) {
        if (levels[0][3] > asked) {
          if (isWhole) near(own, 0, away);
          continue;
        }
        i += parts[i];
      }
      near(own, level, away);
    }
    for (const [key, away] of nearest) {
      const [m, level] = key.split('/').map(Number);
      want(`model/${key}`, at, away, models[m].levels[level], (bytes) => {
        const mesh = decodeMesh(bytes, decoder);
        drawing.takeModel(m, level, mesh);
        return mesh;
      });
      for (const set of models[m].sets) wantPictures(set, away, at);
    }
  }

  function wantPieces(k, away, at) {
    const { count, range, numbers } = cells[k].pieces;
    if (count) want(`pieces/${k}`, at, away, range, (bytes) => {
      const pieces = decodePieces(bytes, count, decoder);
      for (const piece of pieces) piece.model = numbers[piece.model];
      placed.set(k, { pieces, drawn: piecesOf(pieces, models, 0) });
      stale = true;
      show(k, { pieces });
    });
  }

  function wantCell(k, away, at, { planes = null, looser = LOOSER[at] } = {}) {
    const cell = cells[k];
    if (cell.levels.length) {
      const finest = levelFor(cell.levels, most(looser, at) * away), last = exact && at === STAGE.seen ? cell.levels.length - 1 : finest;
      for (let level = finest; level <= last; level++) want(`cell/${k}/${level}`, at, away, cell.levels[level], (bytes) => showLevel(k, level, decodeMesh(bytes, decoder)));
    }
    if (cell.light) want(`light/${k}`, at, away, cell.light.range, (bytes) => { show(k, { light: { ...cell.light, ...decodeLight(bytes, decoder, cell.light.lampsFrom) } }); });
    if (cell.mirror) want(`mirror/${k}`, Math.max(at, STAGE.seen), away, cell.mirror.range, async (bytes) => { drawing.takeMirror(k, await drawing.mirrors.decoded(bytes)); });
    wantPieces(k, away, at);
    for (const set of cell.sets) wantPictures(set, away, at);
    if (placed.has(k)) wantModels(k, at, planes, looser);
  }

  function show(k, part) {
    const { kind, levels, pieces, light, box } = cells[k], parts = Object.assign(waiting.get(k) ?? { levels: [], pieces: pieces.count ? null : [], light: light ? null : dimLight(box, kind === 'far' ? DIM.far : DIM.seen) }, part);
    waiting.set(k, parts);
    if (!parts.pieces || !parts.light || (levels.length && !parts.levels.length)) return;
    if (!drawing.takeCell(k, parts)) throw new Error(`no room for the light of ${cells[k].path}`);
    waiting.delete(k);
  }

  function showLevel(k, level, mesh) {
    if (drawing.cells.has(k)) drawing.takeLevel(k, level, mesh);
    else {
      const levels = waiting.get(k)?.levels ?? [];
      levels[level] = mesh;
      show(k, { levels });
    }
    return mesh;
  }

  function wantGround(k, away) {
    const { solid, pieces } = cells[k];
    if (standing.has(k)) return;
    if (solid) want(`solid/${k}`, STAGE.first, away, solid, (bytes) => {
      solids.set(`cell/${k}`, decodeSolid(bytes, decoder));
      stale = true;
    });
    if (pieces.count && !placed.has(k)) {
      wantPieces(k, away, STAGE.first);
      return;
    }
    const own = placed.get(k)?.pieces ?? [], bodies = [...new Set(own.map(({ model }) => model))].filter((m) => models[m].solid);
    for (const m of bodies) want(`body/${m}`, STAGE.first, away, models[m].solid, (bytes) => {
      solids.set(`model/${m}`, decodeSolid(bytes, decoder));
      stale = true;
    });
    if ((solid && !solids.has(`cell/${k}`)) || bodies.some((m) => !solids.has(`model/${m}`))) return;
    standing.add(k);
    walking.stand(k, solids.get(`cell/${k}`) ?? null, own, (m) => solids.get(`model/${m}`) ?? null);
    solids.delete(`cell/${k}`);
  }

  function plan() {
    stale = false;
    plannedFrom = from;
    plans++;
    const { eye, view } = from;
    ahead.from(eye, view, { inside: tier.inside });
    const through = new Map(around(eye)), asked = index.places.map((place) => wantedOf(place, eye));
    cells.forEach(({ box, kind, place }, k) => {
      const soon = asked[place][kind === 'far' ? 'blocks' : 'cells'];
      if (!soon) return;
      const beside = Math.max(LEAST_AWAY, awayFrom(eye, box)), away = Math.max(beside, through.get(k) ?? 0);
      if (beside <= FEET_AWAY) wantGround(k, beside);
      if (ahead.seen[k]) {
        const planes = sidesOf(view, ahead.rects.subarray(k * 4, k * 4 + 4));
        const seenAt = Math.max(beside, ahead.beyond[k]);
        if (boxInside(planes, box)) {
          if (soon === 'now') for (const at of [STAGE.first, STAGE.seen]) wantCell(k, seenAt, at, { planes });
          else wantCell(k, seenAt, STAGE.near, { planes, looser: SOON });
        }
      }
      if (away <= NEXT_DOOR || through.has(k)) wantCell(k, away, STAGE.near);
    });
    asked.forEach(({ gone }, place) => {
      if (gone && opened.has(place)) close(place);
      else if (asked[place].cells) opened.add(place);
    });
    for (const [key, item] of wanted) {
      if (item.mark === plans && held.has(key)) held.get(key).mark = plans;
      else if (item.mark === plans && !item.asked) ask(key, item);
      else if (!item.asked) wanted.delete(key);
    }
    letGo();
  }

  function close(place) {
    opened.delete(place);
    const isOf = (key) => {
      const [kind, n] = key.split('/');
      return OF_A_CELL.has(kind) && cells[n].place === place && cells[n].kind !== 'far';
    };
    for (const [key, item] of wanted) if (isOf(key)) {
      item.dropped = true;
      geometry -= held.get(key)?.bytes ?? 0;
      held.delete(key);
      wanted.delete(key);
    }
    for (let k = index.places[place].from; k < index.places[place].to; k++) if (cells[k].kind !== 'far') {
      drawing.giveCell(k);
      waiting.delete(k);
    }
  }

  function letGo(most = KEPT_BYTES) {
    if (geometry <= most) return;
    for (const [key, { bytes }] of [...held].filter(([, { mark, bytes }]) => bytes && mark !== plans).sort((a, b) => a[1].mark - b[1].mark)) {
      if (geometry <= most) return;
      const [kind, n, level] = key.split('/');
      if (kind === 'cell' && !drawing.cells.has(Number(n))) continue;
      if (kind === 'cell') drawing.giveLevel(Number(n), Number(level));
      else drawing.giveModel(Number(n), Number(level));
      geometry -= bytes;
      held.delete(key);
      wanted.delete(key);
    }
  }

  function hasAll(at) {
    for (const [key, { rank, mark }] of wanted) if (mark === plans && rank < at + 1 && !held.has(key)) return false;
    return true;
  }

  return {
    look(next) {
      from = next;
      const isEased = !exact && String(drawing.coarser) !== String(coarser);
      coarser = drawing.coarser;
      stale ||= isEased || !plannedFrom || Math.hypot(...next.eye.map((v, k) => v - plannedFrom.eye[k])) > MOVED || Math.abs(next.heading - plannedFrom.heading) > TURNED || Math.abs(next.pitch - plannedFrom.pitch) > TURNED || next.metres !== plannedFrom.metres;
    },
    jump() {
      stage = STAGE.first;
      stale = true;
    },
    tick(frameMs) {
      if (!from) return false;
      const until = performance.now() + (stage === STAGE.first ? BUDGET.most : Math.min(BUDGET.most, Math.max(BUDGET.least, frameMs * BUDGET.share)));
      if (stale) plan();
      if (arrivals.length > 1) arrivals.sort((a, b) => a.item.rank - b.item.rank);
      while (arrivals.length && performance.now() < until) {
        const { key, bytes, item } = arrivals.shift();
        if (item.dropped) continue;
        const made = item.make(bytes), hold = (mesh) => {
          const size = mesh ? mesh.vertices.byteLength + mesh.indices.byteLength : 0;
          geometry += size;
          held.set(key, { mark: item.mark, bytes: size });
          shows ||= item.rank < STAGE.near;
        };
        if (made instanceof Promise) made.then(() => hold(null), failed);
        else hold(made);
      }
      while (stage < STAGE.done && !stale && hasAll(stage) && (stage !== STAGE.first || walking.ready())) {
        if (exact && stage === STAGE.near) letGo(0);
        arrived(stage++);
      }
      const changed = shows;
      shows = false;
      return changed;
    },
    placeAt(eye) {
      const k = ahead.cellAt(eye);
      return k < 0 ? null : k;
    },
    get stage() { return stage; },
    facts: () => ({ stage, wanted: wanted.size, held: held.size, geometryMB: Math.round(geometry / 1048576), ...reader.facts() }),
    namesOf: async (k) => JSON.parse(NAMES.decode(await reader.read(cells[k].names))),
  };
}
