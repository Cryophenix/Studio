import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { inflateSync, deflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(buffer) {
  let c = -1;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodePng(file) {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  let bitDepth = 0;
  let palette = null;
  const idat = [];
  while (offset < file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString('ascii', offset + 4, offset + 8);
    const data = file.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[12] !== 0) throw new Error('interlaced PNG is not supported');
    } else if (type === 'PLTE') palette = data;
    else if (type === 'IDAT') idat.push(data);
    offset += 12 + length;
  }
  if (bitDepth !== 8) throw new Error(`${bitDepth}-bit PNG is not supported`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  const pixels = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      if (filter === 1) line[i] = (line[i] + a) & 0xff;
      else if (filter === 2) line[i] = (line[i] + b) & 0xff;
      else if (filter === 3) line[i] = (line[i] + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) line[i] = (line[i] + paeth(a, b, c)) & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const s = x * channels;
      if (colorType === 3) {
        const p = line[s] * 3;
        pixels[o] = palette[p];
        pixels[o + 1] = palette[p + 1];
        pixels[o + 2] = palette[p + 2];
        pixels[o + 3] = 255;
      } else if (channels <= 2) {
        pixels[o] = pixels[o + 1] = pixels[o + 2] = line[s];
        pixels[o + 3] = channels === 2 ? line[s + 1] : 255;
      } else {
        pixels[o] = line[s];
        pixels[o + 1] = line[s + 1];
        pixels[o + 2] = line[s + 2];
        pixels[o + 3] = channels === 4 ? line[s + 3] : 255;
      }
    }
    prev = line;
  }
  return { width, height, pixels };
}

export const readPng = (path) => decodePng(readFileSync(path));

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

export function encodePng({ width, height, pixels }) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export function writePng(path, image) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, encodePng(image));
}

export function blank(width, height, [r, g, b, a = 255] = [0, 0, 0]) {
  const pixels = Buffer.alloc(width * height * 4);
  for (let o = 0; o < pixels.length; o += 4) {
    pixels[o] = r;
    pixels[o + 1] = g;
    pixels[o + 2] = b;
    pixels[o + 3] = a;
  }
  return { width, height, pixels };
}

export function crop(image, x0, y0, w, h) {
  const out = blank(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(image.width - 1, Math.max(0, x0 + x));
      const sy = Math.min(image.height - 1, Math.max(0, y0 + y));
      image.pixels.copy(out.pixels, (y * w + x) * 4, (sy * image.width + sx) * 4, (sy * image.width + sx) * 4 + 4);
    }
  }
  return out;
}

export function fit(image, width, height = Math.round((image.height * width) / image.width)) {
  if (width === image.width && height === image.height) return image;
  const out = blank(width, height);
  const fx = image.width / width;
  const fy = image.height / height;
  for (let y = 0; y < height; y++) {
    const top = y * fy;
    const bottom = Math.min(image.height, top + fy);
    for (let x = 0; x < width; x++) {
      const left = x * fx;
      const right = Math.min(image.width, left + fx);
      const sum = [0, 0, 0, 0];
      let area = 0;
      for (let sy = Math.floor(top); sy < bottom; sy++) {
        const wy = Math.min(bottom, sy + 1) - Math.max(top, sy);
        for (let sx = Math.floor(left); sx < right; sx++) {
          const weight = wy * (Math.min(right, sx + 1) - Math.max(left, sx));
          const o = (sy * image.width + sx) * 4;
          for (let c = 0; c < 4; c++) sum[c] += image.pixels[o + c] * weight;
          area += weight;
        }
      }
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) out.pixels[o + c] = Math.round(sum[c] / area);
    }
  }
  return out;
}

export function paste(target, image, x0, y0) {
  for (let y = 0; y < image.height; y++) {
    const ty = y0 + y;
    if (ty < 0 || ty >= target.height) continue;
    for (let x = 0; x < image.width; x++) {
      const tx = x0 + x;
      if (tx < 0 || tx >= target.width) continue;
      image.pixels.copy(target.pixels, (ty * target.width + tx) * 4, (y * image.width + x) * 4, (y * image.width + x) * 4 + 4);
    }
  }
  return target;
}

export const GAP = 4;
export const SHEET_BACKGROUND = [24, 28, 36];

export function contactSheet(images, columns, cell) {
  const rows = Math.ceil(images.length / columns);
  const sheet = blank(columns * cell.width + (columns - 1) * GAP, rows * cell.height + (rows - 1) * GAP, SHEET_BACKGROUND);
  images.forEach((image, i) => paste(sheet, image, (i % columns) * (cell.width + GAP), Math.floor(i / columns) * (cell.height + GAP)));
  return sheet;
}

