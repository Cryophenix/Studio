import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EXPORT_MANIFEST, exportHash } from './tools/exported.mjs';

export const STUDIO = dirname(fileURLToPath(import.meta.url));
const FILE = 'studio.config.mjs';
const DEFAULTS = { content: 'content', out: '.studio', board: 'board', wiki: 'wiki', inbox: 'inbox', pages: {}, desks: [], verify: [], never: [], forbid: [], tripo: {}, bench: {}, posing: {}, study: {}, shots: {}, timed: {} };
const KEYS = [...Object.keys(DEFAULTS), 'terrain', 'props', 'places', 'effects', 'features', 'profiles', 'makers'];
const BOARD_KEYS = ['cards', 'out', 'later'];
const BENCH_KEYS = ['entry', 'springed', 'folder', 'clips'];
const POSING_KEYS = ['sam', 'python', 'lock', 'threads', 'moves', 'tools'];
const STUDY_KEYS = ['folder'];
const PAGE_KEYS = ['folder', 'link', 'group', 'title', 'note', 'lab', 'icon', 'interface', 'notes', 'ready', 'failed', 'query', 'views', 'size', 'hooks', 'mounted'];
export const PAGE_HOOKS = ['bench', 'state', 'spend', 'time', 'frame', 'uncap', 'moves'];
const TRIPO_KEYS = ['pbr', 'maxCredits', 'floor'];
const SHOTS_KEYS = ['gpu', 'chrome', 'adapter'];
const TIMED_KEYS = ['effects', 'caster', 'target', 'clips', 'stance', 'picture'];
const TIMED_PICTURE_KEYS = ['tone', 'exposure', 'bloom', 'soft'];
const VERIFY_KEYS = ['run', 'inputs'];
const VIRTUAL = 'virtual:studio-';
const VIRTUAL_ID = `\0${VIRTUAL}`;
const AT = '@@';
const NO_TERRAIN = 'none';
const NO_PROPS = 'props-none';
const NO_PLACES = 'place-geometry-none';
const FS = '/@fs';
const SUBMODULE = 'studio';
const STUDIO_MARKS = [join('bin', 'studio.mjs'), join('tools', 'pageServer.mjs')];

const posixPath = (path) => path.split(sep).join('/');
const fromRoot = (root, path) => posixPath(relative(root, path));

export function projectRoot(from = process.cwd()) {
  if (process.env.STUDIO_PROJECT) return resolve(process.env.STUDIO_PROJECT);
  for (let folder = resolve(from); ; folder = dirname(folder)) {
    if (existsSync(join(folder, FILE))) return folder;
    if (dirname(folder) === folder) return STUDIO;
  }
}

const pagesOf = (pages) => pages && Object.fromEntries(Object.entries(pages).map(([name, page]) => [name, typeof page === 'string' ? { folder: page } : page]));

async function writtenConfig(root) {
  const file = join(root, FILE);
  const written = existsSync(file) ? (await import(`${pathToFileURL(file).href}?${statSync(file).mtimeMs}`)).default : {};
  return written.pages ? { ...written, pages: pagesOf(written.pages) } : written;
}

export async function projectConfig(root = projectRoot()) {
  return { ...DEFAULTS, ...(await writtenConfig(root)) };
}

function gitPath(root, flag) {
  const run = spawnSync('git', ['rev-parse', '--path-format=absolute', flag], { cwd: root, encoding: 'utf8' });
  return run.status === 0 ? resolve(root, run.stdout.trim()) : null;
}

function mainCheckout(root) {
  const top = gitPath(root, '--show-toplevel');
  if (!top) return { main: root, worktree: false };
  const common = gitPath(root, '--git-common-dir');
  const worktree = gitPath(root, '--git-dir') !== common;
  if (!worktree) return { main: root, worktree };
  const moduleWorktree = spawnSync('git', ['config', '--file', join(common, 'config'), 'core.worktree'], { encoding: 'utf8' }).stdout.trim();
  return { main: join(moduleWorktree ? resolve(common, moduleWorktree) : dirname(common), relative(top, root)), worktree };
}

