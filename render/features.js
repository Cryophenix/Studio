const HERE = import.meta.url;
const FX = '../scene/fx/', OWN = './features/', PROFILE_FOLDER = './profiles/';
const FAMILIES = ['geometry', 'surface', 'light', 'frame', 'scene'];
export const STEPS = ['shadows', 'scene', 'sky', 'copy', 'see-through', 'picture', 'map'];
const STEP_OF_FAMILY = { geometry: 'scene', surface: 'scene', light: 'scene', frame: 'picture', scene: 'scene' };
export const WORDS = ['all', 'none', 'default'];
export const GROUPS = { stone: 'Stone', frost: 'Frost and snow', light: 'Light and sky', glass: 'Glass, gilt and water', things: 'Props and people', picture: 'The whole picture' };
export const ON_TRIAL = 'On trial';

const globbed = import.meta.env
  ? {
    notes: { ...import.meta.glob('../scene/fx/*.json', { eager: true, import: 'default' }), ...import.meta.glob('./features/*.json', { eager: true, import: 'default' }) },
    profiles: import.meta.glob('./profiles/*.json', { eager: true, import: 'default' }),
  }
  : null;

async function onDisk() {
  const fs = 'node:fs';
  const { existsSync, readdirSync, readFileSync } = await import(/* @vite-ignore */ fs);
  const read = (folder) => {
    const at = new URL(folder, HERE);
    if (!existsSync(at)) return {};
    return Object.fromEntries(readdirSync(at).filter((name) => name.endsWith('.json')).map((name) => [`${folder}${name}`, JSON.parse(readFileSync(new URL(name, at), 'utf8'))]));
  };
  return { notes: { ...read(FX), ...read(OWN) }, profiles: read(PROFILE_FOLDER) };
}

const files = globbed ?? (await onDisk());
const stem = (file) => file.split('/').pop().replace(/\.json$/, '');
const listed = (value) => [value ?? []].flat();

function featureOf(file, note) {
  const problems = [];
  if (note?.id !== stem(file)) problems.push(`${file}: id "${note?.id}" is not its file name`);
  if (!FAMILIES.includes(note?.family)) problems.push(`${file}: family "${note?.family}" is not one of ${FAMILIES.join(', ')}`);
  if (!(note?.group in GROUPS)) problems.push(`${file}: group "${note?.group}" is not one of ${Object.keys(GROUPS).join(', ')}`);
  const plugs = note?.plugs ?? { [STEP_OF_FAMILY[note?.family]]: '' };
  if (typeof plugs !== 'object' || Array.isArray(plugs) || !plugs) problems.push(`${file}: plugs must name the steps of the frame it adds to, { "<step>": "<what>" }`);
  else for (const step of Object.keys(plugs).filter((step) => !STEPS.includes(step))) problems.push(`${file}: plugs into "${step}", which is not a step of the frame (${STEPS.join(', ')})`);
  const feature = {
    ...note,
    file: file.replace(/^\.\.\//, '').replace(/^\.\//, 'render/'),
    effect: file.startsWith(FX),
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
  };
  return { feature, problems };
}

const read = Object.entries(files.notes).map(([file, note]) => featureOf(file, note));
export const FEATURES = read.map(({ feature }) => feature).sort((a, b) => Number(b.default) - Number(a.default) || a.order - b.order || a.id.localeCompare(b.id));
const byId = new Map(FEATURES.map((feature) => [feature.id, feature]));
export const feature = (id) => byId.get(id);

export function adoptFeature(file, note) {
  if (byId.has(note?.id)) return { feature: null, problems: [`${file}: an effect ${note.id} is already in the Studio (${byId.get(note.id).file})`] };
  const { feature: made, problems } = featureOf(file, note);
  if (problems.length) return { feature: null, problems };
  Object.assign(made, { effect: true, trial: true, default: false, always: false });
  FEATURES.push(made);
  byId.set(made.id, made);
  return { feature: made, problems };
}
const noteProblems = [
  ...read.flatMap(({ problems }) => problems),
  ...FEATURES.flatMap((f) => [...f.needs, ...f.replaces].filter((id) => !byId.has(id)).map((id) => `${f.file}: no feature "${id}" to need or replace`)),
  ...FEATURES.filter((f) => f.always && !f.default).map((f) => `${f.file}: always on, so it must be drawn by default`),
  ...FEATURES.filter((f) => f.page && f.default).map((f) => `${f.file}: a page's own light is drawn only where a profile asks for it, never by default`),
  ...FEATURES.filter((f) => f.trial && f.default).map((f) => `${f.file}: a feature on trial is drawn only where it is named, never by default`),
];
for (const problem of noteProblems) console.warn(problem);

export const PROFILES = Object.fromEntries(Object.entries(files.profiles).map(([file, profile]) => [stem(file), profile]));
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
