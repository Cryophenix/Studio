import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { writeJsonAtomic } from '../tools/atomic.mjs';
import { storedObject, wholeFile as whole } from '../tools/files.mjs';
import { readCatalogueFiles, regionsListing } from '../catalogue/files.mjs';
import { pictureFile, picturesListing } from './pictures.mjs';
import { WORDS } from '../models/regionWords.js';

const TYPES = { '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
const LFS_TYPES = new Set(['.png', '.jpg', '.jpeg', '.webp', '.glb']);
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const MOST = 64 * 1024;
const BATCHES = join('labs', 'props-pass', 'batches.json');
const ROUTES = 'api/props/regions, listing, picture/<id> or file/<path under design>';

export function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

const jsonIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.json')).sort() : []);
const modelsIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.glb')) : []);

function wholeFile(design, mainDesign, relativePath) {
  const own = join(design, relativePath), fromMain = join(mainDesign, relativePath);
  if (whole(own)) return own;
  if (!LFS_TYPES.has(extname(relativePath).toLowerCase())) return null;
  if (whole(fromMain)) return fromMain;
  return storedObject(own) ?? storedObject(fromMain);
}

function batchesListing(design) {
  const file = join(design, BATCHES);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).batches ?? [] : [];
}

function listing(design, mainDesign) {
  const models = {};
  for (const name of new Set([...modelsIn(join(mainDesign, 'assets')), ...modelsIn(join(design, 'assets'))])) {
    const file = wholeFile(design, mainDesign, join('assets', name));
    if (!file) continue;
    const stat = statSync(file);
    models[name.slice(0, -4)] = { file: `assets/${name}`, bytes: stat.size, modified: stat.mtime.toISOString() };
  }
  return { scenes: jsonIn(join(design, 'scenes')), ...readCatalogueFiles(design), regions: regionsListing(design), models, pictures: picturesListing(design), batches: batchesListing(design) };
}

function serveFile(res, design, mainDesign, path) {
  const relativePath = normalize(decodeURIComponent(path));
  const type = TYPES[extname(relativePath).toLowerCase()];
  if (!join(design, relativePath).startsWith(design + sep) || !type) return reply(res, 400, { error: 'only images, models and JSON under design/' });
  const chosen = wholeFile(design, mainDesign, relativePath);
  if (!chosen) return reply(res, 404, { error: `no file design/${path}` });
  res.statusCode = 200;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-cache');
  createReadStream(chosen).pipe(res);
}

function servePicture(res, design, id) {
  const file = pictureFile(design, id);
  if (!file || !existsSync(file)) return reply(res, 404, { error: `no picture of ${id}: pnpm prop-pictures makes them` });
  res.statusCode = 200;
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'max-age=31536000, immutable');
  createReadStream(file).pipe(res);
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

function regions(req, res, design, id, readOnly) {
  if (!ID.test(id) || id.includes('..') || req.method !== 'POST') return reply(res, 400, { error: 'POST /api/props/regions?id=<asset id> with { "region": <number>, "material": <word> }' });
  if (readOnly) return reply(res, 403, { error: 'the shot service only reads: name regions through the dev server' });
  const file = join(design, 'regions', `${id}.json`);
  if (!existsSync(file)) return reply(res, 404, { error: `no design/regions/${id}.json: pnpm regions -- ${id}` });
  bodyOf(req, (text) => {
    try {
      const { region, material } = JSON.parse(text ?? 'null') ?? {};
      if (!WORDS.includes(material)) return reply(res, 400, { error: `material is one of ${WORDS.join(', ')}` });
      const written = JSON.parse(readFileSync(file, 'utf8'));
      if (!written.regions[region]) return reply(res, 400, { error: `${id} has regions 0 to ${written.regions.length - 1}` });
      written.regions[region].material = material;
      writeJsonAtomic(file, written);
      reply(res, 200, { saved: `design/regions/${id}.json`, region, material });
    } catch (error) {
      reply(res, 400, { error: error.message });
    }
  });
}

export function answerProps(req, res, rest, { design, mainDesign = design, readOnly = false, more = {}, listed = () => ({}) }) {
  const url = new URL(rest, 'http://localhost');
  try {
    if (url.pathname === '/regions') return regions(req, res, design, url.searchParams.get('id') ?? '', readOnly);
    if (url.pathname === '/listing') return reply(res, 200, { ...listing(design, mainDesign), ...listed() });
    if (url.pathname.startsWith('/file/')) return serveFile(res, design, mainDesign, url.pathname.slice('/file/'.length));
    if (url.pathname.startsWith('/picture/')) return servePicture(res, design, decodeURIComponent(url.pathname.slice('/picture/'.length)));
    if (more[url.pathname]) return more[url.pathname](req, res);
  } catch (error) {
    return reply(res, 500, { error: error.message });
  }
  reply(res, 404, { error: [ROUTES, ...Object.keys(more).map((path) => `api/props${path}`)].join(', ') });
}