export async function projectPaths(root = projectRoot()) {
  const config = await projectConfig(root);
  const at = (path) => resolve(root, path);
  const { main, worktree } = mainCheckout(root);
  const board = typeof config.board === 'string' ? { cards: config.board } : config.board;
  const content = at(config.content), out = at(config.out);
  return {
    root,
    studio: STUDIO,
    config,
    content,
    out,
    baked: join(out, 'baked'),
    shots: join(out, 'shots'),
    pictures: join(out, 'pictures'),
    board: { cards: at(board.cards), out: at(board.out ?? 'BOARD.md'), later: board.later ? at(board.later) : null },
    wiki: at(config.wiki),
    inbox: join(main, config.inbox),
    never: config.never.map(at),
    benchFolder: config.bench.folder ? at(config.bench.folder) : null,
    clips: (config.bench.clips ?? []).map((pattern) => posixPath(pattern)),
    moves: config.posing.moves ? at(config.posing.moves) : null,
    posingTools: config.posing.tools ? at(config.posing.tools) : null,
    studies: config.study.folder ? at(config.study.folder) : null,
    terrain: config.terrain ? at(config.terrain) : null,
    props: config.props ? at(config.props) : null,
    places: config.places ? at(config.places) : null,
    effects: config.effects ? at(config.effects) : null,
    features: config.features ? at(config.features) : null,
    profiles: config.profiles ? at(config.profiles) : null,
    makers: config.makers ? at(config.makers) : null,
    timed: config.timed.effects ? at(config.timed.effects) : null,
    desks: config.desks.map(at),
    pageFolders: Object.fromEntries(Object.entries(config.pages).filter(([, page]) => page.folder).map(([name, page]) => [name, at(page.folder)])),
    main,
    worktree,
    mainContent: join(main, config.content),
    sources: join(main, config.content, 'assets', 'source'),
  };
}

export const PROJECT = await projectPaths();

export const studioCommand = (verb) => `node ${posixPath(relative(process.cwd(), join(STUDIO, 'bin', 'studio.mjs')))} ${verb}`;
export const studioCopyOf = (root) => [root, join(root, SUBMODULE)].find((folder) => STUDIO_MARKS.every((mark) => existsSync(join(folder, mark)))) ?? STUDIO;

export const studioUrl = (paths) => {
  const copy = studioCopyOf(paths.root);
  if (paths.root === copy) return '';
  return withinFolder(paths.root, copy) ? `${fromRoot(paths.root, copy)}/` : `${FS.slice(1)}${posixPath(copy)}/`;
};
export const DEV_SERVER = { host: '127.0.0.1', port: 5173 };
export const START_PAGE = 'pages/start/';
export const SHELL_PAGE = 'pages/shell/';
export const devPage = (paths, page) => `http://${DEV_SERVER.host}:${DEV_SERVER.port}/${studioUrl(paths)}${page}/`;
export const inProject = (paths, file) => fromRoot(paths.root, file);
export const pageFile = (path) => (path.endsWith('/') || path === '' ? join(path, 'index.html') : path);
export const isNever = (paths, path) => paths.never.includes(resolve(paths.root, pageFile(path)));

