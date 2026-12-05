const HERE = import.meta.url;
const FX = '../scene/fx/', OWN = './features/', PROFILE_FOLDER = './profiles/';
const FAMILIES = ['geometry', 'surface', 'light', 'frame', 'scene'];
const EFFECT_FAMILIES = ['geometry', 'surface', 'light', 'frame'];
export const STUDIO_SOURCE = 'studio', PROJECT_SOURCE = 'project';
export const STEPS = ['shadows', 'scene', 'sky', 'copy', 'see-through', 'picture', 'map'];
const STEP_OF_FAMILY = { geometry: 'scene', surface: 'scene', light: 'scene', frame: 'picture', scene: 'scene' };
export const WORDS = ['all', 'none', 'default'];
export const GROUPS = { stone: 'Stone', frost: 'Frost and snow', light: 'Light and sky', glass: 'Glass, gilt and water', things: 'Props and people', picture: 'The whole picture' };
export const ON_TRIAL = 'On trial';

const STUDIO_FOLDER = 'engine/';
export const besideRender = (studioFile) => `../${studioFile.slice(STUDIO_FOLDER.length)}`;
const studioPath = (file) => file.replace(/^\.\.\//, STUDIO_FOLDER).replace(/^\.\//, `${STUDIO_FOLDER}render/`);
const studioFiles = (found) => Object.fromEntries(Object.entries(found).map(([file, note]) => [studioPath(file), note]));

const globbed = import.meta.env
  ? {
    effects: studioFiles(import.meta.glob('../scene/fx/*.json', { eager: true, import: 'default' })),
    features: studioFiles(import.meta.glob('./features/*.json', { eager: true, import: 'default' })),
    profiles: studioFiles(import.meta.glob('./profiles/*.json', { eager: true, import: 'default' })),
  }
  : null;

const projectModules = async () => ({
  effects: (await import('virtual:studio-files/{effects}/*.json')).default,
  features: (await import('virtual:studio-files/{features}/*.json')).default,
  profiles: (await import('virtual:studio-files/{profiles}/*.json')).default,
  code: Object.keys((await import('virtual:studio-lazy/{effects}/*.js')).default),
});

const nodeModule = (name) => import(/* @vite-ignore */ name);

async function studioOnDisk() {
  const { existsSync, readdirSync, readFileSync } = await nodeModule('node:fs');
  const studio = (folder) => {
    const at = new URL(folder, HERE);
    if (!existsSync(at)) return {};
    return Object.fromEntries(readdirSync(at).filter((name) => name.endsWith('.json')).map((name) => [studioPath(`${folder}${name}`), JSON.parse(readFileSync(new URL(name, at), 'utf8'))]));
  };
  return { effects: studio(FX), features: studio(OWN), profiles: studio(PROFILE_FOLDER) };
}

async function projectOnDisk(unread) {
  const { existsSync, readdirSync, readFileSync } = await nodeModule('node:fs');
  const { join, relative, sep } = await nodeModule('node:path');
  const { PROJECT } = await nodeModule(new URL('../../config.mjs', HERE).href);
  const parsed = (file, shown) => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      unread.push(`${shown}: does not read as JSON (${error.message})`);
      return null;
    }
  };
  const project = (folder) => {
    if (!folder || !existsSync(folder)) return {};
    const shown = (name) => relative(PROJECT.root, join(folder, name)).split(sep).join('/');
    return Object.fromEntries(readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => [shown(name), parsed(join(folder, name), shown(name))]).filter(([, note]) => note));
  };
  const beside = (folder) => (folder && existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.js')).map((name) => relative(PROJECT.root, join(folder, name)).split(sep).join('/')) : []);
  return { effects: project(PROJECT.effects), features: project(PROJECT.features), profiles: project(PROJECT.profiles), code: beside(PROJECT.effects) };
}

