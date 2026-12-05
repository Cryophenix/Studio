import { FEATURES, GROUPS, PROFILES, feature, featuresFrom, pickFeatures, wordsOf } from './features.js';

export const SWITCHES = [
  { name: 'fx', kind: 'features', default: '', live: true, meaning: 'the features drawn, as words applied in order to the ones drawn by default: a,-b | all,-b | none,a | default (all leaves out debug features, features on trial and the lights of single pages; none keeps only what is never optional)' },
  { name: 'show', kind: 'effects', default: 'none', live: true, meaning: 'surface effects drawn as their mask alone, without tone mapping or haze (each is switched on too)' },
  { name: 'set', kind: 'settings', default: '', live: true, meaning: 'feature params, <id>.<param>=<number or #rrggbb>;... (merged per param)' },
  { name: 'far', kind: 'choice', values: ['near', 'all'], default: 'near', live: true, meaning: 'all: the geometry effects drawn at every distance instead of within their reach' },
  { name: 'lod', kind: 'level', default: 'auto', live: false, meaning: 'the level of the props\' lighter versions: auto by distance, or <n> every model at level n' },
  { name: 'shadow', kind: 'size', default: 4096, live: false, meaning: 'the size of the shadow map in pixels' },
  { name: 'crystal', kind: 'choice', values: ['cheap', 'full'], default: 'full', live: false, meaning: 'the grown crystals\' material: full sees what stands behind, bent, in one copy of the drawn picture per frame; cheap sees only the sky' },
];

