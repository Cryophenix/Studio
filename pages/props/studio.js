import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { createView, orbit } from '../../engine/scene/stage.js';
import { BODY } from '../scene/body.js';
import { createWalker } from '../scene/walker.js';
import { creatingTerrain } from '../scene/terrain.js';
import { EYE_LENS, onFoot, placeCamera, standingOf } from '../scene/onfoot.js';
import { arenaIn } from '../../engine/shared/arena.js';
import { drain, inSlices } from '../../engine/shared/slices.js';

const FOV = 32;
const LIGHT = { exposure: 1, sun: { colour: '#fff4e4', intensity: 2.1 }, round: { sky: '#f4f7fc', ground: '#b9b4aa', intensity: 1.9 } };
const SHADOW = 2048;
const WATER = { color: 0x2f5f86, roughness: 0.12, metalness: 0 };
const SUN_DIRECTION = new THREE.Vector3(0.55, 0.85, 0.35).normalize();
const FIT_MARGIN = 1.15;
const SKY_REACH = 700;
const CLEAR_GROUND = 4;
const SMALLEST_RADIUS = 0.6;
const GROUND = { least: 16, most: 240, share: 3, reach: 40, cells: 64 };
const GROUND_ORDER = -2, GRID_ORDER = -1;
const MAJOR_EVERY = 10;
const TURN_SPEED = 1.6;
const RAD = Math.PI / 180;
const WALK = { key: 'KeyV', near: 0.05, far: 9000, trianglesACell: 400, leastCell: 0.25, mostCell: 3, longestStepS: 0.05, orbitReach: 4, inset: 0.5 };
const TYPING = 'input, textarea, select';
const round = (x, places = 2) => Math.round(x * 10 ** places) / 10 ** places;

export const VIEWS = {
  front: { yaw: 30, pitch: 16 },
  back: { yaw: 210, pitch: 16 },
  side: { yaw: 90, pitch: 6 },
  close: { yaw: 30, pitch: 12, reach: 0.45, lift: 0.6 },
  top: { yaw: 0, pitch: 89.5 },
};

function grids(size) {
  const group = new THREE.Group();
  const minor = new THREE.GridHelper(size, size, 0x9aa3b0, 0xc4c8cf);
  const major = new THREE.GridHelper(size, size / MAJOR_EVERY, 0x7d8796, 0x7d8796);
  for (const grid of [minor, major]) {
    Object.assign(grid.material, { opacity: grid === minor ? 0.55 : 0.8, blending: THREE.CustomBlending, blendSrcAlpha: THREE.OneFactor, depthWrite: false });
    grid.renderOrder = GRID_ORDER;
    group.add(grid);
  }
  major.position.y = 0.002;
  group.position.y = 0.001;
  return group;
}

function waterSheet(scene) {
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial(WATER));
  sheet.receiveShadow = true;
  scene.add(sheet);
  return sheet;
}

function groundSquare(side, cx, cz) {
  const x0 = cx - side / 2, x1 = cx + side / 2, z0 = cz - side / 2, z1 = cz + side / 2;
  return { position: new Float32Array([x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1]), index: [0, 3, 1, 2, 1, 3], water: false, box: [x0, z0, x1, z1] };
}

function shapesOf(root) {
  root.updateMatrixWorld(true);
  const shapes = [];
  root.traverse((node) => {
    const corners = node.isMesh && node.geometry?.attributes.position;
    if (corners) shapes.push({ node, corners, index: node.geometry.index?.array ?? null });
  });
  return shapes;
}

function* solidsOf(shapes) {
  const solids = [], point = new THREE.Vector3(), matrix = new THREE.Matrix4();
  for (const { node, corners, index } of shapes) {
    for (let k = 0; k < (node.isInstancedMesh ? node.count : 1); k++) {
      yield;
      if (node.isInstancedMesh) node.getMatrixAt(k, matrix);
      else matrix.identity();
      matrix.premultiply(node.matrixWorld);
      const position = new Float32Array(corners.count * 3);
      for (let i = 0; i < corners.count; i++) point.fromBufferAttribute(corners, i).applyMatrix4(matrix).toArray(position, i * 3);
      solids.push({ position, index, water: false });
    }
  }
  return solids;
}

