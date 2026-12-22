import { freePort } from './browser.mjs';
import { join, relative, sep } from 'node:path';
import { createServer } from 'vite';
import { propsDesk } from '../pages/props/server.js';
import { modelsDesk } from '../pages/models/server.js';
import { motionGraphDesk } from '../labs/motion-graph/server.js';
import { labDesk } from '../labs/lab/server.js';
import { PROJECT, STUDIO, oneStudioCopy, oneThree, projectPlugins } from '../config.mjs';
import { EVERY_OWNER, forgetFiles, forgetOwned, moduleEdits } from './edits.mjs';
import { HOT_ROUTE, HOT_SERVER, hotUpdates } from './hot.mjs';
import { staticFolders } from './staticFiles.mjs';

const HOST = '127.0.0.1';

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

const ownerOf = (file) => (file.split(/[\\/]/).includes('node_modules') ? EVERY_OWNER : '');
const named = (file) => relative(PROJECT.root, file).split(sep).join('/');

const hotRoute = () => ({
  name: 'studio-hot-route',
  configureServer(server) {
    const editsSince = moduleEdits(server.moduleGraph, ownerOf);
    const hot = hotUpdates(server);
    const pages = new Map();
    const look = () => {
      const { files, grown } = editsSince();
      forgetFiles(server.moduleGraph, files.keys());
      for (const page of pages.values()) {
        for (const [file, owner] of files) {
          if (owner === EVERY_OWNER) page.reload ||= `${named(file)} is shared code`;
          else page.edited.add(file);
        }
        for (const [, folder] of grown) page.reload ||= `files were added to or removed from ${named(folder) || 'its root'}`;
      }
      for (const [owner] of grown) forgetOwned(server.moduleGraph, ownerOf, owner);
    };
    const answer = async (asked) => {
      look();
      const page = pages.get(asked.page);
      if (asked.reset || !page) {
        pages.set(asked.page, { edited: new Set(), reload: '' });
        return asked.reset ? {} : { reload: 'the page server did not know this page' };
      }
      if (asked.again) {
        for (const file of asked.again) page.edited.add(file);
        return {};
      }
      const files = [...page.edited], why = page.reload;
      page.edited.clear();
      page.reload = '';
      if (why) return { reload: why };
      if (!files.length) return {};
      const found = await hot(files, named);
      if (found.broken) for (const file of files) page.edited.add(file);
      return found;
    };
    server.middlewares.use((req, res, next) => {
      if (req.url === HOT_ROUTE && req.method === 'POST') {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', async () => {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(await answer(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')).catch((error) => ({ reload: `the page server failed to update: ${error.message}` }))));
        });
        return;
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
  optimizeDeps: { noDiscovery: true, include: [] },
  plugins: [hotRoute(), staticFolders(() => PROJECT.root), folderPages(), oneThree(PROJECT), oneStudioCopy(), propsDesk(), modelsDesk(), motionGraphDesk(), labDesk(), ...(await projectPlugins())],
  server: { host: HOST, port: await freePort(), strictPort: false, ...HOT_SERVER, fs: { allow: [PROJECT.root, STUDIO] }, watch: { ignored: [`${PROJECT.out}/**`, '**/node_modules/**'] }, headers: { 'Document-Policy': 'js-profiling' } },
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
