import { Program, Table, contextOf } from './gl.js';
import { Store } from './store.js';
import { LightRooms, bricksIn } from './light.js';
import { Mirrors } from './mirrors.js';
import { Pictures } from './pictures.js';
import { Lists, Met, cast, piecesOf } from './lists.js';
import { Sight } from './sight.js';
import { Sky } from './sky.js';
import { SUN_WAY, Sun } from './sun.js';
import { Picture } from './picture.js';
import { TIERS, firstOf } from './tiers.js';
import { depthFragment, depthVertex, surfaceFragment, surfaceVertex } from './surface.js';
import { Blocks, bricksOf } from './blocks.js';
import { awayFrom, boxInside, facing, looking, perspective, sidesOf, times } from './maths.js';

const NEAR = 0.08;
const NEAR_SHARE = 0.4;
const NEAR_MOST = 50;
const FAR = 1500;
const HAZE = [0.4564 * 1.6, 0.6105 * 1.6, 0.8714 * 1.6, 0.00012];
const HAZE_SUN = [1.6, 1.265, 0.8872, 0];
const FULL_HEIGHT = 1080;
const LEAST_GROWS = 0.3;
const LEAST_STEP = 1.3;
const LEAST_MOST = 2;
const LEAST_SEEN = 3;
const JOINED_MOST = 5;
const TURNS = 8;
const REFILLS = 4;
const FEW = 0.5;
const FINER = 0.85;
const NEARLY = 0.95;
const ROOMY = 0.8;
const STRIDE = 4;
const GREEN_FIRST = 1.5;
const STILL_FIRST = 2.5;
const STILL_MOST = 8;
const GREEN_MOST = 3;
const EASE_MOST = 12;
const GREEN_LEAST = 0.15;
const CASTERS = { surface: 'depth', leaves: 'leaf' };

const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const grownBy = (share) => Math.min(3, Math.max(1.1, share ** 1.2));
const leastFor = (tier, height) => tier.leastPixels * Math.min(1, height / FULL_HEIGHT);

export class World {
  constructor(canvas, index, { tier = 'strong', quick = false } = {}) {
    this.context = contextOf(canvas);
    this.canvas = canvas;
    this.index = index;
    this.name = tier;
    this.tier = TIERS[tier];
    this.first = quick ? firstOf(this.tier) : null;
    this.step({ scale: 1, detail: 1, relief: true, soft: true, samples: true });
    const { gl } = this.context, { tier: t } = this;
    this.store = new Store(gl, t.vertices);
    this.pictures = new Pictures(this.context, index.sets, { size: t.pictures, kinds: t.kinds, aniso: (this.first ?? t).aniso });
    this.store.writeMaterials(index.materials, index.sets);
    this.lights = new LightRooms(gl, t.light, bricksOf(index, bricksIn), Math.max(...index.cells.map(({ light }) => light?.size[1] ?? 0)));
    this.mirrors = new Mirrors(gl, index.mirrors, index.cells.filter(({ mirror }) => mirror).length);
    this.sight = new Sight(index.cells);
    this.sky = new Sky(this.context);
    this.sun = new Sun(gl, t.shadows, t.near);
    this.picture = new Picture(this.context, t);
    this.models = index.models.map(() => ({ held: [], green: 0 }));
    this.cells = new Map();
    this.loaded = [];
    this.moving = false;
    this.restedAt = null;
    this.blocks = new Blocks(index);
    this.met = new Met();
    this.main = new Lists(gl, 4096);
    this.shade = new Lists(gl, 4096);
    this.multi = this.context.extensions.WEBGL_multi_draw;
    const multi = Boolean(this.multi), vertex = surfaceVertex({ multi }), kinds = { normals: t.normals, soft: t.soft, mirrors: this.mirrors };
    const surface = (name, words) => new Program(this.context, name, vertex, surfaceFragment({ ...kinds, ...words }));
    this.programs = {
      surface: surface('the surface', {}), leaves: surface('the leaves', { cut: true }), glass: surface('the glass', { glass: true }), water: surface('the water', { water: true }),
      depth: new Program(this.context, 'the shadows', depthVertex({ multi }), depthFragment({})), leaf: new Program(this.context, 'the shadows of leaves', depthVertex({ multi, cut: true }), depthFragment({ cut: true })),
    };
    this.lamps = new Table(gl, 'float', Math.max(1, index.look.lamps.length));
    index.look.lamps.forEach((lamp, k) => this.lamps.values.set(lamp, k * 4));
    this.lamps.touched(0, index.look.lamps.length);
    this.lamps.send();
    this.empty = gl.createVertexArray();
    this.ease = this.green = this.least = this.bare = 1;
    this.joined = false;
    this.stale = true;
    this.coarser = [1, 1];
    this.hasMoved = false;
    this.facts = { draws: 0, triangles: 0, shadowDraws: 0, shadowTriangles: 0, ms: 0 };
    this.sun.covers(index.cells.map(({ box }) => box));
  }

