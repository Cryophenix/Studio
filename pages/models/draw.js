import { AmbientLight, Color, MeshBasicMaterial, MeshNormalMaterial, PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { patched } from '../../engine/render/kit.js';

export const DRAWS = {
  shaded: 'Shaded',
  wire: 'Wireframe',
  normals: 'Normals',
  base: 'Base colour',
  normal: 'Normal map',
  roughness: 'Roughness',
  metalness: 'Metalness',
  occlusion: 'Occlusion',
  emissive: 'Emissive',
};
export const LIGHTS = { stage: 'Stage', room: 'Room', flat: 'Flat' };
export const BACKGROUNDS = { grey: '#b9c3cd', dark: '#16191f', light: '#eef0f3' };

const CHANNELS = {
  base: { map: 'map', colour: (material) => material.color, colourData: false },
  emissive: { map: 'emissiveMap', colour: (material) => material.emissive?.clone().multiplyScalar(material.emissiveIntensity ?? 1), colourData: false },
  normal: { map: 'normalMap', empty: new Color(0.5, 0.5, 1) },
  roughness: { map: 'roughnessMap', pick: 'g', factor: (material) => material.roughness },
  metalness: { map: 'metalnessMap', pick: 'b', factor: (material) => material.metalness },
  occlusion: { map: 'aoMap', pick: 'r', factor: () => 1 },
};
const WIRE = '#20262f';

export const channelPatch = (pick, data) => (shader) => {
  const swaps = [];
  if (pick) swaps.push(['#include <map_fragment>', `#ifdef USE_MAP\n\tdiffuseColor.rgb *= vec3( texture2D( map, vMapUv ).${pick} );\n#endif`]);
  if (data) swaps.push(['#include <colorspace_fragment>', '']);
  shader.fragmentShader = patched(shader.fragmentShader, ...swaps);
};

function channelMaterial(material, name) {
  const channel = CHANNELS[name];
  const texture = material[channel.map] ?? null;
  const data = channel.colourData !== false;
  const colour = channel.colour ? channel.colour(material) ?? new Color(0, 0, 0) : texture ? new Color(1, 1, 1) : channel.empty ?? new Color(1, 1, 1);
  if (channel.factor) colour.setScalar(channel.factor(material) ?? 1);
  const made = new MeshBasicMaterial({ map: texture, color: colour, side: material.side, toneMapped: false });
  if (channel.pick || data) {
    made.onBeforeCompile = channelPatch(texture ? channel.pick : null, data);
    made.customProgramCacheKey = () => `models-${name}-${Boolean(texture)}`;
  }
  return made;
}

function drawnAs(material, draw) {
  if (draw === 'wire') return new MeshBasicMaterial({ color: WIRE, wireframe: true });
  if (draw === 'normals') return new MeshNormalMaterial({ normalMap: material.normalMap ?? null, normalScale: material.normalScale?.clone(), side: material.side });
  return channelMaterial(material, draw);
}

export function drawer(root) {
  const own = new Map(), made = new Map();
  root.traverse((node) => { if (node.isMesh) own.set(node, node.material); });
  const madeFor = (material, draw) => {
    const key = `${draw}|${material.uuid}`;
    if (!made.has(key)) made.set(key, drawnAs(material, draw));
    return made.get(key);
  };
  return {
    show(draw) {
      for (const [mesh, material] of own) mesh.material = draw === 'shaded' ? material : Array.isArray(material) ? material.map((one) => madeFor(one, draw)) : madeFor(material, draw);
    },
    dispose() {
      for (const material of made.values()) material.dispose();
    },
  };
}

export function lighting(renderer, scene) {
  const room = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const flat = new AmbientLight('#ffffff', 2.6);
  const staged = scene.children.filter((node) => node.isLight);
  scene.add(flat);
  return (light) => {
    for (const one of staged) one.visible = light === 'stage';
    flat.visible = light === 'flat';
    if (light in LIGHTS) scene.environment = light === 'room' ? room : null;
  };
}
