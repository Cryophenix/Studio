import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { blank, fit, paste, shade, text, textWidth, writePng } from '../png.mjs';
import { drawnColour } from '../../engine/models/regionWords.js';
import { bounds } from './mesh.mjs';
import { raster, screenOf, viewBasis } from './seen.mjs';

const PANEL = 420;
const FILL = 0.86;
const LIGHT = [0.4, 0.7, 0.6];
const LEAST_PIXELS = 40;
const ROW = 16;
const COLUMN = 1050;
const MOST_ROWS = 8;
const PALETTE = [[230, 25, 75], [60, 180, 75], [255, 225, 25], [0, 130, 200], [245, 130, 48], [145, 30, 180], [70, 240, 240], [240, 50, 230], [210, 245, 60], [250, 190, 212], [0, 128, 128], [220, 190, 255], [170, 110, 40], [255, 250, 200], [128, 0, 0], [170, 255, 195], [128, 128, 0], [255, 215, 180], [0, 0, 128], [128, 128, 128]];
export const SIDES = [['above', 0, 55], ['front', 0, 12], ['right', 90, 12], ['back', 180, 12], ['left', -90, 12], ['under', 0, -55]];

function framedCamera(position, yaw, pitch) {
  const { low, high } = bounds(position), centre = low.map((v, k) => (v + high[k]) / 2);
  const corners = [];
  for (const x of [low[0], high[0]]) for (const y of [low[1], high[1]]) for (const z of [low[2], high[2]]) corners.push([x, y, z]);
  const { right, up } = viewBasis(yaw, pitch), along = (p, axis) => p.reduce((sum, v, k) => sum + v * axis[k], 0);
  const reach = Math.max(...corners.flatMap((p) => [Math.abs(along(p, right) - along(centre, right)), Math.abs(along(p, up) - along(centre, up))]));
  const scale = (FILL * PANEL) / (2 * reach);
  return { yaw, pitch, width: PANEL, scale, cx: PANEL / 2 - scale * along(centre, right), cy: PANEL / 2 + scale * along(centre, up) };
}

function drawn(position, triangles, camera, colourOf) {
  const image = blank(PANEL, PANEL, [236, 236, 236]), corners = screenOf(position, camera, PANEL);
  const { right, up, toward } = viewBasis(camera.yaw, camera.pitch);
  const light = [0, 1, 2].map((k) => LIGHT[0] * right[k] + LIGHT[1] * up[k] + LIGHT[2] * toward[k]), length = Math.hypot(...light);
  const owner = raster(PANEL, PANEL, corners, triangles, (p, t) => {
    const [a, b, c] = [0, 1, 2].map((k) => triangles[3 * t + k] * 3);
    const e1 = [0, 1, 2].map((k) => position[b + k] - position[a + k]), e2 = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const lit = 0.45 + 0.55 * Math.abs(n.reduce((sum, v, k) => sum + v * light[k], 0)) / ((Math.hypot(...n) || 1) * length);
    const colour = colourOf(t);
    for (let k = 0; k < 3; k++) image.pixels[p * 4 + k] = Math.min(255, colour[k] * lit);
  });
  return { image, owner };
}

function insideness(owner, part) {
  const far = new Float32Array(owner.length), size = PANEL;
  const partAt = (p) => (owner[p] < 0 ? -1 : part[owner[p]]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = y * size + x, mine = partAt(p);
    if (mine < 0) continue;
    const up = y > 0 && partAt(p - size) === mine ? far[p - size] : 0, left = x > 0 && partAt(p - 1) === mine ? far[p - 1] : 0;
    far[p] = Math.min(up, left) + 1;
  }
  for (let y = size - 1; y >= 0; y--) for (let x = size - 1; x >= 0; x--) {
    const p = y * size + x, mine = partAt(p);
    if (mine < 0) continue;
    const down = y < size - 1 && partAt(p + size) === mine ? far[p + size] : 0, right = x < size - 1 && partAt(p + 1) === mine ? far[p + 1] : 0;
    far[p] = Math.min(far[p], Math.min(down, right) + 1);
  }
  return far;
}

