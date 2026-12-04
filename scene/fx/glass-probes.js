import * as THREE from 'three';
import { drawMap } from '../../render/frame.js';
import { hideProbes, showProbes } from '../glassprobes.js';
import { drawnAfter, timed } from '../../shared/shot.js';

const SKY_ORDER = 1e6;
const DOME_ORDER = 2e6;
const CELL = 3;
const LEAST_RADIUS = 2;
const NEIGHBOURS = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z])));
const centresOf = new WeakMap();

function paneCentres(geometry) {
  if (centresOf.has(geometry)) return centresOf.get(geometry);
  const { paneEdge: edge, paneTilt: tilt, position } = geometry.attributes, found = [];
  for (let i = 0; i < edge.count; i++) if (edge.getX(i) < 0.01 && (tilt.getX(i) !== 0 || tilt.getY(i) !== 0)) found.push(position.getX(i), position.getY(i), position.getZ(i));
  centresOf.set(geometry, found);
  return found;
}

function clusters(meshes) {
  const cells = new Map(), point = new THREE.Vector3();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const found = paneCentres(mesh.geometry);
    for (let i = 0; i < found.length; i += 3) {
      point.set(found[i], found[i + 1], found[i + 2]).applyMatrix4(mesh.matrixWorld);
      const key = [point.x, point.y, point.z].map((v) => Math.floor(v / CELL)).join(',');
      if (!cells.has(key)) cells.set(key, new THREE.Box3());
      cells.get(key).expandByPoint(point);
    }
  }
  const parent = new Map([...cells.keys()].map((key) => [key, key]));
  const root = (key) => {
    while (parent.get(key) !== key) key = parent.get(key);
    return key;
  };
  for (const key of cells.keys()) {
    const [x, y, z] = key.split(',').map(Number);
    for (const [dx, dy, dz] of NEIGHBOURS) {
      const other = `${x + dx},${y + dy},${z + dz}`;
      if (cells.has(other)) parent.set(root(other), root(key));
    }
  }
  const boxes = new Map();
  for (const [key, box] of cells) {
    const at = root(key);
    boxes.set(at, (boxes.get(at) ?? new THREE.Box3()).union(box));
  }
  return [...boxes.values()].map((box) => {
    const at = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    return { key: [at.x, at.y, at.z].map((v) => Math.round(v * 2)).join(','), at, radius: Math.max(LEAST_RADIUS, size.x / 2, size.z / 2) };
  }).sort((a, b) => a.key.localeCompare(b.key));
}

