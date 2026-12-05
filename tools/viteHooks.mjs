import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VIRTUAL = 'virtual:studio-';
const SCHEME = 'studio-virtual:';
let plugin = null;

const pluginOf = async () => {
  plugin ??= (await import('../config.mjs')).projectModules();
  return plugin;
};

export async function resolve(specifier, context, next) {
  if (!specifier.startsWith(VIRTUAL)) return next(specifier, context);
  const id = await (await pluginOf()).resolveId(specifier, context.parentURL?.startsWith('file:') ? fileURLToPath(context.parentURL) : undefined);
  return { url: id.startsWith('\0') ? `${SCHEME}${encodeURIComponent(id)}` : pathToFileURL(id).href, shortCircuit: true };
}

export async function load(url, context, next) {
  if (url.startsWith(SCHEME)) return { format: 'module', source: await (await pluginOf()).load(decodeURIComponent(url.slice(SCHEME.length))), shortCircuit: true };
  if (url.startsWith('file:') && url.endsWith('.json') && !context.importAttributes?.type) return { format: 'module', source: `export default ${await readFile(new URL(url), 'utf8')};`, shortCircuit: true };
  return next(url, context);
}