export async function configProblems(root = projectRoot()) {
  const written = await writtenConfig(root);
  const problems = Object.keys(written).filter((key) => !KEYS.includes(key)).map((key) => `${FILE}: unknown key ${key} (known: ${KEYS.join(', ')})`);
  const unknownIn = (name, value, known) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).filter((key) => !known.includes(key)).map((key) => `${FILE}: ${name} has an unknown key ${key} (known: ${known.join(', ')})`) : []);
  problems.push(...unknownIn('board', written.board, BOARD_KEYS), ...unknownIn('bench', written.bench, BENCH_KEYS), ...unknownIn('posing', written.posing, POSING_KEYS), ...unknownIn('study', written.study, STUDY_KEYS),...unknownIn('tripo', written.tripo, TRIPO_KEYS), ...unknownIn('shots', written.shots, SHOTS_KEYS), ...unknownIn('timed', written.timed, TIMED_KEYS), ...unknownIn('timed.picture', written.timed?.picture, TIMED_PICTURE_KEYS));
  if (written.forbid !== undefined && !(Array.isArray(written.forbid) && written.forbid.every((pattern) => typeof pattern === 'string' && pattern))) problems.push(`${FILE}: forbid is a list of patterns (extended regular expressions, as git grep -E reads them)`);
  for (const [n, check] of (written.verify ?? []).entries()) {
    if (typeof check === 'string') continue;
    problems.push(...unknownIn(`verify[${n}]`, check, VERIFY_KEYS));
    if (typeof check?.run !== 'string' || !Array.isArray(check.inputs)) problems.push(`${FILE}: verify[${n}] is a command, or { run: '<command>', inputs: ['<path from the root>', ...] }`);
  }
  for (const [name, page] of Object.entries(written.pages ?? {})) {
    problems.push(...unknownIn(`pages.${name}`, page, PAGE_KEYS), ...unknownIn(`pages.${name}.hooks`, page.hooks, PAGE_HOOKS));
    if (Boolean(page.folder) === Boolean(page.link)) problems.push(`${FILE}: pages.${name} names a folder or a link, one of the two`);
    if (page.views !== undefined && (typeof page.views !== 'object' || Object.values(page.views).some((query) => typeof query !== 'string'))) problems.push(`${FILE}: pages.${name}.views is { <name>: '<query string>' }`);
    if (page.size !== undefined && !/^\d+x\d+$/.test(page.size)) problems.push(`${FILE}: pages.${name}.size is '<width>x<height>'`);
  }
  const board = typeof written.board === 'string' ? { cards: written.board } : written.board ?? {};
  const named = [
    ['content', written.content],
    ['board', board.cards],
    ['wiki', written.wiki],
    ['terrain', written.terrain],
    ['props', written.props],
    ['places', written.places],
    ['effects', written.effects],
    ['features', written.features],
    ['profiles', written.profiles],
    ['makers', written.makers],
    ['bench.folder', written.bench?.folder],
    ['posing.moves', written.posing?.moves],
    ['posing.tools', written.posing?.tools],
    ['study.folder', written.study?.folder],
    ['timed.effects', written.timed?.effects],
    ['timed.caster', written.timed?.caster],
    ['timed.target', written.timed?.target],
    ...[written.timed?.clips ?? []].flat().map((clips, n) => [`timed.clips[${n}]`, clips]),
    ...Object.entries(written.pages ?? {}).filter(([, page]) => page.folder).map(([name, page]) => [`pages.${name}`, page.folder]),
    ...(written.desks ?? []).map((desk, n) => [`desks[${n}]`, desk]),
  ];
  for (const [name, path] of named) if (path !== undefined && !existsSync(resolve(root, path))) problems.push(`${FILE}: ${name} names ${path}, which does not exist`);
  if (root === PROJECT.root) problems.push(...(await import('./engine/render/features.js')).NOTE_PROBLEMS, ...(await import('./engine/render/switches.js')).profileProblems(), ...(await import('./pipeline/bake/geometry.mjs')).geometryTable().problems, ...(await import('./engine/render/slots.js')).slotProblems());
  return problems;
}

const placesOf = (paths) => ({ content: paths.content, bench: paths.benchFolder, moves: paths.moves, studies: paths.studies, effects: paths.effects, features: paths.features, profiles: paths.profiles, makers: paths.makers, timed: paths.timed });

function filesOf(paths, pattern) {
  const patterns = pattern === '{clips}' ? paths.clips : [pattern];
  return patterns.flatMap((one) => {
    const place = /^\{(\w+)\}\/?/.exec(one);
    const folder = place ? placesOf(paths)[place[1]] : paths.root;
    if (place && !(place[1] in placesOf(paths))) throw new Error(`no place {${place[1]}}: the places are ${Object.keys(placesOf(paths)).join(', ')}`);
    if (!folder || !existsSync(folder)) return [];
    return globSync(place ? one.slice(place[0].length) : one, { cwd: folder }).map((file) => join(folder, file));
  }).sort();
}

function filesModule(paths, kind, pattern) {
  const files = filesOf(paths, pattern);
  const key = (file) => JSON.stringify(fromRoot(paths.root, file));
  const target = (file) => JSON.stringify(posixPath(file));
  if (kind === 'lazy') return `export default {\n${files.map((file) => `  ${key(file)}: () => import(${target(file)}).then((module) => module.default),`).join('\n')}\n};`;
  if (kind === 'modules') return `export default {\n${files.map((file) => `  ${key(file)}: () => import(${target(file)}),`).join('\n')}\n};`;
  const query = kind === 'urls' ? '?url' : '';
  return `${files.map((file, n) => `import f${n} from ${JSON.stringify(`${posixPath(file)}${query}`)};`).join('\n')}\nexport default {\n${files.map((file, n) => `  ${key(file)}: f${n},`).join('\n')}\n};`;
}

const countOf = (paths, folder) => (existsSync(join(paths.content, folder)) ? globSync('*.json', { cwd: join(paths.content, folder) }).length : 0);

