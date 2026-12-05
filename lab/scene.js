import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SphereGeometry } from 'three';

const STONE = { color: '#b8b2a6', roughness: 0.85 };
const PALE = { color: '#d9d4c8', roughness: 0.7 };
const SLATE = { color: '#5d6470', roughness: 0.6 };
const WOOD = { color: '#7a5a3c', roughness: 0.8 };
const METAL = { color: '#c9b37a', roughness: 0.3, metalness: 1 };
const STEPS = 5;

export const SIZE = 24;

function piece(geometry, look, [x, y, z], name) {
  const mesh = new Mesh(geometry, new MeshStandardMaterial(look));
  mesh.position.set(x, y, z);
  mesh.name = name;
  mesh.material.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function testScene() {
  const group = new Group();
  const ground = piece(new PlaneGeometry(SIZE, SIZE), STONE, [0, 0, 0], 'ground');
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);
  group.add(piece(new BoxGeometry(8, 3, 0.5), PALE, [0, 1.5, -3], 'wall'));
  group.add(piece(new BoxGeometry(8.4, 0.15, 0.8), PALE, [0, 3.07, -2.85], 'ledge'));
  const roof = piece(new BoxGeometry(8.6, 0.12, 2.4), SLATE, [0, 3.7, -3.6], 'roof');
  roof.rotation.x = 0.5;
  group.add(roof);
  for (let k = 0; k < STEPS; k++) group.add(piece(new BoxGeometry(3, 0.16 * (k + 1), 0.35), STONE, [-5.5, 0.08 * (k + 1), -1 + k * 0.35], `step ${k + 1}`));
  for (const x of [-2.5, 2.5]) group.add(piece(new CylinderGeometry(0.3, 0.34, 3, 24), PALE, [x, 1.5, -1.8], 'column'));
  group.add(piece(new SphereGeometry(0.6, 48, 24), METAL, [2.2, 0.6, 1.5], 'sphere'));
  group.add(piece(new BoxGeometry(1.2, 0.8, 0.8), WOOD, [-1.5, 0.4, 1.6], 'crate'));
  return group;
}
