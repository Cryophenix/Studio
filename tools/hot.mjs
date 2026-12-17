import { existsSync, readFileSync } from 'node:fs';
import { parseAst } from 'vite';

export const HOT_ROUTE = '/@studio-hot';
export const HOT_TAKEN = '[vite] connected.';
export const HOT_SERVER = { hmr: { overlay: false } };

const PARSED_AS_WRITTEN = /\.[cm]?js$/;
const keyOf = (update) => `${update.type} ${update.path} ${update.acceptedPath}`;
const firstLine = (text) => String(text).split('\n')[0];

function placeIn(source, pos) {
  const before = source.slice(0, pos);
  return `${before.split('\n').length}:${pos - before.lastIndexOf('\n')}`;
}

async function brokenEdit(client, files, named) {
  for (const file of files) {
    const modules = [...(client.moduleGraph.getModulesByFile(file) ?? [])];
    if (!modules.length || !existsSync(file)) continue;
    if (PARSED_AS_WRITTEN.test(file)) {
      const source = readFileSync(file, 'utf8');
      try {
        parseAst(source);
      } catch (error) {
        const [, words = firstLine(error.message)] = String(error.message).split('\n');
        return `${named(file)}:${placeIn(source, error.pos ?? 0)}: ${words}`;
      }
    }
    for (const module of modules) {
      try {
        await client.transformRequest(module.url);
      } catch (error) {
        return `${named(error.loc?.file ?? file)}${error.loc ? `:${error.loc.line}:${error.loc.column + 1}` : ''}: ${firstLine(error.message)}`;
      }
    }
  }
  return '';
}

export function hotUpdates(server) {
  const client = server.environments.client;
  let caught = null;
  client.hot.send = (payload, data) => {
    caught?.push(typeof payload === 'string' ? { type: 'custom', event: payload, data } : payload);
  };
  return async (files, named) => {
    const broken = await brokenEdit(client, files, named);
    if (broken) return { broken: `the edit does not build: ${broken}`, files };
    const sent = [];
    caught = sent;
    try {
      await Promise.all(files.flatMap((file) => [...(client.moduleGraph.getModulesByFile(file) ?? [])].map((module) => client.reloadModule(module))));
    } finally {
      caught = null;
    }
    const reload = sent.find((payload) => payload.type === 'full-reload');
    if (reload) return { reload: `${named(reload.triggeredBy)} belongs to no part` };
    const failed = sent.find((payload) => payload.type === 'error');
    if (failed) return { reload: `Vite could not update ${files.map(named).join(', ')}: ${failed.err?.message ?? 'no message'}` };
    const updates = [...new Map(sent.flatMap((payload) => (payload.type === 'update' ? payload.updates : [])).map((update) => [keyOf(update), update])).values()];
    if (!updates.length) return { reload: `${files.map(named).join(', ')} reached no part of the page` };
    return { updates, edited: files.map(named), files };
  };
}
