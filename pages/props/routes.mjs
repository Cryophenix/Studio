import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { writeJsonAtomic } from '../../tools/atomic.mjs';
import { storedObject, wholeFile as whole } from '../../tools/files.mjs';
import { readCatalogueFiles, regionsListing } from '../../engine/catalogue/files.mjs';
import { pictureFile, picturesListing } from './pictures.mjs';
import { placePictureFile, placesListing } from '../scenes/pictures.mjs';
import { WORDS } from '../../engine/models/regionWords.js';
import { writeVariant } from '../../engine/catalogue/variant.mjs';
import { changeCollection, readCollections } from '../../pipeline/collections.mjs';
import { statPrint } from '../../pipeline/bake/inputs.mjs';

const TYPES = { '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2' };
const LFS_TYPES = new Set(['.png', '.jpg', '.jpeg', '.webp', '.glb']);
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const MOST = 64 * 1024;
const BATCHES = join('props-pass', 'batches.json');
const TEXTURES = 'textures.json';
export const PROPOSALS = 'proposals';
const ROUTES = 'api/props/regions, variant, listing, collections, picture/<id>, places, place-picture/<camera path>, baked/<file> or file/<path under the content folder>';

export function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

const jsonIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.json')).sort() : []);
const modelsIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.glb')) : []);

function wholeFile(paths, relativePath) {
  const own = join(paths.content, relativePath), fromMain = join(paths.mainContent, relativePath);
  if (whole(own)) return own;
  if (!LFS_TYPES.has(extname(relativePath).toLowerCase())) return null;
  if (whole(fromMain)) return fromMain;
  return storedObject(own) ?? storedObject(fromMain);
}

function batchesListing(paths) {
  const file = join(paths.content, BATCHES);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).batches ?? [] : [];
}

export function proposalsListing(paths) {
  const folder = join(paths.content, PROPOSALS);
  return Object.fromEntries(modelsIn(folder).map((name) => [name.slice(0, -4), { file: `${PROPOSALS}/${name}`, modified: statSync(join(folder, name)).mtime.toISOString() }]));
}

function listing(paths) {
  const models = {};
  for (const name of new Set([...modelsIn(join(paths.mainContent, 'assets')), ...modelsIn(join(paths.content, 'assets'))])) {
    const file = wholeFile(paths, join('assets', name));
    if (!file) continue;
    const stat = statSync(file);
    models[name.slice(0, -4)] = { file: `assets/${name}`, bytes: stat.size, modified: stat.mtime.toISOString() };
  }
  return { scenes: jsonIn(join(paths.content, 'scenes')), ...readCatalogueFiles(paths.content), regions: regionsListing(paths.content), models, proposals: proposalsListing(paths), pictures: picturesListing(paths), batches: batchesListing(paths) };
}

function streamFile(res, file, type, cache) {
  res.statusCode = 200;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', cache);
  createReadStream(file).pipe(res);
}

function serveFile(res, paths, path) {
  const relativePath = normalize(decodeURIComponent(path));
  const type = TYPES[extname(relativePath).toLowerCase()];
  if (!join(paths.content, relativePath).startsWith(paths.content + sep) || !type) return reply(res, 400, { error: 'only images, models and JSON under the content folder' });
  const chosen = wholeFile(paths, relativePath);
  if (!chosen) return reply(res, 404, { error: `no file ${path} in the content folder` });
  streamFile(res, chosen, type, 'no-cache');
}

function texturesListing(paths, file) {
  const { materials = {}, ...listed } = JSON.parse(readFileSync(file, 'utf8'));
  const asBaked = ([picture, { source }]) => {
    const now = wholeFile(paths, join('materials', picture));
    return now && statPrint(now, source).print === source.print;
  };
  return { ...listed, materials: Object.fromEntries(Object.entries(materials).filter(asBaked)) };
}

function serveBaked(res, paths, path) {
  const file = join(paths.baked, normalize(decodeURIComponent(path)));
  const type = TYPES[extname(file).toLowerCase()];
  if (!file.startsWith(paths.baked + sep) || !type) return reply(res, 400, { error: 'only baked models, pictures and listings' });
  if (!existsSync(file)) return reply(res, 404, { error: `nothing baked as ${path}: studio bake` });
  if (file === join(paths.baked, TEXTURES)) return reply(res, 200, texturesListing(paths, file));
  streamFile(res, file, type, 'no-cache');
}

