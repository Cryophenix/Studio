import { Vector3, Quaternion } from 'three';

function hashStr(s) { let h = 2166136261 >>> 0; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function makeRng(seed) {
  let a = hashStr(seed) || 1;
  const f = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.pick = (r) => (Array.isArray(r) ? f.range(r[0], r[1]) : r);
  f.int = (r) => (Array.isArray(r) ? Math.floor(f.range(r[0], r[1] + 1)) : Math.round(r));
  f.sym = (amp) => (f() * 2 - 1) * amp;
  return f;
}
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const Y = new Vector3(0, 1, 0);

class Builder {
  constructor() { this.p = []; this.n = []; this.s = []; this.uv = []; this.d = []; this.e = []; this.i = []; this.pid = []; this.cur = 0; this.count = 0; }
  face(verts, inside) {
    const a = verts[0].p, n = new Vector3();
    for (let k = 1; k + 1 < verts.length; k++) n.add(new Vector3().subVectors(verts[k].p, a).cross(new Vector3().subVectors(verts[k + 1].p, a)));
    if (n.lengthSq() < 1e-16) return;
    n.normalize();
    const c = new Vector3(); verts.forEach((v) => c.add(v.p)); c.multiplyScalar(1 / verts.length);
    let vs = verts;
    if (n.dot(c.clone().sub(inside)) < 0) { n.negate(); vs = verts.slice().reverse(); }
    const base = this.count;
    for (const v of vs) {
      this.p.push(v.p.x, v.p.y, v.p.z); this.n.push(n.x, n.y, n.z);
      const s = v.s || n; this.s.push(s.x, s.y, s.z);
      this.uv.push(v.uv[0], v.uv[1]); this.d.push(v.d[0], v.d[1], v.d[2], v.d[3]); this.e.push(v.e[0], v.e[1], v.e[2]); this.pid.push(this.cur);
      this.count++;
    }
    for (let k = 1; k + 1 < vs.length; k++) {
      const A = vs[0].p, B = vs[k].p, C = vs[k + 1].p;
      if (new Vector3().subVectors(B, A).cross(new Vector3().subVectors(C, A)).lengthSq() < 1e-14) continue;
      this.i.push(base, base + k, base + k + 1);
    }
  }
}

function crossSection(rnd, sides, faceJitter, radiusJitter, flatten) {
  let poly = [[-4, -4], [4, -4], [4, 4], [-4, 4]];
  for (let i = 0; i < sides; i++) {
    const ang = ((i + rnd.sym(0.5) * faceJitter) / sides) * Math.PI * 2;
    const d = 1 + rnd.sym(radiusJitter);
    const nx = Math.cos(ang), ny = Math.sin(ang), out = [];
    for (let k = 0; k < poly.length; k++) {
      const P = poly[k], Q = poly[(k + 1) % poly.length];
      const dp = P[0] * nx + P[1] * ny - d, dq = Q[0] * nx + Q[1] * ny - d;
      if (dp <= 0) out.push(P);
      if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const t = dp / (dp - dq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
    }
    poly = out;
  }
  poly = poly.filter((p, k) => { const q = poly[(k + 1) % poly.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.08; });
  poly = poly.map((p) => [p[0], p[1] * flatten]);
  let cx = 0, cy = 0; poly.forEach((p) => { cx += p[0]; cy += p[1]; }); cx /= poly.length; cy /= poly.length;
  let m = 0; poly.forEach((p) => { p[0] -= cx; p[1] -= cy; m += Math.hypot(p[0], p[1]); }); m /= poly.length;
  return poly.map((p) => [p[0] / m, p[1] / m]);
}

function chamfer(poly, w) {
  const n = poly.length, out = [], bevel = [];
  for (let k = 0; k < n; k++) {
    const P = poly[k], A = poly[(k + n - 1) % n], B = poly[(k + 1) % n];
    const la = Math.hypot(A[0] - P[0], A[1] - P[1]), lb = Math.hypot(B[0] - P[0], B[1] - P[1]);
    const wa = Math.min(w, la * 0.3), wb = Math.min(w, lb * 0.3);
    out.push([P[0] + ((A[0] - P[0]) / la) * wa, P[1] + ((A[1] - P[1]) / la) * wa]); bevel.push(true);
    out.push([P[0] + ((B[0] - P[0]) / lb) * wb, P[1] + ((B[1] - P[1]) / lb) * wb]); bevel.push(false);
  }
  return { poly: out, bevel };
}

function growPoint(b, ctx, o) {
  const { rnd, recipe } = ctx;
  const P = { ...recipe.main, ...(o.params || {}) };
  const L = o.length, R = o.radius, a = o.axis.clone().normalize();
  const ref = Math.abs(a.y) < 0.9 ? Y : new Vector3(1, 0, 0);
  const u = new Vector3().crossVectors(ref, a).normalize(), w = new Vector3().crossVectors(a, u);
  const roll = rnd() * Math.PI * 2;
  const q = new Quaternion().setFromAxisAngle(a, roll); u.applyQuaternion(q); w.applyQuaternion(q);
  const sides = rnd.int(o.sides ?? P.sides);
  const raw = crossSection(rnd, sides, P.faceJitter ?? 0.5, P.radiusJitter ?? 0.2, rnd.pick(P.flatten ?? 1));
  const sh = clamp(rnd.pick(P.shoulder ?? 0.75), 0.2, 0.97);
  const Bv = recipe.bevel || {}, real = Bv.geometry !== false && o.bevel !== false && L >= (Bv.minLength ?? 0);
  const bevelW = Math.max((Bv.width ?? 0.07) * R, Bv.min ?? 0.003);
  const rawSh = raw.map(() => clamp(sh + rnd.sym(P.shoulderJitter ?? 0.05), 0.15, 0.985));
  let poly = raw, isBevel = raw.map(() => false), shT = rawSh;
  if (real) { const c = chamfer(raw, bevelW / R); poly = c.poly; isBevel = c.bevel; shT = poly.map((_, k) => rawSh[k >> 1]); }
  const n = poly.length;
  const faceRand = raw.map(() => rnd());
  const baseScale = rnd.pick(P.baseScale ?? 0.7);
  const scaleAt = (t) => baseScale + (1 - baseScale) * (t / sh);       // linear in t => side faces stay planar
  const offA = rnd() * Math.PI * 2, offR = rnd() * (P.tipOffset ?? 0.25);
  const apex = o.base.clone().addScaledVector(a, L).addScaledVector(u, Math.cos(offA) * offR * R).addScaledVector(w, Math.sin(offA) * offR * R);
  const axisAt = (t) => o.base.clone().addScaledVector(a, t * L);
  const at = (k, t) => axisAt(t).addScaledVector(u, poly[k][0] * R * scaleAt(t)).addScaledVector(w, poly[k][1] * R * scaleAt(t));
  const C = recipe.colour || {}, tipStart = C.tipStart ?? 0.25, tipPower = C.tipPower ?? 1.5;
  const heartBase = o.heart ?? 1;
  const heartAt = (t) => heartBase * (1 - Math.pow(clamp((t - tipStart) / (1 - tipStart), 0, 1), tipPower));
  const tS = recipe.frost?.tipStart ?? 0.6;
  const frostAt = (p, t) => {
    const base = ctx.frostH > 0 ? 1 - clamp((p.y - ctx.groundY(p)) / ctx.frostH, 0, 1) : 0;
    const tip = (recipe.frost?.tips ?? 0) * clamp((t - tS) / (1 - tS), 0, 1);
    return clamp(Math.max(base, tip), 0, 1);
  };
  const thin = poly.reduce((m, p) => Math.min(m, Math.hypot(p[0], p[1])), 9);
  const pid = ctx.points.length; b.cur = pid;
  ctx.points.push({ base: o.base.clone(), axis: a.clone(), length: L, radius: R, parent: o.parent ?? -1 });
  const mk = (p, t, thickScale, sm, uv, k, bev) => ({
    p, s: sm, uv, e: [bev ? 1 : 0, 0, faceRand[(real ? ((k + 1) >> 1) : k) % raw.length]],
    d: [2 * R * thin * thickScale, heartAt(t), frostAt(p, t), clamp((p.y - ctx.y0) / ctx.H, 0, 1)],
  });
  const radial = (p, t) => p.clone().sub(axisAt(t)).normalize();
  const inside = axisAt(sh * 0.5);
  const fracs = [0];
  const tf = ctx.frostH > 0 ? clamp((ctx.frostH * 0.9) / Math.max(L * Math.max(a.y, 0.2), 1e-6), 0, 1) / sh : 0;
  if (tf > 0.04 && tf < 0.8) fracs.push(tf);
  const extra = L >= (recipe.detail?.minLength ?? 1e9) ? (recipe.detail?.rings ?? 0) : 0;
  for (let i = 1; i <= extra; i++) { const f = i / (extra + 1); if (fracs.every((x) => Math.abs(x - f) > 0.08)) fracs.push(f); }
  fracs.sort((x, y) => x - y);
  const sb = real && Bv.shoulder !== false ? clamp(bevelW / (L * sh), 0, 0.12) : 0;
  fracs.push(1 - sb);
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    for (let s = 0; s + 1 < fracs.length; s++) {
      const ta = fracs[s] * shT[k], tb = fracs[s] * shT[k2], tc = fracs[s + 1] * shT[k], td = fracs[s + 1] * shT[k2];
      const A = at(k, ta), B = at(k2, tb), Cc = at(k2, td), D = at(k, tc);
      b.face([
        mk(A, ta, scaleAt(ta), radial(A, ta), [k / n, ta], k, isBevel[k]), mk(B, tb, scaleAt(tb), radial(B, tb), [(k + 1) / n, tb], k, isBevel[k]),
        mk(Cc, td, scaleAt(td), radial(Cc, td), [(k + 1) / n, td], k, isBevel[k]), mk(D, tc, scaleAt(tc), radial(D, tc), [k / n, tc], k, isBevel[k]),
      ], inside);
    }
  }
  const ch = recipe.chips || {};
  const chipped = ch.on !== false && o.canChip !== false && rnd() < (ch.chance ?? 0);
  const U = poly.map((_, k) => at(k, shT[k] * (1 - sb)));
  const S0 = poly.map((_, k) => at(k, shT[k]));
  const tau = poly.map((_, k) => (sb > 0 ? clamp(bevelW / S0[k].distanceTo(apex), 0, 0.3) : 0));
  const S = S0.map((p, k) => p.clone().lerp(apex, tau[k]));
  const tOf = (k, f) => lerp(shT[k], 1, f);
  const insideTip = axisAt((sh + 1) / 2);
  if (sb > 0) for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n, t1 = shT[k] * (1 - sb), t2 = shT[k2] * (1 - sb);
    b.face([
      mk(U[k], t1, 1, radial(U[k], t1), [k / n, t1], k, true), mk(U[k2], t2, 1, radial(U[k2], t2), [(k + 1) / n, t2], k, true),
      mk(S[k2], tOf(k2, tau[k2]), 1, radial(S[k2], shT[k2]), [(k + 1) / n, shT[k2]], k, true), mk(S[k], tOf(k, tau[k]), 1, radial(S[k], shT[k]), [k / n, shT[k]], k, true),
    ], inside);
  }
  if (!chipped) {
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      b.face([
        mk(S[k], tOf(k, tau[k]), 1 - tau[k], radial(S[k], shT[k]), [k / n, shT[k]], k, isBevel[k]),
        mk(S[k2], tOf(k2, tau[k2]), 1 - tau[k2], radial(S[k2], shT[k2]), [(k + 1) / n, shT[k2]], k, isBevel[k]),
        mk(apex, 1, 0, a, [(k + 0.5) / n, 1], k, isBevel[k]),
      ], insideTip);
    }
  } else {
    const depth = rnd.pick(ch.depth ?? [0.3, 0.6]), tilt = rnd.pick(ch.tilt ?? [20, 45]) * DEG, az = rnd() * Math.PI * 2;
    const pn = a.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(u, Math.sin(tilt) * Math.cos(az)).addScaledVector(w, Math.sin(tilt) * Math.sin(az));
    const p0 = axisAt(1 - depth * (1 - sh));
    const cut = S.map((sv) => {
      const dir = apex.clone().sub(sv), den = dir.dot(pn);
      let t = den > 1e-6 ? p0.clone().sub(sv).dot(pn) / den : 1;
      t = clamp(t, 0.12, 0.96);
      return { p: sv.clone().addScaledVector(dir, t), t };
    });
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n, tk = tOf(k, cut[k].t), tk2 = tOf(k2, cut[k2].t);
      b.face([
        mk(S[k], tOf(k, tau[k]), 1, radial(S[k], shT[k]), [k / n, shT[k]], k, isBevel[k]), mk(S[k2], tOf(k2, tau[k2]), 1, radial(S[k2], shT[k2]), [(k + 1) / n, shT[k2]], k, isBevel[k]),
        mk(cut[k2].p, tk2, 1 - cut[k2].t, radial(cut[k2].p, tk2), [(k + 1) / n, tk2], k, isBevel[k]), mk(cut[k].p, tk, 1 - cut[k].t, radial(cut[k].p, tk), [k / n, tk], k, isBevel[k]),
      ], insideTip);
    }
    const cc = new Vector3(); cut.forEach((c) => cc.add(c.p)); cc.multiplyScalar(1 / n);
    const cap = cut.map((c, k) => { const v = mk(c.p, lerp(sh, 1, c.t), 1 - c.t, radial(c.p, lerp(sh, 1, c.t)), [k / n, 1], 0, false); v.d[2] = Math.max(v.d[2], ch.frost ?? 0.25); return v; });
    const mid = mk(cc, 1, 0.3, pn, [0.5, 1], 0, false); mid.d[2] = Math.max(mid.d[2], ch.frost ?? 0.25);
    for (let k = 0; k < n; k++) b.face([cap[k], cap[(k + 1) % n], mid], p0.clone().addScaledVector(pn, -1));
  }
  return { id: pid, base: o.base.clone(), axis: a, length: L, radius: R, heartAt, sides: n };
}