function cellFor(solids, box) {
  const triangles = solids.reduce((sum, { position, index }) => sum + (index ? index.length : position.length / 3) / 3, 0);
  const size = box.getSize(new THREE.Vector3()), footprint = Math.max(1, size.x * size.z);
  return triangles ? Math.min(WALK.mostCell, Math.max(WALK.leastCell, Math.sqrt((footprint * WALK.trianglesACell) / triangles))) : WALK.mostCell;
}

function disposeOwned(node) {
  for (const child of node.children) {
    if (child.userData.fromSource) continue;
    child.geometry?.dispose();
    for (const material of [child.material].flat()) if (material) { material.map?.dispose(); material.dispose(); }
    disposeOwned(child);
  }
}

export function createStudio(host, { walkButton = null, onWalk = () => {}, onMoved = () => {}, touched = () => {}, arrowsTaken = () => false, frame = {}, drawsItself = false } = {}) {
  let own = null, ownNow = 0;
  const view = createView(host, { light: LIGHT, shadow: SHADOW, fov: FOV, near: 0.05, far: 2000, tags: 'labels', keep: true, drawing: drawsItself ? () => own?.draw(view.camera, ownNow) : null });
  const { renderer, scene, camera, invalidate } = view;

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, GROUND.cells, GROUND.cells), new THREE.MeshStandardMaterial({ color: 0xe2dfd8, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.renderOrder = GROUND_ORDER;
  ground.receiveShadow = true;
  scene.add(ground);
  const arena = arenaIn(scene, renderer, host);
  let grid = null, water = null, staged = null;

  const content = new THREE.Group();
  scene.add(content);

  const controls = orbit(view, { autoRotateSpeed: TURN_SPEED, maxPolarAngle: Math.PI / 2 - 0.01 });

  let turning = false, frameWaiters = [], walking = false, lastFrame = performance.now(), movers = [];
  let walkable = groundSquare(GROUND.least, 0, 0), solids = null, orbitReach = WALK.orbitReach, walkOn = [];
  let terrain = drain(creatingTerrain([walkable]));
  const walker = createWalker(terrain), at = walker.at;

  function moved() {
    placeCamera(camera, at, (x, y, h) => new THREE.Vector3(x, h, y));
    invalidate();
    onMoved();
  }
  const feet = onFoot(view.canvas, walker, { moved, touched, arrowsTaken, active: () => walking, ignored: TYPING });

  function ready() {
    if (solids) return solids;
    const roots = [content, ...walkOn], box = new THREE.Box3(), shapes = roots.flatMap(shapesOf);
    for (const root of roots) box.expandByObject(root);
    const building = function* (square) {
      const pieces = yield* solidsOf(shapes);
      return yield* creatingTerrain([square, ...pieces], cellFor(pieces, box));
    };
    solids = inSlices(building(walkable)).then((built) => {
      terrain = built;
      walker.standOn(built);
      return built;
    });
    return solids;
  }

  function lens(fov, near, far) {
    Object.assign(camera, { fov, near, far });
    camera.updateProjectionMatrix();
  }

  async function walkFrom(asked = null) {
    await ready();
    if (asked) {
      const top = terrain.floor(asked.x, asked.y, Infinity);
      walker.place(asked.x, asked.y, asked.level ?? (Number.isNaN(top) ? 0 : top), asked.heading, asked.pitch);
    } else if (walking) walker.place(at.x, at.y, at.feet);
    else {
      const [x0, z0, x1, z1] = walkable.box, t = controls.target;
      const x = Math.min(x1 - WALK.inset, Math.max(x0 + WALK.inset, camera.position.x)), z = Math.min(z1 - WALK.inset, Math.max(z0 + WALK.inset, camera.position.z));
      const under = terrain.floor(x, z, camera.position.y), feetAt = Number.isNaN(under) ? 0 : under;
      orbitReach = Math.max(1, camera.position.distanceTo(t));
      const dx = t.x - x, dz = t.z - z;
      walker.place(x, z, feetAt, Math.atan2(dx, -dz), Math.atan2(t.y - feetAt - BODY.eye, Math.hypot(dx, dz)));
      walker.turn(0, 0);
    }
    if (!walking) {
      walking = true;
      turning = false;
      controls.autoRotate = false;
      controls.enabled = false;
      lens(EYE_LENS, WALK.near, WALK.far);
      walkButton?.setAttribute('aria-pressed', 'true');
      onWalk(true);
    }
    if (asked) lens(asked.lens ?? EYE_LENS, WALK.near, WALK.far);
    moved();
  }

  async function walkOver(floors) {
    walkOn = floors;
    solids = null;
    if (!walking) return;
    await ready();
    if (!at.flying) walker.alight(at.x, at.y);
    moved();
  }

  function orbitAgain() {
    if (!walking) return;
    walking = false;
    feet.letGo();
    if (document.pointerLockElement === view.canvas) document.exitPointerLock();
    const level = Math.cos(at.pitch);
    controls.target.set(at.x + Math.sin(at.heading) * level * orbitReach, at.eye + Math.sin(at.pitch) * orbitReach, at.y - Math.cos(at.heading) * level * orbitReach);
    lens(FOV, camera.near, camera.far);
    controls.enabled = true;
    controls.update();
    walkButton?.setAttribute('aria-pressed', 'false');
    onWalk(false);
    invalidate();
  }

  const toggleWalk = () => (walking ? orbitAgain() : walkFrom());
  walkButton?.addEventListener('click', toggleWalk);
  window.addEventListener('keydown', (e) => {
    if (e.code !== WALK.key || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.(TYPING)) return;
    toggleWalk();
  });

  view.run((now) => {
    if (frame.busy?.()) return false;
    const elapsed = now - lastFrame, dt = Math.min(WALK.longestStepS, elapsed / 1000);
    lastFrame = now;
    if (own) {
      ownNow = now;
      own.tick(now);
      invalidate();
    }
    if (walking) feet.walk(dt);
    else if (turning) controls.update();
    if (movers.length) {
      for (const update of movers) update(dt, now / 1000);
      renderer.shadowMap.needsUpdate = true;
      invalidate();
    }
    if (arena.on) {
      arena.on.tick(now / 1000);
      invalidate();
    }
    if (!view.stale()) return false;
    if (!walking) {
      const reach = camera.position.distanceTo(controls.target);
      lens(FOV, Math.max(0.02, reach / 400), Math.max(arena.on ? SKY_REACH : 200, reach * 40));
    }
    frame.before?.(view.stale());
    const drew = view.draw();
    frame.after?.(drew, elapsed);
    if (!drew) return false;
    const waiting = frameWaiters;
    frameWaiters = [];
    for (const resolve of waiting) resolve();
    return true;
  });

  const fitDistance = (radius) => {
    const vertical = (FOV * RAD) / 2, horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    return (radius / Math.sin(Math.min(vertical, horizontal))) * FIT_MARGIN;
  };

  function setCamera({ yaw, pitch, distance, target }) {
    orbitAgain();
    const y = yaw * RAD, p = pitch * RAD;
    controls.target.set(...target);
    camera.position.set(target[0] + distance * Math.cos(p) * Math.cos(y), target[1] + distance * Math.sin(p), target[2] + distance * Math.cos(p) * Math.sin(y));
    controls.update();
    invalidate();
  }

  function getCamera() {
    const v = camera.position.clone().sub(controls.target), distance = v.length();
    return { yaw: round((((Math.atan2(v.z, v.x) / RAD) % 360) + 360) % 360, 1), pitch: round(Math.asin(v.y / distance) / RAD, 1), distance: round(distance), target: controls.target.toArray().map((x) => round(x)) };
  }

  function viewOf(name, box, turn = 0) {
    const pose = VIEWS[name] || VIEWS.front, yaw = (pose.yaw + turn) % 360;
    const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const radius = Math.max(SMALLEST_RADIUS, size.length() / 2);
    const target = [centre.x, pose.lift ? box.min.y + size.y * pose.lift : centre.y, centre.z];
    return { yaw, pitch: pose.pitch, distance: round(fitDistance(radius) * (pose.reach || 1)), target: target.map((x) => round(x)) };
  }

  function dressGround() {
    if (!staged) return;
    const { centre, span, floor, gridShown, onWater } = staged;
    for (const node of scene.children) if (node.isLight) node.visible = !arena.on;
    ground.visible = gridShown && !onWater && !arena.on;
    grid.visible = ground.visible;
    if (water) water.visible = onWater && !arena.on;
    if (arena.on) {
      arena.on.standAt(floor, Math.min(CLEAR_GROUND, span / 2));
      arena.on.set.position.x += centre.x;
      arena.on.set.position.z += centre.z;
    }
    view.restate();
  }

  async function showArena(id) {
    if (await arena.show(id)) dressGround();
  }

  function stage(objects, box, { sun = SUN_DIRECTION, floor = 0, grid: gridShown = true, ground: underfoot = null, ownShadows = false } = {}) {
    disposeOwned(content);
    content.clear();
    for (const object of objects) content.add(object);
    walkOn = [];
    movers = [];
    content.traverse((node) => { if (typeof node.userData.update === 'function') movers.push(node.userData.update); });
    content.traverse((node) => {
      if (!node.isMesh || ownShadows) return;
      node.castShadow = node.userData.diorama !== 'water';
      node.receiveShadow = true;
    });
    const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.z, size.y);
    const side = Math.min(GROUND.most, Math.max(GROUND.least, Math.ceil((span * GROUND.share) / MAJOR_EVERY) * MAJOR_EVERY));
    const onWater = underfoot === 'water';
    ground.scale.set(side * GROUND.reach, side * GROUND.reach, 1);
    ground.position.set(Math.round(centre.x), floor, Math.round(centre.z));
    if (onWater) water ??= waterSheet(scene);
    if (water) {
      water.scale.set(ground.scale.x, 1, ground.scale.y);
      water.position.set(Math.round(centre.x), floor, Math.round(centre.z));
    }
    if (grid) scene.remove(grid);
    grid = grids(side);
    grid.position.set(Math.round(centre.x), floor + 0.001, Math.round(centre.z));
    scene.add(grid);
    walkable = { ...groundSquare(side, grid.position.x, grid.position.z), water: onWater };
    solids = null;
    const reach = Math.max(2, size.length() / 2 + 1);
    view.shine({ centre, direction: sun, distance: reach * 3, reach, near: 0.1, far: reach * 6, bias: -0.0004, normalBias: (reach / SHADOW) * 1.5 });
    staged = { centre, span, floor, gridShown, onWater };
    dressGround();
  }

  function label(text, className, [x, y, z]) {
    const el = document.createElement('span');
    el.className = className;
    el.textContent = text;
    const tag = new CSS2DObject(el);
    tag.position.set(x, y, z);
    return tag;
  }

  return {
    view, renderer, camera, controls, content,
    invalidate, showArena, setCamera, getCamera, viewOf, stage, label, snapshot: view.snapshot,
    drawWith(drawing) {
      own = drawing;
      invalidate();
    },
    turntable(on) { if (on) orbitAgain(); turning = on; controls.autoRotate = on; invalidate(); },
    walkFrom, walkOver, orbitAgain, toggleWalk,
    walking: () => walking,
    flying: () => at.flying,
    toggleFlight: feet.toggleFlight,
    letGo: feet.letGo,
    standing: () => standingOf(at, camera.fov),
    eye: () => ({ at: [round(at.x), round(at.y)], height: round(at.eye), heading: round(at.heading / RAD), pitch: round(at.pitch / RAD), lens: camera.fov, flying: at.flying, walk: standingOf(at, camera.fov) }),
    nextFrame: () => new Promise((resolve) => { frameWaiters.push(resolve); invalidate(); }),
    pick(event) {
      return this.hit(event)?.object ?? null;
    },
    hit(event) {
      const rect = view.canvas.getBoundingClientRect();
      return this.hitAt((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    },
    hitAt(u, v, eye = camera) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera({ x: u * 2 - 1, y: 1 - v * 2 }, eye);
      return ray.intersectObject(content, true)[0] ?? null;
    },
  };
}
