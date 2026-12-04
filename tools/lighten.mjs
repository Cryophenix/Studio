import { readFileSync, writeFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { decodePng, encodePng, fit } from './png.mjs';

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const JPEG_QUALITY = 92;
const PNG_MAGIC = 0x89504e47;
const WEBP = 'EXT_texture_webp';

const padded = (bytes, fill) => {
  const rest = (4 - (bytes.length % 4)) % 4;
  return rest ? Buffer.concat([bytes, Buffer.alloc(rest, fill)]) : bytes;
};

function chunksOf(bytes) {
  if (bytes.readUInt32LE(0) !== GLB_MAGIC) throw new Error('not a GLB file');
  const jsonLength = bytes.readUInt32LE(12);
  if (bytes.readUInt32LE(16) !== JSON_CHUNK) throw new Error('the GLB does not start with its JSON chunk');
  const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
  const binAt = 20 + jsonLength;
  const bin = binAt < bytes.length && bytes.readUInt32LE(binAt + 4) === BIN_CHUNK ? bytes.subarray(binAt + 8, binAt + 8 + bytes.readUInt32LE(binAt)) : Buffer.alloc(0);
  return { gltf, bin };
}

function decoded(bytes) {
  if (bytes.readUInt32BE(0) === PNG_MAGIC) return { ...decodePng(bytes), mime: 'image/png' };
  const { width, height, data } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
  return { width, height, pixels: data, mime: 'image/jpeg' };
}

function encoded(image, mime, quality) {
  if (mime === 'image/png') return encodePng(image);
  return Buffer.from(jpeg.encode({ width: image.width, height: image.height, data: Buffer.from(image.pixels) }, quality).data);
}

const isWebp = (bytes) => bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP';

async function webpOnPage(page, bytes) {
  const url = await page.evaluate(async (source) => {
    const picture = new Image();
    picture.src = source;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = picture.naturalWidth;
    canvas.height = picture.naturalHeight;
    canvas.getContext('2d').drawImage(picture, 0, 0);
    return canvas.toDataURL('image/png');
  }, `data:image/webp;base64,${bytes.toString('base64')}`);
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

async function webpAsPng(bytes) {
  const { launchBrowser } = await import('./browser.mjs');
  const browser = await launchBrowser();
  try {
    return await webpOnPage(await browser.newPage(), bytes);
  } finally {
    await browser.close();
  }
}

export const pictureAsPng = async (bytes) => (isWebp(bytes) ? webpAsPng(bytes) : encodePng(decoded(bytes)));

export async function decodePicture(bytes, page = null) {
  if (!isWebp(bytes)) return decoded(bytes);
  return decodePng(page ? await webpOnPage(page, bytes) : await webpAsPng(bytes));
}

export const readPicture = (path) => decodePicture(readFileSync(path));

const isOpaque = (picture) => picture.pixels.every((value, k) => k % 4 !== 3 || value === 255);

function lessWebp(gltf) {
  const webp = new Set((gltf.images ?? []).flatMap((image, k) => (image.mimeType === 'image/webp' ? [k] : [])));
  for (const texture of gltf.textures ?? []) {
    const source = texture.extensions?.[WEBP]?.source;
    if (source === undefined || webp.has(source)) continue;
    texture.source = source;
    delete texture.extensions[WEBP];
    if (!Object.keys(texture.extensions).length) delete texture.extensions;
  }
  if ((gltf.textures ?? []).some((texture) => texture.extensions?.[WEBP])) return;
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    if (!gltf[key]) continue;
    gltf[key] = gltf[key].filter((name) => name !== WEBP);
    if (!gltf[key].length) delete gltf[key];
  }
}

export async function lighten(from, to, most, { quality = JPEG_QUALITY, opaqueAsJpeg = false } = {}) {
  const { gltf, bin } = chunksOf(readFileSync(from));
  const smaller = new Map();
  for (const image of gltf.images ?? []) {
    if (image.bufferView === undefined) continue;
    const view = gltf.bufferViews[image.bufferView];
    const picture = await decodePicture(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
    const largest = Math.max(picture.width, picture.height);
    if (largest <= most && !opaqueAsJpeg) continue;
    const scale = Math.min(1, most / largest);
    const fitted = scale < 1 ? fit(picture, Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale))) : picture;
    const mime = (opaqueAsJpeg ? isOpaque(fitted) : picture.mime === 'image/jpeg') ? 'image/jpeg' : 'image/png';
    smaller.set(image.bufferView, encoded(fitted, mime, quality));
    image.mimeType = mime;
  }
  lessWebp(gltf);
  const parts = [];
  let at = 0;
  gltf.bufferViews = (gltf.bufferViews ?? []).map((view, index) => {
    const bytes = smaller.get(index) ?? bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const part = padded(Buffer.from(bytes), 0);
    parts.push(part);
    const moved = { ...view, byteOffset: at, byteLength: bytes.length };
    at += part.length;
    return moved;
  });
  const body = Buffer.concat(parts);
  if (gltf.buffers?.length) gltf.buffers = [{ ...gltf.buffers[0], byteLength: body.length }];
  const json = padded(Buffer.from(JSON.stringify(gltf), 'utf8'), 0x20);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + (body.length ? 8 + body.length : 0), 8);
  const chunk = (length, kind) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(length, 0);
    head.writeUInt32LE(kind, 4);
    return head;
  };
  writeFileSync(to, Buffer.concat([header, chunk(json.length, JSON_CHUNK), json, ...(body.length ? [chunk(body.length, BIN_CHUNK), body] : [])]));
  return { pictures: smaller.size };
}
