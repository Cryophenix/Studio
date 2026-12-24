import { MATERIAL_COLUMNS, VERTEX, SLIDES } from './format.js';
import { Table } from './gl.js';
import { Spans } from './room.js';

export const MESH_TEXELS = 3;
export const PIECE_TEXELS = 2;
export const MATERIAL_TEXELS = 6;
export const CELL_TEXELS = 6;
const CORNERS_OF = 2.5;
const STEP = 1 << 19;
const INDEX_BYTES = 4;
const COLUMN = Object.fromEntries(MATERIAL_COLUMNS.map((name, k) => [name, k]));
const WHITE = 0xffffff;

function layAttributes(gl) {
  const { stride, position, normal, occlusion, uv, colour } = VERTEX;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, stride, position.at);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.BYTE, true, stride, normal.at);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, true, stride, occlusion.at);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 2, gl.UNSIGNED_SHORT, false, stride, uv.at);
  gl.enableVertexAttribArray(4);
  gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, stride, colour.at);
}

export class Store {
  constructor(gl, vertices) {
    this.gl = gl;
    this.vertices = new Spans(vertices);
    this.corners = new Spans(vertices * CORNERS_OF);
    this.slots = new Spans(1 << 16);
    this.rows = new Spans(1 << 20);
    this.meshes = new Table(gl, 'float', 4096);
    this.pieces = new Table(gl, 'float', 4096);
    this.cells = new Table(gl, 'float', 1024);
    this.materials = new Table(gl, 'float', 1024);
    this.vao = gl.createVertexArray();
    this.vertexBuffer = this.buffer(gl.ARRAY_BUFFER, this.vertices.size * VERTEX.stride);
    this.indexBuffer = this.buffer(gl.ELEMENT_ARRAY_BUFFER, this.corners.size * INDEX_BYTES);
    this.bound();
  }

  buffer(target, bytes) {
    const { gl } = this, buffer = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, bytes, gl.STATIC_DRAW);
    return buffer;
  }

  bound() {
    const { gl } = this;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    layAttributes(gl);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bindVertexArray(null);
  }

  room(spans, count, name, target, bytes) {
    let at = spans.take(count);
    if (at >= 0) return at;
    const { gl } = this, held = spans.size, size = held + Math.max(count, STEP);
    const next = this.buffer(target, size * bytes);
    gl.bindBuffer(gl.COPY_READ_BUFFER, this[name]);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, next);
    gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, held * bytes);
    gl.deleteBuffer(this[name]);
    this[name] = next;
    spans.grow(size);
    this.bound();
    return spans.take(count);
  }

  take(mesh) {
    const { gl } = this, corners = mesh.indices.length;
    if (!corners) return null;
    const base = this.room(this.vertices, mesh.count, 'vertexBuffer', gl.ARRAY_BUFFER, VERTEX.stride), first = this.room(this.corners, corners, 'indexBuffer', gl.ELEMENT_ARRAY_BUFFER, INDEX_BYTES);
    const { indices } = mesh;
    for (let k = 0; k < corners; k++) indices[k] += base;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, base * VERTEX.stride, mesh.vertices);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, first * INDEX_BYTES, indices);
    const slot = this.slots.take(1);
    this.meshes.write(slot * MESH_TEXELS, [...mesh.from, mesh.uvStep[0], ...mesh.step, mesh.uvStep[1], ...mesh.uvFrom, 0, 0]);
    const ranges = {};
    let triangles = 0;
    for (const { program, first: from, count } of mesh.draws) {
      ranges[program] = { offset: (first + from) * INDEX_BYTES, count };
      triangles += count / 3;
    }
    return { slot, base, count: mesh.count, first, corners, ranges, calls: mesh.draws.length, triangles };
  }

  give(held) {
    if (!held) return;
    this.vertices.give(held.base, held.count);
    this.corners.give(held.first, held.corners);
    this.slots.give(held.slot, 1);
  }

  takePieces(cell, pieces) {
    const at = this.rows.take(pieces.length), values = new Float32Array(pieces.length * PIECE_TEXELS * 4);
    pieces.forEach(({ at: spot, turn, scale, tint = [1, 1, 1] }, k) => {
      const [r, g, b] = tint.map((v) => Math.round(v * 255));
      // the turn in 1/4096ths of a circle and the cell's number share one float: both stay whole below 2^24
      values.set([...spot, (Math.round(turn / 360 * 4096) & 4095) + 4096 * cell, ...scale, r + g * 256 + b * 65536 || WHITE], k * PIECE_TEXELS * 4);
    });
    if (pieces.length) this.pieces.write(at * PIECE_TEXELS, values);
    return at;
  }

  givePieces(at, count) {
    this.rows.give(at, count);
  }

  writeMirror(cell, row) {
    this.cells.write(cell * CELL_TEXELS + 3, row);
  }

  writeCell(cell, { low, step, at, size, room }) {
    this.cells.write(cell * CELL_TEXELS, [...low, room, ...step, 0, ...at, size[0] + 128 * size[1] + 16384 * size[2]]);
  }

  writeMaterials(rows, sets) {
    rows.forEach((row, k) => {
      const of = (name) => row[COLUMN[name]], set = sets[of('set')], mean = set?.mean.colour ?? [1, 1, 1], open = set?.mean.orm ?? [1, 1, 1], glow = of('glow');
      const slide = SLIDES[of('slide')];
      this.materials.write(k * MATERIAL_TEXELS, [
        of('tintR'), of('tintG'), of('tintB'), of('roughness'),
        set ? set.layer : -1, 1 / of('tileU'), 1 / of('tileV'), of('veins'),
        of('glowR') * glow, of('glowG') * glow, of('glowB') * glow, of('metalness'),
        of('figureR'), of('figureG'), of('figureB'), of('finish'),
        1 / mean[0], 1 / mean[1], 1 / mean[2], set?.pictures.orm ? 1 / open[1] : 0,
        set?.pictures.normal ? of('bump') : 0, slide === 'both' ? 2 : slide === 'along' ? 1 : 0, of('shuffle'), of('opacity'),
      ]);
    });
  }

  send() {
    for (const table of [this.meshes, this.pieces, this.cells, this.materials]) table.send();
  }
}
