import { Program, contextOf } from './gl.js';
import { Store } from './store.js';
import { LightRooms } from './light.js';
import { Mirrors } from './mirrors.js';
import { Pictures } from './pictures.js';
import { Lists, Met, cast, piecesOf } from './lists.js';
import { Sight } from './sight.js';
import { Sky } from './sky.js';
import { SUN_WAY, Sun } from './sun.js';
import { Picture } from './picture.js';
import { TIERS } from './tiers.js';
import { depthFragment, depthVertex, surfaceFragment, surfaceVertex } from './surface.js';
import { facing, looking, perspective, times } from './maths.js';

const NEAR = 0.08;
const FAR = 1500;
const EXPOSURE = 0.57;
const SUN = [1.0, 0.8714, 0.7157].map((v) => v * 4.6 / Math.PI);
const HAZE = [0.4564 * 1.6, 0.6105 * 1.6, 0.8714 * 1.6, 0.00012];
const HAZE_SUN = [1.6, 1.265, 0.8872, 0];
const FULL_HEIGHT = 1080;
const LEAST_GROWS = 0.3;
const TURNS = 8;
const REFILLS = 4;
const FEW = 0.5;
const EASED = 0.99;
const FULL = 0.85;
const NEARLY = 0.95;
const CASTERS = { surface: 'depth', leaves: 'leaf' };

export class World {
  constructor(canvas, index, { tier = 'strong' } = {}) {
    this.context = contextOf(canvas);
    this.canvas = canvas;
    this.index = index;
    this.name = tier;
    this.tier = TIERS[tier];
    this.step({ scale: 1, detail: 1, relief: true, soft: true, samples: true });
    const { gl } = this.context, { tier: t } = this;
    this.store = new Store(gl);
    this.pictures = new Pictures(this.context, index.sets, { size: t.pictures, kinds: t.kinds, aniso: t.aniso });
    this.store.writeMaterials(index.materials, index.sets);
    this.lights = new LightRooms(gl, t.light);
    this.mirrors = new Mirrors(gl, index.mirrors, index.cells.filter(({ mirror }) => mirror).length);
    this.sight = new Sight(index.cells);
    this.sky = new Sky(this.context, t.sky);
    this.sun = new Sun(gl, t.shadows);
    this.picture = new Picture(this.context, t);
    this.models = index.models.map(() => ({ held: [] }));
    this.cells = new Map();
    this.loaded = [];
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
    this.empty = gl.createVertexArray();
    this.stale = true;
    this.facts = { draws: 0, triangles: 0, shadowDraws: 0, shadowTriangles: 0, ms: 0 };
    this.sun.covers(index.cells.map(({ box }) => box));
  }

  get ready() {
    return this.sky.ready && this.picture.ready && Object.values(this.programs).every((program) => program.ready);
  }

  takeModel(model, level, mesh) {
    const held = this.store.take(mesh);
    if (held) this.models[model].held[level] = Object.assign(held, { error: this.index.models[model].levels[level][3] });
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
    this.loaded = [...this.cells.values()];
    this.stale = true;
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
    this.loaded = [...this.cells.values()];
    this.stale = true;
  }

  castAgain() {
    this.cast = false;
    this.ease = 1;
    this.stale = true;
  }

  step(chosen) {
    this.chosen = chosen;
    this.stale = true;
  }

  look({ eye, heading, pitch, lens = 65 }) {
    this.view = { eye, heading, pitch, lens };
  }

  get looks() {
    const { eye, heading, pitch, lens } = this.view, { way, right, up } = facing(heading, pitch), { width, height } = this.canvas;
    return { eye, heading, pitch, metres: 2 * Math.tan(lens * Math.PI / 360) / height, view: times(perspective(lens, width / height, NEAR, FAR), looking(eye, right, up, way.map((v) => -v))) };
  }

  get programCount() {
    return Object.keys(this.programs).length + [this.sky.paint, this.sky.dome, this.picture.plain, this.picture.sharp].length;
  }

  get settled() {
    return this.cast && !this.easing && !this.sun.waiting.length;
  }

