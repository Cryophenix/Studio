import { createServer as createNetServer } from 'node:net';
import { join } from 'node:path';
import { createServer } from 'vite';
import { propsDesk } from '../props/server.js';
import { modelLabDesk } from '../model-lab/server.js';
import { motionGraphDesk } from '../motion/graph/server.js';
import { labDesk } from '../lab/server.js';
import { PROJECT, STUDIO, oneStudioCopy, oneThree, projectPlugins } from '../config.mjs';
import { EDITS_ROUTE, EVERY_OWNER, moduleEdits } from './edits.mjs';
import { staticFolders } from './staticFiles.mjs';

const HOST = '127.0.0.1';

const freePort = () => new Promise((done, fail) => {
  const probe = createNetServer();
  probe.once('error', fail);
  probe.listen(0, HOST, () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});

const folderPages = () => ({
  name: 'studio-folder-pages',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const [path, query] = (req.url ?? '/').split(/\?(.*)/s);
      if (path.startsWith('/@fs/') && path.endsWith('/')) req.url = `${path}index.html${query ? `?${query}` : ''}`;
      next();
    });
  },
});

const editsSeen = () => ({
  name: 'studio-edits-seen',
  configureServer(server) {
    const editsSince = moduleEdits(server.moduleGraph, (file) => (file.split(/[\\/]/).includes('node_modules') ? EVERY_OWNER : ''));
    let edits = 0;
    const look = () => {
      if (editsSince().size) edits++;
      return edits;
    };
    server.middlewares.use((req, res, next) => {
      if (req.url === EDITS_ROUTE) {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ edits: look() }));
      }
      if (req.headers['sec-fetch-dest'] === 'document') look();
      next();
    });
  },
});

const server = await createServer({
  configFile: false,
  root: PROJECT.root,
  cacheDir: join(PROJECT.out, 'vite-tools'),
  appType: 'mpa',
  logLevel: 'warn',
  clearScreen: false,
  plugins: [editsSeen(), staticFolders(() => PROJECT.root), folderPages(), oneThree(PROJECT), oneStudioCopy(), propsDesk(), modelLabDesk(), motionGraphDesk(), labDesk(), ...(await projectPlugins())],
  server: { host: HOST, port: await freePort(), strictPort: false, hmr: false, fs: { allow: [PROJECT.root, STUDIO] }, watch: { ignored: [`${PROJECT.out}/**`, '**/node_modules/**'] }, headers: { 'Document-Policy': 'js-profiling' } },
});
await server.listen();
console.log(JSON.stringify({ port: server.httpServer.address().port, root: PROJECT.root, studio: STUDIO }));
const stop = async () => {
  await server.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('disconnect', stop);