const unread = [];
const files = { ...(globbed ?? (await studioOnDisk())), project: import.meta.env ? await projectModules() : await projectOnDisk(unread).catch(projectModules), unread };
const stem = (file) => file.split('/').pop().replace(/\.json$/, '');
const listed = (value) => [value ?? []].flat();
const isColourParam = (spec) => spec?.type === 'colour' && /^#[0-9a-f]{6}$/i.test(spec.value);
const isNumberParam = (spec) => [spec?.value, spec?.min, spec?.max].every(Number.isFinite) && spec.min <= spec.max;

function paramProblems(file, params) {
  if (params === undefined) return [];
  if (!params || typeof params !== 'object' || Array.isArray(params)) return [`${file}: params must be { "<name>": { "value", "min", "max", "step"?, "unit"?, "label"? } }`];
  return Object.entries(params).filter(([, spec]) => !isColourParam(spec) && !isNumberParam(spec)).map(([name]) => `${file}: param ${name} is neither { "value", "min", "max" } numbers nor { "type": "colour", "value": "#rrggbb" }`);
}

function featureOf(file, note, { effect = false, source = STUDIO_SOURCE } = {}) {
  const problems = [];
  if (note?.id !== stem(file)) problems.push(`${file}: id "${note?.id}" is not its file name`);
  if (!FAMILIES.includes(note?.family)) problems.push(`${file}: family "${note?.family}" is not one of ${FAMILIES.join(', ')}`);
  else if (effect && !EFFECT_FAMILIES.includes(note.family)) problems.push(`${file}: an effect's family is one of ${EFFECT_FAMILIES.join(', ')}`);
  if (typeof note?.label !== 'string' || !note.label) problems.push(`${file}: label must be plain words`);
  problems.push(...paramProblems(file, note?.params));
  if (note?.override !== undefined && note.override !== true) problems.push(`${file}: override is true or absent`);
  if (note?.data !== undefined && !(Array.isArray(note.data) && note.data.every((name) => typeof name === 'string'))) problems.push(`${file}: data is a list of the names of the place data it reads`);
  if (note?.data !== undefined && !['surface', 'light', 'geometry'].includes(note?.family)) problems.push(`${file}: data is read by surface, light and geometry effects only`);
  if (note?.props !== undefined && (![true, 'coarsest', 'boxes'].includes(note.props) || note.family !== 'geometry')) problems.push(`${file}: props is true, "coarsest", "boxes" or absent, on a geometry effect`);
  if (!(note?.group in GROUPS)) problems.push(`${file}: group "${note?.group}" is not one of ${Object.keys(GROUPS).join(', ')}`);
  const plugs = note?.plugs ?? { [STEP_OF_FAMILY[note?.family]]: '' };
  if (typeof plugs !== 'object' || Array.isArray(plugs) || !plugs) problems.push(`${file}: plugs must name the steps of the frame it adds to, { "<step>": "<what>" }`);
  else for (const step of Object.keys(plugs).filter((step) => !STEPS.includes(step))) problems.push(`${file}: plugs into "${step}", which is not a step of the frame (${STEPS.join(', ')})`);
  const feature = {
    ...note,
    file,
    effect,
    source,
    default: note?.default === true,
    always: note?.always === true,
    page: note?.page === true,
    trial: note?.trial === true,
    live: note?.live !== false,
    order: note?.order ?? 0,
    params: note?.params ?? {},
    plugs: typeof plugs === 'object' && plugs ? plugs : {},
    needs: listed(note?.needs),
    replaces: listed(note?.replaces),
    hides: listed(note?.hides),
    slots: listed(note?.slots),
  };
  return { feature, problems };
}

const readAll = (found, options) => Object.entries(found).map(([file, note]) => featureOf(file, note, options));

