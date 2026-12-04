import * as THREE from 'three';
import { SUN_DIRECTION } from '../sunlight.js';

const AWAY_FROM_SUN = new THREE.Vector3(-SUN_DIRECTION.x, 0, -SUN_DIRECTION.z).normalize().setY(-0.35).normalize();

export default {
  attach({ scene }, params) {
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    hemisphere.name = 'fx-fill-light';
    hemisphere.position.set(0, 1, 0);
    const side = new THREE.DirectionalLight(0xffffff, 1);
    side.name = 'fx-fill-light-side';
    side.castShadow = false;
    side.position.copy(AWAY_FROM_SUN);
    scene.add(hemisphere, side, side.target);
    side.updateMatrixWorld();
    side.target.updateMatrixWorld();
    function apply(p) {
      hemisphere.color.set(p.skyColour).multiplyScalar(p.skyStrength);
      hemisphere.groundColor.set(p.groundColour).multiplyScalar(p.groundStrength);
      side.color.set(p.groundColour);
      side.intensity = p.sideStrength;
    }
    apply(params);
    return {
      update: apply,
      detach() {
        scene.remove(hemisphere, side, side.target);
        hemisphere.dispose();
        side.dispose();
      },
    };
  },
};