  get ready() {
    return this.sky.ready && this.picture.ready && Object.values(this.programs).every((program) => program.ready);
  }

  takeModel(model, level, mesh) {
    const held = this.store.take(mesh);
    if (held) {
      this.models[model].held[level] = Object.assign(held, { error: this.index.models[model].levels[level][3] });
      if (held.ranges.leaves) this.models[model].green = 1;
    }
    this.stale = true;
  }

  giveModel(model, level) {
    this.store.give(this.models[model].held[level]);
    this.models[model].held[level] = null;
    this.stale = true;
  }

  takeLevel(k, level, mesh) {
    const held = this.store.take(mesh);
    if (held) this.cells.get(k).levels[level] = Object.assign(held, { error: this.index.cells[k].levels[level][3] });
    this.stale = true;
  }

  giveLevel(k, level) {
    const { levels } = this.cells.get(k);
    this.store.give(levels[level]);
    levels[level] = null;
    this.stale = true;
  }

  takeCell(k, { levels, pieces, light }) {
    const written = this.index.cells[k], room = written.kind === 'room' ? 1 : 0, { box, size } = { ...written.light, ...light }, spot = this.lights.take(light, size);
    if (!spot) return false;
    this.store.writeCell(k, { low: box.slice(0, 3), step: size.map((n, a) => n / (box[a + 3] - box[a])), at: spot.at, size, room });
    this.store.writeMirror(k, this.mirrors.rowOf(k, written.mirror));
    const row = this.store.takePieces(k, [{ at: [0, 0, 0], turn: 0, scale: [1, 1, 1] }, ...pieces]);
    const held = levels.map((mesh, level) => {
      const one = mesh && this.store.take(mesh);
      return one && Object.assign(one, { error: written.levels[level][3] });
    });
    this.cells.set(k, { k, box: written.box, levels: held, row, count: pieces.length + 1, spot, pieces: piecesOf(pieces, this.index.models, row + 1) });
    this.restand();
    return true;
  }

  takeMirror(k, images) {
    this.mirrors.take(k, images);
    this.store.writeMirror(k, this.mirrors.rowOf(k, this.index.cells[k].mirror));
  }

  giveCell(k) {
    const cell = this.cells.get(k);
    if (!cell) return;
    for (const held of cell.levels) this.store.give(held);
    this.store.givePieces(cell.row, cell.count);
    this.lights.give(cell.spot);
    this.cells.delete(k);
    this.restand();
  }

  restand() {
    this.loaded = [...this.cells.values()].filter(({ k }) => this.blocks.shows(k));
    this.stale = true;
  }

  jump() {
    this.blocks.jump();
  }

  castAgain() {
    this.cast = false;
    this.easeAgain();
  }

  easeAgain() {
    this.ease = this.green = this.least = this.bare = 1;
    this.joined = false;
    this.restedAt = null;
    this.stale = true;
  }

  refine() {
    if (!this.first) return;
    this.first = null;
    this.pictures.slant(this.tier.aniso);
    this.easeAgain();
  }

  step(chosen) {
    this.chosen = chosen;
    this.restedAt = null;
    this.stale = true;
  }

  look({ eye, heading, pitch, lens = 65 }) {
    this.view = { eye, heading, pitch, lens };
  }

  get looks() {
    const { eye, heading, pitch, lens } = this.view, { way, right, up } = facing(heading, pitch), { width, height } = this.canvas;
    const near = Math.max(NEAR, Math.min(NEAR_MOST, NEAR_SHARE * this.loaded.reduce((least, { box }) => Math.min(least, awayFrom(eye, box)), Infinity)));
    return { eye, heading, pitch, least: leastFor(this.first ?? this.tier, height), metres: 2 * Math.tan(lens * Math.PI / 360) / height, view: times(perspective(lens, width / height, near, FAR), looking(eye, right, up, way.map((v) => -v))) };
  }

  get programCount() {
    return Object.keys(this.programs).length + [this.sky.paint, this.sky.dome, this.picture.plain, this.picture.sharp].length;
  }

  get settled() {
    return !this.first && this.cast && !this.easing && this.sun.settled;
  }

