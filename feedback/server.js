import { sep } from 'node:path';
import { addNote } from './entries.mjs';
import { PROJECT, studioUrl } from '../config.mjs';

const ROUTE = '/api/inbox';
const MOST = 16 * 1024 * 1024;
const TOOL = `/${studioUrl(PROJECT)}feedback/note.js`;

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

const keyboardTaken = Object.entries(PROJECT.config.pages).filter(([, page]) => page.notes === false && page.folder).map(([name]) => PROJECT.pageFolders[name]);
const takesNotes = (file) => !keyboardTaken.some((folder) => file.startsWith(`${folder}${sep}`));

export const feedbackDesk = () => ({
  name: 'studio-feedback',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use(ROUTE, take);
  },
  transformIndexHtml(html, { filename }) {
    return takesNotes(filename) ? [{ tag: 'script', attrs: { type: 'module', src: TOOL }, injectTo: 'head' }] : [];
  },
});
