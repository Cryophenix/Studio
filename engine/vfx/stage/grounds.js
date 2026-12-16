import { CircleGeometry, Color, DirectionalLight, HemisphereLight, MathUtils, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';

const FLOOR_RADIUS = 150;
const GRID_METRES = 40;
const GRID_ABOVE_THE_FLOOR = 0.003;
const GRID_EDGE = 0.05;

const GRID_VERTEX = `
varying vec2 vPlan;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPlan = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const GRID_FRAGMENT = `
uniform vec3 uColour;
uniform float uOpacity;
varying vec2 vPlan;
void main() {
  // distance to the nearest whole metre on each axis, in pixels: a line one pixel wide whatever the distance
  vec2 pixels = abs(fract(vPlan - 0.5) - 0.5) / fwidth(vPlan);
  float line = 1.0 - min(min(pixels.x, pixels.y), 1.0);
  gl_FragColor = vec4(uColour, uOpacity * line);
}`;
const SUN_DISTANCE = 30;
const SHADOW_HALF_WIDTH = 9;
const SHADOW_MAP = 2048;

const GROUNDS = {
  dark: {
    behind: 0x0b0c0f,
    floor: 0x4c4d50,
    grid: 0xa3a8b0,
    gridOpacity: 0.14,
    sky: { above: 0xb6bdcc, below: 0x222326, strength: 0.85 },
    sun: { colour: 0xdde5ff, strength: 1.5, heightDegrees: 55, aroundDegrees: -35 },
  },
  bright: {
    behind: 0x7fb6ee,
    floor: 0xa4c24a,
    grid: 0x2c3d10,
    gridOpacity: 0.28,
    sky: { above: 0xcfe4ff, below: 0x8a9a50, strength: 1.6 },
    sun: { colour: 0xfff0d6, strength: 3.4, heightDegrees: 28, aroundDegrees: -40 },
  },
};

export const GROUND_KINDS = Object.keys(GROUNDS);

export function createGround(scene) {
  const floor = new Mesh(new CircleGeometry(FLOOR_RADIUS, 96), new MeshStandardMaterial({ roughness: 1, metalness: 0 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const lines = { uColour: { value: new Color() }, uOpacity: { value: 0 } };
  const grid = new Mesh(new PlaneGeometry(GRID_METRES + GRID_EDGE, GRID_METRES + GRID_EDGE), new ShaderMaterial({ uniforms: lines, vertexShader: GRID_VERTEX, fragmentShader: GRID_FRAGMENT, transparent: true, depthWrite: false }));
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = GRID_ABOVE_THE_FLOOR;
  const sky = new HemisphereLight();
  const sun = new DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF_WIDTH, right: SHADOW_HALF_WIDTH, top: SHADOW_HALF_WIDTH, bottom: -SHADOW_HALF_WIDTH, near: 1, far: SUN_DISTANCE * 2 });
  scene.background = new Color();
  scene.add(floor, grid, sky, sun, sun.target);
  const state = { y: 0, kind: '' };
  const toSun = new Vector3();
  const behind = new Color();
  const lit = { sky: 0, sun: 0 };
  const parts = [floor, grid, sky, sun];
  return {
    state,
    toSun,
    grid,
    leave(kind, light) {
      for (const part of parts) part.visible = false;
      state.kind = kind;
      toSun.copy(light.position).sub(light.target.position).normalize();
    },
    dim(level) {
      const left = 1 - level;
      scene.background.copy(behind).multiplyScalar(left);
      sky.intensity = lit.sky * left;
      sun.intensity = lit.sun * left;
    },
    set(kind) {
      const look = GROUNDS[kind];
      if (!look) throw new Error(`no ground ${kind}; there are: ${GROUND_KINDS.join(', ')}`);
      for (const part of parts) part.visible = true;
      state.kind = kind;
      behind.set(look.behind);
      scene.background.copy(behind);
      floor.material.color.set(look.floor);
      lines.uColour.value.set(look.grid);
      lines.uOpacity.value = look.gridOpacity;
      sky.color.set(look.sky.above);
      sky.groundColor.set(look.sky.below);
      sky.intensity = lit.sky = look.sky.strength;
      sun.color.set(look.sun.colour);
      sun.intensity = lit.sun = look.sun.strength;
      const height = MathUtils.degToRad(look.sun.heightDegrees);
      const around = MathUtils.degToRad(look.sun.aroundDegrees);
      toSun.set(Math.sin(around) * Math.cos(height), Math.sin(height), Math.cos(around) * Math.cos(height));
      sun.position.copy(toSun).multiplyScalar(SUN_DISTANCE);
    },
  };
}
