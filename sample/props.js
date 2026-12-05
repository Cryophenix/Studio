import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three';

const WOOD = new MeshStandardMaterial({ name: 'wood', color: 0x9b6b43, roughness: 0.8 });
const DARK_WOOD = new MeshStandardMaterial({ name: 'dark wood', color: 0x5e3d26, roughness: 0.85 });
const IRON = new MeshStandardMaterial({ name: 'iron', color: 0x3b3f45, roughness: 0.45, metalness: 0.7 });
const BRASS = new MeshStandardMaterial({ name: 'brass', color: 0xc8a046, roughness: 0.35, metalness: 0.8 });
const FIRST_SEED = 1;
const VANE_TURNS_A_SECOND = 0.15;

const KINDS = [
  { kind: 'crate-stack', id: 'CRATE_STACK', label: 'Crate stack', family: 'container/stack', seeded: true, tags: ['seeded', 'boxes'] },
  { kind: 'weather-vane', id: 'WEATHER_VANE', label: 'Weather vane', family: 'outdoor/vane', seeded: false, tags: ['moving', 'cylinders'], stage: { fx: ['vignette'] } },
];

export const kinds = () => KINDS.map((kind) => ({ ...kind, tags: [...kind.tags] }));

function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function part(geometry, material, x, y, z) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  return mesh;
}

function crateStack(seed) {
  const random = randomFrom(seed), group = new Group(), count = 1 + Math.floor(random() * 4);
  let height = 0;
  for (let k = 0; k < count; k++) {
    const side = 0.45 + random() * 0.35 - k * 0.06, box = part(new BoxGeometry(side, side, side), k % 2 ? DARK_WOOD : WOOD, (random() - 0.5) * 0.12, height + side / 2, (random() - 0.5) * 0.12);
    box.rotation.y = (random() - 0.5) * 0.8;
    group.add(box);
    height += side;
  }
  group.userData = { facts: { crates: count, height: `${height.toFixed(2)} m` }, view: { yaw: 40, pitch: 22 } };
  return group;
}

function weatherVane() {
  const group = new Group(), vane = new Group();
  group.add(part(new BoxGeometry(0.5, 0.2, 0.5), DARK_WOOD, 0, 0.1, 0));
  group.add(part(new CylinderGeometry(0.03, 0.04, 2.2, 12), IRON, 0, 1.3, 0));
  vane.add(part(new BoxGeometry(0.9, 0.04, 0.04), BRASS, 0, 0, 0));
  vane.add(part(new BoxGeometry(0.04, 0.3, 0.32), BRASS, -0.42, 0.02, 0));
  vane.add(part(new CylinderGeometry(0.06, 0.06, 0.08, 10), BRASS, 0, 0, 0));
  vane.position.y = 2.42;
  group.add(vane);
  group.userData = {
    facts: { pole: '2.2 m', parts: 6 },
    view: { yaw: 70, pitch: 8, target: [0, 1.9, 0], distance: 3.2 },
    update(dt, time) {
      vane.rotation.y = time * VANE_TURNS_A_SECOND * Math.PI * 2;
    },
  };
  return group;
}

export function build(kind, { seed = FIRST_SEED } = {}) {
  if (kind === 'crate-stack') return crateStack(seed);
  if (kind === 'weather-vane') return weatherVane();
  throw new Error(`the sample prop source builds ${KINDS.map((one) => one.kind).join(', ')}, not ${kind}`);
}

export async function proposals() {
  return [{ kind: 'crate-stack', file: 'sample/props.js', error: null, build: ({ seed = FIRST_SEED } = {}) => {
    const object = crateStack(seed + 1000);
    object.scale.setScalar(0.85);
    return object;
  } }];
}

export async function sourceFile() {
  return 'sample/props.js';
}
