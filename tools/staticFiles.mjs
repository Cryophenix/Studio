import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const STATIC_VIEW = 'static:';
export const FILE_VIEW = 'file:';
export const STATIC_READY = 'document.readyState === "complete"';
const ROUTE = '@static/';
const ROOT_FOLDER = '~';
const HOST = '127.0.0.1';
const TEXT = ';charset=utf-8';
const TYPES = {
  '.html': `text/html${TEXT}`, '.htm': `text/html${TEXT}`, '.js': `text/javascript${TEXT}`, '.mjs': `text/javascript${TEXT}`, '.css': `text/css${TEXT}`, '.json': `application/json${TEXT}`, '.map': `application/json${TEXT}`,
  '.webmanifest': `application/manifest+json${TEXT}`, '.xml': `application/xml${TEXT}`, '.txt': `text/plain${TEXT}`, '.csv': `text/csv${TEXT}`,
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon', '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

export const isStaticView = (spec) => spec.startsWith(STATIC_VIEW) || spec.startsWith(FILE_VIEW);

const siteRootOf = (root, file) => {
  let site = dirname(file);
  for (let folder = site; folder !== '.'; folder = dirname(folder)) if (existsSync(join(root, folder, 'index.html'))) site = folder;
  return site;
};

export function staticView(spec, root) {
  const fileOnly = spec.startsWith(FILE_VIEW);
  const address = spec.slice(fileOnly ? FILE_VIEW.length : STATIC_VIEW.length);
  const [beforeHash, hash = ''] = address.split(/#(.*)/s);
  const [where, query = ''] = beforeHash.split(/\?(.*)/s);
  const cleaned = where.replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/+$/, '');
  if (!cleaned || isAbsolute(where) || cleaned.split('/').includes('..')) throw new Error(`${spec}: give a path inside the project, such as ${fileOnly ? 'file:docs/plan.svg' : 'static:dist or static:dist/about.html'}`);
  const found = statSync(join(root, cleaned), { throwIfNoEntry: false });
  if (!found) throw new Error(`${spec}: no ${cleaned} in ${root}`);
  const folder = found.isDirectory() ? cleaned : fileOnly ? dirname(cleaned) : siteRootOf(root, cleaned);
  const page = found.isDirectory() ? '' : relative(folder, cleaned).split(sep).join('/');
  return { name: cleaned, path: `${ROUTE}${folder === '.' ? ROOT_FOLDER : encodeURIComponent(folder)}/${page}`, query, hash, interface: true };
}

const rangeOf = (asked, size) => {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(asked ?? '') ?? [];
  if (first === undefined || (first === '' && last === '')) return null;
  const start = first === '' ? Math.max(0, size - Number(last)) : Number(first);
  const end = first === '' || last === '' ? size - 1 : Math.min(Number(last), size - 1);
  return start <= end ? { start, end } : { start: size, end: size - 1 };
};

function serveFolder(folder) {
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    let asked;
    try {
      asked = decodeURIComponent(new URL(req.url ?? '/', 'http://site').pathname);
    } catch {
      res.statusCode = 400;
      return res.end();
    }
    let file = resolve(folder, `.${asked}`);
    if (relative(folder, file).startsWith('..')) {
      res.statusCode = 403;
      return res.end();
    }
    let found = statSync(file, { throwIfNoEntry: false });
    if (found?.isDirectory()) {
      file = join(file, 'index.html');
      found = statSync(file, { throwIfNoEntry: false });
    }
    if (!found?.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end(`no ${asked} in ${folder}`);
    }
    res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
    sendInRanges(req, res, file, found);
  });
}

export function sendInRanges(req, res, file, found = statSync(file)) {
  const range = rangeOf(req.headers.range, found.size);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Last-Modified', found.mtime.toUTCString());
  if (range && range.start >= found.size) {
    res.writeHead(416, { 'Content-Range': `bytes */${found.size}`, 'Content-Length': 0 });
    return res.end();
  }
  const { start, end } = range ?? { start: 0, end: found.size - 1 };
  res.writeHead(range ? 206 : 200, { 'Content-Length': end - start + 1, ...(range ? { 'Content-Range': `bytes ${start}-${end}/${found.size}` } : {}) });
  if (req.method === 'HEAD' || end < start) return res.end();
  const stream = createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

export function staticFolders(rootOf) {
  const servers = new Map();
  const portOf = async (folder) => {
    if (!servers.has(folder)) {
      const server = serveFolder(folder);
      servers.set(folder, new Promise((done) => server.listen(0, HOST, () => done(server.address().port))));
    }
    return servers.get(folder);
  };
  return {
    name: 'studio-static-folders',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? '/', at = url.indexOf(`/${ROUTE}`);
        if (at < 0) return next();
        const [name, ...rest] = url.slice(at + ROUTE.length + 1).split('/');
        const root = rootOf(decodeURIComponent(url.slice(1, at)));
        const folder = name === ROOT_FOLDER ? root : resolve(root, decodeURIComponent(name));
        if (relative(root, folder).startsWith('..') || !existsSync(folder)) {
          res.statusCode = 404;
          return res.end(`no folder ${decodeURIComponent(name)} in ${root}`);
        }
        res.statusCode = 302;
        res.setHeader('Location', `http://${HOST}:${await portOf(folder)}/${rest.join('/')}`);
        res.end();
      });
    },
  };
}
