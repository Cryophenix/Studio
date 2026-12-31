import { AnimationClip, Color, NoToneMapping, Quaternion, Vector3 } from 'three';
import records from 'virtual:studio-files/{content}/kit/gallery/*/entry.json';
import presenters from 'virtual:studio-lazy/{content}/kit/gallery/*/presentation.js';
import MOVES from 'virtual:studio-lazy/{content}/kit/moves/presentation.js';
import { gltfLoader } from '../../engine/shared/gltf.js';
import { projectUrl } from '../../engine/shared/project.js';

const STILL_FPS = 24, STILL_SECONDS = 4, SETTLED = { metres: 1e-5, radians: 1e-4 };
const moves = await Object.values(MOVES)[0]?.();

const entries = new Map(), aliases = new Map();
for (const [file, record] of Object.entries(records)) {
  aliases.set(file.split('/').at(-2), record.character);
  const load = presenters[file.replace(/entry\.json$/, 'presentation.js')];
  if (load && record.menu) entries.set(record.character, { load, body: record.body, names: Object.keys(record.menu).map(id => id[0].toUpperCase() + id.slice(1)) });
}

export const featured = query => aliases.get(query.get('gallery')) ?? entries.keys().next().value;

export function presentationFor(item, renderer) {
  const entry = entries.get(item?.id);
  if (!entry) return null;
  const moving = new Map((moves?.cast.includes(item.id) ? moves.clips : []).map(clip => [clip.name, clip]));
  const between = [...moving.values()].filter(({ from }) => from).map(({ name }) => name);
  const clips = [...entry.names, ...between].map(name => new AnimationClip(name, moving.has(name) ? 0 : STILL_SECONDS, []));
  const has = name => entry.names.includes(name) || moving.has(name);
  const white = new Color('white');
  const rigs = { still: null, moving: null };
  const kindOf = name => moving.has(name) ? 'moving' : 'still';
  const rigOf = name => rigs[kindOf(name)];
  let current, from, lastTime, aspect, source, rests;
  let following = true, seen = null;
  const links = new Map();
  const load = () => entry.module ??= entry.load();

  // Cache only the immutable source file and the detached presentation
  // for this model. Never clone the live desk's currently posed skeleton.
  async function asset(read) {
    entry.file ??= read().catch(error => { entry.file = null; throw error; });
    const data = await entry.file;
    source = data.gltf.scene;
    return data;
  }

  const open = {
    still() {
      const posed = () => (entry.body ? gltfLoader().loadAsync(projectUrl(entry.body)).then(({ scene }) => scene) : source);
      entry.rig ??= Promise.all([load(), posed()]).then(([create, body]) => create(body)).catch(error => {
        entry.module = entry.rig = null;
        throw error;
      });
      return entry.rig;
    },
    async moving() {
      const rig = await moves.open(item.id, renderer);
      for (const clip of clips) if (moving.has(clip.name)) clip.duration = rig.secondsOf(clip.name);
      return rig;
    },
  };

  async function prepare(...names) {
    await Promise.all([...new Set(names.filter(has).map(kindOf))].map(async kind => { rigs[kind] ??= await open[kind](); }));
  }

  // Only mixing, side-by-side comparison and external attachments need
  // AnimationMixer tracks. Each requested pose is baked at most once.
  function bake(state) {
    if (!(state.second || state.withFile || state.partFile)) return false;
    let added = false;
    for (const clip of clips) {
      if (clip.tracks.length || ![state.first, state.second].includes(clip.name) || !rigOf(clip.name)) continue;
      clip.tracks = rigOf(clip.name).sampleClip(clip.name).tracks;
      added = true;
    }
    return added;
  }

  // Copy local transforms for picking and rig overlays, without solving
  // or playing a second animation on the inspector's source mesh.
  function mirror(root) {
    if (!rests) {
      rests = [];
      root.traverse(node => { if (node.isBone) rests.push({ node, rest: node.clone(false) }); });
    }
    const rig = current && rigOf(current);
    if (rig && !links.has(rig)) links.set(rig, rests.filter(({ node }) => rig.bones.has(node.name)).map(({ node }) => ({ node, pose: rig.bones.get(node.name) })));
    for (const { node, pose: other } of rig ? links.get(rig) : rests.map(({ node, rest }) => ({ node, pose: rest }))) {
      node.position.copy(other.position);
      node.quaternion.copy(other.quaternion);
      node.scale.copy(other.scale);
    }
    root.updateMatrixWorld(true);
  }

  function film(rig, camera, controls, ratio) {
    if (following && seen && (camera.position.distanceTo(seen.at) > SETTLED.metres || camera.quaternion.angleTo(seen.turn) > SETTLED.radians)) following = false;
    if (!following) return;
    rig.frame(camera, ratio);
    controls.target.copy(rig.target);
    controls.update();
    rig.frame(camera, ratio);
    seen = { at: new Vector3().copy(camera.position), turn: new Quaternion().copy(camera.quaternion) };
  }

  // Use the ordinary clip time. A change between two portraits spends
  // its first beat moving into the new pose, then loops the settled idle.
  function sample(state, camera, controls, ratio) {
    const next = has(state.first) && rigOf(state.first) && !state.second && !state.withFile && !state.partFile ? state.first : null;
    if (!next && !current && !rigs.still && !rigs.moving) return false;
    const changed = current !== next;
    if (changed) {
      from = state.playing && state.time < .1 ? current : null;
      if (!current) state.players[0].pose([]);
      current = next;
      if (!current) mirror(state.root);
    }
    if (!current) return changed;
    const rig = rigOf(current);
    if (moving.has(current)) {
      rig.show(current, state.time);
      mirror(state.root);
      film(rig, camera, controls, ratio);
      aspect = ratio;
      lastTime = state.time;
      return false;
    }
    if (!changed && state.time < lastTime && state.playing) from = null;
    const phase = from ? Math.min(1, state.time / .9) : 1;
    const settled = from ? Math.max(0, state.time - .9) : state.time;
    const active = phase < 1;
    rig.show((active ? from : current).toLowerCase(), current.toLowerCase(), active ? phase : 0,
      state.time, Math.min(1, settled * 5), state.playing && !(changed && !from));
    mirror(state.root);
    if (changed || aspect !== ratio || active || (from && lastTime < .9)) {
      aspect = ratio;
      rig.frame(camera, ratio);
      controls.target.copy(rig.target);
      controls.update();
    }
    lastTime = state.time;
    return false;
  }

  function drawn(renderer, draw) {
    const tone = renderer.toneMapping, shadows = renderer.shadowMap.enabled;
    renderer.toneMapping = NoToneMapping;
    renderer.shadowMap.enabled = true;
    try {
      draw();
    } finally {
      renderer.toneMapping = tone;
      renderer.shadowMap.enabled = shadows;
    }
    return true;
  }

  // The desk keeps its original model and player for picking, skeleton,
  // comparison, part visibility, channel inspection and raw animation.
  // Only the shaded portrait draw substitutes the styled instance.
  function render(state, renderer, scene, camera, arena) {
    const rig = current && rigOf(current);
    if (rig && state.boxes && moving.has(current)) return drawn(renderer, () => renderer.render(rig.boxes, camera));
    if (!rig || !state.mesh || state.draw !== 'shaded' || state.hidden.size || state.picked !== null) return false;
    const { background } = scene;
    const hidden = [state.root];
    const studioLight = !arena.on && state.light === 'stage';
    rig.lights.visible = studioLight;
    for (const child of scene.children) {
      if (child.visible && ((studioLight && child.isLight) || (!arena.on && child.isMesh && child.geometry.type === 'CircleGeometry'))) hidden.push(child);
    }
    if (!arena.on && state.background === 'grey') scene.background = white;
    for (const node of hidden) node.visible = false;
    scene.add(rig.object);
    try {
      return drawn(renderer, () => {
        rig.before?.(renderer);
        renderer.render(scene, camera);
      });
    } finally {
      scene.remove(rig.object);
      for (const node of hidden) node.visible = true;
      scene.background = background;
    }
  }
  return {
    clips, has, asset, load, prepare, bake, sample, render,
    get active() { return Boolean(current); },
    boxed: name => moving.has(name),
    sets: [{ name: 'Poses', clips: entry.names }, { name: 'Between poses', clips: between }],
    moves: moving.size > 0,
    fps: name => moving.has(name) ? moves.fps : STILL_FPS,
    travels: name => Boolean(moving.get(name)?.from),
    arrives: name => moving.get(name)?.to ?? null,
    between: (one, name) => [...moving.values()].find(({ from, to }) => from && from === one && to === moving.get(name)?.to && !moving.get(name).from)?.name ?? null,
    follow() { following = true; seen = null; },
    needs: state => [state.first, state.second].some(name => has(name) && !rigOf(name)),
    dispose: () => Object.values(rigs).forEach(rig => rig?.dispose()),
  };
}
