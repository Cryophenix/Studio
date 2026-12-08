import { betweenRelative, fromRelative, path, relativeTo, solve } from '../../engine/figure/cameraFit.js';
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
  hand: 'set by hand on this key',
};

export function lensWords(lens) {
  return lens.how === 'carried' ? `${LENS_WORDS.carried} ${lens.from}` : LENS_WORDS[lens.how];
}

export const usable = (key) => Boolean(key?.camera && (key.hand || ['measured', 'held'].includes(key.fit?.status)));
export const statusOf = (key) => (key.hand ? 'hand' : key.fit?.status ?? 'none');
const inShot = (shot) => (key) => key.frame >= shot.from && key.frame < shot.to;
const facingToward = (from, to) => (Math.atan2(to[0] - from[0], to[1] - from[1]) * 180) / Math.PI;

export function keyPlaces(key, figures) {
  const own = figures.map((figure) => key.figures?.[figure.id]?.at ?? null);
  const a = own[0] ?? [0, 0];
  const b = own[1] ?? (own[0] ? [a[0] + 1.5, a[1]] : [1.5, 0]);
  const ats = figures.map((_, k) => own[k] ?? (k === 0 ? a : k === 1 ? b : [k * 1.5, 0]));
  return Object.fromEntries(figures.map((figure, k) => {
    const other = ats[k === 0 ? 1 : 0] ?? [ats[k][0] + 1, ats[k][1]];
    const facing = key.figures?.[figure.id]?.facing ?? (figures.length > 1 ? facingToward(ats[k], other) : 90);
    return [figure.id, { at: ats[k], facing }];
  }));
}

export function pairOfKey(key, figures, heights) {
  if (figures.length < 2 || !key.figures?.[figures[0].id]?.at || !key.figures?.[figures[1].id]?.at) return null;
  return figures.slice(0, 2).map((figure) => ({ at: key.figures[figure.id].at, height: heights[figure.id] ?? 1.7 }));
}

export const handTerms = (key) => (key?.hand && typeof key.hand === 'object' ? key.hand : null);

export function pairTerms(key, figures, heights, size) {
  const pair = key.camera && pairOfKey(key, figures, heights);
  if (!pair) return null;
  const read = relativeTo(key.camera, ...pair, size);
  const given = handTerms(key);
  return given ? { ...read, ...given, look: { ...read.look, ...given.look } } : read;
}

export function sceneAt(shots, cameras, figures, heights, frame) {
  const shot = shotAt(shots, frame);
  if (!shot) return null;
  const keys = cameras.filter(inShot(shot)).sort((a, b) => a.frame - b.frame);
  const here = keys.find((key) => key.frame === frame && (key.camera || key.points?.length));
  if (here && !usable(here)) return { camera: null, places: keyPlaces(here, figures), mode: null, loose: here };
  const good = keys.filter(usable);
  if (!good.length) return null;
  const before = good.findLast((key) => key.frame <= frame), after = good.find((key) => key.frame > frame);
  if (!before || !after || before.frame === frame) {
    const key = before ?? after;
    return { camera: key.camera, places: keyPlaces(key, figures), mode: 'key', key, world: key.world ?? key.id, paired: Boolean(pairOfKey(key, figures, heights)) };
  }
  const s = (frame - before.frame) / (after.frame - before.frame);
  const pa = pairOfKey(before, figures, heights), pb = pairOfKey(after, figures, heights);
  const tied = Boolean(before.world && before.world === after.world);
  if (!tied && (!pa || !pb) && figures.length > 1) return { camera: before.camera, places: keyPlaces(before, figures), mode: 'key', key: before, world: before.world ?? before.id, paired: Boolean(pa) };
  if (tied || !pa || !pb) {
    const run = good.filter((key) => key.world && key.world === before.world);
    const camera = path((run.length > 1 ? run : [before, after]).map((key) => ({ t: key.frame, camera: key.camera })))(frame);
    const from = keyPlaces(before, figures), to = keyPlaces(after, figures);
    const places = Object.fromEntries(figures.map((figure) => {
      const a = from[figure.id], b = to[figure.id];
      const turn = ((((b.facing - a.facing) % 360) + 540) % 360) - 180;
      return [figure.id, { at: [0, 1].map((i) => a.at[i] + (b.at[i] - a.at[i]) * s), facing: a.facing + turn * s }];
    }));
    return { camera, places, mode: tied ? 'world' : 'key', world: tied ? before.world : null, paired: Boolean(pa && pb) };
  }
  const rel = betweenRelative(pairTerms(before, figures, heights), pairTerms(after, figures, heights), s);
  const gap = Math.hypot(pa[1].at[0] - pa[0].at[0], pa[1].at[1] - pa[0].at[1]) * (1 - s) + Math.hypot(pb[1].at[0] - pb[0].at[0], pb[1].at[1] - pb[0].at[1]) * s;
  const a = { at: [0, 0], height: pa[0].height }, b = { at: [gap, 0], height: pa[1].height };
  return { camera: fromRelative(rel, a, b), places: { [figures[0].id]: { at: a.at, facing: 90 }, [figures[1].id]: { at: b.at, facing: -90 }, ...Object.fromEntries(figures.slice(2).map((figure, k) => [figure.id, { at: [(k + 2) * 1.5, 0], facing: 0 }])) }, mode: 'pair', relative: rel, paired: true };
}

