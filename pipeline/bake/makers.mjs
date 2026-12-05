import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PROJECT } from '../../config.mjs';

const STUDIO_MAKERS = join(dirname(fileURLToPath(import.meta.url)), 'made');
const MODULE = /\.m?js$/;
const EXPORTS = ['defaultPiece', 'pieceLevels'];

const modulesIn = (folder) => (folder && existsSync(folder) ? new Map(readdirSync(folder).filter((name) => MODULE.test(name)).map((name) => [name.replace(MODULE, ''), join(folder, name)])) : new Map());

export function makerFile(name, paths = PROJECT) {
  const own = modulesIn(paths.makers), studio = modulesIn(STUDIO_MAKERS);
  if (own.has(name) && studio.has(name)) throw new Error(`the maker ${name} is both the project's (${relative(paths.root, own.get(name))}) and the Studio's (pipeline/bake/made): rename the project's`);
  const file = own.get(name) ?? studio.get(name);
  if (!file) throw new Error(`no maker ${name} in the project's makers folder${paths.makers ? '' : ' (none named: makers in studio.config.mjs)'} nor in studio/bake/made`);
  return file;
}

const loaded = new Map();

export function makerOf(name, paths = PROJECT) {
  if (!loaded.has(name)) {
    loaded.set(name, (async () => {
      const file = makerFile(name, paths), maker = await import(pathToFileURL(file).href);
      const missing = EXPORTS.filter((key) => typeof maker[key] !== 'function');
      if (missing.length) throw new Error(`the maker ${name} (${relative(paths.root, file)}) exports no ${missing.join(' nor ')}`);
      return { file, maker };
    })());
  }
  return loaded.get(name);
}
