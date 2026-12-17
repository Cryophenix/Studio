import { EYE, allCameras } from '../../engine/shared/cameras.js';
import { pointInPoly } from '../../engine/shared/grid.js';

const CUT_ABOVE_FEET = 1.2;
const PAD = 4;
const SMALLEST = 26;
const FOV = 65;
const RAD = Math.PI / 180;
const INSET = 8;
const CONE = 30;
const ARROW = 9;
const REACH = 12;
const COLOURS = { ground: '#0f1722', district: '#2b3647', near: '#3d4a5e', zone: '#a3adbd', here: '#f3ecd9', cone: '255, 170, 70', eye: '#ffb347', dim: '#8e9aae' };

const boxAround = (points) => [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
const overlaps = ([ax0, ay0, ax1, ay1], [bx0, by0, bx1, by1]) => ax0 <= bx1 && ax1 >= bx0 && ay0 <= by1 && ay1 >= by0;
const inRings = (rings, [x, y]) => rings.reduce((inside, ring) => inside !== pointInPoly(ring, x, y), false);
const areaOf = (ring) => Math.abs(ring.reduce((sum, [x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length];
  return sum + x * ny - nx * y;
}, 0)) / 2;

const zoneOf = (found) => (found.parent?.parent && !found.children.some((child) => child.box) ? zoneOf(found.parent) : found);

function boxOfZone(zone) {
  if (zone.zone) return boxAround(zone.zone);
  const zones = zone.children.filter((child) => child.zone).flatMap((child) => child.zone);
  return boxAround(zones.length ? zones : allCameras(zone).map((camera) => camera.at));
}

function framed(zone, cameras) {
  const [zx0, zy0, zx1, zy1] = boxOfZone(zone), [x0, y0, x1, y1] = boxAround([[zx0, zy0], [zx1, zy1], ...cameras.map((camera) => camera.at)]);
  const grow = (low, high) => Math.max(0, (SMALLEST - (high - low)) / 2) + PAD;
  const gx = grow(x0, x1), gy = grow(y0, y1);
  return [x0 - gx, y0 - gy, x1 + gx, y1 + gy];
}

const cutAt = (plans, height) => plans.filter(({ floor, top }) => floor <= height && height < top);

function floorsByArea(plans, zoneRooms) {
  const byFloor = new Map();
  for (const plan of plans.filter(({ room }) => !zoneRooms.size || zoneRooms.has(room))) byFloor.set(plan.floor, (byFloor.get(plan.floor) ?? 0) + areaOf(plan.rings[0]));
  return byFloor;
}

function floorOf(plans, camera) {
  const own = plans.find(({ room }) => room === camera.node);
  if (own) return own.floor;
  return cutAt(plans, camera.z - EYE + CUT_ABOVE_FEET).filter(({ rings }) => inRings(rings, camera.at)).sort((a, b) => b.floor - a.floor)[0]?.floor;
}

function storeyOf(plans, zoneRooms, cameras) {
  const area = floorsByArea(plans, zoneRooms), votes = new Map();
  for (const floor of cameras.map((camera) => floorOf(plans, camera)).filter((floor) => floor !== undefined)) votes.set(floor, (votes.get(floor) ?? 0) + 1);
  const ranked = votes.size ? [...votes].sort((a, b) => b[1] - a[1] || (area.get(b[0]) ?? 0) - (area.get(a[0]) ?? 0)) : [...area].sort((a, b) => b[1] - a[1]);
  return ranked.length ? cutAt(plans, ranked[0][0] + CUT_ABOVE_FEET) : [];
}

export function createCameraMap(tree, plansLoading, { jump }) {
  const canvas = document.createElement('canvas');
  let plans = null, asked = null, drawnKey = null, marks = [];
  const districts = tree.children.filter((child) => child.zone);

  function trace(g, rings, toCanvas) {
    g.beginPath();
    for (const ring of rings) {
      ring.forEach((point, i) => (i ? g.lineTo : g.moveTo).call(g, ...toCanvas(point)));
      g.closePath();
    }
  }

  function mark(g, [cx, cy], yaw, lit, label, lens = FOV) {
    const ahead = (yaw ?? 0) * RAD - Math.PI / 2;
    if (lit) {
      const half = Math.atan(Math.tan((lens / 2) * RAD) * (window.innerWidth / Math.max(1, window.innerHeight)));
      const cone = g.createRadialGradient(cx, cy, 0, cx, cy, CONE);
      cone.addColorStop(0, `rgba(${COLOURS.cone}, 0.75)`);
      cone.addColorStop(1, `rgba(${COLOURS.cone}, 0)`);
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, CONE, ahead - half, ahead + half);
      g.closePath();
      g.fillStyle = cone;
      g.fill();
    } else {
      const [dx, dy] = [Math.cos(ahead), Math.sin(ahead)], tip = [cx + dx * ARROW, cy + dy * ARROW];
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(...tip);
      g.moveTo(tip[0] - dx * 3 - dy * 2.5, tip[1] - dy * 3 + dx * 2.5);
      g.lineTo(...tip);
      g.lineTo(tip[0] - dx * 3 + dy * 2.5, tip[1] - dy * 3 - dx * 2.5);
      g.strokeStyle = COLOURS.dim;
      g.lineWidth = 1.5;
      g.stroke();
    }
    g.beginPath();
    g.arc(cx, cy, lit ? 4 : 2.5, 0, Math.PI * 2);
    g.shadowColor = COLOURS.eye;
    g.shadowBlur = lit ? 10 : 0;
    g.fillStyle = lit ? COLOURS.eye : COLOURS.dim;
    g.fill();
    g.shadowBlur = 0;
    if (lit) {
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5;
      g.stroke();
    }
    if (!label) return;
    g.font = '600 10px Inter, system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.lineWidth = 3;
    g.strokeStyle = COLOURS.ground;
    g.strokeText(label, cx + 5, cy - 6);
    g.fillStyle = lit ? COLOURS.eye : '#e6eaf1';
    g.fillText(label, cx + 5, cy - 6);
  }

  function paint({ holder, cameras, current, labelOf }) {
    const ratio = window.devicePixelRatio || 1, { width, height } = canvas.getBoundingClientRect();
    if (!width) return false;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = COLOURS.ground;
    g.fillRect(0, 0, width, height);
    const zone = zoneOf(holder), box = framed(zone, cameras);
    const [x0, y0, x1, y1] = box, k = Math.min((width - 2 * INSET) / (x1 - x0), (height - 2 * INSET) / (y1 - y0));
    const ox = (width - (x1 - x0) * k) / 2, oy = (height - (y1 - y0) * k) / 2;
    const toCanvas = ([x, y]) => [ox + (x - x0) * k, oy + (y - y0) * k];
    g.lineJoin = 'round';
    for (const district of [...districts, ...(zone.zone ? [zone] : [])]) {
      if (!overlaps(boxAround(district.zone), box)) continue;
      trace(g, [district.zone], toCanvas);
      g.strokeStyle = COLOURS.district;
      g.lineWidth = 1.5;
      g.stroke();
    }
    const near = (plans ?? []).filter(({ rings }) => overlaps(boxAround(rings.flat()), box));
    const zoneRooms = new Set(zone.children.filter((child) => child.box));
    const storey = storeyOf(near, zoneRooms, cameras);
    const standing = near.some(({ room }) => room === current.node) ? current.node :storey.filter(({ rings }) => inRings(rings, current.at)).sort((a, b) => b.floor - a.floor)[0]?.room;
    for (const { room, rings } of storey) {
      trace(g, rings, toCanvas);
      g.fillStyle = room === standing ? COLOURS.here : zoneRooms.has(room) || !zoneRooms.size ? COLOURS.zone : COLOURS.near;
      g.fill('evenodd');
      g.strokeStyle = COLOURS.ground;
      g.lineWidth = 0.75;
      g.stroke();
    }
    marks = cameras.map((camera) => ({ camera, at: toCanvas(camera.at) }));
    for (const { camera, at } of marks) if (camera !== current) mark(g, at, camera.yaw, false, labelOf(camera));
    mark(g, toCanvas(current.at), current.yaw, true, labelOf(current), current.lens);
    return true;
  }

  function show(wanted) {
    asked = wanted;
    const key = [wanted.current.path, ...wanted.cameras.map((camera) => `${camera.path}=${wanted.labelOf(camera)}`)].join('|');
    if (key !== drawnKey && paint(wanted)) drawnKey = key;
  }

  canvas.addEventListener('click', (event) => {
    const box = canvas.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    const hit = marks.map(({ camera, at }) => ({ camera, gap: Math.hypot(at[0] - x, at[1] - y) })).filter(({ gap }) => gap < REACH).sort((a, b) => a.gap - b.gap)[0];
    if (hit) jump(hit.camera);
  });

  plansLoading.then((loaded) => {
    plans = loaded;
    if (asked && drawnKey) paint(asked);
  });

  return { canvas, show };
}
