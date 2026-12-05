import { Box3, Group, Vector3 } from 'three';
import { follower } from './follow.js';
import { meshesOf, restLengths } from './measure.js';
import { swayOf } from './sway.js';

export const MOVES = {
  rest: null,
  run: { clip: 'run', at: 0.3 },
  slash: { clip: 'slash-sword-2', at: 0.59 },
  kneel: { clip: 'endure-kneel', at: 'end' },
  hit: { clip: 'hit-heavy', at: 0.3 },
  stance: { clip: 'spell-cast', at: 0 },
  cast: { clip: 'cast-fire', at: 2.2 },
  own: { own: true },
};

function boxOf(meshes, root) {
  const box = new Box3();
  root.updateMatrixWorld(true);
  for (const mesh of meshes) {
    const position = mesh.geometry.attributes.position, v = new Vector3();
    for (let i = 0; i < position.count; i += 7) {
      v.fromBufferAttribute(position, i);
      mesh.applyBoneTransform(i, v);
      box.expandByPoint(v.applyMatrix4(mesh.matrixWorld));
    }
  }
  return box;
}

export function stand(entry, root, source, scene) {
  const holder = new Group();
  holder.rotation.y = ((entry.turn ?? 0) * Math.PI) / 180;
  holder.add(root);
  scene.add(holder);
  const meshes = meshesOf(root);
  if (!meshes.length) throw new Error('the entry has no skinned mesh: it is not rigged');
  const delivered = boxOf(meshes, holder);
  const scale = entry.scale ?? (delivered.max.y - delivered.min.y > 10 ? 0.01 : 1);
  holder.scale.setScalar(scale);
  holder.position.y = -delivered.min.y * scale;
  holder.updateMatrixWorld(true);
  const bones = [];
  root.traverse((node) => { if (node.isBone) bones.push(node); });
  const rig = follower(root, source);
  rig.asDelivered();
  const rest = restLengths(meshes);
  const height = (delivered.max.y - delivered.min.y) * scale;
  const sway = swayOf(entry, { scene, holder, bones, map: rig.map, height });
  return { entry, source, rig, meshes, rest, height, sway };
}

export function pose(bench, move, seconds) {
  const spec = MOVES[move];
  if (spec?.own && !bench.own) throw new Error('the entry has no clip of its own');
  if (!spec?.own) bench.own?.stop();
  if (!spec) {
    bench.sway?.rest();
    bench.rig.asDelivered();
    return;
  }
  const clip = spec.own ? bench.own : bench.source.clips.find((each) => each.name === spec.clip);
  if (!clip) throw new Error(`the kit motions have no clip ${spec.clip} for the move ${move} (${bench.source.clips.map((each) => each.name).join(', ')})`);
  const at = seconds ?? (spec.own ? bench.own.at : spec.at === 'end' ? clip.duration * 0.9 : spec.at);
  const poseAt = spec.own ? bench.own.pose : (t) => {
    bench.source.pose(spec.clip, t);
    bench.rig.follow();
  };
  if (bench.sway) bench.sway.through(poseAt, at);
  else poseAt(at);
}
