#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flag, readCommand } from './cli.mjs';
import { EXPORT_MANIFEST as MANIFEST, exportHash as hashOf, exportTextHash as hashText } from './exported.mjs';

const STUDIO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = process.env.STUDIO_PROJECT ?? process.cwd();
const FORMAT = 'studio-export/1';
const CODE = new Set(['.js', '.mjs', '.cjs']);
const DECLARATION = { '.js': '.d.ts', '.mjs': '.d.mts', '.cjs': '.d.cts' };
const TRIED = ['', '.js', '.mjs', '/index.js'];
const IMPORTS = [
  /^\s*(?:import|export)\b[^;'"]*?\bfrom\s*(['"])(\.{1,2}\/[^'"]+)\1/gm,
  /^\s*import\s*(['"])(\.{1,2}\/[^'"]+)\1/gm,
  /\bimport\(\s*(['"])(\.{1,2}\/[^'"]+)\1\s*\)/g,
];
const PACKAGE = /^\s*(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^./'"][^'"]*)['"]/gm;
const VIRTUAL = /(['"])(virtual:studio-[^'"]+)\1/g;
const VIRTUAL_FOLDER = 'studio-virtual';
const GLOB = /\bimport\.meta\.glob\(\s*(?:(['"])([^'"]+)\1(?=\s*[,)])|\[((?:\s*(['"])[^'"]+\4\s*,?)+)\](?=\s*[,)]))?/g;
const GLOB_PART = /\*\*\/|\*\*|\*|\?|\{([^}]*)\}|[.+^$()|[\]\\]/g;

const options = readCommand({
  name: 'export code',
  usage: `usage: node studio/bin/studio.mjs export code <studio file or folder>... --to <project folder> [--force]
       node studio/bin/studio.mjs export code --check --to <project folder>`,
  flags: [
    flag('--to <folder>', 'the folder of the project the code goes into, from the project root'),
    flag('--check', 'copies nothing: says per file whether the game changed its copy and whether the Studio file is newer'),
    flag('--force', 'overwrites copies the game changed, and files of the game not from an export'),
  ],
  notes: `Studio paths are from the Studio root (engine/render/pace.js). Relative imports are followed and copied with the same layout; package imports stay as they are. ${MANIFEST} in the target folder records each file's Studio commit and content hash.`,
  check(given) {
    if (!given.to) throw new Error('needs --to <folder>');
    if (Boolean(given.check) === Boolean(given.args.length)) throw new Error('takes Studio paths, or --check alone');
    return given;
  },
});

const target = resolve(PROJECT, options.to);
const manifestFile = join(target, MANIFEST);
const shown = (path) => path.split(sep).join('/');
const inside = (folder, path) => path === folder || path.startsWith(`${folder}${sep}`);

function studioCommit() {
  const done = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: STUDIO, encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`the Studio folder is not a git checkout: ${done.stderr.trim()}`);
  return done.stdout.trim();
}

function readManifest() {
  if (!existsSync(manifestFile)) return null;
  const broken = `${shown(relative(PROJECT, manifestFile))} is not a ${FORMAT} manifest`;
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  } catch (error) {
    throw new Error(`${broken}: ${error.message}`);
  }
  if (manifest?.format !== FORMAT || typeof manifest.files !== 'object') throw new Error(broken);
  return manifest;
}

function filesUnder(path) {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => filesUnder(join(path, entry.name)));
}

const globSource = (pattern) => pattern.replace(GLOB_PART, (part, choices) => {
  if (part === '**/') return '(?:.*/)?';
  if (part === '**') return '.*';
  if (part === '*') return '[^/]*';
  if (part === '?') return '[^/]';
  if (choices !== undefined) return `(?:${choices.split(',').map(globSource).join('|')})`;
  return `\\${part}`;
});

function globbed(file, patterns) {
  const from = shown(relative(STUDIO, file));
  if (!patterns.every((pattern) => /^!?\.{1,2}\//.test(pattern))) {
    console.log(`not followed: ${from} globs ${patterns.join(', ')}, not all from its own folder`);
    return [];
  }
  const absolute = (pattern) => shown(resolve(dirname(file), pattern));
  const tests = (list) => list.map((pattern) => new RegExp(`^${globSource(absolute(pattern))}$`));
  const wanted = patterns.filter((pattern) => !pattern.startsWith('!'));
  const kept = tests(wanted), dropped = tests(patterns.filter((pattern) => pattern.startsWith('!')).map((pattern) => pattern.slice(1)));
  const bases = wanted.map((pattern) => resolve(dirname(file), pattern.split('/').filter((_, at, parts) => !parts.slice(0, at + 1).some((part) => /[*?{]/.test(part))).join('/')));
  const files = [...new Set(bases.filter((base) => existsSync(base)).flatMap(filesUnder))].filter((path) => {
    const name = shown(path);
    return kept.some((test) => test.test(name)) && !dropped.some((test) => test.test(name));
  });
  for (const found of files) if (!inside(STUDIO, found)) throw new Error(`${from} globs ${shown(relative(STUDIO, found))}, outside the Studio`);
  return files;
}

function globsOf(file, text) {
  return [...text.matchAll(GLOB)].flatMap((match) => {
    const patterns = match[2] ? [match[2]] : match[3] ? [...match[3].matchAll(/(['"])([^'"]+)\1/g)].map((found) => found[2]) : null;
    if (patterns) return globbed(file, patterns);
    console.log(`not followed: ${shown(relative(STUDIO, file))} globs a computed pattern`);
    return [];
  });
}

function importedFrom(file) {
  if (!CODE.has(extname(file))) return { files: [], packages: [] };
  const text = readFileSync(file, 'utf8');
  const files = IMPORTS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[2].split('?')[0])).map((spec) => {
    const base = resolve(dirname(file), spec);
    const found = TRIED.map((end) => base + end).find((path) => existsSync(path) && statSync(path).isFile());
    if (!found) throw new Error(`${shown(relative(STUDIO, file))} imports ${spec}, which is not there`);
    if (!inside(STUDIO, found)) throw new Error(`${shown(relative(STUDIO, file))} imports ${spec}, outside the Studio`);
    return found;
  });
  return { files: [...files, ...globsOf(file, text)], packages: [...text.matchAll(PACKAGE)].map((match) => match[1]).filter((name) => !name.startsWith('virtual:')) };
}

function gather(paths) {
  const found = new Set();
  const packages = new Set();
  const waiting = paths.flatMap((path) => {
    const full = resolve(STUDIO, path);
    if (!existsSync(full) || !inside(STUDIO, full)) throw new Error(`${path} is not a Studio file or folder (paths are from the Studio root)`);
    return filesUnder(full);
  });
  while (waiting.length) {
    const file = waiting.pop();
    if (found.has(file)) continue;
    found.add(file);
    const declaration = DECLARATION[extname(file)] && file.slice(0, -extname(file).length) + DECLARATION[extname(file)];
    if (declaration && existsSync(declaration)) waiting.push(declaration);
    const imported = importedFrom(file);
    waiting.push(...imported.files);
    imported.packages.forEach((name) => packages.add(name));
  }
  return { files: [...found].sort(), packages: [...packages].sort() };
}

const virtualFileOf = (spec) => `${VIRTUAL_FOLDER}/${spec.slice('virtual:studio-'.length).replace(/[^A-Za-z0-9.-]+/g, '_')}.js`;
const virtualSpecs = (file) => (CODE.has(extname(file)) ? [...new Set([...readFileSync(file, 'utf8').matchAll(VIRTUAL)].map((match) => match[2]))] : []);
const nearPath = (from, to) => {
  const path = shown(relative(dirname(from), to));
  return path.startsWith('.') ? path : `./${path}`;
};
const keptHash = (kept) => kept && (kept.copied ?? kept.hash);
const standalone = async (spec, out) => (await import('../config.mjs')).standaloneModule(spec, out, PROJECT);

async function exportCode() {
  if (inside(STUDIO, target)) throw new Error(`--to ${options.to} is inside the Studio: export into a project folder`);
  const manifest = readManifest() ?? { format: FORMAT, files: {} };
  manifest.virtual ??= {};
  const commit = studioCommit();
  const { files, packages } = gather(options.args);
  const modules = new Map(files.flatMap(virtualSpecs).map((spec) => [spec, virtualFileOf(spec)]));
  const refused = [...files.map((file) => shown(relative(STUDIO, file))).filter((path) => {
    const copy = join(target, path);
    return existsSync(copy) && keptHash(manifest.files[path]) !== hashOf(copy);
  }), ...[...modules.values()].filter((path) => existsSync(join(target, path)) && manifest.virtual[path]?.hash !== hashOf(join(target, path)))];
  if (refused.length && !options.force) {
    for (const path of refused) console.log(`changed by the game: ${path}`);
    console.log('export code: nothing copied; --force overwrites these');
    return 1;
  }
  for (const file of files) {
    const path = shown(relative(STUDIO, file));
    const copy = join(target, path);
    const specs = virtualSpecs(file);
    mkdirSync(dirname(copy), { recursive: true });
    writeFileSync(copy, specs.length ? readFileSync(file, 'utf8').replace(VIRTUAL, (_, quote, spec) => `${quote}${nearPath(copy, join(target, modules.get(spec)))}${quote}`) : readFileSync(file));
    manifest.files[path] = { commit, hash: hashOf(file), ...(specs.length && { copied: hashOf(copy) }) };
    console.log(`copied ${path}`);
  }
  for (const [spec, path] of modules) {
    const out = join(target, path);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, await standalone(spec, out));
    manifest.virtual[path] = { spec, hash: hashOf(out) };
    console.log(`wrote ${path}: ${spec} as a plain module`);
  }
  manifest.files = Object.fromEntries(Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b)));
  manifest.virtual = Object.fromEntries(Object.entries(manifest.virtual).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`export code: ${files.length} files into ${shown(relative(PROJECT, target)) || '.'} at Studio ${commit.slice(0, 7)}`);
  if (packages.length) console.log(`packages the game must have: ${packages.join(', ')}`);
  return 0;
}

async function checkExport() {
  const manifest = readManifest();
  if (!manifest) throw new Error(`no ${MANIFEST} in ${options.to}`);
  for (const [path, kept] of Object.entries(manifest.files)) {
    const { commit, hash } = kept;
    const copy = join(target, path);
    const studioFile = join(STUDIO, path);
    const states = [
      !existsSync(copy) ? 'gone from the game' : hashOf(copy) !== keptHash(kept) ? 'changed by the game' : null,
      !existsSync(studioFile) ? 'gone from the Studio' : hashOf(studioFile) !== hash ? 'newer in the Studio' : null,
    ].filter(Boolean);
    console.log(`${path}  ${states.length ? states.join(', ') : 'same as exported'} (Studio ${commit.slice(0, 7)})`);
  }
  for (const [path, { spec, hash }] of Object.entries(manifest.virtual ?? {})) {
    const out = join(target, path);
    const states = [
      !existsSync(out) ? 'gone from the game' : hashOf(out) !== hash ? 'changed by the game' : null,
      (await standalone(spec, out).then((text) => hashText(text), () => null)) !== hash ? 'the project files it holds changed: export again' : null,
    ].filter(Boolean);
    console.log(`${path}  ${states.length ? states.join(', ') : 'same as exported'} (${spec})`);
  }
  return 0;
}

try {
  process.exitCode = options.check ? await checkExport() : await exportCode();
} catch (error) {
  console.error(`export code: ${error.message}`);
  process.exitCode = 1;
}