function growStem(b, ctx, o, C) {
  const { rnd } = ctx;
  if (!C) return [growPoint(b, ctx, o)];
  const n = Math.max(1, rnd.int(C.segments)), segs = [];
  const base = o.base.clone(), axis = o.axis.clone().normalize();
  let rad = o.radius, heart = o.heart ?? 1;
  const step = o.length / (n * (C.overlap ?? 0.78) + (1 - (C.overlap ?? 0.78)));
  const curl = new Vector3(rnd.sym(1), rnd.sym(0.3), rnd.sym(1)).normalize();
  for (let i = 0; i < n; i++) {
    const p = growPoint(b, ctx, { ...o, base: base.clone(), axis: axis.clone(), length: step, radius: rad, heart, canChip: i === n - 1 && o.canChip, parent: segs.length ? segs[segs.length - 1].id : o.parent });
    segs.push(p);
    base.addScaledVector(axis, step * (C.overlap ?? 0.78));
    const bend = rnd.pick(C.bend ?? 10) * DEG, ax = new Vector3().crossVectors(axis, curl).normalize();
    if (ax.lengthSq() > 0.5) axis.applyQuaternion(new Quaternion().setFromAxisAngle(ax, bend));
    axis.addScaledVector(Y, C.up ?? 0).addScaledVector(new Vector3(rnd.sym(1), 0, rnd.sym(1)), C.wander ?? 0.05).normalize();
    rad *= rnd.pick(C.shrink ?? 0.8); heart = Math.max(p.heartAt(C.overlap ?? 0.78), 0.3);
  }
  return segs;
}

