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
    let timer = null, baking = false, due = false;

    function bake() {
      due = baking;
      if (baking) return;
      baking = true;
      const child = fork(BAKE_SCRIPT, [], { silent: true, env: { ...process.env, STUDIO_PROJECT: PROJECT.root } });
      let failed = '', result = {};
      child.on('message', (message) => { result = message; });
      child.stdout.resume();
      child.stderr.on('data', (chunk) => { failed += chunk; });
      child.on('exit', (code) => {
        baking = false;
        if (code !== 0) log.error(`bake failed: ${failed.trim() || `exit ${code}`}`);
        else log.info(`bake: ${result.said ?? ''}`);
        if (code !== 0 || result.remade?.length) server.ws.send({ type: 'custom', event: BAKED_EVENT, data: { remade: result.remade ?? [], failed: code === 0 ? '' : failed.trim() } });
        if (due) bake();
      });
    }

    server.watcher.add(WATCHED);
    server.watcher.on('all', (event, file) => {
      if (!['add', 'change', 'unlink'].includes(event) || !WATCHED.some((folder) => resolve(file).startsWith(folder + sep))) return;
      clearTimeout(timer);
      timer = setTimeout(bake, SETTLES_MS);
    });
  },
});
