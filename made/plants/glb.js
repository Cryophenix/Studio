import { glbFile } from '../../engine/shared/glb.js';

export function plantGlb(name, { wood, leaves, crystal }, pictures) {
  return glbFile({
    name,
    generator: 'studio plants',
    primitives: [{ surface: wood, material: 0 }, { surface: leaves, material: 1 }, { surface: crystal, material: 2 }].filter(({ surface }) => surface.count),
    pictures,
    materials: (textureOf) => [
      {
        name: 'Bark',
        pbrMetallicRoughness: { baseColorTexture: textureOf('barkColor'), metallicRoughnessTexture: textureOf('barkOrm') },
        normalTexture: textureOf('barkNormal'), occlusionTexture: textureOf('barkOrm'),
      },
      { name: 'Foliage', pbrMetallicRoughness: { baseColorTexture: textureOf('atlas'), metallicFactor: 0, roughnessFactor: 0.7 }, alphaMode: 'MASK', alphaCutoff: 0.5, doubleSided: true },
      { name: 'Crystal', pbrMetallicRoughness: { baseColorTexture: textureOf('atlas'), metallicFactor: 0, roughnessFactor: 0.15 }, alphaMode: 'MASK', alphaCutoff: 0.5, doubleSided: true },
    ],
  });
}
