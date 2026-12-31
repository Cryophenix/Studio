import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EXPORT_MANIFEST, exportHash } from './tools/exported.mjs';

export const STUDIO = dirname(fileURLToPath(import.meta.url));
const FILE = 'studio.config.mjs';
const DEFAULTS = { port: 5173, content: 'content', out: '.studio',board: 'board', wiki: 'wiki', inbox: 'inbox', pages: {}, desks: [], prepare: [], verify: [], never: [], forbid: [], tripo: {}, bench: {}, study: {}, shots: {}, vfx: {}, models: {} };
const KEYS = [...Object.keys(DEFAULTS), 'terrain', 'arena', 'props', 'places', 'light', 'daylight', 'geometry', 'makers', 'plan'];
const BOARD_KEYS = ['cards', 'out', 'later'];
const BENCH_KEYS = ['entry', 'springed', 'folder', 'clips'];
const STUDY_KEYS = ['folder', 'sam', 'python', 'lock', 'threads', 'tools'];
const PAGE_KEYS = ['folder', 'link', 'group', 'title', 'note', 'lab', 'icon', 'interface', 'notes', 'ready', 'failed', 'query', 'views', 'size', 'hooks', 'mounted'];
export const PAGE_HOOKS = ['bench', 'state', 'spend', 'time', 'frame', 'uncap', 'moves'];
const TRIPO_KEYS = ['pbr', 'maxCredits', 'floor'];
const SHOTS_KEYS = ['gpu', 'chrome', 'adapter'];
const VFX_KEYS = ['effects', 'archive', 'caster', 'weapon', 'target', 'clips', 'stance', 'picture'];
const VFX_PICTURE_KEYS = ['tone', 'exposure', 'bloom', 'soft'];
const MODELS_KEYS = ['title'];
const PLAN_KEYS = ['rows'];
const PLAN_FILE = 'plan.json';
const COMMAND_LISTS = ['prepare', 'verify'];
const COMMAND_KEYS = ['run', 'inputs', 'beside', 'ready'];
const VIRTUAL = 'virtual:studio-';
const VIRTUAL_ID = `\0${VIRTUAL}`;
const AT = '@@';
const NO_TERRAIN = 'none';
const NO_PROPS = 'props-none';
const NO_PLACES = 'place-geometry-none';
const NO_ARENA = 'arena-none';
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
    studies: config.study.folder ? at(config.study.folder) : null,
    motionTools: config.study.tools ? at(config.study.tools) : null,
    terrain: config.terrain ? at(config.terrain) : null,
    arena: config.arena ? at(config.arena) : null,
    props: config.props ? at(config.props) : null,
    places: config.places ? at(config.places) : null,
    light: config.light ? at(config.light) : null,
    daylight: config.daylight ? at(config.daylight) : null,
    geometry: config.geometry ? at(config.geometry) : null,
    makers: config.makers ? at(config.makers) : null,
    vfx: config.vfx.effects ? at(config.vfx.effects) : null,
    vfxArchive: config.vfx.archive ? at(config.vfx.archive) : null,
    plan: join(content, PLAN_FILE),
    planRows: config.plan?.rows ? at(config.plan.rows) : null,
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
export const DEV_SERVER = { host: '127.0.0.1', port: PROJECT.config.port };
export const WATCH = { ignored: [PROJECT.out, join(PROJECT.root, '.claude', 'worktrees')].map((folder) => `${folder}/**`) };
export const START_PAGE = 'pages/start/';
export const SHELL_PAGE = 'pages/shell/';
export const devPage = (paths, page) => `http://${DEV_SERVER.host}:${paths.config.port}/${studioUrl(paths)}${page}/`;
export const inProject = (paths, file) => fromRoot(paths.root, file);
export const pageFile = (path) => (path.endsWith('/') || path === '' ? join(path, 'index.html') : path);
export const isNever = (paths, path) => paths.never.includes(resolve(paths.root, pageFile(path)));

