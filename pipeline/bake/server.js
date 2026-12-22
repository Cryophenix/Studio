import { fork } from 'node:child_process';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT } from '../../config.mjs';

const BAKED_EVENT = 'studio:baked';
const BAKE_SCRIPT = fileURLToPath(new URL('./bake.mjs', import.meta.url));
const WATCHED = ['catalogue', 'regions', 'composed', 'assets', 'kit/parts'].map((folder) => resolve(PROJECT.content, folder));
const SETTLES_MS = 3000;

export const bakedModels = () => ({
  name: 'studio-baked-models',
  configureServer(server) {
    const log = server.config.logger;
    let timer = null, baking = null, due = false;

    function start() {
      timer = null;
      if (baking) {
        due = true;
        return;
      }
      const began = Date.now(), child = fork(BAKE_SCRIPT, [], { silent: true, env: { ...process.env, STUDIO_PROJECT: PROJECT.root } });
      baking = child;
      let failed = '', said = '', remade = [];
      child.on('message', (message) => {
        said = message.said ?? '';
        remade = message.remade ?? [];
      });
      child.stdout.resume();
      child.stderr.on('data', (chunk) => { failed += chunk; });
      child.on('exit', (code) => {
        baking = null;
        const seconds = ((Date.now() - began) / 1000).toFixed(1);
        if (code !== 0) for (const line of failed.trim().split('\n').filter(Boolean)) log.error(`bake failed, ${line}`);
        else log.info(`bake: ${said} (${seconds} s)`);
        if (code === 0 && remade.length) server.ws.send({ type: 'custom', event: BAKED_EVENT });
        if (due) {
          due = false;
          start();
        }
      });
    }

    const ask = (delay) => {
      clearTimeout(timer);
      timer = setTimeout(start, delay);
    };

    server.watcher.add(WATCHED);
    server.watcher.on('all', (event, file) => {
      if (!['add', 'change', 'unlink'].includes(event)) return;
      const path = resolve(file);
      if (WATCHED.some((folder) => path.startsWith(folder + sep))) ask(SETTLES_MS);
    });
    ask(0);
  },
});