export default {
  attach({ scene, renderer, frame, invalidate }, params) {
    let settings = { ...params };
    let probes = new Map();
    let lattices = [];
    let touched = true;
    let held = '';
    let changedAt = 0;
    let waking = null;
    let round = null;
    const watched = new WeakSet();
    const moved = () => { touched = true; };
    const added = (event) => {
      touched = true;
      watch(event.child);
    };
    const watch = (object) => {
      object.traverse((each) => {
        if (watched.has(each)) return;
        watched.add(each);
        each.addEventListener('childadded', added);
        each.addEventListener('childremoved', moved);
      });
    };
    const contents = () => {
      let count = 0, sum = 0;
      scene.traverse((object) => {
        if (!object.isMesh) return;
        count++;
        sum = (sum + object.id * 2654435761) % 4294967296;
      });
      return `${count}:${sum}`;
    };
    watch(scene);

    const cubeOf = () => {
      const target = new THREE.WebGLCubeRenderTarget(settings.size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
      return { target, camera: new THREE.CubeCamera(settings.near, settings.far, target) };
    };
    const forget = (probe) => {
      probe.target?.dispose();
      Object.assign(probe, { target: null, camera: null, ready: false, face: 0 });
    };

    function refind() {
      lattices = [];
      scene.traverse((object) => {
        if (object.isMesh && object.geometry?.attributes.paneTilt) lattices.push(object);
      });
      const next = new Map();
      for (const found of clusters(lattices)) {
        const kept = probes.get(found.key);
        next.set(found.key, kept ? Object.assign(kept, { face: 0 }) : { ...found, target: null, camera: null, ready: false, face: 0 });
      }
      for (const [key, probe] of probes) if (!next.has(key)) probe.target?.dispose();
      probes = next;
    }

    function captureFace(probe) {
      if (!probe.target) Object.assign(probe, cubeOf());
      const face = probe.face;
      const shown = lattices.filter((mesh) => mesh.visible);
      const shadows = { auto: renderer.shadowMap.autoUpdate, needs: renderer.shadowMap.needsUpdate };
      const into = renderer.getRenderTarget(), texture = probe.target.texture;
      const sky = scene.children.filter((object) => object.renderOrder >= SKY_ORDER).map((object) => ({ object, was: object.position.clone() }));
      hideProbes();
      shown.forEach((mesh) => { mesh.visible = false; });
      for (const { object } of sky) object.position.set(probe.at.x, object.renderOrder >= DOME_ORDER ? probe.at.y : object.position.y, probe.at.z);
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
      try {
        probe.camera.position.copy(probe.at);
        probe.camera.updateMatrixWorld(true);
        timed('glass probe face', () => drawMap(() => {
          texture.generateMipmaps = face === 5;
          renderer.setRenderTarget(probe.target, face);
          renderer.render(scene, probe.camera.children[face]);
        }));
      } finally {
        texture.generateMipmaps = true;
        renderer.setRenderTarget(into);
        shown.forEach((mesh) => { mesh.visible = true; });
        for (const { object, was } of sky) object.position.copy(was);
        Object.assign(renderer.shadowMap, { autoUpdate: shadows.auto, needsUpdate: shadows.needs });
      }
      probe.face = face + 1;
      if (probe.face === 6) probe.ready = true;
    }

    const due = (probe) => probe.face < 6;
    function settle(pending) {
      if (pending && !round) {
        let done;
        round = { promise: new Promise((resolve) => { done = resolve; }), done };
        drawnAfter(round.promise);
      }
      if (!pending && round) {
        round.done();
        round = null;
      }
    }
    function wakeAfter(ms) {
      if (waking) return;
      waking = setTimeout(() => {
        waking = null;
        invalidate?.();
      }, ms);
    }

    function nearest(eye) {
      return [...probes.values()].map((probe) => ({ probe, gap: Math.max(0, probe.at.distanceTo(eye) - probe.radius) })).sort((a, b) => a.gap - b.gap || a.probe.key.localeCompare(b.probe.key)).map(({ probe }) => probe);
    }

    function before({ camera }) {
      const now = performance.now();
      if (touched) {
        touched = false;
        const seen = contents();
        if (seen !== held) {
          held = seen;
          changedAt = now;
          refind();
        }
      }
      const order = nearest(camera.getWorldPosition(new THREE.Vector3()));
      const chosen = order.slice(0, 2);
      for (const probe of order.slice(settings.keep)) forget(probe);
      const pending = chosen.find(due);
      settle(Boolean(pending));
      const quiet = now - changedAt >= settings.quiet * 1000;
      if (pending && quiet) {
        captureFace(pending);
        if (chosen.some(due)) invalidate?.();
      } else if (pending) wakeAfter(settings.quiet * 1000 - (now - changedAt));
      showProbes(chosen.filter((probe) => probe.ready));
      if (!chosen.some(due)) settle(false);
    }

    const plugged = frame.plug('sky', { before });
    return {
      update(next) {
        const redo = next.size !== settings.size || next.near !== settings.near || next.far !== settings.far;
        settings = { ...next };
        if (!redo) return;
        for (const probe of probes.values()) forget(probe);
        invalidate?.();
      },
      detach() {
        plugged.unplug();
        clearTimeout(waking);
        settle(false);
        scene.traverse((each) => {
          each.removeEventListener('childadded', added);
          each.removeEventListener('childremoved', moved);
        });
        for (const probe of probes.values()) probe.target?.dispose();
        probes.clear();
        hideProbes();
      },
    };
  },
};
