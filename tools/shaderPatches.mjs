import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REVISION, ShaderLib } from 'three';
import { PROJECT, STUDIO } from '../config.mjs';
import { FEATURES, PROJECT_SOURCE } from '../render/features.js';
import { importAsVite } from './asVite.mjs';
import { regionMaterial } from '../models/regionLook.js';
import { FINISHES, REGION_WORDS } from '../models/regionWords.js';
import { waterMaterial } from '../scene/water.js';

const FACTS = [{}, { layer: 'glass' }, { layer: 'windows' }, { region: 'gilt' }, { model: true }, { model: true, look: 'stone' }, { place: true }, { show: true }];
const WATERS = [{}, { foam: true, clear: true }, { bed: true }];

const fresh = () => ({ vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {}, defines: {} });

const CHUNK_GONE = 'shader patch:';

function tried(name, patch) {
  try {
    patch(fresh());
    return { name };
  } catch (error) {
    return error.message.startsWith(CHUNK_GONE) ? { name, problem: error.message } : { name, browser: true };
  }
}

async function regionCases() {
  const regions = [
    ...Object.keys(FINISHES).map((finish) => ({ material: 'silk', finish, grained: true })),
    ...Object.keys(REGION_WORDS).filter((material) => !REGION_WORDS[material].set).map((material) => ({ material, grained: true, occluded: true })),
  ];
  return Promise.all(regions.map(async (region) => {
    const material = await regionMaterial(region);
    return [`region ${region.material}${region.finish ? ` ${region.finish}` : ''}`, (shader) => material.onBeforeCompile(shader, null)];
  }));
}

const codeOf = (note) => (note.source === PROJECT_SOURCE ? resolve(PROJECT.root, note.file) : join(STUDIO, note.file)).replace(/\.json$/, '.js');

async function effectCases() {
  importAsVite();
  const notes = FEATURES.filter((note) => note.effect && note.family === 'surface');
  const loaded = await Promise.all(notes.map(async (note) => {
    try {
      return { note, effect: (await import(pathToFileURL(codeOf(note)).href)).default };
    } catch {
      return { note, effect: null };
    }
  }));
  const cases = loaded.filter(({ effect }) => effect).flatMap(({ note, effect }) => {
    const values = Object.fromEntries(Object.entries(note.params ?? {}).map(([key, param]) => [key, param.value]));
    return FACTS.map((facts) => [`effect ${note.id} ${JSON.stringify(facts)}`, (shader) => effect.patch(shader, values, facts)]);
  });
  return { cases, unread: loaded.filter(({ effect }) => !effect).map(({ note }) => note.id) };
}

export async function shaderPatchStep() {
  const effects = await effectCases();
  const cases = [...(await regionCases()), ...WATERS.map((options) => [`water ${JSON.stringify(options)}`, (shader) => waterMaterial(options).onBeforeCompile(shader, null)]), ...effects.cases];
  const results = cases.map(([name, patch]) => tried(name, patch)), problems = results.filter((result) => result.problem);
  const browser = [...effects.unread, ...new Set(results.filter((result) => result.browser).map((result) => result.name.split(' ').slice(0, 2).join(' ')))];
  const checked = results.length - results.filter((result) => result.browser).length;
  return {
    ok: !problems.length,
    said: `${problems.length ? `${problems.length} of ${checked} shader patches miss their three.js r${REVISION} chunk` : `${checked} shader patches find their chunks in three.js r${REVISION}`}${browser.length ? `; left to the browser: ${browser.join(', ')}` : ''}`,
    detail: problems.map(({ name, problem }) => `    ${name}: ${problem}`).join('\n'),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { ok, said, detail } = await shaderPatchStep();
  console.log(said);
  if (detail) console.log(detail);
  process.exit(ok ? 0 : 1);
}