function growBranches(b, ctx, parent, level, share = 1) {
  const B = ctx.recipe.branch;
  if (!B || B.on === false || level >= (B.depth ?? 1)) return;
  const { rnd } = ctx;
  const count = Math.max(0, Math.round(rnd.int(B.count) * Math.pow(B.countDecay ?? 0.7, level) * share));
  let az = rnd() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const t = lerp(B.at[0], B.at[1], (i + rnd()) / count);
    az += 2.399963 + rnd.sym(B.azimuthJitter ?? 0.6);
    const ang = rnd.pick(B.angle) * DEG;
    const a = parent.axis, ref = Math.abs(a.y) < 0.9 ? Y : new Vector3(1, 0, 0);
    const u = new Vector3().crossVectors(ref, a).normalize(), w = new Vector3().crossVectors(a, u);
    const side = u.multiplyScalar(Math.cos(az)).addScaledVector(w, Math.sin(az));
    if ((B.planar ?? 0) > 0) {
      const inPlane = new Vector3().crossVectors(ctx.planeNormal, a).normalize().multiplyScalar((i + level) % 2 ? 1 : -1);
      side.lerp(inPlane, B.planar).normalize();
    }
    const axis = a.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
    axis.addScaledVector(Y, B.up ?? 0).normalize();
    const own = rnd() < (B.runtChance ?? 0) ? (B.runt ?? 0.4) : 1;
    const length = (parent.stemLength ?? parent.length) * rnd.pick(B.length) * (1 - (B.tipShrink ?? 0.4) * (parent.stemT ?? 0) - (B.tipShrink ?? 0.4) * t * (parent.stemShare ?? 1)) * own;
    const radius = Math.min(length * rnd.pick(B.slender ?? 0.1), parent.radius * (B.maxRadius ?? 0.75));
    if (length < (B.minLength ?? 0.02)) continue;
    const segs = growStem(b, ctx, { base: parent.base.clone().addScaledVector(a, t * parent.length), axis, length, radius, sides: B.sides, heart: Math.max(parent.heartAt(t), 0.35), params: B.params, parent: parent.id },
      level + 1 < (B.depth ?? 1) || B.chainTwigs ? B.chain : null);
    segs.forEach((sg, j) => { sg.stemLength = length; sg.stemT = j / segs.length; sg.stemShare = 1 / segs.length; growBranches(b, ctx, sg, level + 1, 1 / segs.length); });
  }
}

