import { AnimationClip, Color, NoToneMapping } from 'three';
import records from 'virtual:studio-files/{content}/kit/gallery/*/entry.json';
import presenters from 'virtual:studio-lazy/{content}/kit/gallery/*/presentation.js';

const entries = new Map(), aliases = new Map();
for (const [file, record] of Object.entries(records)) {
  aliases.set(file.split('/').at(-2), record.character);
  const load = presenters[file.replace(/entry\.json$/, 'presentation.js')];
  if (load && record.menu) entries.set(record.character, { load, names: Object.keys(record.menu).map(id => id[0].toUpperCase() + id.slice(1)) });
}

export const featured = query => aliases.get(query.get('gallery')) ?? entries.keys().next().value;

export function presentationFor(item) {
  const entry = entries.get(item?.id);
  if (!entry) return null;
  const clips = entry.names.map(name => new AnimationClip(name, 4, []));
  const has = name => entry.names.includes(name);
  const white = new Color('white');
  let rig, current, from, lastTime, aspect, source, links;
  const load = () => entry.module ??= entry.load();

  // Cache only the immutable source file and the detached presentation
  // for this model. Never clone the live desk's currently posed skeleton.
  async function asset(read) {
    entry.file ??= read().catch(error => { entry.file = null; throw error; });
    const data = await entry.file;
    source = data.gltf.scene;
    return data;
  }

  async function prepare() {
    entry.rig ??= load().then(create => create(source)).catch(error => {
      entry.module = entry.rig = null;
      throw error;
    });
    rig = await entry.rig;
  }

  // Only mixing, side-by-side comparison and external attachments need
  // AnimationMixer tracks. Each requested pose is baked at most once.
  function bake(state) {
    if (!rig || !(state.second || state.withFile || state.partFile)) return false;
    let added = false;
    for (const clip of clips) {
      if (clip.tracks.length || ![state.first, state.second].includes(clip.name)) continue;
      clip.tracks = rig.sampleClip(clip.name).tracks;
      added = true;
    }
    return added;
  }

  // Copy local transforms for picking and rig overlays, without solving
  // or playing a second animation on the inspector's source mesh.
  function mirror(root) {
    if (!links) {
      links = [];
      root.traverse(node => {
        if (!node.isBone || !rig.bones.has(node.name)) return;
        links.push({ node, pose: rig.bones.get(node.name), rest: node.clone(false) });
      });
    }
    for (const { node, pose, rest } of links) {
      const other = current ? pose : rest;
      node.position.copy(other.position);
      node.quaternion.copy(other.quaternion);
      node.scale.copy(other.scale);
    }
    root.updateMatrixWorld(true);
  }

  // Use the ordinary clip time. A change between two portraits spends
  // its first beat moving into the new pose, then loops the settled idle.
  function sample(state, camera, controls, ratio) {
    if (!rig) return false;
    const next = has(state.first) && !state.second && !state.withFile && !state.partFile ? state.first : null;
    const changed = current !== next;
    if (changed) {
      from = state.playing && state.time < .1 ? current : null;
      if (!current) state.players[0].pose([]);
      current = next;
      if (!current) mirror(state.root);
    }
    if (!current) return changed;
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

  // The desk keeps its original model and player for picking, skeleton,
  // comparison, part visibility, channel inspection and raw animation.
  // Only the shaded portrait draw substitutes the styled instance.
  function render(state, renderer, scene, camera, arena) {
    if (!current || !state.mesh || state.draw !== 'shaded' || state.hidden.size || state.picked !== null) return false;
    const { background } = scene;
    const tone = renderer.toneMapping;
    const hidden = [state.root];
    const studioLight = !arena.on && state.light === 'stage';
    rig.lights.visible = studioLight;
    for (const child of scene.children) {
      if (child.visible && ((studioLight && child.isLight) || (!arena.on && child.isMesh && child.geometry.type === 'CircleGeometry'))) hidden.push(child);
    }
    if (!arena.on && state.background === 'grey') scene.background = white;
    for (const node of hidden) node.visible = false;
    scene.add(rig.object);
    const shadows = renderer.shadowMap.enabled;
    renderer.toneMapping = NoToneMapping;
    renderer.shadowMap.enabled = true;
    try {
      renderer.render(scene, camera);
    } finally {
      renderer.toneMapping = tone;
      renderer.shadowMap.enabled = shadows;
      scene.remove(rig.object);
      for (const node of hidden) node.visible = true;
      scene.background = background;
    }
    return true;
  }
  return {
    clips, has, asset, load, prepare, bake, sample, render,
    get active() { return Boolean(current); },
    needs: state => !rig && (has(state.first) || has(state.second)),
    dispose: () => rig?.dispose(),
  };
}