function withProject(studio, project, nameOf, fileOf, kind) {
  const kept = new Map(studio.map((entry) => [nameOf(entry), entry])), problems = [];
  const ownNames = new Set();
  for (const entry of project) {
    const name = nameOf(entry), file = fileOf(entry), override = (entry.note ?? entry.feature)?.override === true;
    if (ownNames.has(name)) {
      problems.push(`${file}: the project has two ${kind}s ${name}`);
      continue;
    }
    ownNames.add(name);
    const studioOne = studio.find((one) => nameOf(one) === name);
    if (studioOne && !override) problems.push(`${file}: the Studio has a ${kind} ${name} (${fileOf(studioOne)}); write "override": true to draw this one instead`);
    else if (!studioOne && override) problems.push(`${file}: "override": true, but the Studio has no ${kind} ${name} to replace`);
    else kept.set(name, entry);
  }
  return { kept: [...kept.values()], problems };
}

const studioRead = [...readAll(files.effects, { effect: true }), ...readAll(files.features)];
const projectRead = [...readAll(files.project.effects, { effect: true, source: PROJECT_SOURCE }), ...readAll(files.project.features, { source: PROJECT_SOURCE })];
const notesMerged = withProject(studioRead, projectRead, ({ feature: f }) => f.id, ({ feature: f }) => f.file, 'feature');
const codeFileOf = (f) => f.file.replace(/\.json$/, '.js');
const studioEffect = (id) => studioRead.find(({ feature: f }) => f.effect && f.id === id)?.feature ?? null;
for (const { feature: f } of [...studioRead, ...projectRead].filter(({ feature: each }) => each.effect)) {
  const borrowed = f.source === PROJECT_SOURCE && f.override && !files.project.code.includes(codeFileOf(f)) && studioEffect(f.id);
  Object.assign(f, borrowed ? { codeSource: STUDIO_SOURCE, codeFile: codeFileOf(borrowed) } : { codeSource: f.source, codeFile: codeFileOf(f) });
}
const codeMissing = projectRead.filter(({ feature: f }) => f.effect && f.codeSource === PROJECT_SOURCE && !files.project.code.includes(f.codeFile)).map(({ feature: f }) => `${f.file}: no ${f.id}.js beside it (an override of a Studio effect may leave it out and run the Studio's)`);
export const FEATURES = notesMerged.kept.map(({ feature }) => feature).sort((a, b) => Number(b.default) - Number(a.default) || a.order - b.order || a.id.localeCompare(b.id));
const byId = new Map(FEATURES.map((feature) => [feature.id, feature]));
export const feature = (id) => byId.get(id);

export function adoptFeature(file, note) {
  if (byId.has(note?.id)) return { feature: null, problems: [`${file}: an effect ${note.id} is already drawn (${byId.get(note.id).file})`] };
  const { feature: made, problems } = featureOf(file, note, { effect: true, source: PROJECT_SOURCE });
  if (problems.length) return { feature: null, problems };
  Object.assign(made, { trial: true, default: false, always: false });
  FEATURES.push(made);
  byId.set(made.id, made);
  return { feature: made, problems };
}

const studioProfiles = Object.entries(files.profiles).map(([file, profile]) => ({ file, name: stem(file), note: profile }));
const projectProfiles = Object.entries(files.project.profiles).map(([file, profile]) => ({ file, name: stem(file), note: profile }));
const profilesMerged = withProject(studioProfiles, projectProfiles, ({ name }) => name, ({ file }) => file, 'profile');
export const PROFILE_FILES = Object.fromEntries(profilesMerged.kept.map(({ name, file }) => [name, file]));

export const NOTE_PROBLEMS = [
  ...files.unread,
  ...codeMissing,
  ...notesMerged.problems,
  ...profilesMerged.problems,
  ...[...studioRead, ...projectRead].flatMap(({ problems }) => problems),
  ...FEATURES.flatMap((f) => [...f.needs, ...f.replaces].filter((id) => !byId.has(id)).map((id) => `${f.file}: no feature "${id}" to need or replace`)),
  ...FEATURES.filter((f) => f.always && !f.default).map((f) => `${f.file}: always on, so it must be drawn by default`),
  ...FEATURES.filter((f) => f.page && f.default).map((f) => `${f.file}: a page's own light is drawn only where a profile asks for it, never by default`),
  ...FEATURES.filter((f) => f.trial && f.default).map((f) => `${f.file}: a feature on trial is drawn only where it is named, never by default`),
];
for (const problem of NOTE_PROBLEMS) console.warn(problem);

