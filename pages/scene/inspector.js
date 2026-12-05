import { Box3, Box3Helper, Color, Raycaster } from 'three';
import { loadModel } from '../../engine/models/load.js';
import { placedMatrix } from '../../engine/models/frame.js';
import { TEXTURE_SLOTS } from '../../engine/models/textures.js';
import { catalogue, deskUrl } from '../../engine/catalogue/listing.js';

const KEY = 'KeyI';
const CLICK_PIXELS = 5;
const PICKED = new Color(0xffc23d);
const TYPING = 'input, textarea, select';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const count = (n) => Math.round(n).toLocaleString('en-GB');
const trianglesOf = (geometry) => (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;

export function identify(hit) {
  for (let at = hit.object; at; at = at.parent) if (at.userData.fromSource) return { asset: at.userData.asset, node: at.userData.node, copy: at.userData.copy, root: at, code: true };
  const { placements, batched, models, model, part } = hit.object.userData;
  if (placements && hit.instanceId !== undefined) return { asset: model, part, node: placements[hit.instanceId].path, copy: placements[hit.instanceId].copy, mesh: hit.object, placement: placements[hit.instanceId] };
  if (batched) return { asset: models.join(', '), batched: true, mesh: hit.object };
  return null;
}

function texturesOf(material) {
  return TEXTURE_SLOTS.filter((slot) => material[slot]).map((slot) => {
    const image = material[slot].image ?? material[slot].source?.data;
    return `${slot} ${image?.width ?? '?'} x ${image?.height ?? '?'}${material[slot].isCompressedTexture ? ' compressed' : ''}`;
  });
}

function materialLines(materials) {
  return [...new Set(materials)].map((material) => {
    const textures = texturesOf(material);
    return `${material.name || material.type}${material.userData.region ? ` (region ${material.userData.region.material})` : ''}${textures.length ? `: ${textures.join(', ')}` : ': no texture'}`;
  });
}

function lookOf(listed, code) {
  if (code) return listed ? `record status ${listed.status}, built by the prop source` : 'built by the prop source, no record';
  if (!listed) return 'no record: drawn as delivered';
  if (listed.painted) return 'painted: its own textures';
  if (listed.regions) return 'regions file: each part in its shared material';
  return listed.look ? `look ${typeof listed.look === 'string' ? listed.look : JSON.stringify(listed.look)}` : 'as delivered';
}

async function describe(found) {
  const listed = found.batched ? null : (await catalogue()).get(found.asset);
  if (found.code) {
    const meshes = [];
    found.root.traverse((node) => { if (node.isMesh) meshes.push(node); });
    return { level: 'built in code, no levels', triangles: meshes.reduce((sum, mesh) => sum + trianglesOf(mesh.geometry) * (mesh.isInstancedMesh ? mesh.count : 1), 0), materials: materialLines(meshes.flatMap((mesh) => [mesh.material].flat())), look: lookOf(listed, true), listed, box: new Box3().setFromObject(found.root) };
  }
  if (found.batched) return { level: 'merged by ?batch, no levels', triangles: trianglesOf(found.mesh.geometry), materials: materialLines([found.mesh.material].flat()), look: 'merged', listed: null, box: new Box3().setFromObject(found.mesh) };
  const model = await loadModel(found.asset);
  const level = model.levelled ? Math.max(0, model.parts[found.part].levels.indexOf(found.mesh.geometry)) : null;
  const drawn = model.parts.map((part) => part.levels[Math.min(level ?? 0, part.levels.length - 1)]);
  const box = model.box().clone().applyMatrix4(placedMatrix(found.placement)).applyMatrix4(found.mesh.parent.matrixWorld);
  return { level: level === null ? 'as delivered, no levels baked' : `${level} of ${model.parts[found.part].levels.length - 1}`, triangles: drawn.reduce((sum, geometry) => sum + trianglesOf(geometry), 0), materials: materialLines(model.parts.flatMap((part) => [part.material].flat())), look: lookOf(listed, false), listed, box };
}

export function createInspector(studio, panel, { root, propsPage }) {
  const ray = new Raycaster(), canvas = studio.renderer.domElement;
  let on = false, pressed = null, marker = null;
  const clear = () => {
    marker?.removeFromParent();
    marker = null;
    studio.invalidate();
  };
  const toggle = (yes = !on) => {
    on = yes;
    panel.hidden = !on;
    if (on) panel.innerHTML = '<p class="soft">Click an object to see what it is (I again closes).</p>';
    else clear();
  };

  async function pick(u, v) {
    ray.setFromCamera({ x: u * 2 - 1, y: 1 - v * 2 }, studio.camera);
    const hit = ray.intersectObject(root, true).find((one) => one.object.isMesh && one.object.visible);
    const found = hit && identify(hit);
    clear();
    if (!found) {
      panel.innerHTML = '<p class="soft">Nothing of the catalogue there.</p>';
      return;
    }
    const facts = await describe(found);
    marker = new Box3Helper(facts.box, PICKED);
    studio.view.scene.add(marker);
    studio.invalidate();
    const record = facts.listed ? `<a href="${esc(deskUrl(`file/catalogue/${encodeURIComponent(found.asset)}.json`))}" target="_blank">record</a>` : '';
    const lines = [
      ['Asset', found.asset], ['Node', found.node ?? 'merged'], ['Copy', found.copy ?? 'merged'], ['Level', facts.level],
      ['Triangles', count(facts.triangles)], ['Look', facts.look],
    ];
    panel.innerHTML = `<h2>${esc(found.asset)}</h2><dl>${lines.map(([term, value]) => `<dt>${term}</dt><dd>${esc(value)}</dd>`).join('')}</dl><h3>Materials</h3><ul>${facts.materials.map((line) => `<li>${esc(line)}</li>`).join('')}</ul><p>${found.batched ? '' : `<a href="${esc(propsPage(found.asset))}" target="_blank">prop page</a> `}${record}</p>`;
    console.log([...lines.map(([term, value]) => `${term}: ${value}`), ...facts.materials].join('\n'));
  }

  window.addEventListener('keydown', (e) => {
    if (e.code !== KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.(TYPING)) return;
    toggle();
  });
  canvas.parentElement.addEventListener('pointerdown', (e) => { pressed = [e.clientX, e.clientY]; }, true);
  canvas.parentElement.addEventListener('click', (e) => {
    if (!on || e.target !== canvas) return;
    e.stopPropagation();
    const still = pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) <= CLICK_PIXELS;
    if (!still) return;
    const rect = canvas.getBoundingClientRect();
    const locked = document.pointerLockElement === canvas;
    pick(locked ? 0.5 : (e.clientX - rect.left) / rect.width, locked ? 0.5 : (e.clientY - rect.top) / rect.height);
  }, true);
  return { toggle, pick };
}
