import * as THREE from 'three';
import { SUN_DIRECTION } from '../sunlight.js';

const AWAY_FROM_SUN = new THREE.Vector3(-SUN_DIRECTION.x, 0, -SUN_DIRECTION.z).normalize().setY(-0.35).normalize();
// a face at cosine c to the bounce receives ((c + 0.6) / 1.6)^2 of it: the bands 0, 1 and 2 of a narrow light's spherical harmonics, scaled by these
const WIDE = [13 / 12, 15 / 16, 5 / 6];
const BAND = [0, 1, 1, 1, 2, 2, 2, 2, 2];

function wideLobe(direction) {
  const narrow = [];
  THREE.SphericalHarmonics3.getBasisAt(direction, narrow);
  return narrow.map((value, k) => value * WIDE[BAND[k]]);
}

export default {
  attach({ scene }, params) {
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    hemisphere.name = 'fx-fill-light';
    hemisphere.position.set(0, 1, 0);
    const side = new THREE.LightProbe();
    side.name = 'fx-fill-light-side';
    const lobe = wideLobe(AWAY_FROM_SUN), bounce = new THREE.Color();
    scene.add(hemisphere, side);
    function apply(p) {
      hemisphere.color.set(p.skyColour).multiplyScalar(p.skyStrength);
      hemisphere.groundColor.set(p.groundColour).multiplyScalar(p.groundStrength);
      bounce.set(p.groundColour);
      side.sh.coefficients.forEach((c, k) => c.set(bounce.r, bounce.g, bounce.b).multiplyScalar(lobe[k]));
      side.intensity = p.sideStrength;
    }
    apply(params);
    return {
      update: apply,
      detach() {
        scene.remove(hemisphere, side);
        hemisphere.dispose();
        side.dispose();
      },
    };
  },
};
