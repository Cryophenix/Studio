import { path } from '../../engine/figure/cameraFit.js';
import { frameOf, timeOf } from './format.js';

export const LENS = 35;
export const CAMERA_TRACK = 'camera-keys';
export const STAGE_GROUP = 'Stage';
export const DEFAULT_FIGURES = [{ id: 'A' }, { id: 'B' }];
export const PARTS = ['feet', 'head'];
const POSE_COLOURS = ['#f2a33a', '#e0703c', '#c58af0', '#6fd3c1'];

export const figuresOf = (study) => (study?.figures?.length ? study.figures : DEFAULT_FIGURES);
export const poseTrack = (figure) => `pose-${String(figure).toLowerCase()}`;
export const isStageTrack = (id) => id === CAMERA_TRACK || String(id).startsWith('pose-');

export function stageTracks(figures) {
  return [
    { id: CAMERA_TRACK, name: 'Camera keys', group: STAGE_GROUP, colour: '#9ad0ff', words: [] },
    ...figures.map((figure, k) => ({ id: poseTrack(figure.id), name: `Pose ${figure.id}`, group: STAGE_GROUP, colour: POSE_COLOURS[k % POSE_COLOURS.length], words: [] })),
  ];
}

export function itemsOfStage(stage, fps) {
  return [
    ...(stage?.cameras ?? []).map(({ id, frame, ...key }) => ({ id, track: CAMERA_TRACK, from: timeOf(frame, fps), key: { kind: 'camera', ...key } })),
    ...(stage?.poses ?? []).map(({ id, frame, figure, ...key }) => ({ id, track: poseTrack(figure), from: timeOf(frame, fps), key: { kind: 'pose', figure, ...key } })),
  ];
}

export function stageOfItems(items, fps, figures) {
  const cameras = [], poses = [];
  for (const item of items) {
    if (!item.key) continue;
    const { kind, ...key } = item.key;
    const frame = frameOf(item.from, fps);
    if (kind === 'camera') cameras.push({ id: item.id, frame, ...key });
    else if (kind === 'pose') poses.push({ id: item.id, frame, ...key });
  }
  const order = (a, b) => a.frame - b.frame || String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
  return { figures, cameras: cameras.sort(order), poses: poses.sort(order) };
}

export function shotsOf(items, fps, frames) {
  const edges = new Set([0, frames]);
  for (const item of items) {
    if (item.track !== 'shots' || item.proposed) continue;
    edges.add(Math.min(frames, Math.max(0, frameOf(item.from, fps))));
    if (item.to !== undefined && item.to !== null) edges.add(Math.min(frames, Math.max(0, frameOf(item.to, fps))));
  }
  const sorted = [...edges].sort((a, b) => a - b);
  return sorted.slice(0, -1).map((from, k) => ({ n: k + 1, from, to: sorted[k + 1] })).filter((shot) => shot.to > shot.from);
}

export const shotAt = (shots, frame) => shots.find((shot) => frame >= shot.from && frame < shot.to) ?? shots.at(-1) ?? null;

export function cameraKeysOf(stage) {
  return [...(stage?.cameras ?? [])].sort((a, b) => a.frame - b.frame);
}

export function lensOf(shots, cameras, shot) {
  const own = (each) => cameras.find((key) => key.frame >= each.from && key.frame < each.to && ['found', 'set'].includes(key.lens?.how));
  const here = own(shot);
  if (here) return { fov: here.lens.fov, how: here.lens.how, from: shot.n };
  const others = shots.filter((each) => each !== shot && own(each)).sort((a, b) => Math.abs(a.n - shot.n) - Math.abs(b.n - shot.n));
  if (others.length) return { fov: own(others[0]).lens.fov, how: 'carried', from: others[0].n };
  return { fov: LENS, how: 'assumed', from: null };
}

export const LENS_WORDS = {
  found: 'found from a frame of this shot',
  set: 'set by hand',
  carried: 'carried from shot',
  assumed: 'assumed: no shot has one yet',
};

export function lensWords(lens) {
  return lens.how === 'carried' ? `${LENS_WORDS.carried} ${lens.from}` : LENS_WORDS[lens.how];
}