function growSkirt(b, ctx, K, radius, height) {
  const { rnd } = ctx, m = rnd.int(K.segments ?? 12), ring = [], mid = [];
  for (let i = 0; i < m; i++) {
    const ang = ((i + rnd.sym(0.35)) / m) * Math.PI * 2, r = radius * rnd.range(0.7, 1.15), r2 = r * rnd.range(0.35, 0.6);
    ring.push(new Vector3(Math.cos(ang) * r, ctx.y0 - 0.002, Math.sin(ang) * r));
    mid.push(new Vector3(Math.cos(ang + 0.2) * r2, ctx.y0 + height * rnd.range(0.5, 1.2), Math.sin(ang + 0.2) * r2));
  }
  const top = new Vector3(0, ctx.y0 + height * 1.5, 0), inside = new Vector3(0, ctx.y0 - radius, 0);
  const v = (p) => ({ p, s: null, uv: [0, 0], d: [height * 2, 0.6, 1, 0], e: [0, 0, 0.5] });
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    b.face([v(ring[i]), v(ring[j]), v(mid[j])], inside); b.face([v(ring[i]), v(mid[j]), v(mid[i])], inside);
    b.face([v(mid[i]), v(mid[j]), v(top)], inside);
  }
}

export function grow(recipe, seed = 0) {
  const rnd = makeRng(`${recipe.name || ''}:${seed}`);
  const b = new Builder();
  const H = recipe.height * (1 + rnd.sym(recipe.heightJitter ?? 0));
  const sink = (recipe.base?.sink ?? 0.03) * H;
  const ctx = { rnd, recipe, H, points: [], y0: 0, frostH: (recipe.frost?.on === false ? 0 : (recipe.frost?.base ?? 0)) * H, groundY: () => 0 };
  const pa = rnd() * Math.PI * 2; ctx.planeNormal = new Vector3(Math.cos(pa), 0, Math.sin(pa));
  const M = recipe.main;
  let main = null, points = 0, spread = 0;

  if ((recipe.layout || 'cluster') === 'bed') {
    const D = recipe.bed, n = rnd.int(D.count), Rb = D.radius;
    const bowl = (r) => -(D.bowl ?? 0) * (1 - (r / Rb) * (r / Rb));
    ctx.groundY = (p) => bowl(Math.min(Math.hypot(p.x, p.z), Rb));
    ctx.y0 = -(D.bowl ?? 0);
    const pts = [];
    for (let i = 0; i < n; i++) {
      let best = null, bd = -1;
      for (let c = 0; c < 6; c++) {
        const r = Math.sqrt(rnd()) * Rb, ang = rnd() * Math.PI * 2, x = Math.cos(ang) * r, z = Math.sin(ang) * r;
        const d = pts.reduce((m, p) => Math.min(m, Math.hypot(p.x - x, p.z - z)), 9);
        if (d > bd) { bd = d; best = { x, z, r, ang }; }
      }
      pts.push(best);
      const k = 1 - Math.pow(best.r / Rb, D.falloffPower ?? 1.5) * (D.falloff ?? 0.6);
      const length = H * rnd.pick(D.height) * k * (rnd() < (D.bigChance ?? 0.12) ? (D.bigScale ?? 1.6) : 1);
      const lean = (lerp(D.lean[0], D.lean[1], best.r / Rb) + rnd.sym(D.leanJitter ?? 10)) * DEG, la = best.ang + rnd.sym(0.6);
      const axis = new Vector3(Math.sin(lean) * Math.cos(la), Math.cos(lean), Math.sin(lean) * Math.sin(la));
      const p = growPoint(b, ctx, { base: new Vector3(best.x, bowl(best.r) - length * 0.12, best.z), axis, length, radius: length * rnd.pick(D.slender), sides: D.sides, bevel: length >= (D.bevelAbove ?? 1e9) });
      growBranches(b, ctx, p, 0); points++;
      if (!main || length > main.length) main = p;
    }
    spread = Rb;
  } else {
    const lean = rnd.pick(M.lean ?? 0) * DEG, la = rnd() * Math.PI * 2;
    const axis = new Vector3(Math.sin(lean) * Math.cos(la), Math.cos(lean), Math.sin(lean) * Math.sin(la));
    const R = H * rnd.pick(M.slender);
    const stem = growStem(b, ctx, { base: new Vector3(0, -sink, 0), axis, length: (H + sink) / Math.cos(lean), radius: R, canChip: M.chip ?? false }, M.chain);
    main = stem[0]; const full = (H + sink) / Math.cos(lean);
    stem.forEach((sg, j) => { sg.stemLength = full; sg.stemT = j / stem.length; sg.stemShare = 1 / stem.length; growBranches(b, ctx, sg, 0, 1 / stem.length); });
    if (stem.length > 1) main = { ...main, length: full };
    points++; spread = R;
    for (const Cl of [recipe.cluster, recipe.crowd]) {
      if (!Cl || Cl.on === false) continue;
      const n = rnd.int(Cl.count), items = [];
      let az = rnd() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        az += lerp((Math.PI * 2) / n, rnd() * Math.PI * 2, Cl.crowd ?? 0.4) + rnd.sym(0.25);
        items.push({ az, h: lerp(Cl.height[1], Cl.height[0], Math.pow((i + rnd()) / n, Cl.heightPower ?? 1)) });
      }
      items.forEach((it, i) => {
        const f = n > 1 ? i / (n - 1) : 0.5;                       // 0 = tallest neighbour, 1 = smallest
        const length = H * it.h;
        const ring = R * (lerp(Cl.ring[0], Cl.ring[1], f) + rnd.sym(0.15));
        const lean2 = (lerp(Cl.lean[0], Cl.lean[1], f) + rnd.sym(Cl.leanJitter ?? 5)) * DEG, la2 = it.az + rnd.sym(Cl.twist ?? 0.35);
        const ax = new Vector3(Math.sin(lean2) * Math.cos(la2), Math.cos(lean2), Math.sin(lean2) * Math.sin(la2));
        const base = new Vector3(Math.cos(it.az) * ring, -sink, Math.sin(it.az) * ring);
        const p = growPoint(b, ctx, { base, axis: ax, length, radius: length * rnd.pick(Cl.slender), sides: Cl.sides, params: Cl.params, bevel: Cl.bevel });
        growBranches(b, ctx, p, 1); points++;
        spread = Math.max(spread, ring + p.radius);
      });
    }
    const Sh = recipe.base?.shards;
    if (Sh && Sh.on !== false) {
      const n = rnd.int(Sh.count);
      for (let i = 0; i < n; i++) {
        const az = rnd() * Math.PI * 2, ring = R * rnd.pick(Sh.ring), length = H * rnd.pick(Sh.height);
        const lean2 = rnd.pick(Sh.lean) * DEG, la2 = az + rnd.sym(0.5);
        const ax = new Vector3(Math.sin(lean2) * Math.cos(la2), Math.cos(lean2), Math.sin(lean2) * Math.sin(la2));
        growPoint(b, ctx, { base: new Vector3(Math.cos(az) * ring, -sink * 0.5, Math.sin(az) * ring), axis: ax, length, radius: length * rnd.pick(Sh.slender ?? [0.16, 0.26]), sides: Sh.sides ?? [4, 5], bevel: Sh.bevel ?? false, params: { shoulder: [0.45, 0.7], ...(Sh.params || {}) } });
        points++; spread = Math.max(spread, ring);
      }
    }
    const Sk = recipe.base?.skirt;
    if (Sk && Sk.on !== false) growSkirt(b, ctx, Sk, R * (Sk.radius ?? 2.2), H * (Sk.height ?? 0.02));
  }

  const edge = new Float32Array(b.e), PT = ctx.points, v = new Vector3(), d = new Vector3();
  if (PT.length > 1 && recipe.crease?.on !== false) {
    const reach = recipe.crease?.reach ?? 1.2;
    for (let i = 0; i < b.count; i++) {
      v.set(b.p[i * 3], b.p[i * 3 + 1], b.p[i * 3 + 2]);
      const me = b.pid[i], own = PT[me]; let c = 0;
      for (let j = 0; j < PT.length; j++) {
        if (j === me || PT[j].parent === me || own.parent === j) continue;
        const q = PT[j], tt = clamp(d.subVectors(v, q.base).dot(q.axis), 0, q.length * 0.95);
        const dist = d.subVectors(v, q.base).addScaledVector(q.axis, -tt).length() - q.radius * (1 - 0.6 * Math.max(0, tt / q.length - 0.7) / 0.3);
        c = Math.max(c, 1 - clamp(dist / (reach * Math.min(own.radius, q.radius) + 1e-6), 0, 1));
      }
      edge[i * 3 + 1] = c;
    }
  }
  const foot = [];
  for (let i = 0; i < b.count; i++) { const x = b.p[i * 3], y = b.p[i * 3 + 1], z = b.p[i * 3 + 2]; if (y - ctx.groundY({ x, y, z }) <= 0.03 * H) foot.push([x, z]); }
  foot.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]), hull = [];
  for (const pass of [foot, foot.slice().reverse()]) { const start = hull.length; for (const p of pass) { while (hull.length - start >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop(); hull.push(p); } hull.pop(); }
  const nv = b.count, positions = new Float32Array(b.p), normals = new Float32Array(b.n), uvs = new Float32Array(b.uv);
  const data = new Float32Array(b.d), colors = new Float32Array(nv * 3);
  const out = {
    positions, normals, uvs, colors,
    indices: nv > 65535 ? new Uint32Array(b.i) : new Uint16Array(b.i),
    extras: { smooth: new Float32Array(b.s), data, edge },
    meta: { name: recipe.name, seed, triangles: b.i.length / 3, vertices: nv, height: H, spread, points,
      main: { base: main.base.toArray(), axis: main.axis.toArray(), length: main.length, radius: main.radius },
      footprint: hull.map((p) => [+p[0].toFixed(4), +p[1].toFixed(4)]), footprintY: ctx.y0 },
  };
  let top = 0; for (let i = 1; i < positions.length; i += 3) top = Math.max(top, positions[i]);
  out.meta.top = top;
  return tint(out, recipe.tint);
}

export function tint(grown, t) {
  const heart = t?.heart || [1, 1, 1], tip = t?.tip || [1, 1, 1], d = grown.extras.data, c = grown.colors;
  for (let i = 0, n = c.length / 3; i < n; i++) { const h = d[i * 4 + 1]; for (let k = 0; k < 3; k++) c[i * 3 + k] = tip[k] + (heart[k] - tip[k]) * h; }
  return grown;
}