function servePicture(res, paths, id) {
  const file = pictureFile(paths, id);
  if (!file || !existsSync(file)) return reply(res, 404, { error: `no picture of ${id}: studio prop-pictures makes them` });
  streamFile(res, file, 'image/png', 'max-age=31536000, immutable');
}

function servePlacePicture(res, paths, path) {
  const file = placePictureFile(paths, path);
  if (!file || !existsSync(file)) return reply(res, 404, { error: `no picture of ${path}: studio scene-pictures makes them` });
  streamFile(res, file, 'image/png', 'max-age=31536000, immutable');
}

function bodyOf(req, then) {
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size <= MOST) chunks.push(chunk);
  });
  req.on('end', () => then(size > MOST ? null : Buffer.concat(chunks).toString('utf8')));
}

function regions(req, res, paths, id, readOnly) {
  if (!ID.test(id) || id.includes('..') || req.method !== 'POST') return reply(res, 400, { error: 'POST /api/props/regions?id=<asset id> with { "region": <number>, "material": <word> }' });
  if (readOnly) return reply(res, 403, { error: 'the shot service only reads: name regions through the dev server' });
  const file = join(paths.content, 'regions', `${id}.json`);
  if (!existsSync(file)) return reply(res, 404, { error: `no regions/${id}.json in the content folder: studio regions ${id}` });
  bodyOf(req, (text) => {
    try {
      const { region, material } = JSON.parse(text ?? 'null') ?? {};
      if (!WORDS.includes(material)) return reply(res, 400, { error: `material is one of ${WORDS.join(', ')}` });
      const written = JSON.parse(readFileSync(file, 'utf8'));
      if (!written.regions[region]) return reply(res, 400, { error: `${id} has regions 0 to ${written.regions.length - 1}` });
      written.regions[region].material = material;
      writeJsonAtomic(file, written);
      reply(res, 200, { saved: `regions/${id}.json`, region, material });
    } catch (error) {
      reply(res, 400, { error: error.message });
    }
  });
}

function variant(req, res, paths, readOnly) {
  if (req.method !== 'POST') return reply(res, 400, { error: 'POST /api/props/variant with { "id", "of", "swap", "colour" }' });
  if (readOnly) return reply(res, 403, { error: 'the shot service only reads: save variants through the dev server' });
  bodyOf(req, (text) => {
    try {
      const { id, ...made } = JSON.parse(text ?? 'null') ?? {};
      reply(res, 200, { saved: writeVariant(paths.content, id, made), id });
    } catch (error) {
      reply(res, 400, { error: error.message });
    }
  });
}

function collections(req, res, paths, readOnly) {
  if (req.method === 'GET') return reply(res, 200, readCollections(paths));
  if (req.method !== 'POST') return reply(res, 405, { error: 'GET or POST' });
  if (readOnly) return reply(res, 403, { error: 'collections are changed from the dev server or with the collection verb' });
  bodyOf(req, (body) => {
    try {
      reply(res, 200, changeCollection(paths, JSON.parse(body)));
    } catch (error) {
      reply(res, 400, { error: error.message });
    }
  });
}

export function answerProps(req, res, rest, { paths, readOnly = false, more = {}, listed = () => ({}) }) {
  const url = new URL(rest, 'http://localhost');
  try {
    if (url.pathname === '/variant') return variant(req, res, paths, readOnly);
    if (url.pathname === '/regions') return regions(req, res, paths, url.searchParams.get('id') ?? '', readOnly);
    if (url.pathname === '/collections') return collections(req, res, paths, readOnly);
    if (url.pathname === '/listing') return reply(res, 200, { ...listing(paths), ...listed() });
    if (url.pathname.startsWith('/file/')) return serveFile(res, paths, url.pathname.slice('/file/'.length));
    if (url.pathname.startsWith('/baked/')) return serveBaked(res, paths, url.pathname.slice('/baked/'.length));
    if (url.pathname.startsWith('/picture/')) return servePicture(res, paths, decodeURIComponent(url.pathname.slice('/picture/'.length)));
    if (url.pathname === '/places') return reply(res, 200, { ...placesListing(paths), ...listed() });
    if (url.pathname.startsWith('/place-picture/')) return servePlacePicture(res, paths, decodeURIComponent(url.pathname.slice('/place-picture/'.length)));
    if (more[url.pathname]) return more[url.pathname](req, res);
  } catch (error) {
    return reply(res, 500, { error: error.message });
  }
  reply(res, 404, { error: [ROUTES, ...Object.keys(more).map((path) => `api/props${path}`)].join(', ') });
}