function gitWord(root, args) {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return run.status === 0 ? run.stdout.trim() : '';
}

const BOARD_LAYOUT = 'layout.json';
const BOARD_DOING = 'doing';
const unquoted = (value) => (/^".*"$/.test(value) ? JSON.parse(value) : value);
const fitsRule = (card, rule = {}) => Object.entries(rule).every(([field, values]) => values.includes(card[field]));

function boardCards(folder) {
  return globSync('*.md', { cwd: folder }).sort().flatMap((file) => {
    const head = /^---\n([\s\S]*?)\n---/.exec(readFileSync(join(folder, file), 'utf8'))?.[1];
    if (!head) return [];
    const fields = Object.fromEntries([...head.matchAll(/^([a-z]+):[ \t]*(.*)$/gm)].map(([, field, value]) => [field, unquoted(value.trim())]));
    return [{ ...fields, number: Number.parseInt(file, 10) }];
  });
}

function boardSummary(paths) {
  const folder = paths.board.cards, layoutFile = join(folder, BOARD_LAYOUT);
  if (!existsSync(layoutFile)) return { first: null, doing: [] };
  const cards = boardCards(folder), first = JSON.parse(readFileSync(layoutFile, 'utf8')).sections?.find((section) => section.match && !section.kind);
  const brief = ({ number, title, track }) => ({ number, title, track });
  return {
    first: first ? { title: first.title, cards: cards.filter((card) => fitsRule(card, first.match) && !(first.exclude && fitsRule(card, first.exclude))).map(brief) } : null,
    doing: cards.filter((card) => card.status === BOARD_DOING).map(brief),
  };
}

function timedCast(paths) {
  const { caster, target, clips, stance = null, picture = {} } = paths.config.timed;
  const at = (path) => fromRoot(paths.root, resolve(paths.root, path));
  const files = [clips ?? caster ?? []].flat().flatMap((path) => {
    const found = resolve(paths.root, path);
    return existsSync(found) && statSync(found).isDirectory() ? globSync('*.glb', { cwd: found }).sort().map((file) => join(found, file)) : [found];
  });
  return { caster: caster ? at(caster) : null, target: target ? at(target) : null, clips: files.map(at), stance, picture };
}

async function virtualModule(name, root) {
  const paths = await projectPaths(root);
  const { config } = paths;
  if (name === 'pages') return `export default ${JSON.stringify(Object.entries(config.pages).filter(([, page]) => page.title).map(([page, { folder, link, group, title, note, lab, icon }]) => ({ name: page, folder: folder && fromRoot(root, resolve(root, folder)), link, group, title, note, lab, icon })))};`;
  if (name === 'shell') return `export default ${JSON.stringify({ project: basename(root), branch: gitWord(root, ['rev-parse', '--abbrev-ref', 'HEAD']), commit: gitWord(root, ['rev-parse', '--short', 'HEAD']), counts: { props: countOf(paths, 'catalogue'), scenes: countOf(paths, 'scenes'), graphs: countOf(paths, 'graphs'), timed: paths.timed && existsSync(paths.timed) ? globSync('*.js', { cwd: paths.timed }).length : 0 } })};`;
  if (name === 'board') return `export default ${JSON.stringify(boardSummary(paths))};`;
  if (name === 'bench') return `export default ${JSON.stringify({ entry: config.bench.entry, springed: config.bench.springed })};`;
  if (name === 'places') return `export default ${JSON.stringify({ root: fromRoot(studioCopyOf(root), root), studio: studioUrl(paths), content: fromRoot(root, paths.content), out: fromRoot(root, paths.out), bench: paths.benchFolder && fromRoot(root, paths.benchFolder), moves: paths.moves && fromRoot(root, paths.moves), studies: paths.studies && fromRoot(root, paths.studies) })};`;
  if (name === 'timed') return `export default ${JSON.stringify(timedCast(paths))};`;
  if (name === `terrain-${NO_TERRAIN}`) return `const none = () => { throw new Error('this project names no terrain module in ${FILE}'); };\nexport { none as loadDiorama, none as showMapLayers };`;
  if (name === NO_PROPS) return 'export const kinds = () => [];\nexport const build = (kind) => { throw new Error(`no prop source builds ${kind}`); };';
  if (name === NO_PLACES) return 'export const placeGeometry = () => null;';
  const [kind, ...pattern] = name.split('/');
  if (['files', 'urls', 'lazy', 'modules'].includes(kind)) return filesModule(paths, kind, pattern.join('/'));
  throw new Error(`no module ${VIRTUAL}${name}`);
}