  drawShadows(view, casts) {
    const { shade, programs, store, multi, pictures } = this, { gl } = this.context;
    cast(shade, this.loaded, this.models, view, casts);
    store.send();
    gl.bindVertexArray(store.vao);
    for (const [list, program] of Object.entries(CASTERS)) {
      programs[program].use().set('uView', view.view).set('uMeshes', store.meshes.texture).set('uPieces', store.pieces.texture).set('uMeans', store.materials.texture).set('uColour', pictures.uniforms.uColour).set('uColourWide', pictures.uniforms.uColourWide);
      shade.draw(programs[program], list, multi);
    }
    gl.bindVertexArray(null);
    this.facts.shadowDraws += shade.programs.surface.size + shade.programs.leaves.size;
    this.facts.shadowTriangles += shade.triangles;
  }

  settle(height) {
    const { chosen, met, main, restedAt, view: { eye } } = this, tier = this.first ?? this.tier, most = Math.max(tier.trianglesLeast, tier.triangles / chosen.detail), roomy = restedAt ? ROOMY : 1;
    const by = (ease, error = tier.errorPixels) => ({ errorPixels: error * chosen.detail * ease, leastPixels: Math.min(LEAST_SEEN * chosen.detail, leastFor(tier, height) * this.least * (chosen.detail * ease) ** LEAST_GROWS) });
    const plantsMost = tier.plantPixels / (tier.plantError * chosen.detail), plants = () => {
      const { errorPixels, leastPixels } = by(Math.min(this.ease * this.green, plantsMost), tier.plantError);
      return { errorPixels, leastPixels: leastPixels * this.bare };
    };
    const asked = () => ({ still: by(this.ease), green: plants(), joined: this.joined });
    let found = met.trianglesAt(asked());
    const goal = found.all > most ? most * roomy : most;
    if (restedAt && found.all > most) this.restedAt = eye;
    for (let turn = 0; turn < TURNS && found.all > goal; turn++) {
      const room = Math.max(goal - found.still, goal * GREEN_LEAST);
      const coarsest = this.ease < STILL_FIRST ? GREEN_FIRST : GREEN_MOST;
      if (found.green > room && this.green < coarsest && this.ease * this.green < plantsMost) this.green = Math.min(coarsest, this.green * grownBy(found.green / room));
      else if (found.green > room && this.ease >= STILL_MOST && this.ease * this.green >= plantsMost) this.bare *= grownBy(found.green / room);
      else this.ease = this.ease < STILL_FIRST ? Math.min(STILL_FIRST, this.ease * grownBy(found.all / goal)) : Math.min(EASE_MOST, this.ease * grownBy(found.all / goal));
      found = met.trianglesAt(asked());
    }
    const fill = () => met.fill(main, asked(), { most: tier.draws, spare: most - found.all, plantPixels: tier.plantPixels, narrow: LEAST_SEEN * chosen.detail * Math.max(1, this.least / LEAST_MOST) });
    fill();
    for (let turn = 0; turn < REFILLS && main.calls > tier.draws; turn++) {
      if (restedAt) this.restedAt = eye;
      const over = Math.max(LEAST_STEP, (main.calls / tier.draws) ** 2);
      if (this.joined && this.least < LEAST_MOST) this.least = Math.min(LEAST_MOST, this.least * over);
      else if (this.joined && this.ease < JOINED_MOST) this.ease = Math.min(JOINED_MOST, this.ease * over);
      else if (this.joined) this.least *= over;
      this.joined = true;
      found = met.trianglesAt(asked());
      fill();
    }
    if (this.ease < EASE_MOST && (main.calls > tier.draws || found.all > most)) return true;
    if (restedAt && (this.restedAt === eye || apart(eye, restedAt) < STRIDE)) return false;
    const was = [this.ease, this.green, this.joined, this.least, this.bare];
    if (this.joined && main.calls < tier.draws * FEW) this.joined = false;
    else if (this.bare > 1) this.bare = Math.max(1, this.bare * FINER);
    else if (this.least > LEAST_MOST || (this.least > 1 && main.calls < tier.draws * NEARLY)) this.least = Math.max(1, this.least * FINER);
    else if (this.green > GREEN_FIRST || (this.ease === 1 && this.green > 1)) this.green = Math.max(1, this.green * FINER);
    else if (this.ease > 1) this.ease = Math.max(1, this.ease * FINER);
    else {
      this.restedAt = eye;
      return false;
    }
    found = met.trianglesAt(asked());
    const fits = Math.min(NEARLY, roomy);
    if (found.all <= most * fits) fill();
    if (found.all <= most * fits && main.calls <= tier.draws * roomy) return true;
    [this.ease, this.green, this.joined, this.least, this.bare] = was;
    found = met.trianglesAt(asked());
    fill();
    this.restedAt = eye;
    return false;
  }