export const PROFILES = Object.fromEntries(profilesMerged.kept.map(({ name, note }) => [name, note]));
export const DEFAULT_ON = FEATURES.filter((f) => f.default).map((f) => f.id);
export const everyday = (f) => !f.debug && !f.page && !f.trial;
const EVERYDAY = FEATURES.filter(everyday).map((f) => f.id);
export const groupEffects = (group) => FEATURES.filter((f) => f.group === group && !f.default && everyday(f)).map((f) => f.id);

export const wordsOf = (text) => String(text ?? '').split(',').map((word) => word.trim()).filter(Boolean);

export function pickFeatures(text, start = DEFAULT_ON) {
  const on = new Set(start), problems = [], removed = new Set(), asked = new Set();
  for (const word of wordsOf(text)) {
    const id = word.replace(/^-/, '');
    if (word === 'all') EVERYDAY.forEach((each) => on.add(each));
    else if (word === 'none') on.clear();
    else if (word === 'default') {
      on.clear();
      DEFAULT_ON.forEach((each) => on.add(each));
    } else if (id in GROUPS) {
      for (const each of groupEffects(id)) {
        if (word.startsWith('-')) on.delete(each);
        else on.add(each);
      }
    } else if (!byId.has(id)) problems.push(`no feature "${id}": ${[...WORDS, ...Object.keys(GROUPS), ...byId.keys()].join(', ')}`);
    else if (word.startsWith('-')) {
      on.delete(id);
      asked.delete(id);
      removed.add(id);
    } else {
      on.add(id);
      asked.add(id);
      removed.delete(id);
    }
  }
  for (const f of FEATURES.filter((each) => each.always && !on.has(each.id))) {
    if (removed.has(f.id)) problems.push(`${f.id} cannot be switched off: ${f.label} is never optional${replacersOf(f.id).length ? `; ${replacersOf(f.id).join(' or ')} replaces it` : ''}`);
    on.add(f.id);
  }
  return { on, asked, problems };
}

const replacersOf = (id) => FEATURES.filter((f) => f.replaces.includes(id)).map((f) => f.id);

export function drawnOf(on, asked = new Set()) {
  const drawn = new Set([...on].filter((id) => !FEATURES.some((f) => on.has(f.id) && f.replaces.includes(id))));
  const refused = [], dropped = [];
  for (let changed = true; changed;) {
    changed = false;
    for (const id of drawn) {
      const missing = byId.get(id).needs.filter((need) => !drawn.has(need));
      if (!missing.length) continue;
      drawn.delete(id);
      (asked.has(id) ? refused : dropped).push(`${id} needs ${missing.join(' and ')}, which ${missing.length > 1 ? 'are' : 'is'} off`);
      changed = true;
    }
  }
  return { drawn, refused, dropped };
}

export function featuresFrom(text) {
  const { on, asked, problems } = pickFeatures(text);
  const { drawn, refused, dropped } = drawnOf(on, asked);
  return { on, drawn, dropped, problems: [...problems, ...refused] };
}

export function shortestWords(on, from = DEFAULT_ON) {
  const start = new Set(from);
  const relative = (base) => [...FEATURES.filter((f) => on.has(f.id) && !base.has(f.id)).map((f) => f.id), ...FEATURES.filter((f) => !on.has(f.id) && base.has(f.id)).map((f) => `-${f.id}`)];
  const choices = [relative(start), ['all', ...relative(new Set(EVERYDAY))], ['default', ...relative(new Set(DEFAULT_ON))], ['none', ...relative(new Set(FEATURES.filter((f) => f.always).map((f) => f.id)))]];
  const words = choices.reduce((a, b) => (b.join(',').length < a.join(',').length ? b : a));
  return words.join(',');
}
