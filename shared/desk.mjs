import { resolve, sep } from 'node:path';

const MOST = 64 * 1024 * 1024;

export function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function bytesOf(req) {
  return new Promise((done, fail) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MOST) chunks.push(chunk);
    });
    req.on('end', () => (size > MOST ? fail(new Error('the request is too large')) : done(Buffer.concat(chunks))));
    req.on('error', fail);
  });
}

export const jsonOf = async (req) => JSON.parse((await bytesOf(req)).toString('utf8'));

export function inside(folder, path) {
  const file = resolve(folder, path ?? '');
  if (file !== folder && !file.startsWith(`${folder}${sep}`)) throw new Error(`${path} is outside ${folder}`);
  return file;
}

export function desk(name, route, handle) {
  return () => ({
    name,
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(route, async (req, res) => {
        try {
          await handle(req, res, new URL(req.url, 'http://studio'), server);
        } catch (error) {
          reply(res, 400, { error: String(error.message ?? error) });
        }
      });
    },
  });
}
