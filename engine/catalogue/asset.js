import { FIRST_REVIEW, REVIEWS } from './review.js';

const EVERY_PART = '*';
const FRONTS = ['+X', '+Z'];
const SCALE_TO_SIZE = 'size';

export const UNSORTED = 'unsorted';
export const FAMILY = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;
const isBox = (value) => Array.isArray(value) && value.length === 3 && value.every((v) => Number.isFinite(v) && v > 0);
const isTop = (value) => Array.isArray(value) && value.length === 5 && value.every(Number.isFinite) && value[0] <= value[2] && value[1] <= value[3];
const PAINTED_FAMILIES = /^(people|nature\/animal)(\/|$)/;
const LIVING_FAMILIES = /^(people|nature\/animal|nature\/vegetation)(\/|$)/;
export const PAINTED = 'painted';
const wordsOf = (look) => (typeof look === 'string' ? [look] : look ? Object.values(look) : []);

export class Asset {
  constructor(id, note, regions = null) {
    const written = note && typeof note === 'object' ? note : {}, model = written.model && typeof written.model === 'object' ? written.model : {};
    this.id = id;
    this.note = written;
    this.problems = [];
    this.status = written.status || 'stand-in';
    this.review = REVIEWS.includes(written.review) ? written.review : FIRST_REVIEW;
    if (written.review !== undefined && !REVIEWS.includes(written.review)) this.problems.push(`review is ${JSON.stringify(written.review)}, not one of ${REVIEWS.join(', ')}`);
    this.label = written.label || id;
    this.notes = written.notes || '';
    this.request = written.request ?? null;
    this.family = typeof written.family === 'string' && FAMILY.test(written.family) ? written.family : null;
    if (written.family !== undefined && !this.family) this.problems.push(`family is ${JSON.stringify(written.family)}, not a path of lower-case words such as "nature/vegetation/tree"`);
    this.size = isBox(written.size) ? written.size : null;
    if (written.size !== undefined && !this.size) this.problems.push('size is not three positive numbers (length, depth, height in metres)');
    this.scaleTo = written.scaleTo === SCALE_TO_SIZE && this.size ? SCALE_TO_SIZE : null;
    if (written.scaleTo !== undefined && !this.scaleTo) this.problems.push(`scaleTo is ${JSON.stringify(written.scaleTo)}, not "${SCALE_TO_SIZE}" with a size`);
    this.ground = written.ground ?? null;
    this.model = { size: isBox(model.size) ? model.size : null, front: model.front || '+X', scale: model.scale, triangles: model.triangles, fit: model.fit, turn: model.turn, tripo: model.tripo, crystals: Array.isArray(model.crystals) ? model.crystals : [] };
    const topsRead = Array.isArray(model.tops) && model.tops.every(isTop);
    this.model.tops = topsRead ? model.tops : [];
    if (model.tops !== undefined && !topsRead) this.problems.push('model.tops is not a list of [x0, z0, x1, z1, height] in the model\'s own metres');
    if (model.size !== undefined && !this.model.size) this.problems.push('model.size is not three positive numbers');
    if (!FRONTS.includes(this.model.front)) this.problems.push(`model.front is ${this.model.front}, not ${FRONTS.join(' or ')}`);
    if (this.status === 'model' && !this.model.size) this.problems.push('status is model but model.size is missing: run the intake');
    this.modelled = this.status === 'model' && Boolean(this.model.size);
    this.maker = typeof written.maker === 'string' && written.maker ? written.maker : null;
    if (this.status === 'made' && !this.maker) this.problems.push('status is made but maker is missing: the file name, without .js, of the maker module that builds it');
    if (written.maker !== undefined && this.status !== 'made') this.problems.push(`maker is ${JSON.stringify(written.maker)} but status is ${this.status}, not made`);
    this.look = written.look ?? null;
    this.looks = wordsOf(this.look);
    this.painted = this.look === PAINTED || PAINTED_FAMILIES.test(this.family ?? '');
    this.living = LIVING_FAMILIES.test(this.family ?? '');
    this.gilt = written.gilt !== false;
    if (written.gilt !== undefined && typeof written.gilt !== 'boolean') this.problems.push(`gilt is ${JSON.stringify(written.gilt)}, not false (no gold leaf: its warm colours are wood, fur or cloth) or true`);
    this.lookByPart = this.look && typeof this.look === 'object' ? Object.fromEntries(Object.entries(this.look).map(([part, word]) => [part.toLowerCase(), word])) : null;
    this.regions = regions;
    const variant = written.variant;
    this.variant = variant && typeof variant.of === 'string' ? { of: variant.of, swap: variant.swap ?? {}, colour: variant.colour ?? {} } : null;
    if (variant !== undefined && !this.variant) this.problems.push('variant is not { of: "<ID>", swap?: { "<part>": "<ID>/<part>" }, colour?: { "<part>": "#rrggbb" } }');
    this.concept = written.concept?.image ? written.concept : written.request?.from ? { image: written.request.from, crop: written.request.crop } : null;
  }

  get box() {
    return this.size ?? this.model.size;
  }

  drawnScale(height) {
    return this.scaleTo && height > 0 ? this.size[2] / height : 1;
  }

  get drawnModelSize() {
    const { size } = this.model;
    return size && size.map((v) => v * this.drawnScale(size[2]));
  }

  get placement() {
    const { note } = this;
    return JSON.stringify([note.status === 'model', note.size ?? null, note.scaleTo ?? null, note.look ?? null, ...['size', 'front', 'scale', 'fit', 'turn'].map((key) => note.model?.[key] ?? null)]);
  }

  lookFor(nodeName, materialName) {
    if (!this.lookByPart) return this.look;
    return this.lookByPart[materialName?.toLowerCase()] ?? this.lookByPart[nodeName?.toLowerCase()] ?? this.lookByPart[EVERY_PART] ?? null;
  }
}

export class Catalogue {
  constructor(notes = {}, unreadable = [], regions = {}) {
    this.assets = new Map(Object.entries(notes).map(([id, note]) => [id, new Asset(id, note, regions[id] ?? null)]));
    this.unreadable = unreadable;
  }

  get(id) {
    return this.assets.get(id) ?? null;
  }

  modelled(id) {
    const asset = this.assets.get(id);
    return asset?.modelled ? asset : null;
  }

  get anyModelled() {
    return [...this.assets.values()].some((asset) => asset.modelled);
  }

  problems() {
    return [...this.assets.values()].flatMap((asset) => asset.problems.map((problem) => `catalogue/${asset.id}.json: ${problem}`));
  }

  [Symbol.iterator]() {
    return this.assets.values();
  }
}
