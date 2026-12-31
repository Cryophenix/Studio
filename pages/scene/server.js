import { readFileSync } from 'node:fs';
import { PROJECT, studioUrl } from '../../config.mjs';
import { NOTE_TOOL } from '../feedback/server.js';

const PAGE = `/${studioUrl(PROJECT)}pages/scene/`;
const FILE = new URL('./index.html', import.meta.url);

export const sceneDesk = () => ({
  name: 'studio-scene-page',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url.split('?')[0] !== PAGE) return next();
      res.setHeader('Content-Type', 'text/html;charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(readFileSync(FILE, 'utf8').replace('</body>', `<script type="module" src="${NOTE_TOOL}"></script>\n</body>`));
    });
  },
});