export async function configProblems(root = projectRoot()) {
  const written = await writtenConfig(root);
  const problems = Object.keys(written).filter((key) => !KEYS.includes(key)).map((key) => `${FILE}: unknown key ${key} (known: ${KEYS.join(', ')})`);
  const unknownIn = (name, value, known) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).filter((key) => !known.includes(key)).map((key) => `${FILE}: ${name} has an unknown key ${key} (known: ${known.join(', ')})`) : []);
  problems.push(...unknownIn('board', written.board, BOARD_KEYS), ...unknownIn('bench', written.bench, BENCH_KEYS), ...unknownIn('study', written.study, STUDY_KEYS), ...unknownIn('tripo', written.tripo, TRIPO_KEYS), ...unknownIn('shots', written.shots, SHOTS_KEYS), ...unknownIn('vfx',written.vfx, VFX_KEYS), ...unknownIn('models', written.models, MODELS_KEYS), ...unknownIn('plan', written.plan, PLAN_KEYS), ...unknownIn('vfx.picture', written.vfx?.picture, VFX_PICTURE_KEYS));
  if (written.port !== undefined && !(Number.isInteger(written.port) && written.port > 0)) problems.push(`${FILE}: port is the number of the port dev serves on`);
  if (written.forbid !== undefined && !(Array.isArray(written.forbid) && written.forbid.every((pattern) => typeof pattern === 'string' && pattern))) problems.push(`${FILE}: forbid is a list of patterns (extended regular expressions, as git grep -E reads them)`);
  for (const [name, check] of COMMAND_LISTS.flatMap((list) => (written[list] ?? []).map((one, n) => [`${list}[${n}]`, one]))) {
    if (typeof check === 'string') continue;
    problems.push(...unknownIn(name, check, COMMAND_KEYS));
    if (typeof check?.run !== 'string' || !(check.inputs === undefined || Array.isArray(check.inputs))) problems.push(`${FILE}: ${name} is a command, or { run: '<command>', inputs: ['<path from the root>', ...], beside: true }`);
    if (check?.beside && !name.startsWith('verify')) problems.push(`${FILE}: ${name} cannot run beside the bake, which waits for it`);
    if (check?.ready !== undefined && !(name.startsWith('prepare') && typeof check.ready === 'string' && check.ready)) problems.push(`${FILE}: ${name}: ready is the line a prepare command prints once the other steps can begin`);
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
    ['arena', written.arena],
    ['props', written.props],
    ['places', written.places],
    ['light', written.light],
    ['daylight', written.daylight],
    ['geometry', written.geometry],
    ['makers', written.makers],
    ['bench.folder', written.bench?.folder],
    ['study.folder', written.study?.folder],
    ['study.tools', written.study?.tools],
    ['vfx.effects', written.vfx?.effects],
    ['vfx.archive', written.vfx?.archive],
    ['vfx.caster', written.vfx?.caster],
    ['vfx.weapon', written.vfx?.weapon],
    ['vfx.target', written.vfx?.target],
    ['plan.rows', written.plan?.rows],
    ...[written.vfx?.clips ?? []].flat().map((clips, n) => [`vfx.clips[${n}]`, clips]),
    ...Object.entries(written.pages ?? {}).filter(([, page]) => page.folder).map(([name, page]) => [`pages.${name}`, page.folder]),
    ...(written.desks ?? []).map((desk, n) => [`desks[${n}]`, desk]),
  ];
  for (const [name, path] of named) if (path !== undefined && !existsSync(resolve(root, path))) problems.push(`${FILE}: ${name} names ${path}, which does not exist`);
  if (root === PROJECT.root) problems.push(...(await import('./pipeline/bake/geometry.mjs')).geometryTable().problems, ...(await import('./engine/render/slots.js')).slotProblems());
  return problems;
}

const placesOf = (paths) => ({ content: paths.content, bench: paths.benchFolder, studies: paths.studies, makers: paths.makers, vfx: paths.vfx, vfxArchive: paths.vfxArchive });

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

function servedModule(paths, kind, files, { root, watch }) {
  const key = (file) => JSON.stringify(fromRoot(paths.root, file));
  if (kind === 'urls') {
    const address = (file) => (withinFolder(root, file) ? `/${posixPath(relative(root, file))}` : `/@fs${posixPath(file).replace(/^(?!\/)/, '/')}`);
    return `export default {\n${files.map((file) => `  ${key(file)}: ${JSON.stringify(address(file))},`).join('\n')}\n};`;
  }
  const read = files.filter((file) => file.endsWith('.json')), imported = files.filter((file) => !file.endsWith('.json'));
  read.forEach(watch);
  const value = (file) => (imported.includes(file) ? `f${imported.indexOf(file)}` : JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))));
  return `${imported.map((file, n) => `import f${n} from ${JSON.stringify(posixPath(file))};`).join('\n')}\nexport default {\n${files.map((file) => `  ${key(file)}: ${value(file)},`).join('\n')}\n};`;
}

