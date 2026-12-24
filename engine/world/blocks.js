import { awayFrom } from './maths.js';

const NEAR = 60;
const LEAVES = 10;
const AHEAD = 30;
const LET_GO = 100;
const ROOM_TO_SPARE = 1.3;

// what is fetched of a place by its distance: `now` for the picture, `soon` before the eye comes there, null not at all, `gone` when its cells are let go
export function wantedOf({ far, box }, eye) {
  if (!far) return { cells: 'now', blocks: null };
  const away = awayFrom(eye, box);
  if (away > NEAR + AHEAD) return { cells: null, blocks: 'now', gone: away > LET_GO };
  if (away > NEAR + LEAVES) return { cells: 'soon', blocks: 'now' };
  return { cells: 'now', blocks: away > 0 ? 'soon' : null };
}

// the most bricks of light the cells held at once can need, wherever the eye stands
export function bricksOf({ places, cells }, bricksIn) {
  const own = places.map(({ from, to }) => cells.slice(from, to).reduce((sum, { light }) => sum + (light ? bricksIn(light.size) : 1), 0));
  const between = (a, b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a[k] - b[k + 3], b[k] - a[k + 3])));
  return Math.max(...cells.map(({ box }) => places.reduce((sum, place, p) => sum + (!place.far || between(box, place.box) <= LET_GO ? own[p] : 0), 0))) * ROOM_TO_SPARE;
}

// a place near the eye is drawn by its cells, one farther away by its far blocks; it changes to cells only once those in view are there
export class Blocks {
  constructor({ places, cells }) {
    this.places = places;
    this.cells = cells;
    this.byCells = new Uint8Array(places.length).fill(1);
    this.isNew = true;
  }

  jump() {
    this.isNew = true;
  }

  choose(eye, isHeld, isInView) {
    let changed = false;
    this.places.forEach((place, p) => {
      const away = place.far ? awayFrom(eye, place.box) : 0, was = this.byCells[p], is = Number(this.isNew ? away <= NEAR : was ? away <= NEAR + LEAVES : away <= NEAR && this.stands(place, isHeld, isInView));
      changed ||= is !== was;
      this.byCells[p] = is;
    });
    this.isNew = false;
    return changed;
  }

  stands({ from, to }, isHeld, isInView) {
    for (let k = from; k < to; k++) {
      const { kind, box } = this.cells[k];
      if (kind !== 'far' && kind !== 'room' && !isHeld(k) && isInView(box)) return false;
    }
    return true;
  }

  shows(k) {
    const { kind, place } = this.cells[k];
    return Boolean(this.byCells[place]) === (kind !== 'far');
  }
}
