import { RELOAD } from '../../engine/shared/steps.js';
import { PROJECT, inProject, studioUrl } from '../../config.mjs';

const HELD = `/${studioUrl(PROJECT)}pages/shell/held.js`;
const PAGES = Object.entries(PROJECT.pageFolders).map(([name, folder]) => [`/${inProject(PROJECT, folder)}/`, `/${name}/`]);
const MODULE_SCRIPT = /<script\b(?=[^>]*\btype=["']?module)[^>]*\bsrc=["']([^"']+)["']/g;
const bare = (url) => url.split('?')[0];
const addressesOf = (url) => [url, ...PAGES.filter(([folder]) => url.startsWith(folder)).map(([folder, name]) => name + url.slice(folder.length))];

function reachedFrom(graph, file, entries) {
  const reached = new Set(), waiting = [...(graph.getModulesByFile(file) ?? [])];
  while (waiting.length) {
    const module = waiting.pop();
    if (reached.has(module)) continue;
    reached.add(module);
    waiting.push(...module.importers);
  }
  const modules = [...reached].map(({ url, importers }) => ({ addresses: addressesOf(bare(url)), top: !importers.size }));
  const placed = modules.length && modules.every(({ addresses, top }) => !top || addresses.some((address) => entries.has(address)));
  return placed ? modules.flatMap(({ addresses }) => addresses) : undefined;
}

export function shellDesk() {
  const entries = new Set();
  return {
    name: 'studio-shell',
    apply: 'serve',
    transformIndexHtml: {
      order: 'post',
      handler(html, { path }) {
        for (const [, src] of html.matchAll(MODULE_SCRIPT)) entries.add(new URL(src, `http://studio${path}`).pathname);
        return [{ tag: 'script', attrs: { type: 'module', src: HELD }, injectTo: 'head-prepend' }];
      },
    },
    configureServer({ environments: { client } }) {
      const send = client.hot.send.bind(client.hot);
      const scoped = (payload) => {
        const reached = payload?.type === 'full-reload' && payload.triggeredBy && reachedFrom(client.moduleGraph, payload.triggeredBy, entries);
        return reached ? { type: 'custom', event: RELOAD, data: { reached } } : payload;
      };
      client.hot.send = (payload, ...rest) => send(typeof payload === 'string' ? payload : scoped(payload), ...rest);
    },
  };
}
