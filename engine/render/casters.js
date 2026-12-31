import { BackSide, DoubleSide, FrontSide, MeshDepthMaterial } from 'three';

const SHADOW_SIDE = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide };

export const shown = (object) => [object.material].flat().some((material) => material?.visible);

export function drawnPart(scene) {
  return { traverse: (visit) => scene.traverseVisible((object) => { if (shown(object)) visit(object); }), traverseVisible: () => {} };
}

export function shadowCasters(scene, twins, lit = false) {
  const objects = new Map();
  scene.traverseVisible((object) => {
    if (object.isLight && object.castShadow) lit = true;
    if (!object.castShadow || !shown(object) || !(object.isMesh || object.isPoints || object.isLine)) return;
    const { geometry } = object;
    for (const material of [object.material].flat().filter((m) => m?.visible)) {
      const side = material.shadowSide ?? SHADOW_SIDE[material.side];
      const key = [object.isInstancedMesh, !!object.instanceColor, !!object.morphTexture, object.isSkinnedMesh, object.isBatchedMesh, side, material.map?.channel ?? -1, !!material.alphaMap, material.alphaTest > 0, !!material.displacementMap,
        Object.keys(geometry.attributes).sort().join(), Object.keys(geometry.morphAttributes).sort().join(), object.customDepthMaterial?.uuid ?? ''].join('|');
      if (objects.has(key)) continue;
      const own = object.customDepthMaterial;
      if (own) Object.assign(own, { side, map: material.map ?? null, alphaMap: material.alphaMap ?? null, alphaTest: material.alphaTest ?? 0 });
      else if (!twins.has(key)) twins.set(key, new MeshDepthMaterial({ side, map: material.map ?? null, alphaMap: material.alphaMap ?? null, alphaTest: material.alphaTest ?? 0, displacementMap: material.displacementMap ?? null }));
      objects.set(key, Object.assign(Object.create(object), { material: own ?? twins.get(key) }));
    }
  });
  return lit ? { traverse: (visit) => objects.forEach((object) => visit(object)), traverseVisible: () => {} } : null;
}
