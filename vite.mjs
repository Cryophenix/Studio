import { spawnSync } from 'node:child_process';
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
import { DEV_SERVER, PROJECT, SHELL_PAGE, STUDIO, oneStudioCopy, oneThree, projectPlugins, studioUrl } from './config.mjs';
import { flag, readCommand } from './tools/cli.mjs';

const { bake = true } = readCommand({
  name: 'dev',
  usage: `usage: studio dev [flags]\n  brings every baked file up to date (prepare in studio.config.mjs, then studio bake), then serves the start page and every page with live reload on http://${DEV_SERVER.host}:${DEV_SERVER.port}/`,
  flags: [flag('--no-bake', 'serves at once; a page says which baked file it misses', { key: 'bake', set: false })],
});

const START = `/${studioUrl(PROJECT)}${SHELL_PAGE}`;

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
  plugins: [startPage(), oneThree(PROJECT), oneStudioCopy(), bakedModels(), propsDesk(), feedbackDesk(), studyDesk(), modelsDesk(), motionGraphDesk(), labDesk(), labsDesk(), ...(await projectPlugins())],
  server: { ...DEV_SERVER, open: START, fs: { allow: [PROJECT.root, STUDIO] }, watch: { ignored: [`${PROJECT.out}/**`] } },
});
await server.listen();
server.printUrls();