  draw({ tiles = 1 } = {}) {
    const started = performance.now(), { gl } = this.context, { canvas, store, facts, sun, view, chosen, index: { look } } = this, tier = this.first ?? this.tier, width = canvas.width, height = canvas.height;
    const w = Math.max(16, Math.round(width * chosen.scale)), h = Math.max(16, Math.round(height * chosen.scale)), { eye } = view;
    facts.shadowDraws = facts.shadowTriangles = 0;
    this.sky.prepare();
    this.pictures.send();
    gl.bindVertexArray(this.empty);
    if (this.blocks.choose(eye, (k) => this.cells.has(k), (box) => boxInside(this.sides ??= sidesOf(this.looks.view), box))) {
      this.restand();
      this.cast = false;
    }
    this.sides = null;
    if (!this.cast) {
      sun.again();
      this.cast = true;
    }
    sun.follow(eye);
    if (sun.waitingNear.length) sun.drawNear((shape) => this.drawShadows(shape, tier.near.casts), tiles);
    if (tiles > 1 || !sun.waitingNear.length) sun.drawFar((shape) => this.drawShadows(shape, tier.casts), tiles);
    const { way, right, up } = facing(view.heading, view.pitch), high = Math.tan(view.lens * Math.PI / 360), wide = high * width / height;
    const whole = times(perspective(view.lens, width / height, NEAR, FAR), looking(eye, right, up, way.map((v) => -v)));
    const key = [...eye, view.heading, view.pitch, view.lens, w, h].join();
    if (this.stale || this.easing || key !== this.key) {
      this.moving = key !== this.key;
      this.stale = false;
      this.key = key;
      this.seen = this.sight.from(eye, whole, { inside: tier.inside });
      const cut = new Float32Array(20), reach = -(eye[0] * way[0] + eye[1] * way[1] + eye[2] * way[2]);
      const planes = (x0, y0, x1, y1) => {
        [[right, -x0 * wide, 1], [right, x1 * wide, -1], [up, -y0 * high, 1], [up, y1 * high, -1]].forEach(([side, share, sign], p) => {
          const a = side.map((v, k) => v * sign + way[k] * share), l = Math.hypot(...a);
          cut.set([a[0] / l, a[1] / l, a[2] / l, -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]) / l], p * 4);
        });
        cut.set([...way, reach], 16);
        return cut;
      };
      this.met.gather(this.loaded, this.models, this.sight, { planes, eye, metres: 2 * high / h });
      this.easing = this.settle(h);
      this.hasMoved ||= this.moving;
      if (!this.easing) {
        this.coarser = [this.ease, Math.min(this.ease * this.green, tier.plantPixels / tier.plantError)].map((ease, k) => Math.min(this.hasMoved ? Infinity : this.coarser[k], 2 ** Math.floor(Math.log2(ease))));
        this.hasMoved = false;
      }
    }
    store.send();
    this.picture.fit(w, h, chosen.samples ? tier.samples : 0);
    this.picture.begin();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(store.vao);
    const values = {
      uView: whole, uEye: eye, uTime: (started / 1000) % 3600, uSunWay: SUN_WAY, uSun: look.sun, uHaze: HAZE, uHazeSun: HAZE_SUN, uLightSize: this.lights.size, uLight: this.lights.textures[0], uWay: this.lights.textures[1], uNearest: this.lights.textures[2], uLamps: this.lamps.texture, uReach: look.reach, uMirrors: this.mirrors.texture,
      uMeshes: store.meshes.texture, uPieces: store.pieces.texture, uCells: store.cells.texture, uMeans: store.materials.texture, ...this.pictures.uniforms, ...sun.uniforms, uAround: look.around.flat(), uLamp: look.lamp, uShade: [look.floor, look.shiny], uZenith: look.zenith, uHorizon: look.horizon, uGround: look.ground, uSunGlow: look.glow, uKinds: [chosen.relief && tier.normals, chosen.soft && tier.soft].map(Number), uEyeCell: this.sight.cellAt(eye), uFarLift: [Math.max(0.06, tier.casts.walls * 1.5), tier.errorPixels * chosen.detail * this.ease * 2 * high / h],
    };
    const pass = (name, list = name) => this.main.draw(this.programs[name].use().setAll(values), list, this.multi);
    gl.enable(gl.CULL_FACE);
    pass('surface');
    pass('surface', 'flame');
    gl.disable(gl.CULL_FACE);
    pass('leaves');
    if (this.seen.open) {
      gl.bindVertexArray(this.empty);
      this.sky.draw({ way, right, up, wide, high });
      gl.bindVertexArray(store.vao);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.enable(gl.CULL_FACE);
    pass('water');
    gl.disable(gl.CULL_FACE);
    pass('glass');
    gl.depthMask(true);
    gl.bindVertexArray(this.empty);
    this.picture.show(width, height, look.exposure);
    facts.draws = this.main.calls + (this.seen.open ? 1 : 0) + 1;
    facts.triangles = this.main.triangles;
    facts.ms = performance.now() - started;
    return facts;
  }
}
