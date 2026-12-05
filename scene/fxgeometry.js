import { Group, InstancedMesh, Matrix4 } from 'three';
import { bakedUrl } from '../catalogue/listing.js';
import { placedMatrix } from '../models/frame.js';
import { ranked } from '../render/frame.js';
import { drawnAfter } from '../shared/shot.js';

const holders = new Set();
const files = new Map();
const on = new Set();
const hides = new Map();
const IN_PLACE = { at: [0, 0, 0], turn: 0, scale: [1, 1, 1] };
let bound = null;
let listing = null;
let placeListing = null;

const listed = () => {
  listing ??= fetch(bakedUrl('models.json')).then((response) => (response.ok ? response.json() : {})).then((read) => read.models ?? {}).catch(() => ({}));
  return listing;
};

export const wantedGeometry = (entry, isOn) => Object.entries(entry?.effects ?? {}).filter(([id]) => isOn(id)).map(([id, { file }]) => ({ id, file }));

function partsOf(file) {
  if (!files.has(file)) {
    files.set(file, import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader().loadAsync(bakedUrl(file))).then((gltf) => {
      const parts = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((object) => {
        if (object.isMesh) parts.push({ geometry: object.geometry, material: object.material, matrix: object.matrixWorld.clone() });
      });
      return parts;
    }));
  }
  return files.get(file);
}

function fill(holder) {
  holder.userData.filled ??= partsOf(holder.userData.file).then((parts) => {
    const placed = holder.userData.placements.map(placedMatrix);
    for (const [k, part] of parts.entries()) {
      const mesh = new InstancedMesh(part.geometry, part.material, placed.length);
      placed.forEach((matrix, i) => mesh.setMatrixAt(i, new Matrix4().multiplyMatrices(matrix, part.matrix)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      ranked(mesh, `3|${holder.userData.effect}|${holder.userData.model}|${k}`);
      holder.add(mesh);
    }
    bound?.restate?.(holder.children);
  }, (error) => console.warn(`no ${holder.userData.effect} geometry for ${holder.userData.model}: run "studio bake"`, error));
  return holder.userData.filled;
}

export async function geometryGroups(model, placements) {
  return wantedGeometry((await listed())[model], () => true).map(({ id, file }) => {
    const holder = new Group();
    Object.assign(holder.userData, { fxGeometry: id, effect: id, model, file, placements });
    holder.visible = on.has(id);
    holders.add(holder);
    if (holder.visible) drawnAfter(fill(holder));
    return holder;
  });
}

export async function placeGeometryGroups(path, layerMeshes) {
  placeListing ??= fetch(bakedUrl('places.json')).then((response) => (response.ok ? response.json() : {})).then((read) => read.places ?? {}).catch(() => ({}));
  const made = wantedGeometry((await placeListing)[path], () => true).map(({ id, file }) => {
    const holder = new Group();
    Object.assign(holder.userData, { fxGeometry: id, effect: id, model: path, file, placements: [IN_PLACE], layerMeshes });
    holder.visible = on.has(id);
    holders.add(holder);
    if (holder.visible) drawnAfter(fill(holder));
    return holder;
  });
  hideLayers();
  return made;
}

function hideLayers() {
  const shown = [...holders].filter((holder) => holder.userData.layerMeshes);
  for (const holder of shown) for (const mesh of holder.userData.layerMeshes) mesh.visible = true;
  for (const holder of shown) {
    if (!holder.visible) continue;
    const hidden = hides.get(holder.userData.effect) ?? [];
    for (const mesh of holder.userData.layerMeshes) if (hidden.includes(mesh.userData.layer)) mesh.visible = false;
  }
}

export function showGeometry(effects, view) {
  bound = view ?? bound;
  on.clear();
  for (const { effect, on: drawnNow } of effects) {
    if (drawnNow) on.add(effect.id);
    hides.set(effect.id, effect.hides ?? []);
  }
  const loads = [];
  for (const holder of holders) {
    holder.visible = on.has(holder.userData.effect);
    if (holder.visible) loads.push(fill(holder));
  }
  hideLayers();
  bound?.invalidate();
  return Promise.all(loads);
}
