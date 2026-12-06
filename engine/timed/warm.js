import { Mesh, PlaneGeometry } from 'three';

const SPECK = new PlaneGeometry(0.01, 0.01);
const UNDER_THE_GROUND = -50;

export function createWarmer(parent) {
  const drawnOnce = (standIn) => {
    standIn.frustumCulled = false;
    standIn.onAfterRender = () => standIn.removeFromParent();
    parent.add(standIn);
  };
  return {
    warm(object) {
      const standIn = object.clone(false);
      standIn.visible = true;
      drawnOnce(standIn);
      object.frustumCulled = false;
      object.visible = false;
      return object;
    },
    warmMaterial(material, geometry = SPECK) {
      const standIn = new Mesh(geometry, material);
      standIn.position.y = UNDER_THE_GROUND;
      drawnOnce(standIn);
    },
  };
}
