import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { bannerDesign, makeBanner, regionOf } from '../../made/banners/banner.js';
import { DESIGNS } from '../../made/banners/designs/index.js';
import { bannerBox, defaultPiece, isBanner } from '../../pipeline/bake/made/banners.js';
import { drawnColour } from '../models/regionWords.js';
const FILE = 'studio/banners/designs';

function partMesh(lod, { material, start, count }) {
  const geometry = new BufferGeometry(), used = new Map(), position = [], normal = [], index = [];
  for (let k = start; k < start + count; k++) {
    const v = lod.index[k];
    if (!used.has(v)) {
      used.set(v, used.size);
      position.push(lod.position[3 * v], lod.position[3 * v + 1], lod.position[3 * v + 2]);
      normal.push(lod.normal[3 * v], lod.normal[3 * v + 1], lod.normal[3 * v + 2]);
    }
    index.push(used.get(v));
  }
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setIndex(index);
  const region = regionOf(material), colour = drawnColour(region).map((v) => v / 255);
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: 0xffffff }));
  mesh.material.color.setRGB(...colour, SRGBColorSpace);
  mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, region };
}

function bannerObject(design, box) {
  const group = new Group(), geo = makeBanner(design, box, 0), lod = geo.finish(0, Object.keys(geo.parts));
  const parts = lod.groups.map((g) => partMesh(lod, g));
  for (const { mesh } of parts) group.add(mesh);
  group.userData.ready = import('../models/regionLook.js').then(({ regionMaterial }) => Promise.all(parts.map(async (part) => { part.mesh.material = await regionMaterial(part.region); }))).catch(() => {});
  return group;
}

const STUDIO_BANNERS = { file: FILE, designs: DESIGNS, isBanner, bannerBox, defaultPiece };

export function madeAsset(asset, banners = []) {
  const maker = [...banners, STUDIO_BANNERS].find((one) => one.isBanner(asset.id));
  if (!maker) return asset;
  const { designs } = maker, box = maker.bannerBox(asset.id), kind = bannerDesign(maker.defaultPiece(asset.id).split('~')[1], designs).kind;
  const names = Object.keys(designs).filter((name) => designs[name].kind === kind);
  return {
    ...asset,
    source: 'Made in code',
    file: maker.file,
    group: 'Made in code',
    variants: names.map((name) => ({ key: name, label: designs[name].label, count: 0, params: { design: name } })),
    build: ({ design }) => bannerObject(designs[design ?? names[0]], box),
  };
}
