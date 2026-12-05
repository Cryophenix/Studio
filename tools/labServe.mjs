import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { bakedModels } from '../pipeline/bake/server.js';
import { propsDesk } from '../pages/props/server.js';
import { feedbackDesk } from '../pages/feedback/server.js';
import { PROJECT, STUDIO, inProject, oneStudioCopy, oneThree, projectPlugins } from '../config.mjs';
import { readCommand } from './cli.mjs';

const DESK = 'server.js';

const { args: [name] } = readCommand({
  name: 'lab serve',
  usage: 'usage: studio lab serve <name>\n  serves one lab of <content>/labs/ from a server of its own, on the port given as PORT: the Studio code, the project modules and the lab\'s own server.js, nothing else running',
  check: (options) => {
    if (options.args.length !== 1) throw new Error('takes the name of one lab');
    return options;
  },
});

const folder = join(PROJECT.content, 'labs', name);
if (!existsSync(folder)) throw new Error(`no lab ${name} in ${inProject(PROJECT, join(PROJECT.content, 'labs'))}`);
const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port <= 0) throw new Error('lab serve needs the port as PORT');
const home = `/${inProject(PROJECT, folder)}/`;
const ownDesk = resolve(folder, DESK);
const listed = PROJECT.desks.map((desk) => resolve(desk)).includes(ownDesk);

const goHome = () => ({
  name: 'studio-lab-home',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url !== '/') return next();
      res.statusCode = 302;
      res.setHeader('Location', home);
      res.end();
    });
  },
});

const server = await createServer({
  configFile: false,
  root: PROJECT.root,
  cacheDir: join(PROJECT.out, 'vite-labs', name),
  appType: 'mpa',
  optimizeDeps: { entries: [`${home.slice(1)}**/*.html`] },
  plugins: [goHome(), oneThree(PROJECT), oneStudioCopy(), bakedModels(), propsDesk(), feedbackDesk(), ...(await projectPlugins()), ...(existsSync(ownDesk) && !listed ? [(await import(pathToFileURL(ownDesk).href)).default()] : [])],
  server: { host: process.env.HOST ?? '127.0.0.1', port, strictPort: true, fs: { allow: [PROJECT.root, STUDIO] }, watch: { ignored: [`${PROJECT.out}/**`] } },
});
await server.listen();
console.log(`lab ${name} on ${server.resolvedUrls.local[0]}`);
