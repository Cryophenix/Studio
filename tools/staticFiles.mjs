import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';

export const STATIC_VIEW = 'static:';
export const FILE_VIEW = 'file:';
export const STATIC_READY = 'document.readyState === "complete"';
const ROUTE = '@static/';
const ROOT_FOLDER = '~';
const HOST = '127.0.0.1';
const TYPES = {
  '.html': 'text/html', '.htm': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.ktx2': 'image/ktx2',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.txt': 'text/plain',
};

export const isStaticView = (spec) => spec.startsWith(STATIC_VIEW) || spec.startsWith(FILE_VIEW);

export function staticView(spec) {
  const fileOnly = spec.startsWith(FILE_VIEW);
  const address = spec.slice(fileOnly ? FILE_VIEW.length : STATIC_VIEW.length);
  const [beforeHash, hash = ''] = address.split(/#(.*)/s);
  const [where, query = ''] = beforeHash.split(/\?(.*)/s);
  const cleaned = where.replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/+$/, '');
  if (!cleaned || isAbsolute(where) || cleaned.split('/').includes('..')) throw new Error(`${spec}: give a path inside the project, such as ${fileOnly ? 'file:docs/plan.svg' : 'static:dist or static:dist/about.html'}`);
  const [folder, page] = fileOnly ? [dirname(cleaned), basename(cleaned)] : [cleaned.split('/')[0], cleaned.split('/').slice(1).join('/')];
  return { name: cleaned, path: `${ROUTE}${folder === '.' ? ROOT_FOLDER : encodeURIComponent(folder)}/${page}`, query, hash, interface: true };
}

function serveFolder(folder) {
  return createServer((req, res) => {
    const asked = decodeURIComponent((req.url ?? '/').split(/[?#]/)[0]);
    let file = resolve(folder, `.${asked}`);
    if (relative(folder, file).startsWith('..')) {
      res.statusCode = 403;
      return res.end();
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      res.statusCode = 404;
      return res.end(`no ${asked} in ${folder}`);
    }
    res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    createReadStream(file).pipe(res);
  });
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
