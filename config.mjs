import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './tools/checkout.mjs';

const FILE = 'studio.config.mjs';
const PAGES = 'virtual:studio-pages';
const TERRAIN = 'virtual:studio-terrain';
const BENCH = 'virtual:studio-bench';
const PAGES_ID = `\0${PAGES}:`;
const BENCH_ID = `\0${BENCH}:`;
const NO_TERRAIN = `\0${TERRAIN}:none`;
const FS = '/@fs';

export async function projectConfig(root = REPO) {
  const file = join(root, FILE);
  const config = existsSync(file) ? (await import(`${pathToFileURL(file).href}?${statSync(file).mtimeMs}`)).default : {};
  return { pages: {}, desks: [], verify: [], ...config };
}

function projectRootOf(importer) {
  let folder = dirname(importer.split('?')[0]);
  while (!existsSync(join(folder, FILE))) {
    if (dirname(folder) === folder) return REPO;
    folder = dirname(folder);
  }
  return folder;
}

export function projectModules() {
  return {
    name: 'studio-project-modules',
    async resolveId(id, importer) {
      if (id !== PAGES && id !== TERRAIN && id !== BENCH) return null;
      const root = importer ? projectRootOf(importer) : REPO;
      if (id === PAGES) return `${PAGES_ID}${root}`;
      if (id === BENCH) return `${BENCH_ID}${root}`;
      const { terrain } = await projectConfig(root);
      return terrain ? resolve(root, terrain) : NO_TERRAIN;
    },
    async load(id) {
      if (id === NO_TERRAIN) return `const none = () => { throw new Error('this project names no terrain module in ${FILE}'); };\nexport { none as loadDiorama, none as showMapLayers };`;
      if (id.startsWith(BENCH_ID)) return `export default ${JSON.stringify((await projectConfig(id.slice(BENCH_ID.length))).bench ?? {})};`;
      if (!id.startsWith(PAGES_ID)) return null;
      const { pages } = await projectConfig(id.slice(PAGES_ID.length));
      const listed = Object.entries(pages).filter(([, page]) => page.title).map(([name, { group, title, note }]) => ({ name, group, title, note }));
      return `export default ${JSON.stringify(listed)};`;
    },
  };
}

function projectPages() {
  return {
    name: 'studio-project-pages',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const [path, query] = (req.url ?? '/').split(/\?(.*)/s);
        const name = path.split('/')[1];
        const page = (await projectConfig()).pages[name];
        if (!page || !path.startsWith(`/${name}/`)) return next();
        const rest = path.slice(name.length + 2);
        req.url = `${FS}${join(REPO, page.folder, rest === '' || rest.endsWith('/') ? `${rest}index.html` : rest)}${query ? `?${query}` : ''}`;
        return next();
      });
    },
  };
}

export async function projectPlugins() {
  const { desks } = await projectConfig();
  const plugins = await Promise.all(desks.map(async (desk) => (await import(pathToFileURL(resolve(REPO, desk)).href)).default()));
  return [projectPages(), projectModules(), ...plugins];
}

export async function projectFolders() {
  const { pages, desks, terrain } = await projectConfig();
  return [...new Set([...Object.values(pages).map((page) => resolve(REPO, page.folder)), ...[terrain, ...desks].filter(Boolean).map((file) => dirname(resolve(REPO, file)))])];
}