  drawShadows(view) {
    const { shade, programs, store, multi, pictures } = this, { gl } = this.context;
    cast(shade, this.loaded, this.models, view, this.tier.casts);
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

  draw({ tiles = 1 } = {}) {
    const started = performance.now(), { gl } = this.context, { canvas, store, tier, facts, sun, view, chosen } = this, width = canvas.width, height = canvas.height;
    const w = Math.max(16, Math.round(width * chosen.scale)), h = Math.max(16, Math.round(height * chosen.scale)), { eye } = view;
    facts.shadowDraws = facts.shadowTriangles = 0;
    this.sky.prepare();
    this.pictures.send();
    gl.bindVertexArray(this.empty);
    if (!this.cast) {
      sun.again();
      this.cast = true;
    }
    sun.drawFar((shape) => this.drawShadows(shape), tiles);
    const { way, right, up } = facing(view.heading, view.pitch), high = Math.tan(view.lens * Math.PI / 360), wide = high * width / height;
    const whole = times(perspective(view.lens, width / height, NEAR, FAR), looking(eye, right, up, way.map((v) => -v)));
    const key = [...eye, view.heading, view.pitch, view.lens, w, h].join();
    if (this.stale || key !== this.key) {
      this.stale = false;
      this.key = key;
      this.seen = this.sight.from(eye, whole, { inside: tier.inside });
      const cut = new Float32Array(20), reach = -(eye[0] * way[0] + eye[1] * way[1] + eye[2] * way[2]);
      // the four sides of the part of the picture a doorway leaves, and the plane of the eye
      const planes = (x0, y0, x1, y1) => {
        [[right, -x0 * wide, 1], [right, x1 * wide, -1], [up, -y0 * high, 1], [up, y1 * high, -1]].forEach(([side, share, sign], p) => {
          const a = side.map((v, k) => v * sign + way[k] * share), l = Math.hypot(...a);
          cut.set([a[0] / l, a[1] / l, a[2] / l, -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]) / l], p * 4);
        });
        cut.set([...way, reach], 16);
        return cut;
      };
      const metres = 2 * high / h;
      this.ease ??= 1;
      this.joined ??= false;
      const before = this.ease;
      const most = tier.triangles / chosen.detail;
      this.met.gather(this.loaded, this.models, this.sight, { planes, eye, metres });
      const errorAt = (ease) => ({ errorPixels: tier.errorPixels * chosen.detail * ease, leastPixels: tier.leastPixels * Math.min(1, h / FULL_HEIGHT) * (chosen.detail * ease) ** LEAST_GROWS, joined: this.joined });
      let found = this.met.trianglesAt(errorAt(this.ease));
      for (let turn = 0; turn < TURNS && found > most; turn++) {
        this.ease *= Math.min(3, Math.max(1.1, (found / most) ** 1.2));
        found = this.met.trianglesAt(errorAt(this.ease));
      }
      const share = found / most;
      if (share < FULL && this.ease > 1 && this.main.calls < tier.draws * FULL) {
        const finer = Math.max(1, this.ease * Math.max(0.9, share ** 0.5));
        if (this.met.trianglesAt(errorAt(finer)) < most * NEARLY) this.ease = finer;
      }
      this.met.fill(this.main, errorAt(this.ease));
      if (this.main.calls < tier.draws * FEW) this.joined = false;
      for (let turn = 0; turn < REFILLS && this.main.calls > tier.draws; turn++) {
        if (this.joined) this.ease *= (this.main.calls / tier.draws) ** 2;
        this.joined = true;
        this.met.fill(this.main, errorAt(this.ease));
      }
      this.stale = this.easing = this.ease < before * EASED;
    }
    store.send();
    this.picture.fit(w, h, chosen.samples ? tier.samples : 0);
    this.picture.begin();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(store.vao);
    const values = {
      uView: whole, uEye: eye, uTime: (started / 1000) % 3600, uSunWay: SUN_WAY, uSun: SUN, uHaze: HAZE, uHazeSun: HAZE_SUN, uLightSize: this.lights.size, uLight: this.lights.textures[0], uWay: this.lights.textures[1], uMirrors: this.mirrors.texture,
      uMeshes: store.meshes.texture, uPieces: store.pieces.texture, uCells: store.cells.texture, uMeans: store.materials.texture, ...this.pictures.uniforms, ...sun.uniforms, uKinds: [Number(chosen.relief), Number(chosen.soft)],
    };
    const pass = (name, list = name) => this.main.draw(this.programs[name].use().setAll(values), list, this.multi);
    pass('surface');
    pass('surface', 'flame');
    pass('leaves');
    if (this.seen.open) {
      gl.bindVertexArray(this.empty);
      this.sky.draw({ way, right, up, wide, high });
      gl.bindVertexArray(store.vao);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    pass('water');
    pass('glass');
    gl.depthMask(true);
    gl.bindVertexArray(this.empty);
    this.picture.show(width, height, EXPOSURE);
    facts.draws = this.main.calls + (this.seen.open ? 1 : 0) + 1;
    facts.triangles = this.main.triangles;
    facts.ms = performance.now() - started;
    return facts;
  }
}
