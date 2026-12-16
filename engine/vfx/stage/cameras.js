import { MathUtils, PerspectiveCamera, Spherical, Vector3 } from 'three';

const BATTLE = { fieldOfView: 30, metresAway: 14, degreesDown: 50, lookHeight: 0.9 };
const CLOSE = { fieldOfView: 35, metresAway: 5, lookHeight: 1.25, roomBesideEachFigure: 1.5 };
const NEAR = 0.1;
const FAR = 400;
const FROM_ABOVE = { least: 0.05, most: 1.7 };
const ZOOM = { least: 0.15, most: 5 };

export const VIEW_KINDS = ['battle', 'close', 'own'];
const UPRIGHT = new Vector3(0, 1, 0);

export function createCameras() {
  const camera = new PerspectiveCamera(BATTLE.fieldOfView, innerWidth / innerHeight, NEAR, FAR);
  const target = new Vector3(), home = new Vector3(), offset = new Vector3();
  const right = new Vector3(), up = new Vector3(), ahead = new Vector3(), held = new Vector3();
  const round = new Spherical();
  const orbit = { around: 0, tilt: 0, zoom: 1 };
  let filming = false;

  function aim() {
    if (filming) return;
    camera.up.copy(UPRIGHT);
    round.setFromVector3(offset.copy(home).sub(target));
    round.theta += orbit.around;
    round.phi = MathUtils.clamp(round.phi + orbit.tilt, FROM_ABOVE.least, FROM_ABOVE.most);
    round.radius *= orbit.zoom;
    camera.position.setFromSpherical(round).add(target);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  return {
    camera,
    place(view, range) {
      filming = view === 'own';
      if (filming) return;
      if (view === 'battle') {
        const down = MathUtils.degToRad(BATTLE.degreesDown);
        camera.fov = BATTLE.fieldOfView;
        target.set(0, BATTLE.lookHeight, 0);
        home.set(0, Math.sin(down), Math.cos(down)).multiplyScalar(BATTLE.metresAway).add(target);
      } else if (view === 'close') {
        // the distance at which the half width range / 2 + room fits the horizontal field of view
        const fitting = (range / 2 + CLOSE.roomBesideEachFigure) / (Math.tan(MathUtils.degToRad(CLOSE.fieldOfView / 2)) * camera.aspect);
        camera.fov = CLOSE.fieldOfView;
        target.set(0, CLOSE.lookHeight, 0);
        home.set(0, CLOSE.lookHeight, Math.max(CLOSE.metresAway, fitting));
      } else throw new Error(`no view ${view}; there are: ${VIEW_KINDS.join(', ')}`);
      aim();
    },
    turn(around, tilt) {
      orbit.around += around;
      orbit.tilt += tilt;
      aim();
    },
    zoom(times) {
      orbit.zoom = MathUtils.clamp(orbit.zoom * times, ZOOM.least, ZOOM.most);
      aim();
    },
    home() {
      Object.assign(orbit, { around: 0, tilt: 0, zoom: 1 });
      aim();
    },
    film({ eye, aim: at, lens, roll, shake }) {
      ahead.copy(at).sub(eye).normalize();
      camera.up.set(0, Math.abs(ahead.y) > 0.999 ? 0 : 1, Math.abs(ahead.y) > 0.999 ? -1 : 0).applyAxisAngle(ahead, MathUtils.degToRad(roll));
      camera.position.copy(eye);
      camera.lookAt(at);
      camera.translateX(shake.x);
      camera.translateY(shake.y);
      camera.fov = lens;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    },
    shake({ x, y }) {
      held.copy(camera.position);
      camera.updateMatrixWorld(true);
      camera.matrixWorld.extractBasis(right, up, ahead);
      camera.position.addScaledVector(right, x).addScaledVector(up, y);
      camera.updateMatrixWorld(true);
    },
    settle() {
      camera.position.copy(held);
      camera.updateMatrixWorld(true);
    },
  };
}
