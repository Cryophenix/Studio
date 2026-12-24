import { fileURLToPath } from 'node:url';
import { MeshStandardMaterial, REVISION, ShaderLib, Texture, Vector2, Vector3 } from 'three';
import { readCommand } from './cli.mjs';
import { LOOKS, lookMaterial } from '../engine/models/looks.js';
import { coordinated, laidOver, layPatch, pieceMaterial, regionMaterial } from '../engine/models/regionLook.js';
import { FINISHES, REGION_WORDS } from '../engine/models/regionWords.js';
import { channelPatch } from '../pages/models/draw.js';

const RAISED = { normal: true, orm: true };
const LAYS = [[{ map: 'uv' }, {}], [{ shuffle: true }, RAISED], [{ cut: { rows: 4, columns: 2 } }, {}], [{ cut: { rows: 4, columns: 2, stagger: 0.5, margin: 0.05 }, shuffle: true }, { ...RAISED, relief: true }], [{}, { relief: true }]];
const setLike = (maps) => ({ colour: null, normal: maps.normal ? {} : null, orm: maps.orm ? {} : null, relief: maps.relief ? {} : null, mean: new Vector3(1, 1, 1), ormMean: new Vector3(1, 1, 1), tile: new Vector2(1, 1) });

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
    ...Object.keys(FINISHES).map((finish) => ({ material: 'silk', finish, grained: true, set: null, chosen: false, laid: Boolean(FINISHES[finish].figured) })),
    ...Object.keys(REGION_WORDS).filter((material) => !REGION_WORDS[material].set).map((material) => ({ material, grained: true, occluded: true })),
    { material: 'wax', occluded: true, glow: { colour: '#ffb040' } },
  ];
  return Promise.all(regions.map(async (region) => {
    const material = await regionMaterial(region);
    return [`region ${region.material}${region.finish ? ` ${region.finish}` : ''}`, (shader) => material.onBeforeCompile(shader, null)];
  }));
}

function laidCase(laying, maps) {
  const material = new MeshStandardMaterial();
  coordinated(material, laying);
  laidOver(material, { ...setLike(maps), veins: 1 });
  return [`laid ${laying} ${JSON.stringify(maps)}`, (shader) => material.onBeforeCompile(shader, null)];
}

async function pieceCase() {
  const material = new MeshStandardMaterial({ map: new Texture() });
  await pieceMaterial(material);
  return ['piece', (shader) => material.onBeforeCompile(shader, null)];
}

function lookCase(look) {
  const material = new MeshStandardMaterial({ alphaTest: 0.5 });
  lookMaterial(material, look);
  return [`look ${look}`, (shader) => material.onBeforeCompile(shader, null)];
}

export async function shaderPatchStep() {
  const slots = LAYS.map(([chosen, maps]) => [`slot ${JSON.stringify({ ...chosen, ...maps })}`, (shader) => layPatch(setLike(maps), chosen, 0).patch(shader)]);
  const channels = [['g', true], [null, true]].map(([pick, data]) => [`models channel ${pick ?? 'raw'}`, (shader) => channelPatch(pick, data)({ ...shader, fragmentShader: ShaderLib.basic.fragmentShader })]);
  const cases = [...(await regionCases()), laidCase('both', {}), ...['both', 'along', 'none', 'piece'].map((laying) => laidCase(laying, RAISED)), await pieceCase(), ...LOOKS.map(lookCase), ...channels, ...slots];
  const results = cases.map(([name, patch]) => tried(name, patch)), problems = results.filter((result) => result.problem);
  const browser = [...new Set(results.filter((result) => result.browser).map((result) => result.name.split(' ').slice(0, 2).join(' ')))];
  const checked = results.length - results.filter((result) => result.browser).length;
  return {
    ok: !problems.length,
    said: `${problems.length ? `${problems.length} of ${checked} shader patches miss their three.js r${REVISION} chunk` : `${checked} shader patches find their chunks in three.js r${REVISION}`}${browser.length ? `; left to the browser: ${browser.join(', ')}` : ''}`,
    detail: problems.map(({ name, problem }) => `    ${name}: ${problem}`).join('\n'),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  readCommand({ name: 'shader-patches', usage: "usage: studio shader-patches\n  runs every material and effect shader patch Node can build against three.js's own chunks; exit 1 when a chunk is gone" });
  const { ok, said, detail } = await shaderPatchStep();
  console.log(said);
  if (detail) console.log(detail);
  process.exit(ok ? 0 : 1);
}