export function cameraAt(shots, cameras, frame) {
  const shot = shotAt(shots, frame);
  if (!shot) return null;
  const keys = cameras.filter((key) => key.frame >= shot.from && key.frame < shot.to && key.camera && (key.hand || key.fit?.cameraDecided));
  if (!keys.length) return null;
  if (keys.length === 1) return keys[0].camera;
  return path(keys.map((key) => ({ t: key.frame, camera: key.camera })))(frame);
}

export function figurePlaces(stage, figures, frame, shots) {
  const shot = shotAt(shots, frame);
  const inShot = (key) => !shot || (key.frame >= shot.from && key.frame < shot.to);
  return Object.fromEntries(figures.map((figure, k) => {
    const marks = [
      ...(stage?.poses ?? []).filter((key) => key.figure === figure.id && key.place).map((key) => ({ frame: key.frame, place: key.place })),
      ...(stage?.cameras ?? []).filter((key) => inShot(key) && key.figures?.[figure.id]?.at).map((key) => ({ frame: key.frame, place: key.figures[figure.id] })),
    ].sort((a, b) => a.frame - b.frame);
    const fallback = { at: [k * 1.5, 0], facing: k ? -90 : 90 };
    if (!marks.length) return [figure.id, fallback];
    const before = marks.findLast((mark) => mark.frame <= frame), after = marks.find((mark) => mark.frame > frame);
    if (!before || !after) return [figure.id, { ...fallback, ...(before ?? after).place }];
    const t = (frame - before.frame) / Math.max(1, after.frame - before.frame);
    const a = before.place, b = after.place;
    const turn = ((((b.facing ?? 0) - (a.facing ?? 0)) % 360) + 540) % 360 - 180;
    return [figure.id, { at: [0, 1].map((i) => a.at[i] + (b.at[i] - a.at[i]) * t), facing: (a.facing ?? 0) + turn * t }];
  }));
}

export function fitInput(key, figures, heights, joints = {}) {
  const points = key.points.filter((point) => {
    const standing = key.standing?.[point.figure] !== false;
    return point.part === 'feet' || (point.part === 'head' ? standing : !standing);
  });
  const index = Object.fromEntries(figures.map((figure, k) => [figure.id, k]));
  return {
    points: points.filter((point) => point.figure in index).map((point) => ({ px: point.px, figure: index[point.figure], part: point.part })),
    figures: figures.map((figure, k) => ({
      height: heights[figure.id],
      ...(k === 0 ? { at: [0, 0], place: 'fixed' } : { place: 'free' }),
      facing: null,
      ...(key.standing?.[figure.id] === false && joints[figure.id] ? { joints: joints[figure.id] } : {}),
    })),
  };
}

export function lockOf(key, { freeLens = false } = {}) {
  return { ...(freeLens ? {} : { fov: key.lens.fov }), ...(key.hold?.height > 0 ? { height: key.hold.height } : {}) };
}

export function placesOfFit(result, figures) {
  return Object.fromEntries(figures.map((figure, k) => [figure.id, result.figures[k]?.at ? { at: result.figures[k].at.map((v) => Number(v.toFixed(4))), facing: Number((result.figures[k].facing ?? 0).toFixed(2)) } : null]).filter(([, place]) => place));
}

export function cameraRounded(camera) {
  return { at: camera.at.map((v) => Number(v.toFixed(4))), yaw: Number(camera.yaw.toFixed(3)), pitch: Number(camera.pitch.toFixed(3)), roll: Number((camera.roll ?? 0).toFixed(3)), fov: Number(camera.fov.toFixed(3)) };
}

export function fitSummary(result) {
  return {
    decided: result.decided,
    cameraDecided: result.cameraDecided,
    why: result.why,
    lock: result.lock,
    errors: result.errors.map((value) => Number(value.toFixed(2))),
    worst: Number.isFinite(result.worst) ? Number(result.worst.toFixed(2)) : null,
    agreed: result.agreed,
    starts: result.starts,
  };
}

export function oneSentence(fit) {
  if (!fit) return 'No fit yet: click the feet and the head of each figure.';
  if (fit.cameraDecided) return `Decided: the points agree to ${fit.worst} px at worst.`;
  const reason = fit.why?.[0] ?? 'the points do not decide the camera';
  return `Not decided: ${reason}${fit.lock ? `; lock the ${fit.lock === 'fov' ? 'lens angle' : fit.lock}` : ''}.`;
}