export function figurePlaces(stage, figures, frame, shots, scene) {
  const shot = shotAt(shots, frame);
  const facingFrom = (figure) => {
    const keys = (stage?.poses ?? []).filter((key) => key.figure === figure.id && key.place && (!shot || inShot(shot)(key))).sort((a, b) => a.frame - b.frame);
    const before = keys.findLast((key) => key.frame <= frame), after = keys.find((key) => key.frame > frame);
    if (!before && !after) return null;
    if (!before || !after) return (before ?? after).place;
    const t = (frame - before.frame) / Math.max(1, after.frame - before.frame);
    const a = before.place, b = after.place;
    const turn = ((((b.facing ?? 0) - (a.facing ?? 0)) % 360) + 540) % 360 - 180;
    return { at: [0, 1].map((i) => a.at[i] + (b.at[i] - a.at[i]) * t), facing: (a.facing ?? 0) + turn * t };
  };
  return Object.fromEntries(figures.map((figure, k) => {
    const posed = facingFrom(figure);
    const fallback = { at: [k * 1.5, 0], facing: k ? -90 : 90 };
    if (scene?.places?.[figure.id]) return [figure.id, { ...scene.places[figure.id], ...(posed && typeof posed.facing === 'number' ? { facing: posed.facing } : {}) }];
    return [figure.id, posed ? { ...fallback, ...posed } : fallback];
  }));
}

const FIT_POINT = (key, figure) => (point) => {
  if (point.figure !== figure.id) return false;
  const standing = key.standing?.[figure.id] !== false;
  return point.part === 'feet' || (point.part === 'head' ? standing : !standing);
};

export function fitOrder(key, figures) {
  const order = [];
  (key.points ?? []).forEach((point, k) => {
    if (point.part === 'horizon' || point.part === 'mark') order.push(k);
  });
  for (const figure of figures) (key.points ?? []).forEach((point, k) => {
    if (FIT_POINT(key, figure)(point)) order.push(k);
  });
  return order;
}

export function pointError(key, figures, k) {
  const n = fitOrder(key, figures).indexOf(k);
  return n >= 0 ? key.fit?.errors?.[n] ?? null : undefined;
}

export function needsJoints(key, figure) {
  return key.standing?.[figure.id] === false && (key.points ?? []).some((point) => point.figure === figure.id && point.part !== 'feet');
}

export function frameOfKey(key, figures, jointsOf) {
  const points = [];
  for (const point of key.points ?? []) {
    if (point.part === 'horizon') points.push({ horizon: true, px: point.px });
    else if (point.part === 'mark') points.push({ mark: point.name, px: point.px });
  }
  figures.forEach((figure, i) => {
    for (const point of (key.points ?? []).filter(FIT_POINT(key, figure))) points.push({ figure: i, part: point.part, px: point.px });
  });
  const still = key.still ?? [];
  return {
    label: `f${key.frame}`,
    points,
    standing: figures.map((figure) => key.standing?.[figure.id] !== false),
    joints: figures.map((figure) => (needsJoints(key, figure) ? jointsOf(figure.id, key.frame) : null)),
    stance: figures.map((figure) => key.stance?.[figure.id] ?? null),
    ...(key.hold?.height > 0 ? { hold: key.hold } : {}),
    still: { camera: still.includes('camera'), pan: still.includes('pan'), figures: figures.map((figure, i) => (still.includes(figure.id) ? i : -1)).filter((i) => i >= 0) },
  };
}

const r = (value, digits = 4) => Number(value.toFixed(digits));

export function cameraRounded(camera) {
  return { at: camera.at.map((v) => r(v)), yaw: r(camera.yaw, 3), pitch: r(camera.pitch, 3), roll: r(camera.roll ?? 0, 3), fov: r(camera.fov, 3) };
}