const ownModules = { terrain: ['terrain', `terrain-${NO_TERRAIN}`], props: ['props', NO_PROPS], 'place-geometry': ['places', NO_PLACES] };

export async function standaloneModule(spec, besideFile, root = PROJECT.root) {
  if (!spec.startsWith(VIRTUAL)) throw new Error(`${spec} is not a Studio virtual module`);
  const name = spec.slice(VIRTUAL.length), paths = await projectPaths(root);
  const near = (file) => {
    const path = posixPath(relative(dirname(besideFile), file));
    return JSON.stringify(path.startsWith('.') ? path : `./${path}`);
  };
  if (name in ownModules) {
    const [key, none] = ownModules[name];
    return paths[key] ? `export * from ${near(paths[key])};\n` : `${await virtualModule(none, root)}\n`;
  }
  const [kind, ...pattern] = name.split('/');
  if (!['files', 'urls', 'lazy', 'modules'].includes(kind)) return `${await virtualModule(name, root)}\n`;
  const entries = filesOf(paths, pattern.join('/')).map((file) => {
    const key = JSON.stringify(fromRoot(paths.root, file));
    if (kind === 'urls') return `  ${key}: new URL(${near(file)}, import.meta.url).href,`;
    if (kind === 'lazy') return `  ${key}: () => import(${near(file)}).then((module) => module.default),`;
    if (kind === 'modules') return `  ${key}: () => import(${near(file)}),`;
    if (file.endsWith('.json')) return `  ${key}: ${readFileSync(file, 'utf8').trim()},`;
    throw new Error(`${spec}: ${fromRoot(paths.root, file)} is not JSON, so its content cannot be written as data`);
  });
  return `export default {\n${entries.join('\n')}\n};\n`;
}

export function projectModules(rootOf = () => PROJECT.root) {
  return {
    name: 'studio-project-modules',
    async resolveId(id, importer) {
      if (!id.startsWith(VIRTUAL)) return null;
      const root = rootOf(importer?.split('?')[0]);
      if (id === `${VIRTUAL}terrain`) {
        const { terrain } = await projectPaths(root);
        return terrain ?? `${VIRTUAL_ID}terrain-${NO_TERRAIN}${AT}${root}`;
      }
      if (id === `${VIRTUAL}props`) {
        const { props } = await projectPaths(root);
        return props ?? `${VIRTUAL_ID}${NO_PROPS}${AT}${root}`;
      }
      if (id === `${VIRTUAL}place-geometry`) {
        const { places } = await projectPaths(root);
        return places ?? `${VIRTUAL_ID}${NO_PLACES}${AT}${root}`;
      }
      return `\0${id}${AT}${root}`;
    },
    load(id) {
      if (!id.startsWith(VIRTUAL_ID)) return null;
      const [name, root] = id.slice(VIRTUAL_ID.length).split(AT);
      return virtualModule(name, root);
    },
    configureServer(server) {
      const forget = () => forgetProjectModules(server.moduleGraph);
      server.watcher.on('add', forget);
      server.watcher.on('unlink', forget);
    },
  };
}

export const forgetProjectModules = (moduleGraph) => {
  for (const module of moduleGraph.idToModuleMap.values()) if (module.id?.startsWith(VIRTUAL_ID)) moduleGraph.invalidateModule(module);
};

const STUDIO_IMPORTER = join(STUDIO, 'config.mjs');

const withinFolder = (folder, path) => path === folder || path.startsWith(`${folder}${sep}`);
const exportManifests = new Map();

function exportManifestOf(file) {
  for (let folder = dirname(file); folder !== dirname(folder); folder = dirname(folder)) {
    const manifest = join(folder, EXPORT_MANIFEST);
    if (!existsSync(manifest)) continue;
    const changed = statSync(manifest).mtimeMs;
    if (exportManifests.get(manifest)?.changed !== changed) exportManifests.set(manifest, { changed, folder, files: JSON.parse(readFileSync(manifest, 'utf8')).files ?? {} });
    return exportManifests.get(manifest);
  }
  return null;
}