function numbered(image, owner, part) {
  const far = insideness(owner, part), best = new Map(), count = new Map();
  for (let p = 0; p < owner.length; p++) {
    if (owner[p] < 0) continue;
    const k = part[owner[p]];
    count.set(k, (count.get(k) ?? 0) + 1);
    if (!best.has(k) || far[p] > far[best.get(k)]) best.set(k, p);
  }
  for (const [k, p] of best) {
    if (count.get(k) < LEAST_PIXELS) continue;
    const words = String(k), w = textWidth(words, 2), x = (p % PANEL) - w / 2, y = Math.floor(p / PANEL) - 7;
    shade(image, Math.round(x) - 2, y - 2, w + 4, 18, [16, 20, 28], 0.8);
    text(image, Math.round(x), y, words, 2, [255, 255, 255]);
  }
  return image;
}

function fitPanel(image, mask, position, triangles, camera) {
  const panel = fit(image, PANEL, PANEL), k = image.width / PANEL;
  const owner = raster(PANEL, PANEL, screenOf(position, { ...camera, width: image.width }, PANEL), triangles);
  for (let y = 0; y < PANEL; y++) for (let x = 0; x < PANEL; x++) {
    const p = y * PANEL + x, inModel = owner[p] >= 0, inImage = mask[Math.floor(y * k) * image.width + Math.floor(x * k)] === 1;
    if (inModel === inImage) continue;
    panel.pixels.set(inModel ? [40, 90, 230] : [230, 60, 40], p * 4);
  }
  return panel;
}

export function checkSheet(file, { position, triangles }, part, regions, concept, { head, rows }) {
  const byPart = (t) => PALETTE[part[t] % PALETTE.length], byMaterial = (t) => drawnColour(regions[part[t]]);
  const view = (camera, colourOf) => {
    const { image, owner } = drawn(position, triangles, camera, colourOf);
    return numbered(image, owner, part);
  };
  const panels = [];
  if (concept) {
    const camera = { ...concept.camera, width: concept.image.width }, scaled = { ...camera, cx: (camera.cx * PANEL) / camera.width, cy: (camera.cy * PANEL) / camera.width, scale: (camera.scale * PANEL) / camera.width, width: PANEL };
    panels.push(['concept', fit(concept.image, PANEL, PANEL)], [`fit ${concept.fit.toFixed(2)}`, fitPanel(concept.image, concept.outline, position, triangles, camera)]);
    panels.push(['parts as in the concept', view(scaled, byPart)], ['materials as in the concept', view(scaled, byMaterial)]);
  }
  for (const [name, yaw, pitch] of SIDES) panels.push([name, view(framedCamera(position, yaw, pitch), byMaterial)]);
  const across = 5, high = Math.ceil(panels.length / across) * (PANEL + 26), perColumn = Math.max(MOST_ROWS, Math.ceil(rows.length / Math.floor((across * PANEL) / COLUMN)));
  const out = blank(across * PANEL, high + 16 + (head.length + Math.min(perColumn, rows.length)) * ROW, [20, 24, 32]);
  panels.forEach(([title, image], k) => {
    const x = (k % across) * PANEL, y = Math.floor(k / across) * (PANEL + 26);
    paste(out, image, x, y + 26);
    text(out, x + 8, y + 8, title, 2, [255, 255, 255]);
  });
  head.forEach((line, k) => text(out, 8, high + 8 + k * ROW, line, 2, [255, 255, 255]));
  rows.forEach((line, k) => text(out, 8 + Math.floor(k / perColumn) * COLUMN, high + 8 + (head.length + (k % perColumn)) * ROW, line, 2, [220, 224, 232]));
  mkdirSync(join(file, '..'), { recursive: true });
  writePng(file, out);
  return file;
}