export function fitShot({ keys, figures, heights, jointsOf, size, lens, findLens = false }) {
  const fitted = keys.filter((key) => !key.hand && (key.points ?? []).length).sort((a, b) => a.frame - b.frame);
  if (!fitted.length) return { keys, lens: null, notes: [] };
  const spec = { size, frames: fitted.map((key) => frameOfKey(key, figures, jointsOf)), figures: figures.map((figure) => ({ height: heights[figure.id] })) };
  let result = solve({ ...spec, lock: findLens ? {} : { fov: lens.fov } });
  let found = null;
  if (findLens) {
    const fov = result.fov;
    if (result.frames.every((frame) => frame.how?.lens === 'measured')) found = { fov: r(fov, 3), spread: r(result.fovSpread, 2), how: 'found' };
    else {
      const tried = { fov, spread: result.fovSpread, why: result.frames.find((frame) => frame.why.length)?.why[0] ?? 'the lens is too loose' };
      result = solve({ ...spec, lock: { fov: lens.fov } });
      found = { how: 'not found', ...tried };
    }
  }
  const lensNow = found?.how === 'found' ? { fov: found.fov, how: 'found' } : { fov: lens.fov, how: lens.how };
  const byId = new Map(fitted.map((key, k) => [key.id, result.frames[k]]));
  const out = keys.map((key) => {
    const frame = byId.get(key.id);
    if (!frame) return key;
    const next = { ...key, lens: lensNow };
    delete next.camera;
    delete next.figures;
    delete next.marks;
    delete next.world;
    if (frame.camera) next.camera = cameraRounded(frame.camera);
    const places = {};
    figures.forEach((figure, i) => {
      const place = frame.places[i];
      if (!place) return;
      places[figure.id] = { at: place.at.map((v) => r(v)), ...(typeof place.facing === 'number' ? { facing: r(place.facing, 2) } : {}), ...(typeof place.tall === 'number' && frame.how?.stance?.[i] ? { tall: r(place.tall, 3) } : {}) };
    });
    if (Object.keys(places).length) next.figures = places;
    if (Object.keys(frame.marks ?? {}).length) next.marks = Object.fromEntries(Object.entries(frame.marks).map(([name, at]) => [name, at.map((v) => r(v))]));
    const shared = fitted.filter((other) => result.frames[fitted.indexOf(other)].world === frame.world);
    if (shared.length > 1) next.world = shared[0].id;
    next.fit = {
      status: frame.status,
      why: frame.why,
      notes: [...frame.notes, ...result.notes.filter((note) => fitted[note.frame]?.id === key.id).map((note) => note.words)],
      how: frame.how && { ...frame.how, lens: lensNow.how },
      lock: frame.lock,
      errors: frame.errors.map((value) => r(value, 2)),
      worst: Number.isFinite(frame.worst) ? r(frame.worst, 2) : null,
      ...(frame.spread ? { spread: { place: r(frame.spread.place, 3), height: r(frame.spread.height, 3), turn: r(frame.spread.turn, 2), fov: r(frame.spread.fov, 2) } } : {}),
    };
    return next;
  });
  return { keys: out, lens: found, notes: result.notes.map((note) => note.words) };
}

export const STATUS_WORDS = {
  measured: 'measured',
  held: 'held: agrees only because something was held',
  loose: 'not decided (left out of the path)',
  hand: 'placed by hand',
  none: 'not fitted yet',
};

const HOW_WORDS = { measured: 'measured', 'measured on the line': 'measured', held: 'held by hand', loose: 'loose', assumed: 'assumed', 'assumed standing': 'assumed standing', set: 'set by hand', found: 'found', carried: 'carried from another shot', origin: 'the origin' };

export function howWords(key, figures) {
  if (key.hand) return `every number placed by hand; lens ${key.camera?.fov?.toFixed(1)} deg`;
  const how = key.fit?.how;
  if (!how) return '';
  const lens = `lens ${key.lens?.fov?.toFixed(1)} deg ${HOW_WORDS[how.lens] ?? how.lens}`;
  const roll = `roll ${how.roll === 'assumed' ? 'assumed level' : HOW_WORDS[how.roll]}`;
  const stance = (how.stance ?? []).map((value, i) => (value === 'set' ? `${figures[i]?.id} height at this frame set to ${key.stance?.[figures[i]?.id]}` : null)).filter(Boolean);
  return [`place ${HOW_WORDS[how.place]}`, `height ${how.height === 'held' ? `held at ${key.hold?.height ?? key.camera?.at?.[1]} m` : HOW_WORDS[how.height]}`, `turn ${HOW_WORDS[how.turn]}`, roll, lens, ...stance].join(', ');
}

export function oneSentence(key) {
  if (key?.hand) return 'Placed by hand: judge it by the ghosts over the picture.';
  const fit = key?.fit;
  if (!fit) return 'No fit yet: click the feet and the head of each figure.';
  if (!fit.status) return 'Fitted by an older Studio: run studio study camera refit to fit it again.';
  if (fit.status === 'measured') return `Measured: the points agree to ${fit.worst} px at worst.`;
  if (fit.status === 'held') return `Held, not measured: it ${fit.notes?.find((note) => note.startsWith('agrees only')) ?? 'agrees only because something was held'}.`;
  const reason = fit.why?.[0] ?? 'the points do not decide the camera';
  return `Not decided: ${reason}${fit.lock ? `; hold the ${fit.lock === 'fov' ? 'lens angle' : fit.lock === 'height' ? 'camera height' : fit.lock}` : ''}.`;
}