export const PLAIN = 'plain';
const PROFILE = 'profile';
const PAGE_PROFILE = 'meta[name="profile"]';
const SETTING = /^([a-z0-9-]+)\.([A-Za-z0-9_]+)=(-?[0-9.eE+-]+|#[0-9a-fA-F]{6})$/;
const YES = ['', 'true', '1', 'on', 'yes'], NO = ['false', '0', 'off', 'no'];


const byName = Object.fromEntries(SWITCHES.map((spec) => [spec.name, spec]));
const DEFAULTS = Object.freeze(Object.fromEntries(SWITCHES.map((spec) => [spec.name, spec.kind === 'settings' ? {} : spec.default])));

export function settingsOf(text) {
  const out = {};
  for (const item of String(text ?? '').split(';').map((s) => s.trim()).filter(Boolean)) {
    const match = SETTING.exec(item);
    if (match) out[`${match[1]}.${match[2]}`] = match[3].startsWith('#') ? match[3] : Number(match[3]);
    else console.warn(`fx setting ${item}: expected <id>.<param>=<number or #rrggbb>`);
  }
  return out;
}

function readSwitch(name, raw) {
  const spec = byName[name];
  if (spec.kind === 'effects' || spec.kind === 'features') return String(raw);
  if (spec.kind === 'settings') return typeof raw === 'object' && raw ? { ...raw } : settingsOf(raw);
  if (spec.kind === 'flag') {
    const word = String(raw).toLowerCase();
    if (raw === true || YES.includes(word)) return true;
    if (raw === false || NO.includes(word)) return false;
  }
  if (spec.kind === 'choice' && spec.values.includes(String(raw))) return String(raw);
  if (spec.kind === 'level') {
    if (String(raw) === 'auto') return String(raw);
    if (/^\d+$/.test(String(raw))) return Number(raw);
  }
  if (spec.kind === 'size' && /^\d+$/.test(String(raw)) && Number(raw) > 0) return Number(raw);
  return undefined;
}

export function checkProfile(name, profile) {
  const problems = [];
  if (!profile || typeof profile !== 'object' || typeof profile.switches !== 'object' || !profile.switches) return [`${name}: expected { "label", "note", "switches": { ... } }`];
  for (const [key, raw] of Object.entries(profile.switches)) {
    if (!byName[key]) problems.push(`${name}: no switch "${key}" (${SWITCHES.map((spec) => spec.name).join(', ')})`);
    else if (readSwitch(key, raw) === undefined) problems.push(`${name}: ${key} cannot be ${JSON.stringify(raw)}`);
  }
  if (profile.group !== undefined && !(profile.group in GROUPS)) problems.push(`${name}: group "${profile.group}" is not one of ${Object.keys(GROUPS).join(', ')}`);
  if (profile.budgetMs !== undefined && !(typeof profile.budgetMs === 'number' && profile.budgetMs > 0)) problems.push(`${name}: budgetMs must be the milliseconds a frame may take, above 0`);
  if (!problems.length) problems.push(...featuresFrom(profile.switches.fx).problems.map((problem) => `${name}: ${problem}`));
  return problems;
}

export const profileProblems = (profiles = PROFILES) => Object.entries(profiles).flatMap(([name, profile]) => checkProfile(name, profile).map((problem) => `profile ${problem}`));

export function lightestProfile(words, profiles = PROFILES) {
  const groups = new Set([...pickFeatures(words).on].filter((id) => !feature(id).default).map((id) => feature(id).group));
  const [group] = groups;
  const name = groups.size === 1 ? Object.keys(profiles).sort().find((each) => profiles[each].group === group) : undefined;
  return name ? { profile: name, words: [`-${group}`, ...wordsOf(words)].join(',') } : { profile: PLAIN, words };
}

const afterAmpersand = (hash) => new URLSearchParams(String(hash ?? '').replace(/^#/, '').split('&').slice(1).join('&'));

function layer(values, from, words, origin) {
  for (const [name, raw] of words) {
    if (!byName[name]) continue;
    const value = readSwitch(name, raw);
    if (value === undefined) {
      console.warn(`${origin}: ${name}=${raw} is not a value of ${name}; kept ${JSON.stringify(values[name])}`);
      continue;
    }
    const kind = byName[name].kind;
    values[name] = kind === 'settings' ? { ...values[name], ...value } : kind === 'features' ? [values[name], value].filter(Boolean).join(',') : value;
    from[name] = origin;
  }
}

const addressWords = (params) => SWITCHES.filter((spec) => params.has(spec.name)).map((spec) => [spec.name, params.get(spec.name)]);

function resolveSwitches({ search = '', hash = '', page = PLAIN, profiles = PROFILES, upTo = 'hash' } = {}) {
  const query = new URLSearchParams(search), local = afterAmpersand(hash);
  const profile = local.get(PROFILE) ?? query.get(PROFILE) ?? page;
  const chosen = profiles[profile] ?? (profile === PLAIN ? { switches: {} } : null);
  if (!chosen) throw new Error(`no rendering profile "${profile}": ${Object.keys(profiles).sort().join(', ') || 'none found'} (studio/render/profiles and the project's profiles)`);
  const problems = checkProfile(profile, chosen);
  if (problems.length) throw new Error(`rendering profile ${problems.join('; ')}`);
  const values = structuredClone(DEFAULTS), from = Object.fromEntries(SWITCHES.map((spec) => [spec.name, 'default']));
  layer(values, from, Object.entries(chosen.switches), 'profile');
  layer(values, from, addressWords(query), 'query');
  if (upTo === 'hash') layer(values, from, addressWords(local), 'hash');
  const features = featuresFrom(values.fx);
  return { profile, profileFrom: local.has(PROFILE) ? 'hash' : query.has(PROFILE) ? 'query' : 'default', values, from, features };
}

const pageProfile = () => (typeof document === 'undefined' ? PLAIN : document.querySelector(PAGE_PROFILE)?.content || PLAIN);
const here = () => (typeof location === 'undefined' ? { search: '', hash: '' } : { search: location.search, hash: location.hash, page: pageProfile() });

const atLoad = resolveSwitches(here());

export const switches = Object.freeze(atLoad.values);
export const drawn = (id) => atLoad.features.drawn.has(id);
export const switchGiven = (name) => atLoad.from[name] !== 'default';
const fixedAtLoad = FEATURES.filter((feature) => !feature.live);
export const liveSwitches = () => resolveSwitches(here()).values;
export const baselineSwitches = () => resolveSwitches({ ...here(), upTo: 'query' }).values;
export const currentProfile = () => resolveSwitches(here()).profile;
export const profiles = () => Object.entries(PROFILES).map(([name, { label, note }]) => ({ name, label: label ?? name, note: note ?? '' })).sort((a, b) => (a.name === PLAIN ? -1 : b.name === PLAIN ? 1 : a.name.localeCompare(b.name)));

export function reloadNeeded() {
  const now = resolveSwitches(here());
  return SWITCHES.some((spec) => !spec.live && JSON.stringify(now.values[spec.name]) !== JSON.stringify(atLoad.values[spec.name]))
    || fixedAtLoad.some(({ id }) => now.features.drawn.has(id) !== drawn(id));
}

export function profileInHash() {
  const resolved = resolveSwitches(here());
  return resolved.profileFrom === 'hash' ? `${PROFILE}=${resolved.profile}` : '';
}

export function addressWithProfile(name) {
  const query = new URLSearchParams(location.search);
  for (const spec of SWITCHES) query.delete(spec.name);
  query.delete(PROFILE);
  if (name !== pageProfile()) query.set(PROFILE, name);
  const position = location.hash.split('&')[0];
  return `${location.pathname}${String(query) ? `?${query}` : ''}${position}`;
}

export function carriedSwitches() {
  const query = new URLSearchParams(location.search), local = afterAmpersand(location.hash), carried = new URLSearchParams();
  const profile = local.get(PROFILE) ?? query.get(PROFILE);
  if (profile && profile !== pageProfile()) carried.set(PROFILE, profile);
  for (const spec of SWITCHES) {
    const given = [query.get(spec.name), local.get(spec.name)].filter((raw) => raw !== null);
    if (!given.length) continue;
    carried.set(spec.name, spec.kind === 'features' ? given.join(',') : spec.kind === 'settings' ? given.join(';') : given[given.length - 1]);
  }
  return carried;
}