export function letterbox(image, cell) {
  const scale = Math.min(cell.width / image.width, cell.height / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const out = blank(cell.width, cell.height, SHEET_BACKGROUND);
  paste(out, fit(image, width, height), Math.floor((cell.width - width) / 2), Math.floor((cell.height - height) / 2));
  return out;
}

export function picturesSheet(images, { columns = images.length, labels = null, width = null } = {}) {
  const cellWidth = width ?? Math.max(...images.map((image) => image.width));
  const cell = { width: cellWidth, height: Math.max(...images.map((image) => Math.round((image.height * cellWidth) / image.width))) };
  const cells = images.map((image, k) => (labels ? captioned(letterbox(image, cell), labels[k] ?? '') : letterbox(image, cell)));
  return contactSheet(cells, Math.max(1, Math.min(columns, images.length)), { width: cell.width, height: cells[0].height });
}

export function captioned(image, words, scale = 2) {
  const band = labelBox(image.width, words, scale).height;
  const out = blank(image.width, band + image.height, SHEET_BACKGROUND);
  paste(out, image, 0, band);
  return words ? label(out, words, scale) : out;
}

export function shade(image, x0, y0, w, h, [r, g, b], alpha) {
  for (let y = Math.max(0, y0); y < Math.min(image.height, y0 + h); y++) {
    for (let x = Math.max(0, x0); x < Math.min(image.width, x0 + w); x++) {
      const o = (y * image.width + x) * 4;
      image.pixels[o] = image.pixels[o] * (1 - alpha) + r * alpha;
      image.pixels[o + 1] = image.pixels[o + 1] * (1 - alpha) + g * alpha;
      image.pixels[o + 2] = image.pixels[o + 2] * (1 - alpha) + b * alpha;
    }
  }
  return image;
}

const GLYPH = { width: 5, height: 7, advance: 6 };
const GLYPHS = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14],
  4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12],
  ' ': [0, 0, 0, 0, 0, 0, 0], '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8], '-': [0, 0, 0, 31, 0, 0, 0],
  "'": [4, 4, 8, 0, 0, 0, 0], '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8], ':': [0, 12, 12, 0, 12, 12, 0],
  '/': [0, 1, 2, 4, 8, 16, 0], '+': [0, 4, 4, 31, 4, 4, 0], '_': [0, 0, 0, 0, 0, 0, 31], '=': [0, 0, 31, 0, 31, 0, 0],
  '?': [14, 17, 1, 2, 4, 0, 4], '%': [24, 25, 2, 4, 8, 19, 3], '#': [10, 10, 31, 10, 31, 10, 10], '&': [12, 18, 20, 8, 21, 18, 13],
};

export const textWidth = (text, scale) => text.length * GLYPH.advance * scale - scale;

export function text(image, x0, y0, words, scale, [r, g, b]) {
  [...words.toUpperCase()].forEach((char, i) => {
    const rows = GLYPHS[char] ?? GLYPHS['?'];
    rows.forEach((bits, row) => {
      for (let column = 0; column < GLYPH.width; column++) {
        if (!(bits & (1 << (GLYPH.width - 1 - column)))) continue;
        shade(image, x0 + (i * GLYPH.advance + column) * scale, y0 + row * scale, scale, scale, [r, g, b], 1);
      }
    });
  });
  return image;
}

const LABEL_BACKGROUND = [16, 20, 28];

function shortenedPath(words, most) {
  const [, number = '', path] = words.match(/^(\d+ )?(.*)$/s);
  return `${number}..${path.slice(path.length - (most - number.length - 2))}`;
}

function labelBox(width, words, scale) {
  const pad = 2 * scale;
  const most = Math.floor((width - 2 * pad) / (GLYPH.advance * scale));
  const shown = words.length <= most ? words : words.includes('/') ? shortenedPath(words, most) : `${words.slice(0, most - 2)}..`;
  return { pad, shown, width: textWidth(shown, scale) + 2 * pad, height: GLYPH.height * scale + 2 * pad };
}

export function label(image, words, scale = 2) {
  const box = labelBox(image.width, words, scale);
  shade(image, 0, 0, box.width, box.height, LABEL_BACKGROUND, 0.72);
  return text(image, box.pad, box.pad, box.shown, scale, [255, 255, 255]);
}

export function relabel(image, was, words, scale = 2) {
  const old = labelBox(image.width, was, scale);
  shade(image, 0, 0, old.width, old.height, LABEL_BACKGROUND, 1);
  return label(image, words, scale);
}
