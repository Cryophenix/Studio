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
import { shellDesk } from './pages/shell/server.js';
import { DEV_SERVER, PROJECT, SHELL_PAGE, STUDIO, oneStudioCopy, oneThree, projectPlugins, studioUrl } from './config.mjs';
import { readCommand } from './tools/cli.mjs';

readCommand({ name: 'dev', usage: `usage: studio dev\n  the dev server on http://${DEV_SERVER.host}:${DEV_SERVER.port}/: the start page and every page with live reload, the desks of the Studio and of the project` });

const START = `/${studioUrl(PROJECT)}${SHELL_PAGE}`;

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
  plugins: [startPage(), oneThree(PROJECT), oneStudioCopy(), bakedModels(), propsDesk(), feedbackDesk(), studyDesk(), modelsDesk(), motionGraphDesk(), labDesk(), labsDesk(), shellDesk(), ...(await projectPlugins())],
  server: { ...DEV_SERVER, open: process.stdout.isTTY ? START : false, fs: { allow: [PROJECT.root, STUDIO] }, watch: { ignored: [`${PROJECT.out}/**`, `${PROJECT.root}/.claude/worktrees/**`] } },
});
await server.listen();
server.printUrls();