function filesModule(paths, kind, pattern, served = null) {
  const files = filesOf(paths, pattern);
  if (served && (kind === 'urls' || kind === 'files')) return servedModule(paths, kind, files, served);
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

function vfxCast(paths) {
  const { caster, weapon, target, clips, stance = null, picture = {} } = paths.config.vfx;
  const at = (path) => fromRoot(paths.root, resolve(paths.root, path));
  const files = [clips ?? caster ?? []].flat().flatMap((path) => {
    const found = resolve(paths.root, path);
    return existsSync(found) && statSync(found).isDirectory() ? globSync('*.glb', { cwd: found }).sort().map((file) => join(found, file)) : [found];
  });
  return { caster: caster ? at(caster) : null, weapon: weapon ? at(weapon) : null, target: target ? at(target) : null, clips: files.map(at), stance, picture };
}

async function virtualModule(name, root, served = null) {
  const paths = await projectPaths(root);
  const { config } = paths;
  if (name === 'pages') return `export default ${JSON.stringify(Object.entries(config.pages).filter(([, page]) => page.title).map(([page, { folder, link, group, title, note, lab, icon, ready }]) => ({ name: page, folder: folder && fromRoot(root, resolve(root, folder)), link, group, title, note, lab, icon, ready })))};`;
  if (name === 'shell') return `export default ${JSON.stringify({ project: basename(root), branch: gitWord(root, ['rev-parse', '--abbrev-ref', 'HEAD']), commit: gitWord(root, ['rev-parse', '--short', 'HEAD']), counts: { props: countOf(paths, 'catalogue'), scenes: countOf(paths, 'scenes'), graphs: countOf(paths, 'graphs'), vfx:paths.vfx && existsSync(paths.vfx) ? globSync('*.js', { cwd: paths.vfx }).length : 0 }, study: Boolean(paths.studies), models: config.models.title ?? 'Models' })};`;
  if (name === 'board') return `export default ${JSON.stringify(boardSummary(paths))};`;
  if (name === 'bench') return `export default ${JSON.stringify({ entry: config.bench.entry, springed: config.bench.springed })};`;
  if (name === 'places') return `export default ${JSON.stringify({ root: fromRoot(studioCopyOf(root), root), studio: studioUrl(paths), content: fromRoot(root, paths.content), out: fromRoot(root, paths.out), bench: paths.benchFolder && fromRoot(root, paths.benchFolder), studies: paths.studies && fromRoot(root, paths.studies) })};`;
  if (name === 'vfx') return `export default ${JSON.stringify(vfxCast(paths))};`;
  if (name === `terrain-${NO_TERRAIN}`) return `const none = () => { throw new Error('this project names no terrain module in ${FILE}'); };\nexport { none as loadDiorama, none as showMapLayers };`;
  if (name === NO_PROPS) return 'export const kinds = () => [];\nexport const build = (kind) => { throw new Error(`no prop source builds ${kind}`); };';
  if (name === NO_PLACES) return 'export const placeGeometry = () => null;';
  if (name === NO_ARENA) return `export const ARENAS = [];\nexport const openArena = () => { throw new Error('this project names no arena module in ${FILE}'); };`;
  const [kind, ...pattern] = name.split('/');
  if (['files', 'urls', 'lazy', 'modules'].includes(kind)) return filesModule(paths, kind, pattern.join('/'), served);
  throw new Error(`no module ${VIRTUAL}${name}`);
}

const ownModules = { terrain: ['terrain', `terrain-${NO_TERRAIN}`], props: ['props', NO_PROPS], 'place-geometry': ['places', NO_PLACES], arena: ['arena', NO_ARENA] };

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
  let served = null;
  return {
    name: 'studio-project-modules',
    configResolved(config) {
      served = config.command === 'serve' ? config.root : null;
    },
    async resolveId(id, importer) {
      if (!id.startsWith(VIRTUAL)) return null;
      const root = rootOf(importer?.split('?')[0]);
      const own = ownModules[id.slice(VIRTUAL.length)];
      if (own) {
        const [key, none] = own, paths = await projectPaths(root);
        return paths[key] ?? `${VIRTUAL_ID}${none}${AT}${root}`;
      }
      return `\0${id}${AT}${root}`;
    },
    load(id) {
      if (!id.startsWith(VIRTUAL_ID)) return null;
      const [name, root] = id.slice(VIRTUAL_ID.length).split(AT);
      return virtualModule(name, root, served && { root: served, watch: (file) => this.addWatchFile(file) });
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
  const folders = [...new Set([...Object.values(paths.pageFolders), ...[paths.terrain, paths.props, paths.places, ...paths.desks].filter(Boolean).map((file) => dirname(file)), ...[paths.makers, paths.vfx, paths.vfxArchive].filter(Boolean)])];
  return folders.filter((folder) => !folders.some((other) => other !== folder && withinFolder(other, folder)));
}