function studioOriginal(file) {
  const manifest = exportManifestOf(file);
  const kept = manifest?.files[fromRoot(manifest.folder, file)];
  const original = kept && join(STUDIO, fromRoot(manifest.folder, file));
  if (!original || !existsSync(original)) return null;
  return exportHash(file) === (kept.copied ?? kept.hash) && exportHash(original) === kept.hash ? original : null;
}

export const oneStudioCopy = () => ({
  name: 'studio-one-copy',
  enforce: 'pre',
  async resolveId(id, importer, options) {
    if (!importer || !id.startsWith('.') || id.includes('?') || withinFolder(STUDIO, importer)) return null;
    const found = await this.resolve(id, importer, { ...options, skipSelf: true });
    if (!found || found.external || found.id.includes('?') || found.id.startsWith('\0')) return found;
    return studioOriginal(found.id) ?? found;
  },
});

const SPECIFIERS = /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s*['"]([^'"]+)['"]|\bsrc\s*=\s*["']([^"']+)["']/g;
const PAGE_CODE = /\.(m?js|html)$/;
const studioFreeFiles = new Map();

function pageFilesOf(paths, folder) {
  const reached = new Set(), waiting = globSync('**/*.{html,js,mjs}', { cwd: folder, exclude: (name) => name === 'node_modules' }).map((file) => join(folder, file));
  let usesStudio = false;
  while (waiting.length) {
    const file = waiting.pop();
    if (reached.has(file) || !existsSync(file) || !statSync(file).isFile()) continue;
    reached.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(SPECIFIERS)) {
      const spec = (match[1] ?? match[2] ?? match[3] ?? match[4]).split(/[?#]/)[0];
      if (spec.startsWith(VIRTUAL)) usesStudio = true;
      if (!spec.startsWith('.') && !spec.startsWith('/')) continue;
      const target = spec.startsWith('/') ? join(paths.root, spec) : resolve(dirname(file), spec);
      if (withinFolder(STUDIO, target)) usesStudio = true;
      else if (PAGE_CODE.test(target) && !target.includes(`${sep}node_modules${sep}`)) waiting.push(target);
    }
  }
  return usesStudio ? new Set() : reached;
}

function ownThreeFile(paths, importer) {
  if (!importer || withinFolder(STUDIO, importer)) return false;
  for (const folder of Object.values(paths.pageFolders)) {
    if (!studioFreeFiles.has(folder)) studioFreeFiles.set(folder, pageFilesOf(paths, folder));
    if (studioFreeFiles.get(folder).has(importer)) return true;
  }
  return false;
}

export const oneThree = (paths = null) => ({
  name: 'studio-one-three',
  enforce: 'pre',
  async resolveId(id, importer, options) {
    if ((id !== 'three' && !id.startsWith('three/')) || importer === STUDIO_IMPORTER) return null;
    if (paths && ownThreeFile(paths, importer.split('?')[0])) {
      const own = await this.resolve(id, importer, { ...options, skipSelf: true });
      if (own) return own;
    }
    return this.resolve(id, STUDIO_IMPORTER, { ...options, skipSelf: true });
  },
});

function projectPages(paths) {
  return {
    name: 'studio-project-pages',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const [path, query] = (req.url ?? '/').split(/\?(.*)/s);
        const name = path.split('/')[1];
        const folder = paths.pageFolders[name];
        if (!folder || !path.startsWith(`/${name}/`)) return next();
        const rest = path.slice(name.length + 2);
        const file = join(folder, rest === '' || rest.endsWith('/') ? `${rest}index.html` : rest);
        if (!existsSync(file)) return next();
        const served = file.endsWith('.html') && withinFolder(paths.root, file) ? `/${fromRoot(paths.root, file)}` : `${FS}${file}`;
        req.url = `${served}${query ? `?${query}` : ''}`;
        return next();
      });
    },
  };
}

export async function projectPlugins(paths = PROJECT) {
  const plugins = await Promise.all(paths.desks.map(async (desk) => (await import(pathToFileURL(desk).href)).default()));
  return [projectPages(paths), projectModules(() => paths.root), ...plugins];
}

export function projectFolders(paths = PROJECT) {
  const folders = [...new Set([...Object.values(paths.pageFolders), ...[paths.terrain, paths.props, paths.places, ...paths.desks].filter(Boolean).map((file) => dirname(file)), ...[paths.effects, paths.makers, paths.timed].filter(Boolean)])];
  return folders.filter((folder) => !folders.some((other) => other !== folder && withinFolder(other, folder)));
}
