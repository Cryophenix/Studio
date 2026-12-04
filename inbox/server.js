import { addNote } from './entries.mjs';

const ROUTE = '/api/inbox';
const MOST = 16 * 1024 * 1024;

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function take(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: `POST ${ROUTE} with { "text", "picture", ...what the page knows }` });
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size <= MOST) chunks.push(chunk);
  });
  req.on('end', () => {
    if (size > MOST) return reply(res, 413, { error: 'the picture is too large' });
    try {
      reply(res, 200, addNote(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
    } catch (error) {
      reply(res, 400, { error: error.message });
    }
  });
}

export const inboxDesk = () => ({
  name: 'studio-inbox',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use(ROUTE, take);
  },
});
