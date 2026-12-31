import { spawnSync } from 'node:child_process';
import { createServer as createProbe } from 'node:net';
import { join } from 'node:path';
import { createServer } from 'vite';
import { bakedModels } from './pipeline/bake/server.js';
import { propsDesk } from './pages/props/server.js';
import { feedbackDesk } from './pages/feedback/server.js';
import { modelsDesk } from './pages/models/server.js';
import { studyDesk } from './pages/study/server.js';
import { motionGraphDesk } from './labs/motion-graph/server.js';
import { labDesk } from './labs/lab/server.js';
import { labsDesk } from './pages/shell/labs.mjs';
import { sceneDesk } from './pages/scene/server.js';
import { shellDesk } from './pages/shell/server.js';
import { DEV_SERVER, PROJECT, SHELL_PAGE, STUDIO, WATCH, oneStudioCopy, oneThree, projectPlugins, studioUrl } from './config.mjs';
import { flag, numberAs, readCommand } from './tools/cli.mjs';

const { port = DEV_SERVER.port, quiet, bake = true } = readCommand({
  name: 'dev',
  usage: `usage: studio dev [flags]\n  brings every baked file up to date (prepare in studio.config.mjs, then studio bake), then serves the start page and every page with live reload on http://${DEV_SERVER.host}:${DEV_SERVER.port}/`,
  flags: [
    flag('--no-bake', 'serves at once; a page says which baked file it misses', { key: 'bake', set: false }),
    flag('--port <n>', `the port in place of ${DEV_SERVER.port}`, { as: numberAs('takes a port', (n) => Number.isInteger(n) && n > 0) }),
    flag('--no-open', 'opens no browser', { key: 'quiet' }),
  ],
});

const START = `/${studioUrl(PROJECT)}${SHELL_PAGE}`;

const isFree = await new Promise((told) => {
  const probe = createProbe().once('error', () => told(false)).listen(port, DEV_SERVER.host, () => probe.close(() => told(true)));
});
if (!isFree) {
  console.error(`Port ${port} is taken, so nothing was started.\nIf this project's Studio is already open in another window, use it: http://${DEV_SERVER.host}:${port}${START}\nIf another program holds the port, close it, or give this project another port: "port" in studio.config.mjs.`);
  process.exit(1);
}

function baked(name, file, args, options = {}) {
  console.log(`\n> ${name}`);
  const { status, signal, error } = spawnSync(file, args, { cwd: PROJECT.root, env: { ...process.env, STUDIO_PROJECT: PROJECT.root }, stdio: 'inherit', ...options });
  if (signal === 'SIGINT') process.exit(130);
  if (status !== 0) console.error(`${name} FAILED (${error?.message ?? signal ?? `exit ${status}`}), the reason is above; the pages still open, and say what they miss`);
}

if (bake) {
  for (const one of PROJECT.config.prepare) baked(one.run ?? one, one.run ?? one, [], { shell: true });
  baked('studio bake', process.execPath, [join(STUDIO, 'pipeline', 'bake', 'bake.mjs')]);
}

const startPage = () => ({
  name: 'studio-start-page',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url === '/favicon.ico') {
        res.statusCode = 204;
        return res.end();
      }
      if (req.url !== '/') return next();
      res.statusCode = 302;
      res.setHeader('Location', START);
      res.end();
    });
  },
});

const server = await createServer({
  configFile: false,
  root: PROJECT.root,
  cacheDir: join(PROJECT.out, 'vite'),
  appType: 'mpa',
  optimizeDeps: { exclude: ['meshoptimizer'] },
  plugins: [startPage(), sceneDesk(),oneThree(PROJECT), oneStudioCopy(), bakedModels(), propsDesk(), feedbackDesk(), studyDesk(), modelsDesk(), motionGraphDesk(), labDesk(), labsDesk(), shellDesk(), ...(await projectPlugins())],
  server: { host: DEV_SERVER.host, port, strictPort: true, open: !quiet && process.stdout.isTTY ? START : false, fs: { allow: [PROJECT.root, STUDIO] }, watch: WATCH },
});
await server.listen();
server.printUrls();
