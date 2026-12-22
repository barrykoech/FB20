/* FB20 teardown: geometry kit. Three r128's global build ships no geometry utils, so the few we need live here. */
(function () {
'use strict';
const T = THREE, TAU = Math.PI * 2;
const V2 = (x, y) => new T.Vector2(x, y), V3 = (x, y, z) => new T.Vector3(x, y, z);
const K = {TAU, V2, V3};
/* detail factor (1 desktop, about 0.55 on phones): scales round segment counts, never below a floor */
const DET = Math.min(1, Math.max(0.3, +window.FBK_DETAIL || 1));
const sg = (n, min) => Math.max(min, Math.round(n * DET));
K.detail = DET;

/* place a geometry: position, Euler rotation, scale */
K.xf = (g, p, r, s) => {
  const m = new T.Matrix4(), q = new T.Quaternion();
  if (r) q.setFromEuler(new T.Euler(r[0] || 0, r[1] || 0, r[2] || 0));
  const sc = s == null ? V3(1, 1, 1) : typeof s === 'number' ? V3(s, s, s) : V3(s[0], s[1], s[2]);
  m.compose(p ? V3(p[0], p[1], p[2]) : V3(0, 0, 0), q, sc);
  g.applyMatrix4(m); return g;
};
/* Y-built geometry turned to run along x or z */
K.axis = (g, a) => { if (a === 'x') g.rotateZ(-Math.PI / 2); else if (a === 'z') g.rotateX(Math.PI / 2); return g; };
/* orient a Y-built geometry along an arbitrary direction */
K.alignY = (g, dir) => { g.applyMatrix4(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(V3(0, 1, 0), dir.clone().normalize()))); return g; };

/* merge into one non-indexed geometry (position + normal) */
K.merge = list => {
  // Stream each indexed triangle directly into the batch. Expanding every
  // cylinder, torus and screw into a second temporary mesh spikes mobile RAM.
  const gs = list.filter(Boolean);
  let n = 0;
  for (const g of gs) n += g.index ? g.index.count : g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
  let o = 0;
  for (let g of gs) {
    // Missing normals must be flat per face, as in the original merger.
    if (!g.attributes.normal) {
      if (g.index) g = g.toNonIndexed();
      g.computeVertexNormals();
    }
    const pos = g.attributes.position.array, nor = g.attributes.normal.array;
    if (!g.index) {
      P.set(pos, o); N.set(nor, o); o += pos.length;
      continue;
    }
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i++) {
      const j = idx[i] * 3;
      P[o] = pos[j]; P[o+1] = pos[j+1]; P[o+2] = pos[j+2];
      N[o] = nor[j]; N[o+1] = nor[j+1]; N[o+2] = nor[j+2];
      o += 3;
    }
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(P, 3));
  out.setAttribute('normal', new T.BufferAttribute(N, 3));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
};

K.box = (w, h, d) => new T.BoxGeometry(w, h, d);
K.cyl = (r, h, seg, a, open) => K.axis(new T.CylinderGeometry(r, r, h, sg(seg || 24, 8), 1, !!open), a);
K.cone = (rt, rb, h, seg, a) => K.axis(new T.CylinderGeometry(rt, rb, h, sg(seg || 24, 8)), a);
K.hex = (r, h, a) => K.axis(new T.CylinderGeometry(r, r, h, 6), a);
K.torus = (R, r, a, seg, tub) => { const g = new T.TorusGeometry(R, r, sg(tub || 8, 4), sg(seg || 32, 12)); if (a === 'x') g.rotateY(Math.PI / 2); else if (a === 'y') g.rotateX(Math.PI / 2); return g; };
K.sphere = (r, a, b) => new T.SphereGeometry(r, sg(a || 16, 8), sg(b || 12, 6));

/* 2D outlines */
K.rr = (path, w, h, r, cx = 0, cy = 0) => {
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3);
  const x0 = cx - w / 2, y0 = cy - h / 2, x1 = cx + w / 2, y1 = cy + h / 2;
  path.moveTo(x0 + r, y0); path.lineTo(x1 - r, y0); path.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x1, y1 - r); path.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  path.lineTo(x0 + r, y1); path.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(x0, y0 + r); path.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
};
K.rrect = (w, h, r, cx, cy) => K.rr(new T.Shape(), w, h, r, cx, cy);
K.rrHole = (w, h, r, cx, cy) => K.rr(new T.Path(), w, h, r, cx, cy);
K.circ = (r, cx = 0, cy = 0) => { const p = new T.Path(); p.absarc(cx, cy, r, 0, TAU, true); return p; };
K.circS = (r, cx = 0, cy = 0) => { const p = new T.Shape(); p.absarc(cx, cy, r, 0, TAU, false); return p; };
K.poly = pts => { const s = new T.Shape(); pts.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])); s.closePath(); return s; };
K.hole = (shape, path) => { shape.holes.push(path); return shape; };

/* extrude an outline between two coordinates along an axis.
   'z': shape (u,v) -> (x=u, y=v).  'x': shape (u,v) -> (z=-u, y=v).  'y': shape (u,v) -> (x=u, z=-v). */
/* arcs that meet lines leave near-duplicate points (float error at the arc ends); a bevel turns those
   zero-length edges into spikes, so outlines are flattened and cleaned before extruding */
const clean = pts => {
  const o = [];
  for (const q of pts) if (!o.length || Math.hypot(q.x - o[o.length - 1].x, q.y - o[o.length - 1].y) > 1e-4) o.push(q);
  while (o.length > 3 && Math.hypot(o[0].x - o[o.length - 1].x, o[0].y - o[o.length - 1].y) < 1e-4) o.pop();
  return o;
};
/* Shading for an extrusion along z. Flat-shaded faces make rounded outlines look faceted, but blindly
   averaging normals smears gradients across big flat faces. So: end caps keep their own normal; side walls
   average only with neighbouring walls within 35 degrees (round outlines go smooth, real corners stay crisp);
   bevel faces blend with everything within 50 degrees, so even a one-step chamfer shades like a fillet. */
K.smoothExt = g => {
  if (g.index) g = g.toNonIndexed();
  const P = g.attributes.position.array, n = P.length / 3, nf = n / 3;
  const FN = new Float32Array(nf * 3), W = new Float32Array(n), kind = new Uint8Array(nf);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), u = new T.Vector3(), v = new T.Vector3();
  const ang = (p, q, r) => { u.subVectors(q, p); v.subVectors(r, p); const l = u.length() * v.length(); return l > 1e-12 ? Math.acos(Math.max(-1, Math.min(1, u.dot(v) / l))) : 0; };
  for (let f = 0; f < nf; f++) {
    const i = f * 9;
    a.fromArray(P, i); b.fromArray(P, i + 3); c.fromArray(P, i + 6);
    u.subVectors(b, a); v.subVectors(c, a); u.cross(v);
    const l = u.length(); if (l > 1e-12) u.multiplyScalar(1 / l); else u.set(0, 0, 0);
    FN[f * 3] = u.x; FN[f * 3 + 1] = u.y; FN[f * 3 + 2] = u.z;
    kind[f] = l <= 1e-12 ? 3 : Math.abs(u.z) > 0.999 ? 0 : Math.abs(u.z) < 0.002 ? 1 : 2;
    W[f * 3] = ang(a, b, c); W[f * 3 + 1] = ang(b, c, a); W[f * 3 + 2] = ang(c, a, b);
  }
  const map = new Map(), key = i => Math.round(P[i * 3] * 500) + 65536 + (Math.round(P[i * 3 + 1] * 500) + 65536) * 131072 + (Math.round(P[i * 3 + 2] * 500) + 65536) * 17179869184;
  for (let i = 0; i < n; i++) { const k = key(i), l = map.get(k); if (l) l.push(i); else map.set(k, [i]); }
  const N = new Float32Array(n * 3), cW = Math.cos(35 * Math.PI / 180), cB = Math.cos(50 * Math.PI / 180);
  for (const list of map.values()) for (const i of list) {
    const f = (i / 3) | 0, k = kind[f], fx = FN[f * 3], fy = FN[f * 3 + 1], fz = FN[f * 3 + 2];
    let x = fx, y = fy, z = fz;
    if (k === 1 || k === 2) {
      x = y = z = 0;
      for (const j of list) {
        const h = (j / 3) | 0, kh = kind[h]; if (kh === 3) continue;
        if (k === 1 && kh !== 1) continue;
        const d = fx * FN[h * 3] + fy * FN[h * 3 + 1] + fz * FN[h * 3 + 2];
        if (d < (k === 1 ? cW : cB)) continue;
        const w = W[j] || 1e-3; x += FN[h * 3] * w; y += FN[h * 3 + 1] * w; z += FN[h * 3 + 2] * w;
      }
      const l = Math.hypot(x, y, z); if (l > 1e-9) { x /= l; y /= l; z /= l; } else { x = fx; y = fy; z = fz; }
    }
    if (!(x || y || z)) z = 1;
    N[i * 3] = x; N[i * 3 + 1] = y; N[i * 3 + 2] = z;
  }
  g.setAttribute('normal', new T.BufferAttribute(N, 3));
  return g;
};
K.ext = (shape, a, b, axis = 'z', bevel = 0.06, bseg = 1, curve = 18) => {
  const len = Math.abs(b - a), bv = Math.min(bevel, len * 0.3);
  const ex = shape.extractPoints(sg(curve, 4)), sh = new T.Shape(clean(ex.shape));
  sh.holes = ex.holes.map(h => new T.Path(clean(h)));
  const g = K.smoothExt(new T.ExtrudeGeometry(sh, {depth: Math.max(1e-3, len - 2 * bv), bevelEnabled: bv > 0, bevelThickness: bv, bevelSize: bv, bevelOffset: -bv, bevelSegments: bseg, curveSegments: 1}));
  g.computeBoundingBox(); g.translate(0, 0, Math.min(a, b) - g.boundingBox.min.z);
  if (axis === 'x') g.rotateY(Math.PI / 2); else if (axis === 'y') g.rotateX(-Math.PI / 2);
  return g;
};
/* chamfered / rounded box built from a bevelled extrusion */
K.cbox = (w, h, d, c = 0.12, seg = 1) => {
  c = Math.min(c, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  /* the bevel must stay inside the corner radius, or the inset outline collapses and the extrusion spikes */
  const bv = seg > 1 ? Math.min(c * 0.9, Math.min(w, h) / 2 * 0.85) : c;
  const s = K.rrect(w, h, seg > 1 ? c : 0.001);
  return K.ext(s, -d / 2, d / 2, 'z', bv, seg, seg > 3 ? 18 : 8);
};
K.rbox = (w, h, d, r = 0.25) => K.cbox(w, h, d, r, r > 0.8 ? 6 : 3);

/* lathe with crisp corners. profile: [[r, y, smooth], ...]; traverse from the axis along the bottom, up the
   outside, back in along the top, so faces point outward. A truthy third value joins smoothly at that point. */
K.lathe = (prof, seg = 40, axis = 'y', phi0 = 0, phiL = TAU) => {
  const runs = []; let cur = [prof[0]];
  for (let i = 1; i < prof.length; i++) {
    cur.push(prof[i]);
    if (!prof[i][2] && i < prof.length - 1) { runs.push(cur); cur = [prof[i]]; }
  }
  runs.push(cur);
  const gs = runs.map(r => {
    const g = new T.LatheGeometry(r.map(p => V2(p[0],p[1])), sg(seg,8), phi0, phiL);
    // At the centre of a solid cap the two pole vertices coincide. Keep
    // just the triangle with a full outer edge in each sector. This seals
    // the old pinhole without changing the rim or the number of sectors.
    if(r[0][0]===0||r.at(-1)[0]===0){
      const ix=g.index.array;
      let n=0;
      for(let i=0;i<ix.length;i+=3){
        const row=ix[i]%r.length;
        if(r[row][0]===0)continue;
        ix[n++]=ix[i];ix[n++]=ix[i+1];ix[n++]=ix[i+2];
      }
      g.setIndex(new T.BufferAttribute(ix.subarray(0,n),1));
    }
    return g;
  });
  return K.axis(K.merge(gs), axis);
};
/* arc of profile points (for fillets), smooth inside */
K.arc = (cx, cy, r, a0, a1, n = 5) => {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a), i > 0 && i < n ? 1 : 0]); }
  return out;
};

/* toothed wheel outline */
K.gear = (n, rRoot, rTip, hole = 0, extraHoles) => {
  const s = new T.Shape(), st = TAU / n;
  for (let i = 0; i < n; i++) {
    const a = i * st, P = (r, t) => [r * Math.cos(a + t * st), r * Math.sin(a + t * st)];
    const pts = [P(rRoot, 0), P(rRoot, 0.18), P(rTip, 0.36), P(rTip, 0.6), P(rRoot, 0.78)];
    pts.forEach((p, j) => (i === 0 && j === 0) ? s.moveTo(p[0], p[1]) : s.lineTo(p[0], p[1]));
  }
  s.closePath();
  if (hole) s.holes.push(K.circ(hole));
  if (extraHoles) extraHoles.forEach(h => s.holes.push(K.circ(h[2], h[0], h[1])));
  return s;
};

/* roller-chain sprocket: n round seats of radius rs centred on the pitch circle rp, flanks rising to rounded tips at
   rTip; the first seat sits at angle phase */
K.sprocket = (n, rp, rs, rTip, phase = 0, hole = 0, extraHoles) => {
  const st = TAU / n, ds = Math.asin(Math.min(0.99, rs / rp)), rf = rp * Math.cos(ds), k = Math.max(10, Math.round(24 * K.detail)), pts = [];
  for (let i = 0; i < n * k; i++) {
    const t = i / k * st, d = Math.abs(((t + st / 2) % st) - st / 2);
    let r;
    if (d < ds) { const q = rp * Math.sin(d); r = rp * Math.cos(d) - Math.sqrt(Math.max(0, rs * rs - q * q)); }
    else r = rf + (rTip - rf) * Math.pow(Math.sin(Math.PI / 2 * Math.min(1, (d - ds) / (st / 2 - ds))), 0.7);
    pts.push([r * Math.cos(t + phase), r * Math.sin(t + phase)]);
  }
  const s = K.poly(pts);
  if (hole) s.holes.push(K.circ(hole));
  if (extraHoles) extraHoles.forEach(h => s.holes.push(K.circ(h[2], h[0], h[1])));
  return s;
};

/* coil spring from its base (y = 0) up to len, built along Y */
K.spring = (R, wire, turns, len) => {
  class Helix extends T.Curve {
    getPoint(t, o = new T.Vector3()) {
      const a = t * turns * TAU;
      const y = t < 0.06 ? t / 0.06 * wire * 1.6 : t > 0.94 ? len - (1 - t) / 0.06 * wire * 1.6 : wire * 1.6 + (len - wire * 3.2) * (t - 0.06) / 0.88;
      return o.set(R * Math.cos(a), y, R * Math.sin(a));
    }
  }
  return new T.TubeGeometry(new Helix(), sg(turns * 22, turns * 10), wire, sg(6, 4), false);
};

/* pipe along points, optionally with flanges at both ends */
K.curve = (pts, closed, type) => new T.CatmullRomCurve3(pts.map(p => V3(p[0], p[1], p[2])), !!closed, type || 'centripetal', 0.5);
K.pipe = (pts, r, seg, radial, closed) => {
  const c = K.curve(pts, closed);
  return new T.TubeGeometry(c, sg(seg || Math.max(24, Math.round(c.getLength() * 3)), 12), r, sg(radial || 14, 6), !!closed);
};

/* sweep a closed 2D profile [[u, v], ...] along a smooth path; u runs along the frame normal, v along the
   binormal; rf(t, i) scales the profile at path fraction t (corrugated conduit, tapering runners) */
K.sweep = (pts, prof, seg, rf, closed) => {
  const c = K.curve(pts, closed), S = sg(seg || Math.max(24, Math.round(c.getLength() * 3)), 12), fr = c.computeFrenetFrames(S, !!closed);
  const n = prof.length, P = [], idx = [], q = new T.Vector3();
  for (let i = 0; i <= S; i++) {
    const t = i / S, o = c.getPointAt(t), N = fr.normals[i], B = fr.binormals[i], k = rf ? rf(t, i) : 1;
    for (let j = 0; j <= n; j++) { const pr = prof[j % n]; q.copy(o).addScaledVector(N, pr[0] * k).addScaledVector(B, pr[1] * k); P.push(q.x, q.y, q.z); }
  }
  for (let i = 0; i < S; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j, b = a + n + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
};
/* rounded-rectangle profile, w along the binormal, h along the normal */
K.rrProf = (w, h, r, n = 5) => {
  const out = [], hw = w / 2 - r, hh = h / 2 - r;
  [[hh, hw, 0], [-hh, hw, 1], [-hh, -hw, 2], [hh, -hw, 3]].forEach(([cu, cv, k]) => {
    for (let i = 0; i <= n; i++) { const a = (k * 90 + i * 90 / n) * Math.PI / 180; out.push([cu + r * Math.cos(a), cv + r * Math.sin(a)]); }
  });
  return out;
};
/* closed belt with a profile [[d, z], ...]: d offsets outward from the loop, z across the belt (poly-V ribs) */
K.profBand = (pts, prof) => {
  const n = pts.length, rings = prof.map(([d, z]) => K.offset(pts, d).map(p => [p[0], p[1], z])), P = [], idx = [];
  for (let j = 0; j < prof.length; j++) {
    const A = rings[j], B = rings[(j + 1) % prof.length], base = P.length / 3;
    for (let i = 0; i <= n; i++) { const k = i % n; P.push(...A[k], ...B[k]); }
    for (let i = 0; i < n; i++) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
};
/* 2D convex hull (monotone chain) */
K.hull = pts => {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  up.pop(); lo.pop(); return lo.concat(up);
};
/* closed loop wrapped round circles [{x,y,r}], resampled evenly: belts, chains, covers */
K.wrap = (circles, n = 400, seg = 96) => {
  const pts = [];
  circles.forEach(c => { for (let i = 0; i < seg; i++) { const a = i / seg * TAU; pts.push([c.x + c.r * Math.cos(a), c.y + c.r * Math.sin(a)]); } });
  const h = K.hull(pts), cum = [0];
  for (let i = 1; i <= h.length; i++) { const a = h[i - 1], b = h[i % h.length]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const len = cum[cum.length - 1], out = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = i / n * len;
    while (cum[j + 1] < s) j++;
    const a = h[j], b = h[(j + 1) % h.length], t = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return {pts: out, len, hull: h};
};
/* serpentine belt run, travelling anticlockwise round pulleys given in order: seq [{x, y, r, s}], s = 1 where the
   rib side wraps the pulley, s = -1 where the flat back runs over it (backside idlers and tensioners). Spans are
   the common tangents; returns evenly resampled points, the length and each pulley's wrap angle in degrees. */
K.beltPath = (seq, n = 560) => {
  const m = seq.length, th = [];
  for (let i = 0; i < m; i++) {
    const A = seq[i], B = seq[(i + 1) % m], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
    th.push(Math.atan2(dy, dx) - Math.acos(Math.max(-1, Math.min(1, (A.s * A.r - B.s * B.r) / L))));
  }
  const loop = [], wrap = [], at = [], a0 = [], md = a => ((a % TAU) + TAU) % TAU;
  for (let i = 0; i < m; i++) {
    const c = seq[i], t0 = th[(i - 1 + m) % m], t1 = th[i];
    const sw = c.s > 0 ? md(t1 - t0) : -md(t0 - t1), k = Math.max(2, Math.ceil(Math.abs(sw) / (TAU / 180)));
    wrap.push(Math.abs(sw) * 180 / Math.PI); at.push(loop.length); a0.push(t0);
    for (let j = 0; j <= k; j++) { const a = t0 + sw * j / k; loop.push([c.x + c.s * c.r * Math.cos(a), c.y + c.s * c.r * Math.sin(a)]); }
  }
  const cum = [0];
  for (let i = 1; i <= loop.length; i++) { const q = loop[i - 1], r = loop[i % loop.length]; cum.push(cum[i - 1] + Math.hypot(r[0] - q[0], r[1] - q[1])); }
  const len = cum[cum.length - 1], pts = [];
  for (let i = 0, j = 0; i < n; i++) { const d = i / n * len; while (cum[j + 1] < d) j++; const q = loop[j], r = loop[(j + 1) % loop.length], t = (d - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]); pts.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); }
  /* s0: run length where each pulley's arc starts; a0: the angle it starts at */
  return {pts, len, hull: loop, wrap, th, s0: at.map(j => cum[j]), a0};
};
/* resample a closed loop evenly and relax it, so concave joins get a fillet of roughly the given radius; returns CCW */
K.relax = (loop, fillet, n = 480) => {
  const cum = [0];
  for (let i = 1; i <= loop.length; i++) { const q = loop[i - 1], r = loop[i % loop.length]; cum.push(cum[i - 1] + Math.hypot(r[0] - q[0], r[1] - q[1])); }
  const len = cum[cum.length - 1];
  let out = [];
  for (let i = 0, j = 0; i < n; i++) { const d = i / n * len; while (cum[j + 1] < d) j++; const q = loop[j], r = loop[(j + 1) % loop.length], t = (d - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]); out.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); }
  const h = len / n, passes = Math.round(8 * (fillet / h) * (fillet / h));
  for (let k = 0; k < passes; k++) out = out.map((q, j) => { const a = out[(j - 1 + n) % n], b = out[(j + 1) % n]; return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4]; });
  let ar = 0; for (let j = 0; j < n; j++) { const q = out[j], r = out[(j + 1) % n]; ar += q[0] * r[1] - r[0] * q[1]; }
  return ar < 0 ? out.reverse() : out;
};
/* outline of a union of discs with filleted joins (castings round bores and bosses): the zero contour of a
   smooth-minimum distance field, traced with marching squares, so any arrangement of discs works */
K.blob = (circles, fillet = 0.5, n = 480, clip) => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  /* items are discs {x, y, r} or rounded boxes {x, y, w, h, r} (w, h full size) */
  circles.forEach(c => { const hx = c.w ? c.w / 2 : c.r, hy = c.h ? c.h / 2 : c.r; x0 = Math.min(x0, c.x - hx); x1 = Math.max(x1, c.x + hx); y0 = Math.min(y0, c.y - hy); y1 = Math.max(y1, c.y + hy); });
  const sd = (c, x, y) => {
    if (!c.w) return Math.hypot(x - c.x, y - c.y) - c.r;
    const qx = Math.abs(x - c.x) - c.w / 2 + c.r, qy = Math.abs(y - c.y) - c.h / 2 + c.r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - c.r;
  };
  const h = 0.06, pad = fillet + 0.4; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const nx = Math.ceil((x1 - x0) / h) + 1, ny = Math.ceil((y1 - y0) / h) + 1, F = new Float32Array(nx * ny), k = Math.max(1e-3, fillet * 2);
  const smin = (a, b) => { const q = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - q * q * k * 0.25; };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * h, y = y0 + j * h; let d = Infinity;
    for (const c of circles) { const e = sd(c, x, y); d = d === Infinity ? e : smin(d, e); }
    if (clip) d = Math.max(d, clip[0] - x, x - clip[1], clip[2] - y, y - clip[3]);
    F[j * nx + i] = d;
  }
  const P = new Map(), adj = new Map();
  const pt = (key, ia, ja, ib, jb) => {
    if (!P.has(key)) { const fa = F[ja * nx + ia], fb = F[jb * nx + ib], t = fa / (fa - fb); P.set(key, [x0 + (ia + (ib - ia) * t) * h, y0 + (ja + (jb - ja) * t) * h]); }
    return key;
  };
  const link = (p, q) => { (adj.get(p) || adj.set(p, []).get(p)).push(q); (adj.get(q) || adj.set(q, []).get(q)).push(p); };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const fa = F[j * nx + i], fb = F[j * nx + i + 1], fc = F[(j + 1) * nx + i + 1], fd = F[(j + 1) * nx + i];
    const e = [];
    if ((fa < 0) !== (fb < 0)) e.push(pt((j * nx + i) * 2, i, j, i + 1, j));
    if ((fb < 0) !== (fc < 0)) e.push(pt((j * nx + i + 1) * 2 + 1, i + 1, j, i + 1, j + 1));
    if ((fd < 0) !== (fc < 0)) e.push(pt(((j + 1) * nx + i) * 2, i, j + 1, i + 1, j + 1));
    if ((fa < 0) !== (fd < 0)) e.push(pt((j * nx + i) * 2 + 1, i, j, i, j + 1));
    if (e.length === 2) link(e[0], e[1]);
    else if (e.length === 4) { link(e[0], e[3]); link(e[1], e[2]); }
  }
  let best = [];
  const seen = new Set();
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop = []; let prev = -1, cur = start;
    while (cur !== undefined && !seen.has(cur)) { seen.add(cur); loop.push(P.get(cur)); const nb = adj.get(cur), nxt = nb[0] !== prev ? nb[0] : nb[1]; prev = cur; cur = nxt; }
    if (loop.length > best.length) best = loop;
  }
  return K.relax(best, 0.05, sg(n, 160));
};
/* closed loop offset outward (positive d) */
K.offset = (pts, d) => pts.map((p, i) => {
  const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
  let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
  return [p[0] + ty * d, p[1] - tx * d];
});
K.loopShape = (pts, holes) => { const s = K.poly(pts); (holes || []).forEach(h => s.holes.push(h)); return s; };
K.loopPath = pts => { const p = new T.Path(); pts.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])); p.closePath(); return p; };

/* flat band along a closed 2D loop in the plane z = zc (belt) */
K.band = (pts, zc, width, thick) => {
  const n = pts.length, P = [], N = [], idx = [];
  const ring = (d, z) => K.offset(pts, d).map(p => [p[0], p[1], z]);
  const rings = [ring(0, zc - width / 2), ring(thick, zc - width / 2), ring(thick, zc + width / 2), ring(0, zc + width / 2)];
  const nrm = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty) || 1; nrm.push([ty / l, -tx / l]);
  }
  const faces = [[0, 1, i => [0, 0, -1]], [1, 2, i => [nrm[i][0], nrm[i][1], 0]], [2, 3, i => [0, 0, 1]], [3, 0, i => [-nrm[i][0], -nrm[i][1], 0]]];
  faces.forEach(([ra, rb, fn]) => {
    const base = P.length / 3;
    for (let i = 0; i <= n; i++) {
      const k = i % n, f = fn(k);
      P.push(...rings[ra][k], ...rings[rb][k]); N.push(...f, ...f);
    }
    for (let i = 0; i < n; i++) { const a = base + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
  g.setIndex(idx); return g;
};

/* hex bolt (head + washer) standing on y = 0, pointing up */
K.boltGeo = (r = 0.38, h = 0.34) => K.merge([
  K.xf(K.cyl(r * 1.45, 0.1, 20), [0, 0.05, 0]),
  K.xf(K.cyl(r * 1.25, 0.05, 20), [0, 0.125, 0]),
  K.xf(K.hex(r, h), [0, 0.15 + h / 2, 0], [0, Math.PI / 6, 0]),
  K.xf(K.cyl(r * 0.85, 0.05, 16), [0, 0.15 + h + 0.025, 0])
]);
K.nutStudGeo = (r = 0.32) => K.merge([
  K.xf(K.cyl(r * 1.3, 0.06, 18), [0, 0.03, 0]),
  K.xf(K.hex(r, 0.3), [0, 0.21, 0], [0, Math.PI / 6, 0]),
  K.xf(K.cyl(r * 0.45, 0.35, 10), [0, 0.5, 0])
]);
/* cast rib with filleted roots and a rounded crown: base on y = 0, rising to h, length along z */
K.rib = (len, h, t, f) => {
  const s = new T.Shape(), ht = t / 2;
  s.moveTo(-ht - f, 0); s.quadraticCurveTo(-ht, 0, -ht, f); s.lineTo(-ht, h - ht);
  s.absarc(0, h - ht, ht, Math.PI, 0, true); s.lineTo(ht, f); s.quadraticCurveTo(ht, 0, ht + f, 0); s.closePath();
  return K.ext(s, -len / 2, len / 2, 'z', 0.02, 1, 8);
};
/* place a y-up, z-long item at p with its up along 'up' and its length along 'along' */
K.place = (g, p, up, along) => {
  const Y = V3(up[0], up[1], up[2]).normalize(), Z0 = V3(along[0], along[1], along[2]);
  const X = new T.Vector3().crossVectors(Y, Z0).normalize(), Z = new T.Vector3().crossVectors(X, Y);
  return g.applyMatrix4(new T.Matrix4().makeBasis(X, Y, Z).setPosition(p[0], p[1], p[2]));
};
/* matrix placing a Y-up item at p, pointing along dir, optional spin about its own axis */
K.mtx = (p, dir, spin = 0, s) => {
  const q = new T.Quaternion().setFromUnitVectors(V3(0, 1, 0), V3(dir[0], dir[1], dir[2]).normalize());
  if (spin) q.multiply(new T.Quaternion().setFromAxisAngle(V3(0, 1, 0), spin));
  return new T.Matrix4().compose(V3(p[0], p[1], p[2]), q, s ? (typeof s === 'number' ? V3(s, s, s) : V3(s[0], s[1], s[2])) : V3(1, 1, 1));
};

/* repeated fins / ribs */
K.fins = (n, make) => { const gs = []; for (let i = 0; i < n; i++) gs.push(make(i)); return K.merge(gs); };

window.FBK = K;
})();

;
/* FB20 teardown: materials, studio lighting, renderer and floor. */
(function () {
'use strict';
const T = THREE;

/* 3D value noise, injected into the standard physical shader so castings, forgings and pipes get grain,
   blotchy roughness and a little surface relief without any texture files. */
const GLSL = `
varying vec3 vObj; uniform vec4 uNz; uniform highp sampler3D fbField; uniform float fbContact; uniform mat3 fbLevel;
#ifdef FB_LATTICE
uniform highp sampler3D fbLattice;
float fbN(vec3 p){
  vec3 f=fract(p),u=f*f*(3.0-2.0*f);
  return textureLod(fbLattice,(floor(p)+u+.5)/96.,0.).r;
}
#else
float fbH(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float fbN(vec3 p){ vec3 i=floor(p), f=fract(p); vec3 u=f*f*(3.0-2.0*f);
  return mix(mix(mix(fbH(i),fbH(i+vec3(1,0,0)),u.x),mix(fbH(i+vec3(0,1,0)),fbH(i+vec3(1,1,0)),u.x),u.y),
             mix(mix(fbH(i+vec3(0,0,1)),fbH(i+vec3(1,0,1)),u.x),mix(fbH(i+vec3(0,1,1)),fbH(i+vec3(1,1,1)),u.x),u.y),u.z); }
#endif
float fbF(vec3 p){ return .55*fbN(p)+.3*fbN(p*2.07+5.1)+.15*fbN(p*4.13+9.7); }
`;
// Replace eight corner hashes per noise sample with hardware trilinear
// interpolation on phones. The cubic curve, spatial scales, octave weights
// and roughness modulation are unchanged. One shared, deterministic R8 tile.
const lattice={value:null};
function grainTile(){
  const data=new Uint8Array(96**3);
  let x=1009;
  for(let i=0;i<data.length;i++){
    x^=x<<13;x^=x>>>17;x^=x<<5;data[i]=x>>>24;
  }
  const t=new T.Data3DTexture(data,96,96,96);
  t.format=T.RedFormat;t.minFilter=t.magFilter=T.LinearFilter;
  t.wrapS=t.wrapT=t.wrapR=T.RepeatWrapping;t.needsUpdate=true;
  return t;
}
(function smoothPCF() {
  const C = T.ShaderChunk, k = 'shadowmap_pars_fragment', src = C[k];
  const a = src.indexOf('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;'), b = a < 0 ? -1 : src.indexOf(') * 0.2;', a);
  if (a < 0 || b < 0) return;
  C[k] = src.slice(0, a) + 'shadow = 0.0;\n\t\t\t\tfor ( int k = 0; k < 16; k ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( k, 16, 0.7 ) * radius, shadowCoord.z ) );\n\t\t\t\tshadow *= 0.0625;' + src.slice(b + 8);
})();
// Low-frequency contact shading for the assembled engine. Rasterise surfaces
// into a 6 mm grid once. A blurred occupancy field approximates how much of the
// studio light neighbouring parts obstruct, even on devices without GTAO.
const field={value:null}, fieldWeight={value:0}, fieldLevel={value:new T.Matrix3()};
function bakeContacts(model){
  const nx=160,ny=112,nz=144,plane=nx*ny,count=plane*nz;
  let cells=new Uint8Array(count),scratch=new Uint8Array(count);
  const pt=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  function deposit(x,y,z){
    const ix=Math.floor(x/.6+nx/2),iy=Math.floor(y/.6+ny/2),iz=Math.floor(z/.6+nz/2);
    if(ix>=0&&ix<nx&&iy>=0&&iy<ny&&iz>=0&&iz<nz)cells[ix+nx*iy+plane*iz]=255;
  }
  model.ENG.updateMatrixWorld(true);
  for(const p of model.parts){
    // Do not bake an outline of the removable hoses, shield or moving internals.
    if(p.id==='radiator'||p.id==='heatShields'||(p.asm==='rot'&&p.id!=='damper'&&p.id!=='fly'))continue;
    for(const mesh of p.meshes){
      if(mesh.isInstancedMesh)continue;
      const {attributes,index}=mesh.geometry,pos=attributes.position;
      const n=index?index.count:pos.count;
      const get=(v,i)=>v.fromBufferAttribute(pos,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld);
      for(let i=0;i<n;i+=3){
        get(a,i);get(b,i+1);get(c,i+2);
        deposit(a.x,a.y,a.z);deposit(b.x,b.y,b.z);deposit(c.x,c.y,c.z);
        // Long cast faces and shields need coverage between sparse vertices.
        const length=Math.max(a.distanceToSquared(b),a.distanceToSquared(c),b.distanceToSquared(c));
        if(length<.58)continue;
        const rows=Math.ceil(Math.sqrt(length)/.51);
        b.sub(a);c.sub(a);
        const steps=Math.max(1,Math.ceil(b.length()/.5));
        for(let j=0;j<rows;j++){
          pt.copy(a).addScaledVector(c,j/rows);
          const m=Math.ceil(steps*(1-j/rows)),scale=(1-j/rows)/m;
          for(let k=0;k<=m;k++){
            deposit(pt.x,pt.y,pt.z);
            pt.addScaledVector(b,scale);
          }
        }
      }
    }
  }
  // Two separable five-tap kernels. The unused margin exceeds both radii.
  for(let pass=0;pass<2;pass++)for(const step of [1,nx,plane]){
    for(let i=2*step;i<count-2*step;i++){
      scratch[i]=(cells[i-2*step]+cells[i-step]+cells[i]+cells[i+step]+cells[i+2*step]+2)/5;
    }
    [cells,scratch]=[scratch,cells];
  }
  const t=new T.Data3DTexture(cells,nx,ny,nz);
  t.format=T.RedFormat;t.minFilter=t.magFilter=T.LinearFilter;t.needsUpdate=true;
  field.value=t;return t;
}
function phys(o, nz, flags) {
  flags = flags || {};
  o.side = T.DoubleSide;
  // Solid parts still write depth and render in the opaque queue. Explicit
  // NoBlending keeps the same alpha-capable shader when a layer fades.
  o.blending = T.NoBlending;
  const m = new T.MeshPhysicalMaterial(o);
  if (m.emissive) m.emissive.setRGB(0, 0, 0);
  m.userData.nz = nz || [3, 0.06, 0.14, 0.06];
  m.userData.heat = !!flags.heat;
  // Preserve Three's STANDARD and PHYSICAL defines for the clearcoat and sheen lobes.
  m.defines = {...m.defines};
  if(lattice.value)m.defines.FB_LATTICE='';
  if (flags.heat) m.defines.FB_HEAT = '';
  if (flags.mach) m.defines.FB_MACH = '';
  if (flags.sand) m.defines.FB_SAND = '';
  if (flags.hone) m.defines.FB_HONE = '';
  if (flags.polymer) m.defines.FB_POLYMER = '';
  if (flags.cells) m.defines.FB_CELLS = '';
  m.onBeforeCompile = sh => {
    if(lattice.value)sh.uniforms.fbLattice=lattice;
    sh.uniforms.fbField=field;sh.uniforms.fbContact=fieldWeight;sh.uniforms.fbLevel=fieldLevel;
    sh.uniforms.uNz = {value: new T.Vector4().fromArray(m.userData.nz)};
    sh.vertexShader = 'varying vec3 vObj;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vObj=transformed;');
    sh.fragmentShader = GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float nA=fbF(vObj*uNz.x), nB=fbN(vObj*uNz.x*3.1+7.3);
        #ifdef FB_CELLS
          // Light reaches the lip of each ceramic passage, then falls off rapidly.
          float depthInCell=max(0.,3.21-abs(vObj.x-15.2));
          diffuseColor.rgb*=.065+.935*exp(-7.8*depthInCell);
        #endif
        #ifdef FB_HEAT
          float hx=smoothstep(6.0,24.0,abs(vObj.x)) * smoothstep(-26.0,-8.6,vObj.y)
            + (fbF(vObj*0.45+2.0)-0.5)*0.30;
          /* heat discolouration: straw along the cooler runs, bronze, then blue-violet within a few
             centimetres of the hot exhaust ports */
          vec3 c1=vec3(0.35,0.31,0.26), c2=vec3(0.39,0.24,0.133), c3=vec3(0.228,0.207,0.225);
          vec3 hc=mix(c1,c2,smoothstep(0.3,0.6,hx)); hc=mix(hc,c3,smoothstep(0.68,0.98,hx));
          diffuseColor.rgb=mix(diffuseColor.rgb,hc,0.47+0.34*smoothstep(0.42,0.95,hx));
        #endif
        diffuseColor.rgb*=1.0+(nA*0.7+nB*0.3-0.5)*2.0*uNz.w;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor+(nB-0.5)*uNz.z+(nA-0.5)*uNz.z*0.6,0.04,1.0);
        #ifdef FB_POLYMER
          /* Fine tool grain on moulded plastic, filtered to avoid glitter while orbiting. */
          vec3 grainPoint=vObj*13.0;
          float grainWeight=1.0-smoothstep(.4,1.35,length(fwidth(grainPoint)));
          float grainDelta=0.;
          if(grainWeight>0.)grainDelta=(fbN(grainPoint)-.5)*grainWeight;
          roughnessFactor=clamp(roughnessFactor+.15*grainDelta,.18,.82);
          diffuseColor.rgb*=1.+.085*grainDelta;
        #endif
        #ifdef FB_MACH
          /* turning and fly-cutting marks: rings round the crank axis (concentric on pulleys and the flywheel,
             arcs on deck faces), fine and coarse, each faded out before it gets finer than a pixel */
          vec3 fn=abs(cross(dFdx(vObj),dFdy(vObj)));
          float tr=fn.x>max(fn.y,fn.z) ? length(vObj.yz) : (fn.y>fn.z ? length(vObj.xz) : length(vObj.xy));
          float tq=tr*48.0, tw=fwidth(tq), tc=tr*7.0, tcw=fwidth(tc);
          float coarse=0.;
          if(tcw<1.6)coarse=0.012*sin(tc+fbN(vObj*0.8)*3.0)*(1.0-smoothstep(0.6,1.6,tcw));
          roughnessFactor=clamp(roughnessFactor+0.07*sin(tq)*(1.0-smoothstep(0.6,1.6,tw))+coarse,0.04,1.0);
        #endif
        #ifdef FB_HONE
          /* Two opposed honing passes. Wrap Z to the bore centre on the staggered banks. */
          float dz=mod(vObj.z-2.825*sign(vObj.x)+5.65,11.3)-5.65;
          float az=atan(dz,vObj.y);
          vec2 tracks=az*36.0+vec2(1.0,-1.0)*(vObj.x*20.0+0.55*nA);
          vec2 grain=pow(.5+.5*cos(tracks),vec2(5.0))*(1.0-smoothstep(vec2(.5),vec2(2.5),fwidth(tracks)));
          roughnessFactor+=.14*(grain.x+grain.y);
          diffuseColor.rgb*=1.0-.09*(grain.x+grain.y);
        #endif
        #ifdef FB_SAND
          /* sand-cast grain: about a millimetre, with the same derivative fade */
          vec3 sp=vObj*11.5; float sw=length(fwidth(sp)), sa=1.0-smoothstep(0.35,0.95,sw);
          /* plus a coarser mottle of a few millimetres that still reads from across the room */
          vec3 sq=vObj*3.1; float qa=1.0-smoothstep(0.35,0.95,length(fwidth(sq)));
          // Compute screen derivatives on every lane. Only skip noise whose
          // contribution has already faded to zero at this pixel footprint.
          float sg=.5,qg=.5;
          if(sa>0.)sg=fbN(sp+3.7);
          if(qa>0.)qg=fbN(sq+17.1);
          roughnessFactor=clamp(roughnessFactor+(sg-0.5)*0.16*sa+(qg-0.5)*0.12*qa,0.04,1.0);
          diffuseColor.rgb*=1.0+(sg-0.5)*0.07*sa+(qg-0.5)*0.05*qa;
        #endif`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        if(fbContact>0.001) {
          vec3 fbWorld=cameraPosition-(vec4(vViewPosition,0.0)*viewMatrix).xyz;
          vec3 fbDir=inverseTransformDirection(normal,viewMatrix);
          // Sample the shadow field in the engine's rest frame as the mounts flex.
          fbWorld=fbLevel*fbWorld;
          fbDir=fbLevel*fbDir;
          vec3 fbScale=1.0/vec3(96.,67.2,86.4);
          float nearOcclusion=texture(fbField,.5+(fbWorld+1.23*fbDir)*fbScale).r;
          float farOcclusion=texture(fbField,.5+(fbWorld+3.2*fbDir)*fbScale).r;
          float contact=fbContact*smoothstep(.055,.445,.72*nearOcclusion+.28*farOcclusion);
          #ifdef FB_SAND
            // Slightly warmer deposits collect where oil and dust are sheltered
            // by bolt heads and flanges. Keep exposed machined faces clean.
            float deposit=contact*smoothstep(.25,.79,nA+.12*nB);
            reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(.84,.74,.63),deposit);
            reflectedLight.directDiffuse*=mix(vec3(1.),vec3(.9,.82,.75),deposit);
          #endif
          reflectedLight.indirectDiffuse*=1.-.84*contact;
          reflectedLight.indirectSpecular*=1.-.80*contact;
          reflectedLight.directDiffuse*=1.-.62*contact;
          reflectedLight.directSpecular*=1.-.62*contact;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 np=vObj*uNz.x*2.3; float na=1.0-smoothstep(0.35,0.95,length(fwidth(np)));
        vec3 nd=vec3(0.);
        if(na>0.)nd=vec3(fbN(np+11.1),fbN(np+23.7),fbN(np+37.9))-0.5;
        normal=normalize(normal+nd*uNz.y*na);
        #ifdef FB_SAND
          vec3 sd=vec3(0.),qd=vec3(0.);
          if(sa>0.)sd=vec3(fbN(sp+11.3),fbN(sp+23.9),fbN(sp+41.2))-0.5;
          if(qa>0.)qd=vec3(fbN(sq+5.3),fbN(sq+29.1),fbN(sq+47.7))-0.5;
          normal=normalize(normal+sd*0.105*sa+qd*0.038*qa);
        #endif`);
  };
  m.customProgramCacheKey = () => 'fb20' + Object.keys(m.defines).sort().join(',');
  return m;
}

/* [colour, metalness, roughness, noise [scale, bump, roughness spread, colour spread], extra] */
const DEF = {
  cast:    [0xb5b6b8, 0.57, 0.44, [.93, .019, .13, .082], {}, {sand: true}],
  aluminum:[0xbabec3, 0.76, 0.405, [1.65,0.017,0.11,0.06], {}, {sand:true}],
  valveCover:[0xbcbec0,0.60,.405,[.92,.021,.14,.09],{},{sand:true}],
  galvanized:[0xa6afa3,.91,.35,[3,.006,.08,.043]],
  weldTint:[0x86634f,.83,.53,[3,.019,.14,.15]],
  weld:    [0x8e8171,.94,.36,[3.5,.034,.16,.1]],
  oxidized:[0x80624a,.65,.59,[1.65,.056,.21,.18],{},{sand:true}],
  substrate:[0xb59374,0,.84,[4.6,.021,.17,.13],{specularIntensity:.23},{cells:true}],
  exhaustDark:[0x2f2a27,.46,.77,[2.4,.034,.12,.12]],
  pulleyBlack:[0x313136,.27,.305,[2.6,.012,.045,.024],{clearcoat:.41,clearcoatRoughness:.21}],
  passivated:[0xabb6b4,.73,.39,[2.4,.016,.13,.095],{},{mach:true}],
  panEnamel:[0x222329,.27,.395,[2.65,.015,.074,.042],{clearcoat:.33,clearcoatRoughness:.29}],
  enamel:  [0x292b35,.22,.30,[2,.01,.043,.024],{clearcoat:.58,clearcoatRoughness:.175}],
  beltRubber:[0x373337,0,.74,[6,.03,.12,.065],{sheen:.35,sheenRoughness:.75,sheenColor:0x544f47}],
  redBoot: [0xca2835,0,.43,[3,.008,.06,.04],{ior:1.48},{polymer:true}],
  yellowPlastic:[0xf9bf1e,0,.38,[4,.009,.052,.023],{ior:1.47},{polymer:true}],
  bluePlastic:[0x2066ab,0,.39,[3,.014,.04,.026],{ior:1.48},{polymer:true}],
  satinPlastic:[0x2b2d35,0,.415,[2,.011,.062,.029],{ior:1.49},{polymer:true}],
  plugGrey:[0x727478,0,.47,[2.1,.012,.07,.04],{ior:1.49},{polymer:true}],
  translucent:[0xd5dbcc,0,.39,[2,.01,.05,.03],{ior:1.46},{polymer:true}],
  hose:    [0x292a31,0,.635,[2.85,.021,.105,.075],{sheen:.25,sheenRoughness:.74,sheenColor:0x545258}],
  oilSteel:[0xb5b2a7, 0.96, 0.21, [3, 0.002, 0.065, 0.016], {clearcoat: 0.62, clearcoatRoughness: 0.115}],
  bronze:  [0xbf9055, 0.93, 0.32, [5, 0.005, 0.045, 0.026], {clearcoat: 0.22, clearcoatRoughness: 0.19}],
  seal:    [0x322d29, 0.01, 0.64, [5, 0.02, 0.09, 0.04]],
  anodized:[0x4d5864, 0.76, 0.32, [4, 0.002, 0.05, 0.02]],
  portIn:  [0x7796aa, 0.68, 0.41, [2.0, 0.012, 0.09, 0.05], {}, {sand:true}],
  portEx:  [0xa06b4e, 0.64, 0.48, [1.6, 0.023, 0.15, 0.12], {}, {sand:true}],
  honed:   [0x706f6b, 0.85, 0.32, [4, 0.004, 0.036, 0.025], {clearcoat:0.22,clearcoatRoughness:0.22}, {hone:true}],
  castDk:  [0x55585c, 0.5, 0.5, [1.15, 0.008, 0.14, 0.06], {}, {sand: true}],
  mach:    [0xe4e6e9, 1.0, 0.26, [5, 0.002, 0.03, 0.01], {}, {mach: true}],
  piston:  [0xc3c6c7, 0.9, 0.36, [2.4, 0.004, 0.05, 0.012]],
  steel:   [0xc9cdd2, 1.0, 0.17, [6, 0.003, 0.05, 0.02]],
  forged:  [0x8e9297, 1.0, 0.3, [1.6, 0.008, 0.07, 0.03]],
  dsteel:  [0x55595e, 1.0, 0.36, [5, 0.012, 0.1, 0.05]],
  zinc:    [0xa7abb0, 1.0, 0.33, [6, 0.01, 0.1, 0.05]],
  bolt:    [0x9fa3a8, 1.0, 0.4, [6, 0.01, 0.08, 0.05]],
  iron:    [0x55585c, 0.7, 0.66, [3, 0.02, 0.18, 0.12], {}, {sand: true}],
  carbon:  [0x2d2b29, 0.3, 0.8, [3, 0.1, 0.1, 0.2]],
  resin:   [0x30313a,0,.36,[1.4,.012,.05,.035],{ior:1.51,specularIntensity:.93},{polymer:true}],
  plastic: [0x1d1e22,0,.46,[3.2,.023,.065,.04],{ior:1.47},{polymer:true}],
  rubber:  [0x131313, 0.0, 0.86, [4, 0.03, 0.08, 0.06], {sheen: 0.35, sheenRoughness: 0.75, sheenColor: 0x5e5e5e}],
  ceramic: [0xebe8df, 0.0, 0.28, [5, 0.004, 0.04, 0.03]],
  heat:    [0x77736d, 1.0, 0.42, [1.6, 0.05, 0.16, 0.1], {}, {heat: true}],
  shield:  [0xc6c3b9,.84,.395,[1.6,.024,.13,.07]],
  loom:    [0x1c1e25, 0.0, 0.66, [5, 0.02, 0.08, 0.04]],
  stain:   [0xa9a6a0, 1.0, 0.34, [2.0, 0.015, 0.12, 0.05]],
  gasket:  [0x6a6e72, 0.8, 0.45, [5, 0.04, 0.1, 0.08]],
  blue:    [0x2c4f7c, 0, 0.42, [5, 0.015, 0.1, 0.05], {ior:1.5},{polymer:true}],
  yellow:  [0xd9a714, 0.0, 0.5, [5, 0.015, 0.1, 0.05]],
  copper:  [0xb87350, 1.0, 0.32, [6, 0.01, 0.1, 0.06]],
  wire:    [0x121316,0,.39,[4,.012,.06,.028],{ior:1.48},{polymer:true}]
};
function material(key) {
  const d = DEF[key];
  if(!d)throw new Error('Missing FB20 material '+key);
  const mat=phys(Object.assign({color: d[0], metalness: d[1], roughness: d[2], envMapIntensity: 1.0}, d[4] || {}), d[3], d[5]);
  mat.name=key;
  return mat;
}

/* a small studio rendered once to a PMREM cube: soft boxes and a warm floor give metal something to reflect */
function studio(ren) {
  const sc = new T.Scene();
  sc.add(new T.Mesh(new T.BoxGeometry(40, 24, 40), new T.MeshBasicMaterial({color: new T.Color(0.173, 0.174, 0.18), side: T.BackSide})));
  const panel = (w, h, p, i, warm) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({color: new T.Color(i, i * (warm || 1), i * (warm || 1) * (warm || 1)), side: T.DoubleSide}));
    m.position.set(p[0], p[1], p[2]); m.lookAt(0, 0, 0); sc.add(m);
  };
  panel(18, 9, [0, 11, 2], 3.05);
  panel(16, 5, [-5,9,-13],3.25,1.012);
  panel(5,14,[15,1,-11],3.8,.992);
  panel(11,7,[-10,-7,-14],2.35,.99);
  panel(15,6,[0,-9,7],1.28,1.015);
  panel(8, 14, [-17, 3, 6], 5.3, 0.994);
  panel(7, 13, [17, 4, -7], 2.75, 1.008);
  panel(14, 9, [18, 2, 9], 1.1);
  panel(13, 9, [-6, 3, -19], 2.02,1.015);
  panel(20, 2, [0, 1.5, 18], 1.4);
  panel(20, 1.5, [0, 5, -18], 1.8);
  panel(1.3, 15, [10, -1, -18], 3.25, 1.03);
  panel(1.8, 13, [-14, -1, -15], 4.7, .98);
  panel(3, 3, [9, 10, 10], 5.5);
  const fl = new T.Mesh(new T.PlaneGeometry(40, 40), new T.MeshBasicMaterial({color: new T.Color(0.32, 0.3, 0.27)}));
  fl.rotation.x = -Math.PI / 2; fl.position.y = -11.9; sc.add(fl);
  const pm = new T.PMREMGenerator(ren), tex = pm.fromScene(sc, 0.035).texture; pm.dispose();
  return tex;
}

function setup(canvas, small) {
  if(small&&!lattice.value)lattice.value=grainTile();
  const ren = new T.WebGLRenderer({canvas, antialias: true, alpha: true, powerPreference: 'high-performance'});
  ren.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
  ren.toneMapping = T.NeutralToneMapping; ren.toneMappingExposure = .87; ren.info.autoReset = false;
  ren.shadowMap.enabled = !small; ren.shadowMap.type = T.PCFShadowMap; ren.setClearColor(0x000000, 0);
  const scene = new T.Scene();
  scene.environment = studio(ren);
  const cam = new T.PerspectiveCamera(28, 1, 4, 900);
  /* physical light units: directional and hemisphere intensities are the old values times pi */
  const key = new T.DirectionalLight(0xfffaf6, 3.44); key.position.set(-98, 78, -84);
  key.castShadow = !small; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, {left: -62, right: 62, top: 62, bottom: -62, near: 20, far: 300});
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.12; key.shadow.radius = 7; key.shadow.intensity = 0.85;
  const fill = new T.DirectionalLight(0xe2edff, 1.04); fill.position.set(85, 24, -81);
  const rim = new T.DirectionalLight(0xf5faff, 2.05); rim.position.set(28, 51, 90);
  const bounce=new T.DirectionalLight(0xf2f4ff,.81);bounce.position.set(-12,-67,-49);
  scene.add(key, fill, rim, bounce, new T.HemisphereLight(0xffffff, 0x948d85, 0.29));
  return {ren, scene, cam, key};
}

/* desktop output chain: scene into a multisampled half-float buffer, ground-truth ambient occlusion, then tone
   mapping and sRGB once in OutputPass. Phones, slow machines and browsers without the add-ons render directly. */
function post(ren, scene, cam, want) {
  const P = window.FBPost, o = {on: false, setSize() {}, render() { ren.render(scene, cam); }, off() {}};
  if (!want || !P) return o;
  try {
    const size = ren.getDrawingBufferSize(new T.Vector2());
    const rt = new T.WebGLRenderTarget(size.x, size.y, {type: T.HalfFloatType, samples: 4});
    const comp = new P.EffectComposer(ren, rt);
    comp.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    comp.addPass(new P.RenderPass(scene, cam));
    const ao = new P.GTAOPass(scene, cam, 512, 512);
    ao.updateGtaoMaterial({radius: 3.4, distanceExponent: 1.6, thickness: 2.4, scale: 2.0, samples: 16});
    ao.updatePdMaterial({lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 9, rings: 3, samples: 24});
    ao.blendIntensity = 1.0;
    /* only solid, opaque surfaces go into the occlusion buffers: see-through casings, fading parts, sprites and
       the shadow floor would otherwise darken what shows through them */
    const base = ao._overrideVisibility.bind(ao);
    ao._overrideVisibility = function () {
      base();
      const cache = this._visibilityCache;
      scene.traverse(x => {
        if (!x.visible) return;
        const m = x.material;
        if (x.isSprite || (x.isMesh && m && (m.isShadowMaterial || m.depthWrite === false || (m.transparent && m.opacity < 0.97)))) { x.visible = false; cache.push(x); }
      });
    };
    comp.addPass(ao);
    comp.addPass(new P.OutputPass());
    o.on = true;
    o.ao = ao;
    let pixelRatio=0;
    o.setSize = (w,h,dpr) => {
      const next=Math.min(dpr||window.devicePixelRatio||1,1.5);
      if(next!==pixelRatio){pixelRatio=next;comp.setPixelRatio(next)}
      comp.setSize(w,h);
    };
    o.render = (preview=false) => {
      if (!o.on) return ren.render(scene, cam);
      // Skip the normal/depth and occlusion passes while scrubbing. Reuse
      // the same render target and lighting programs on the final frame.
      ao.enabled = !preview;
      comp.render();
    };
    // Release render-target storage while using the direct path. All passes
    // remain available when the automatic policy restores higher quality.
    o.off = () => { if(o.on){o.on=false;comp.setSize(2,2)} };
  } catch (err) { console.warn('Post-processing unavailable, rendering directly', err); }
  return o;
}

/* shadow catcher, contact shadow and a measuring ring under the engine */
function floor(scene, y, ink) {
  const g = new T.Group(); g.position.y = y; scene.add(g);
  const sh = new T.Mesh(new T.PlaneGeometry(400, 400), new T.ShadowMaterial({opacity: 0.15}));
  sh.rotation.x = -Math.PI / 2; sh.receiveShadow = true; g.add(sh);
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d'), gr = c.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = gr; c.fillRect(0, 0, 128, 128);
  const bt = new T.CanvasTexture(cv); bt.colorSpace = T.SRGBColorSpace;
  const blob = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({map: bt, transparent: true, depthWrite: false, opacity: 0.6}));
  blob.rotation.x = -Math.PI / 2; blob.scale.set(80, 51, 1); blob.position.set(0,0.02,-6); g.add(blob);
  /* on a dark page a faint pool of light under the engine lets the contact shadow read */
  const gv = document.createElement('canvas'); gv.width = gv.height = 128;
  const gc = gv.getContext('2d'), gg = gc.createRadialGradient(64, 64, 2, 64, 64, 64);
  gg.addColorStop(0, 'rgba(255,255,255,.105)'); gg.addColorStop(0.5, 'rgba(255,255,255,.044)'); gg.addColorStop(1, 'rgba(255,255,255,0)');
  gc.fillStyle = gg; gc.fillRect(0, 0, 128, 128);
  const gt = new T.CanvasTexture(gv); gt.colorSpace = T.SRGBColorSpace;
  const glow = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({map: gt, transparent: true, depthWrite: false, toneMapped: false}));
  glow.rotation.x = -Math.PI / 2; glow.scale.set(120, 120, 1); glow.position.y = 0.01; glow.renderOrder = -2; glow.visible = false; g.add(glow);
  const seg = [], R = 46;
  for (let i = 0; i < 360; i += 2) { const a = i * Math.PI / 180, b = (i + 2) * Math.PI / 180; seg.push(R * Math.cos(a), 0, R * Math.sin(a), R * Math.cos(b), 0, R * Math.sin(b)); }
  for (let i = 0; i < 360; i += 5) { const a = i * Math.PI / 180, l = i % 30 === 0 ? 2.6 : i % 10 === 0 ? 1.5 : 0.8; seg.push(R * Math.cos(a), 0, R * Math.sin(a), (R + l) * Math.cos(a), 0, (R + l) * Math.sin(a)); }
  for (let i = 0; i < 360; i += 3) { const a = i * Math.PI / 180, b = (i + 1.5) * Math.PI / 180; seg.push(30 * Math.cos(a), 0, 30 * Math.sin(a), 30 * Math.cos(b), 0, 30 * Math.sin(b)); }
  seg.push(-R - 4, 0, 0, R + 4, 0, 0, 0, 0, -R - 4, 0, 0, R + 4);
  const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(seg, 3));
  const lm = new T.LineBasicMaterial({color: ink, transparent: true, opacity: 0.052, toneMapped: false});
  const ring = new T.LineSegments(lg, lm); ring.position.y = 0.04; g.add(ring);
  return {group: g, ring: lm, blob, glow};
}

/* raised cast-in lettering: a canvas mask used as alpha (cut-out) and bump (raised edges) on a cast material */
function castMark(text, aspect, key) {
  const H = 64, W = Math.round(H * aspect), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#fff'; c.strokeStyle = '#fff'; c.lineWidth = 5; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (text === 'DATE') {
    /* date wheel: ring, centre arrow and twelve ticks */
    c.beginPath(); c.arc(H / 2, H / 2, H / 2 - 5, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; c.fillRect(H / 2 + Math.cos(a) * (H / 2 - 14) - 2, H / 2 + Math.sin(a) * (H / 2 - 14) - 2, 4, 4); }
    c.beginPath(); c.moveTo(H / 2, 14); c.lineTo(H / 2 + 8, 30); c.lineTo(H / 2 + 3, 30); c.lineTo(H / 2 + 3, 48); c.lineTo(H / 2 - 3, 48); c.lineTo(H / 2 - 3, 30); c.lineTo(H / 2 - 8, 30); c.closePath(); c.fill();
  } else { c.font = `bold ${Math.round(H * 0.72)}px Arial, Helvetica, sans-serif`; c.fillText(text, W / 2, H / 2 + 3); }
  const t = new T.CanvasTexture(cv); t.anisotropy = 4;
  const m = material(key || 'cast');
  m.alphaMap = t; m.alphaTest = 0.5; m.bumpMap = t; m.bumpScale = 3.0;
  return m;
}

// Screen-printed metal can. The ink follows the cylindrical wall.
function printBand() {
  const m = material('enamel');
  if (typeof document === 'undefined') return m;
  const cv=document.createElement('canvas'); cv.width=1024; cv.height=160;
  const c=cv.getContext('2d');
  c.fillStyle='#101728'; c.fillRect(0,0,1024,160);
  for (let x=0;x<1024;x+=512) {
    c.fillStyle='#2b5091'; c.fillRect(x,30,228,51);
    c.fillStyle='#e3eaf7'; c.fillRect(x,18,478,2); c.fillRect(x,142,478,2);
    c.font='bold 32px Arial, sans-serif'; c.fillText('OIL FILTER',x+12,67);
    c.font='bold 22px Arial, sans-serif'; c.fillText('FB20   /   FULL FLOW',x+2,112);
    c.font='bold 16px Arial, sans-serif';
    for(const [i,t] of ['OIL GASKET LIGHTLY','TIGHTEN BY HAND','CHECK FOR LEAKS'].entries()) c.fillText(t,x+252,50+i*25);
    for(let i=0;i<41;i++) c.fillRect(x+253+5*i,114,1+(i%3),14);
  }
  const map=new T.CanvasTexture(cv); map.colorSpace=T.SRGBColorSpace; map.anisotropy=8;
  m.color.setHex(0xffffff); m.map=map; m.metalness=.19; m.roughness=.34;
  return m;
}

window.FBLook = {bakeContacts,fieldWeight,fieldLevel,material, setup, floor, post, castMark, printBand};
})();

;
/* Small lumped thermal model for the FB20 test stand. Temperatures in °C,
   heat rates in kW, capacities in kJ/K, fuel in g, pressure in bar gauge.
   Engine-specific control maps and thermal coefficients are estimates. */
(function(){
'use strict';
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
const approach=(v,to,dt,tau)=>v+(to-v)*(-Math.expm1(-dt/tau));
const LHV=43, DENSITY=745, STOICH=14.7;
const viscosityAt=v=>Math.log(Math.log(v+.7));
const a=viscosityAt(45.5),b=(a-viscosityAt(8.5))/Math.log(373.15/313.15);
// Walther interpolation between published 40 °C and 100 °C values of
// a representative 0W-20. Treat sub-zero extrapolation as an estimate.
function viscosity(t){
  return Math.exp(Math.exp(a-b*Math.log((273.15+clamp(t,-20,170))/313.15)))-.7;
}
const hotOil=viscosity(80),normalOil=viscosity(82);
function properties(t){
  t.viscosity=viscosity(t.oil);
  t.cold=clamp((78-t.block)/82,0,1.2);
  const thick=clamp(Math.log(t.viscosity/normalOil)/4.4,0,1.3);
  t.oilDrag=thick*(9.5+3*thick);
  t.starterTorque=55-8*clamp((18-t.ambient)/40)*t.cold;
  t.starterFree=350-41*thick;
  t.startDegrees=565+490*clamp((66-t.block)/72,0,1.25)+65*thick;
}
function reset(t,start,ambient){
  const warm=start==='warm',air=clamp(Number.isFinite(ambient)?ambient:10,-20,40);
  const pick=v=>warm?v:air;
  Object.assign(t,{
    revision:(t.revision||0)+1,ambient:air,initial:start,elapsed:0,runningTime:0,
    block:pick(93),oil:pick(90),coolant:pick(87),radiator:pick(68),
    egt:pick(375),catalyst:pick(410),midGas:pick(250),pipe:pick(80),tail:pick(106),
    inlet:.70*air+.30*pick(93),thermostat:0,fan:0,fanDemand:0,oilBar:0,accessory:false,accessoryNm:0,
    fuelLph:0,fuelLitres:0,lambda:0,closedLoop:false,enrichment:0,
    film:0,feed:0,evaporated:0,filmFraction:0,air:0,
    trim:0,heatRequest:0,idleTarget:740,efficiency:1,oilDrag:0,
    startProgress:0,cranked:0,catchAngle:0,lastStart:0,water:0,vapor:0,
    exhaustFlow:0,exhaustPower:0,radiatorLoss:0,retard:0,combustionPower:0,
    feedback:0,lightOff:0,startAngle:0,idlePlate:0,flarePlate:0
  });
  properties(t);
  t.lightOff=clamp((t.catalyst-230)/90);
  t.idleTarget=740+400*t.cold**1.65+390*heatDemand(t);
}
function heatDemand(t){return clamp((330-t.catalyst)/115)*clamp((62-t.block)/32)}
function create(options={}){
  const t={};
  reset(t,options.start||'warm',options.ambient??20);
  return t;
}
function start(t,angle){
  properties(t);
  t.startAngle=angle;
  t.catchAngle=Math.ceil((angle+t.startDegrees)/180)*180;
  t.cranked=t.startProgress=t.runningTime=t.feedback=t.trim=0;
}
function stop(t){
  t.startProgress=t.heatRequest=t.retard=t.fuelLph=t.lambda=t.enrichment=0;
  t.feed=t.air=t.evaporated=t.trim=t.feedback=t.accessoryNm=0;
  t.closedLoop=false;t.fanDemand=0;t.efficiency=1;
}
// Slow electrical, lubrication and fuelling controls. Called every 20 ms
// and at engine transitions. The shaft, spark and cut checks stay at 1,200 Hz.
function control(t,s,dt){
  const r=s.rpm,run=s.st==='run',crank=s.st==='crank';
  const firing=run&&s.burn;
  t.runningTime=run?s.stT:t.runningTime;
  properties(t);
  const load=s.load,demand=heatDemand(t),heat=run?demand*
    clamp((62-s.stT)/18)*(1-clamp(s.thS*3)):0;
  t.heatRequest=heat;
  t.retard=heat*clamp(s.stT*3)*11.5;
  t.idleTarget=740+400*t.cold**1.65+390*(run?heat:demand)
    +(t.accessory?45:0)+25*t.fan;
  // Incremental alternator loads. The reference dynamometer envelope already
  // includes baseline belt drag. The power limit drops at cranking speed.
  const added=(t.accessory ? .72 : 0)+t.fan*.40;
  t.accessoryNm=run?9550*added/Math.max(720,r):0;
  t.efficiency=1-.072*t.cold-.114*t.retard/11.5;
  const pump=clamp(1.52*(r/800)**.8*(t.viscosity/hotOil)**.56,0,5.65);
  t.oilBar=approach(t.oilBar,pump,dt,r<50?.14:.07+.19*clamp(t.oilDrag/13));
  if(!r&&t.oilBar<.002)t.oilBar=0;
  // Even in overrun the pistons pump air through the unlit engine.
  t.inlet=.70*t.ambient+.30*t.block;
  const inlet=273.15+t.inlet;
  const ve=.67+.22*load+.109*clamp(r/3500)-.08*clamp((r-4500)/1800);
  const air=1.995*r/120*ve*s.map*1000/(287*inlet);
  t.air=air;
  if(!firing&&!crank){
    t.lambda=t.feed=t.evaporated=t.enrichment=t.fuelLph=0;
    t.closedLoop=false;
    t.film*=Math.exp(-dt/(1.4+3*t.cold));
    return;
  }
  // Cold intake walls capture part of the spray, then release it more slowly.
  const power=clamp((load-.68)/.29);
  const startExtra=crank ? .28+.36*t.cold : .24*t.cold*Math.exp(-s.stT/6);
  t.closedLoop=firing&&power<.1&&t.catalyst>245&&s.stT>1.5;
  const target=1/(1+startExtra+(t.closedLoop?0:.047*t.cold)+.137*power);
  const filmFraction=.035+.205*t.cold;
  const tau=.30+1.7*t.cold;
  const evaporation=t.film/tau;
  const wanted=air/(STOICH*target);
  // Feed-forward wall-wetting compensation plus a slow oxygen sensor trim.
  const feed=Math.max(0,(wanted-.94*evaporation)/(1-.94*filmFraction))*(1+t.trim);
  const available=Math.max(.000001,feed*(1-filmFraction)+evaporation);
  t.lambda=firing?clamp(air/(STOICH*available),.6,1.55):0;
  t.enrichment=clamp(feed*STOICH/Math.max(.0001,air)-1,0,2);
  t.feed=feed;t.evaporated=evaporation;t.filmFraction=filmFraction;
  t.fuelLph=feed*3600/DENSITY;
  t.trim=t.closedLoop?clamp(t.trim+dt*.8*(t.lambda-1),-.08,.08):approach(t.trim,0,dt,.5);
}
// Fixed accumulator interval. Energy delivered to the crank is subtracted
// before dividing combustion losses. Internal friction heats the oil and block.
function advance(t,dt,s,fuel,work,friction){
  const r=s.rpm,run=s.st==='run',ambient=t.ambient;
  const combustion=LHV*fuel/dt,fric=friction/dt;
  const lost=Math.max(0,combustion-work/dt);
  const exhaust=lost*(.52+.085*t.heatRequest);
  const jacket=lost-exhaust;
  t.exhaustPower=exhaust;t.combustionPower=combustion;
  const pump=clamp(r/4300);
  const circulation=clamp(r/690);
  // Conductances between finite masses. Stopped pump permits slow heat
  // soak from the hot castings after shutdown, with no forced circulation.
  const toWater=(t.block-t.coolant)*(.117+1.09*circulation+4.35*pump);
  const toOil=(t.block-t.oil)*(.019+.05*circulation+.19*pump);
  t.thermostat=approach(t.thermostat,clamp((t.coolant-89)/9),dt,2.8);
  if(!run)t.fanDemand=0;
  else if(t.coolant>=101)t.fanDemand=1;
  else if(t.coolant>=96&&(t.fanDemand===0||t.coolant<98))t.fanDemand=.58;
  else if(t.coolant<=91)t.fanDemand=0;
  t.fan=approach(t.fan,t.fanDemand,dt,.61);
  if(t.fan<.001)t.fan=0;
  const toRad=(t.coolant-t.radiator)*t.thermostat*(.012+1.5*circulation+7*pump);
  // A stationary test stand has a blower during sustained high-speed pulls.
  // In Drive, road speed controls ram air even in neutral or on overrun.
  const blower=s.mode==='drive'?clamp(Math.abs(s.drive.speed)/25,0,1.45):clamp((r-1550)/2500);
  const toAir=(t.radiator-ambient)*(.017+1.08*t.fan+1.65*blower);
  t.radiatorLoss=toAir;
  const blockAir=(t.block-ambient)*(.010+.011*blower);
  const oilAir=(t.oil-ambient)*(.004+.012*blower);
  const waterAir=(t.coolant-ambient)*.006;
  t.block+=dt*(jacket+.56*fric-toWater-toOil-blockAir)/40;
  t.oil+=dt*(.38*fric+toOil-oilAir)/13.5;
  t.coolant+=dt*(toWater-toRad-waterAir)/20;
  t.radiator+=dt*(toRad-toAir)/6.5;

  // Gas and metal are distinct. A small thermal mass in the primaries
  // responds to fuel cut quickly while the ceramic brick retains heat.
  const flow=clamp(r/6200*(.19+.81*s.load));
  const hot=clamp(combustion/7);
  const egt=ambient+hot*(263+372*s.load+178*clamp(r/6100)+
    160*t.heatRequest+44*clamp((t.block-ambient)/65));
  const motored=ambient+clamp(r/600)*Math.max(0,t.block-ambient)*.68;
  t.egt=approach(t.egt,Math.max(motored,egt),dt,r>60?.35+.68*(1-flow):13);
  const react=hot*t.lightOff*(12+18*t.heatRequest);
  const toCat=(t.egt+react-t.catalyst)*(.004+.065*clamp(r/1200)+.245*flow);
  t.catalyst+=dt*(toCat-(t.catalyst-ambient)*(.005+.006*blower))/2.7;
  t.lightOff=clamp((t.catalyst-230)/90);
  // At low mass flow, gas spends longer in the underfloor pipe. The
  // silencer and tip exchange heat with the stream and the outside air.
  const mix=.18+.80*flow;
  const mid=ambient+(.60+.29*Math.sqrt(flow))*(t.catalyst*(1-mix)+t.egt*mix-ambient);
  t.midGas=approach(t.midGas,r>60?mid:ambient,dt,r>60?.85:24);
  const exchange=.10+.32*flow;
  t.tail=approach(t.tail,r>60?t.pipe+(t.midGas-t.pipe)*exchange:t.pipe,dt,r>60?.64:3.4);
  t.pipe+=dt*((t.midGas-t.pipe)*(.001+flow*.020+.0035*circulation)-
    (t.pipe-ambient)*(.012+.024*blower))/4.8;

  // Condensation below an approximate 53 °C petrol exhaust dew point.
  // A wet silencer can evaporate stored condensate as the pipe warms.
  const dew=clamp((53-t.pipe)/40),dry=clamp((t.pipe-44)/38);
  t.water=clamp(t.water+dt*(hot*dew*(.023+.032*flow)-(.00023+dry*.029)*t.water));
  t.exhaustFlow=approach(t.exhaustFlow,hot,dt,.35);
  const visible=clamp((29-ambient)/27)*clamp(.12+.93*dew+.43*t.water*dry+.008*Math.max(0,-ambient));
  t.vapor=approach(t.vapor,visible*t.exhaustFlow,dt,.28);
  if(!r&&t.vapor<.003)t.vapor=0;
  t.elapsed+=dt;
}
const api={create,reset,start,stop,properties,viscosity,advance,control,DENSITY};
if(typeof window!=='undefined')window.FBThermal=api;
if(typeof module!=='undefined')module.exports=api;
})();

;
/* Longitudinal model, 2012 Impreza 2.0i five-door 5MT. Positive road speed
   is forward. Reverse changes the sign of the ratio, never the crank clock.
   SI internally. One allocation on reset, no allocations in the shaft tick. */
(function(){
'use strict';
const gearRatios=Object.freeze([0,3.454,1.888,1.296,.972,.738]);
const FINAL=4.111, R=.309, RPM=30/Math.PI, G=9.80665;
const Jw=5.1, Jdiff=4.4, Ji=.012; // both axles, differential mode, input shaft, kg m²
const ratio=g=>g===-1?-3.333:gearRatios[g];
const clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const sat=x=>clamp(x,0,1);
const toward=(x,y,step)=>x+clamp(y-x,-step,step);
// One equivalent propeller shaft and two half-shafts, referred to wheel
// speed. The central rotating inertia is separate from the four road wheels.
// A small gap separates the driven/coast tooth flanks. The spring acts in
// compression only, so it cannot pull the unloaded flank across the gap.
const Jo=.56, GAP=.0035, STIFF=36500, DAMP=275;
function shaft(d,mean,h){
  const relative=d.outputOmega-mean;
  const x=d.twist+=h*relative;
  const face=x>GAP?1:x< -GAP?-1:0;
  d.impactWait=Math.max(0,d.impactWait-h);
  if(face&&face!==d.flank){
    if(!d.impactWait&&face*relative>.34){
      d.impactSeverity=sat((face*relative-.22)/3.3);
      d.impactCount++;
      d.impactWait=.065;
    }
    d.flank=face;
  }
  const elastic=face*x-GAP;
  // Bearing and seal drag gently equalize the two sides in free play.
  return 1.7*relative+face*Math.max(0,STIFF*elastic+DAMP*face*relative);
}
// Recommended accelerator position for a standing start. Pedal commands
// remain under driver control. Reverse swaps the uphill direction.
function launch(d){
  const grade=clamp(d.grade*(d.gear<0?-1:1),0,15);
  const extra=clamp(d.payload/350,0,1);
  const loose=d.surface==='gravel'?1.5:0;
  return Math.round(22+.84*grade+4*extra+loose)/100;
}
function reset(d,ambient){
  Object.assign(d,{
    assist:d.assist!==false,launchThrottle:.22,grindCount:0,grindSeverity:0,grindWait:0,
    outputOmega:0,twist:0,flank:0,shaftTorque:0,impactCount:0,impactSeverity:0,impactWait:0,
    gear:0,ratio:0,shiftCount:0,reason:'',pending:0,sync:0,stalled:false,easing:false,
    clutchPedal:1,clutch:1,brakePedal:0,brake:0,locked:false,slip:0,torque:0,
    clutchTemp:ambient,slipPower:0,slipEnergy:0,hillHold:0,
    speed:0,kmh:0,distance:0,fuel:0,avg:null,accel:0,force:0,
    grade:0,payload:0,mass:1395,lug:0,
    surface:d.surface==='wet'||d.surface==='gravel'?d.surface:'dry',
    absEnabled:d.absEnabled!==false,tcsEnabled:d.tcsEnabled!==false,
    absActive:false,tcsActive:false,torqueScale:1,frontTCS:0,rearTCS:0,
    frontSlip:0,rearSlip:0,frontPressure:0,rearPressure:0,
    front:0,rear:0,frontAngle:0,rearAngle:0,frontForce:0,rearForce:0,transfer:0,
    inputRPM:0,shaftRPM:0,targetRPM:0,overSpeed:false,drag:0,slope:0,rolling:0
  });
  d.launchThrottle=launch(d);
  return d;
}
function shift(d,gear,buffered=false){
  d.pending=0;
  d.reason='';
  if(!Number.isInteger(gear)||gear< -1||gear>5)d.reason='Choose R, N or 1–5';
  else if(gear===d.gear)return true;
  else if(gear&&!buffered&&d.clutchPedal<.78){
    d.reason='Press the clutch to shift';
    // Speed mismatch across the requested synchronizer. The selector stays
    // in its previous position. Ignore an idle stick and key repeat.
    const mismatch=Math.abs(d.inputRPM-d.shaftRPM*ratio(gear));
    if(d.clutch<.64&&mismatch>140&&!d.grindWait&&!(gear<0&&Math.abs(d.speed)>.35)){
      d.grindCount++;
      d.grindWait=.23;
      d.grindSeverity=sat(.14+(mismatch-140)/2600)*sat((.64-d.clutch)/.28);
    }
  }
  else if(gear===-1&&(Math.abs(d.speed)>.35||Math.max(Math.abs(d.front),Math.abs(d.rear))*R>.55))d.reason='Stop before selecting reverse';
  else if(gear>0&&d.speed<-.65)d.reason='Brake before selecting a forward gear';
  else if(Math.abs(d.shaftRPM*ratio(gear))>6500)d.reason='Too fast for that gear';
  if(d.reason)return false;
  // A quick Shift+digit chord may arrive between physics frames. Keep
  // the request until the pressure plate actually clears the disc.
  if(gear&&d.clutch<.78){d.pending=gear;return true}
  d.gear=gear;d.ratio=ratio(gear);d.locked=false;d.torque=0;
  d.targetRPM=d.shaftRPM*d.ratio;
  d.sync=gear ? .07+Math.min(.11,Math.abs(d.inputRPM-d.targetRPM)*.000025):0;
  d.shiftCount++;
  d.launchThrottle=launch(d);
  return true;
}
function clutch(d,value,ease){
  d.clutchPedal=sat(value);
  d.easing=!!(d.assist&&ease&&value===0);
  if(!ease&&value<.78)d.pending=0;
}
function cool(d,ambient,dt){
  d.clutchTemp=ambient+(d.clutchTemp-ambient)*Math.exp(-dt/550);
}
function moving(d){
  return !!(d.pending||d.speed||d.front||d.rear||d.sync||d.inputRPM||d.outputOmega||d.hillHold||
    d.clutch!==d.clutchPedal||d.brake!==d.brakePedal);
}
// Estimated tire curves. Peak friction, slip at peak, relative loss
// towards a locked wheel and low-speed rolling resistance respectively.
const dry={mu:.98,peak:.139,loss:.20,roll:.0108};
const wet={mu:.63,peak:.115,loss:.32,roll:.0135};
const gravel={mu:.46,peak:.19,loss:.16,roll:.026};
function slipRatio(w,v){
  const tread=R*w;
  return (tread-v)/Math.max(4.6,Math.abs(tread),Math.abs(v));
}
function tire(slip,load,road){
  const x=Math.abs(slip)/road.peak,y=x-1;
  // Smooth peak and falling branch. Sliding loses grip, so a locked wheel
  // produces less braking force than a rotating tire near peak slip.
  const grip=x<1?x*(1.5-.5*x*x):1-road.loss*y*y/(1+y*y);
  return Math.sign(slip)*load*road.mu*grip;
}
// Independent front and rear hydraulic response. Dump pressure when the
// tire slides beyond peak, then reapply as the wheel spins back up.
function modulate(pressure,demand,slip,h){
  const rate=slip>1?-18:slip>.77?2:10;
  return clamp(pressure+h*rate,0,demand);
}
function step(d,s,h,net,J){
  d.grindWait=Math.max(0,d.grindWait-h);
  d.launchThrottle=launch(d);
  const v=d.speed,absV=Math.abs(v),omega=s.rpm/RPM;
  const m=d.mass=1395+clamp(d.payload,0,350); // 1320 kg plus driver
  const slope=clamp(d.grade,-15,15)*.01,normal=m*G/Math.sqrt(1+slope*slope);
  const grade=d.slope=normal*slope;
  const ambient=s.thermal.ambient;
  // 195/65R15 rolling radius, estimated 2.12 m² frontal area. No wind.
  const rho=101325/(287.05*(273.15+ambient));
  const drag=d.drag=.5*rho*.33*2.12*v*absV;
  const road=d.surface==='wet'?wet:d.surface==='gravel'?gravel:dry;
  const rolling=d.rolling=normal*(road.roll+.000045*absV)+8+.45*absV;

  const oldBrake=d.brake;
  d.brake=toward(oldBrake,sat(d.brakePedal),h*8);
  // The release shortcut moves a foot quickly across free travel and
  // progressively through the bite. Direct pedal input bypasses the assist.
  let rate=7;
  if(d.easing){
    rate=absV>=4?3.2:1.65;
    // On launch let the disc approach crank speed before crossing
    // the last part of the bite. The driver can override at any point.
    if(absV<4&&d.clutch<=.54){
      const biting=d.clutch>.28&&!d.locked&&Math.abs(d.slip)>130;
      rate=biting?.16:1.8;
    }
  }
  const command=d.sync>0||d.pending?1:sat(d.clutchPedal);
  d.clutch=toward(d.clutch,command,h*(command<d.clutch?rate:12));
  if(d.pending&&d.clutch>=.78)shift(d,d.pending,true);
  if(d.clutch===d.clutchPedal)d.easing=false;

  const K=d.ratio*FINAL;
  const uphill=slope*Math.sign(K)>.035;
  if(!uphill||absV>.15||s.st!=='run')d.hillHold=0;
  else if(d.brake>.2&&d.clutch>.78)d.hillHold=1.6;
  else if(d.shaftTorque*Math.sign(K)/R>Math.abs(grade)+rolling)d.hillHold=0;
  else d.hillHold=Math.max(0,d.hillHold-h);
  const brakes=Math.max(d.brake,d.hillHold>0?.34:0);
  const fs=slipRatio(d.front,v),rs=slipRatio(d.rear,v);
  const abs=d.absEnabled&&brakes>0&&absV>1.6;
  const sign=Math.sign(v);
  d.frontPressure=abs?modulate(d.frontPressure,brakes,-sign*fs/road.peak,h):brakes;
  d.rearPressure=abs?modulate(d.rearPressure,brakes,-sign*rs/road.peak,h):brakes;
  d.absActive=abs&&Math.min(d.frontPressure,d.rearPressure)<brakes-.01;

  // Only driven wheelspin in the selected direction can trigger a cut.
  // Trim the engine load on the next crank tick. While a slipping clutch
  // can still transmit flywheel energy, brake each spinning axle locally.
  if(d.tcsEnabled&&K&&!d.sync&&d.clutch<.64&&s.burn&&s.thr>.04&&
      s.rpm>1100&&v*Math.sign(K)>=-.15&&brakes<.05){
    const q=Math.sign(K)/road.peak;
    const front=fs*q,rear=rs*q,spin=Math.max(front,rear);
    d.frontTCS=toward(d.frontTCS,sat((front-.9)*2.5),h*25);
    d.rearTCS=toward(d.rearTCS,sat((rear-.9)*2.5),h*25);
    const target=1-.85*sat((spin-.82)*1.35);
    d.torqueScale=toward(d.torqueScale,target,h*(target<d.torqueScale?18:8));
  }else{
    d.torqueScale=1;d.frontTCS=d.rearTCS=0;
  }
  d.tcsActive=d.torqueScale<.995||d.frontTCS>.01||d.rearTCS>.01;

  // Front and rear axle inertia are split into mean speed (the gearbox
  // output) and differential speed. The open center divides torque equally.
  // The viscous element only opposes a front/rear speed difference.
  let mean=.5*(d.front+d.rear),diff=.5*(d.front-d.rear);
  const frontShare=clamp(.595-.54/2.645*(d.accel/G+slope),.32,.79);
  const f=tire(fs,normal*frontShare,road),r=tire(rs,normal*(1-frontShare),road);
  const visc=d.transfer=clamp(diff*(26+3*Math.abs(diff)),-370,370);
  const wheelJ=Jw, outputJ=Jo+(d.sync?0:Ji*K*K);
  const transmitted=d.shaftTorque=shaft(d,mean,h);
  mean+=h*transmitted/wheelJ;
  let output=d.outputOmega-h*transmitted/outputJ;
  mean-=h*R*(f+r)/wheelJ;
  diff-=h*((f-r)*R+2*visc)/Jdiff;
  // Solve brake and rolling resistance in axle coordinates. Clamp the
  // impulses individually so that one axle can lock while the other rolls.
  const frontMax=(rolling+normal*1.20*d.frontPressure)*frontShare+normal*.27*d.frontTCS;
  const rearMax=(rolling+normal*1.20*d.rearPressure)*(1-frontShare)+normal*.27*d.rearTCS;
  const resist=frontMax+rearMax;
  const a=wheelJ*mean/(h*R),b=Jdiff*diff/(h*R);
  const stopF=.5*(a+b),stopR=.5*(a-b);
  const cross=(Jdiff-wheelJ)/(wheelJ+Jdiff);
  let bf=clamp(stopF,-frontMax,frontMax);
  const br=clamp(stopR+cross*(stopF-bf),-rearMax,rearMax);
  bf=clamp(stopF+cross*(stopR-br),-frontMax,frontMax);
  mean-=h*R*(bf+br)/wheelJ;
  diff-=h*R*(bf-br)/Jdiff;
  if(Math.abs(mean)<1e-10)mean=0;
  if(Math.abs(diff)<1e-9)diff=0;

  // With the selector between gears the synchronizer exchanges angular
  // momentum with the output, independently of the engine and flywheel.
  const previousInput=d.inputRPM/RPM;
  let input=previousInput;
  if(d.sync){
    const impulse=(input-K*output)/(1/Ji+K*K/Jo)*Math.min(1,h/d.sync);
    output+=K*impulse/Jo;
    input-=impulse/Ji;
    d.sync=Math.max(0,d.sync-h);
  }
  const coupled=K!==0&&!d.sync;
  if(coupled)input=K*output;
  else if(!d.sync)input=toward(input,0,h*(42+.36*Math.abs(input)));

  // Integrate the unconstrained crank first. Solve for the impulse that
  // would make both clutch faces rotate together. If it exceeds the
  // clamp load, kinetic friction transfers only the available torque.
  const free=Math.max(0,omega+h*net/J);
  const slip=free-input;
  const eta=coupled?(slip*input<0?1/.91:.91):1;
  const invOut=coupled?eta*K*K/outputJ:1/Ji;
  const required=slip/(h*(1/J+invOut));
  const travel=sat((.64-d.clutch)/.57);
  const grip=travel*travel*(2-travel);
  const fade=1-.45*sat((d.clutchTemp-240)/170);
  // Protect against a missed shift where the car gathers speed with the
  // pedal down after a gear was already selected.
  d.overSpeed=coupled&&Math.abs(input)*RPM>6800&&!d.locked;
  const capacity=(d.overSpeed||d.sync)?0:grip*fade*(d.locked?292:261);
  const torque=d.torque=clamp(required,-capacity,capacity);
  d.locked=capacity>0&&Math.abs(required)<=capacity;
  if(coupled){
    output+=h*K*eta*torque/outputJ;
    input=output*K;
  }else input+=h*torque/Ji;
  let crank=Math.max(0,free-h*torque/J);
  if(crank===0&&d.locked){
    // Crank compression resists being driven backwards. The output has
    // to obey the same non-reversing constraint when the faces stick.
    input=0;
    if(coupled)output=0;
  }
  // Static contact patch and parking resistance. At a stop the brakes
  // can react driveline torque directly without tire creep on a slope.
  let next=v+h*(f+r-grade-drag)/m;
  const wheelForce=transmitted/R;
  const holding=grade*K>0&&d.locked?capacity:Math.min(45,capacity);
  const compression=coupled&&s.st==='off'&&omega<2?holding*Math.abs(K)*.91/R:0;
  // Include the residual slip velocity needed for a stationary tire to
  // hold a grade. Capture only if applied forces can maintain the stop.
  const stationary=absV<.12&&Math.abs(mean)<.5&&Math.abs(diff)<.35&&
    Math.abs(wheelForce-grade)<=resist+compression;
  if(stationary){
    mean=diff=next=0;
    // The clutch can still wind up the shaft against stopped wheels.
    // Stop the final oscillation once both sides have settled.
    if((coupled&&d.locked&&s.st==='off'&&crank<.3)||
        (Math.abs(output)<.003&&Math.abs(transmitted)<.1&&Math.abs(torque*K)<.1)){
      output=d.twist=d.flank=0;
      if(coupled){input=0;if(d.locked)crank=0}
    }
  }
  d.frontAngle+=.5*h*(d.front+mean+diff);
  d.rearAngle+=.5*h*(d.rear+mean-diff);
  d.front=mean+diff;d.rear=mean-diff;
  d.frontSlip=slipRatio(d.front,next);d.rearSlip=slipRatio(d.rear,next);
  d.frontForce=stationary?grade*.5:f;
  d.rearForce=stationary?grade*.5:r;
  d.force=d.frontForce+d.rearForce;
  d.accel+=(clamp((next-v)/h,-12,12)-d.accel)*h*16;
  d.speed=next;d.kmh=3.6*next;
  d.distance+=.5*(absV+Math.abs(next))*h;
  d.outputOmega=output;
  d.shaftRPM=output*FINAL*RPM;
  d.inputRPM=input*RPM;
  d.targetRPM=d.shaftRPM*d.ratio;
  d.slip=(crank-input)*RPM;
  d.slipPower=d.locked?0:Math.abs(torque*.5*(omega-previousInput+crank-input))*.001;
  d.slipEnergy+=h*d.slipPower;
  d.clutchTemp+=h*(d.slipPower/7.5-(d.clutchTemp-ambient)*(.00182+absV*.00024));
  d.lug=s.burn&&coupled?grip*sat((1650-s.rpm)/850)*sat((s.load-.33)/.54):0;
  return crank*RPM;
}
const api={launch,create:ambient=>reset({},ambient),reset,clutch,shift,cool,moving,step,ratio,FINAL,R};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBDrivetrain=api;
})();

;
/* FB20 stand model. One crank clock drives geometry, instrumentation and audio.
   The torque envelope and actuator responses are estimates, not ECU calibration. */
(function () {
'use strict';
const Thermal=typeof module!=='undefined'&&module.exports ? require('./thermal.js') : window.FBThermal;
const Drive=typeof module!=='undefined'&&module.exports ? require('./drivetrain.js') : window.FBDrivetrain;
const LIMIT = 6500, IDLE = 740, HZ = 1200, H = 1 / HZ;
const RPM_PER_RAD_S = 30 / Math.PI, DEG = Math.PI / 180;
const CY = [{n: 1, fire: 0}, {n: 3, fire: 180}, {n: 2, fire: 360}, {n: 4, fire: 540}];
const GEARS = {ring: 132, pinion: 10, crank: 17, cam: 34};
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const sat = x => clamp(x, 0, 1);
const lag = (x, goal, rate) => x + (goal - x) * (1 - Math.exp(-H * rate));

/* Estimated mount properties about the crank axis. The block's roll inertia
   (kg·m²), stiffness (N·m/rad) and damping (N·m·s/rad) give an 8.8 Hz mode.
   This small-angle displacement does not feed back into the crank clock. */
const ROLL_INERTIA = 5.4, ROLL_STIFFNESS = 16500, ROLL_DAMPING = 240;

/* Brake torque in N·m at full charge. The two rating anchors are 197 N·m at
   4,200 rpm and 110 kW at 6,200 rpm. Intermediate points are interpolated. */
const TQ = [[0, 120], [1000, 150], [2000, 172], [3000, 184], [4000, 195],
  [4200, 197], [5000, 190], [5500, 184], [6000, 174],
  [6200, 110 * 30000 / Math.PI / 6200], [6500, 159], [7000, 140]];
function torque(r) {
  for (let i = 1; i < TQ.length; i++) {
    const [x, a] = TQ[i - 1], [y, b] = TQ[i];
    if (r <= y) return a + (b - a) * sat((r - x) / (y - x));
  }
  return TQ[TQ.length - 1][1];
}

/* Both phasers use positive cam degrees. Advancing the intake opens it
   earlier, retarding the exhaust opens it later, all on a 720° crank cycle. */
function valveEvents(s) {
  return {inO: 340 - 2 * (s.avcs || 0), inD: 250, exO: 130 + 2 * (s.exAvcs || 0), exD: 250};
}

/* Approximate warm engine. Pressures in kPa absolute. The pumping work per
   four-stroke cycle is pressure drop times displacement, spread over 4π rad. */
const AMBIENT = 101.3, WOT = 98, FLOOR = 18, VOLUME = 0.001995;
const friction = r => 10.5 + 0.00245 * r + 2.2e-7 * r * r;
const pumping = map => Math.max(0, WOT - map) * 1000 * VOLUME / (4 * Math.PI);
const CHARGE_FLOOR=11, CHARGE_SPAN=WOT-CHARGE_FLOOR;
const charge = map => Math.pow(sat((map-CHARGE_FLOOR)/CHARGE_SPAN),1.3);

/* Approximate effective opening of an 82° butterfly. Balance throttle flow
   against cylinder demand and let the plenum fill toward this equilibrium. */
const FULL = 82 * DEG, AREA_SCALE = 1 - Math.cos(FULL);
const demand = r => 0.32 * Math.max(220, r) / LIMIT;
function manifold(r, area) {
  const d = demand(r);
  return FLOOR + (WOT - FLOOR) * area * Math.sqrt((1 + d * d) / (area * area + d * d));
}

/* Invert the free-running torque balance for the pedal presets and the
   electronic throttle's transient response. Neither directly sets RPM. */
function balancedPlate(r,extra=0,efficiency=1) {
  // Solve for normalized manifold pressure with four Newton iterations.
  // The derivative is strictly positive over the operating range. This
  // runs at idle-control rate, so evaluate the torque curve only once.
  const loss=friction(r),gross=efficiency*(torque(r)+loss);
  const pump=pumping(CHARGE_FLOOR);
  let x=.35;
  for(let j=0;j<4;j++){
    const factor=gross*x**.3;
    x-=(x*(factor+pump)-pump-loss-extra)/(1.3*factor+pump);
  }
  const z=sat((CHARGE_FLOOR+x*CHARGE_SPAN-FLOOR)/(WOT-FLOOR)),d=demand(r);
  const area = z * d / Math.sqrt(1 + d * d - z * z);
  return Math.acos(1 - area * AREA_SCALE) / FULL;
}
const IDLE_PLATE = balancedPlate(IDLE);
const PEDAL_EXP = 1.65;
const trim = Array.from({length: LIMIT / 100 + 1}, (_, i) => balancedPlate(100 * i));
function throttlePlate(pedal, rpm, flare, dyno, thermal) {
  const idle=thermal.idlePlate+flare*thermal.flarePlate;
  // A warm-up schedule acts on idle air only, fading as the pedal opens.
  // Near cold idle a small pedal movement must add air before tapering
  // off the warm-up bypass. Keep the calibrated curve above idle.
  const nearIdle=sat((thermal.idleTarget+650-rpm)/550),travel=sat(pedal*5);
  const blend=travel+(sat(pedal*pedal*12)-travel)*nearIdle;
  const base=idle+(IDLE_PLATE-idle)*blend;
  const request=clamp(base+(1-base)*Math.pow(pedal,PEDAL_EXP),.02,1);
  if (dyno) return request;
  /* In neutral, open farther while the engine speeds up, then settle to
     the small opening needed to overcome its internal losses. */
  const a = clamp(rpm, IDLE, LIMIT) / 100, i = Math.min(Math.floor(a), trim.length - 2);
  const steady = trim[i] + (a - i) * (trim[i + 1] - trim[i]);
  return clamp(request + 2.6 * (request - steady) * sat(pedal * 7) * (1 - request), IDLE_PLATE, 1);
}
function throttleForRPM(r) {
  if (r <= IDLE) return 0;
  if (r >= LIMIT) return 1;
  return Math.pow(sat((balancedPlate(r) - IDLE_PLATE) / (1 - IDLE_PLATE)), 1 / PEDAL_EXP);
}

/* The same event repeats every 180° in firing order. Intersect the moving
   event angle with the crank's path over a tick, including changes in cam
   phase and spark advance. Offsets are relative to a cylinder's firing TDC. */
function crossing(s, type, a0, off0, off1, rpm0) {
  const x = a0 - off0, y = s.angle - off1;
  const n = Math.floor(y / 180);
  if (n <= Math.floor(x / 180)) return;
  const f = (180 * n - x) / (y - x);
  s.events.push({
    time: s.time - (1 - f) * H, angle: a0 + (s.angle - a0) * f,
    type, cyl: CY[n & 3].n, rpm: rpm0 + (s.rpm - rpm0) * f,
    load: s.load, thr: s.plate, burn: s.burn, crank: s.st === 'crank',
    on: s.st === 'run', cut: s.cut, fcut: s.fcut
  });
}
function schedule(s, a0, rpm0, was, adv0, pressure) {
  if (s.angle <= a0) return;
  const now = valveEvents(s);
  crossing(s, 'spark', a0, -adv0, -s.adv, rpm0);
  const count=s.events.length;
  crossing(s, 'fire', a0, 0, 0, rpm0);
  if(pressure && s.burn && s.events.length>count)pressure.acousticPulse(s,s.events[count]);
  crossing(s, 'evo', a0, was.exO, now.exO, rpm0);
  crossing(s, 'evc', a0, was.exO + was.exD, now.exO + now.exD, rpm0);
  crossing(s, 'inj', a0, 220, 220, rpm0);
  crossing(s, 'ivo', a0, was.inO, now.inO, rpm0);
  crossing(s, 'ivc', a0, was.inO + was.inD, now.inO + now.inD, rpm0);
}

function create(pressure,options) {
  const thermal=Thermal.create(options),drive=Drive.create(thermal.ambient);
  let sub=0,fuel=0,work=0,frictionHeat=0;
  let ticks = 0, remainder = 0, unloading = false, rollRate = 0, pitchRate = 0;
  const s = {
    thermal,drive, accessoryNm:0, st: 'off', stT: 0, rpm: 0, angle: 0, roll: 0, pitch: 0, time: 0, events: [],
    mode: 'free', targetRPM: 4200, thr: 0, thS: 0, plate: 0,
    cut: false, fcut: false, burn: false, flare: 0, map: AMBIENT,
    grossNm: 0, frictionNm: 0, dragNm: 0, brakeNm: 0, nm: 0, kw: 0, ps: 0,
    adv: 0, avcs: 0, exAvcs: 0, load: 0, limit: LIMIT
  };

  function controls(dt){
    const t=thermal;
    Thermal.control(t,s,dt);
    if(s.st!=='run')return;
    const rpm=t.idleTarget,err=rpm-s.rpm;
    const extra=t.accessoryNm+t.oilDrag*(1+.38*rpm/LIMIT);
    // Feed-forward idle air compensates drag and late ignition. The slow
    // integrator corrects residual error only near idle, with anti-windup.
    const near=s.thS<.015&&s.stT>1.2&&Math.abs(err)<350&&!s.fcut;
    t.feedback=near?clamp(t.feedback+dt*err*.000007,-.006,.006):t.feedback*Math.exp(-dt*5);
    t.idlePlate=balancedPlate(rpm,extra,t.efficiency)+
      (near?clamp(err*.000014,-.004,.004):0)+t.feedback;
    t.flarePlate=s.flare>0?balancedPlate(rpm+810+250*t.cold,extra,t.efficiency)-t.idlePlate:0;
  }
  function flush(){
    if(!sub)return;
    const dt=sub*H;
    Thermal.advance(thermal,dt,s,fuel,work,frictionHeat);
    controls(dt);
    sub=fuel=work=frictionHeat=0;
  }
  s.rolling=()=>s.mode==='drive'&&Drive.moving(drive);
  s.parked=()=>s.mode!=='drive'||!(drive.speed||drive.front||drive.rear);
  s.shift=gear=>s.mode==='drive'&&Drive.shift(drive,gear);
  s.clutch=(value,ease=false)=>Drive.clutch(drive,value,ease);
  s.configureDrive=(options)=>{
    if(s.mode!=='drive')return;
    const {surface,assist,absEnabled,tcsEnabled,grade,payload}=options;
    if(surface==='dry'||surface==='wet'||surface==='gravel')drive.surface=surface;
    if(typeof assist==='boolean'){
      drive.assist=assist;
      // Turning assistance off mid-launch leaves the pedal under the foot.
      if(!assist&&drive.easing)Drive.clutch(drive,drive.clutch,false);
    }
    if(typeof absEnabled==='boolean')drive.absEnabled=absEnabled;
    if(typeof tcsEnabled==='boolean')drive.tcsEnabled=tcsEnabled;
    if(Number.isFinite(grade))drive.grade=clamp(grade,-15,15);
    if(Number.isFinite(payload))drive.payload=clamp(payload,0,350);
    drive.mass=1395+drive.payload;
    drive.launchThrottle=Drive.launch(drive);
  };
  s.resetDrive=()=>{
    s.pitch=pitchRate=0;
    Drive.reset(drive,thermal.ambient);
    s.thr=s.thS=0;
  };
  s.resetThermal=(kind,ambient=thermal.ambient)=>{
    if(!s.parked()||s.st!=='off'||s.rpm>0||!['cold','warm'].includes(kind))return false;
    sub=fuel=work=frictionHeat=0;
    Thermal.reset(thermal,kind,ambient);
    if(s.mode==='drive')s.resetDrive();
    s.map=AMBIENT;s.avcs=s.exAvcs=s.load=s.accessoryNm=0;
    return true;
  };
  s.cool=seconds=>{
    if(!s.parked()||s.st!=='off'||s.rpm>0||!Number.isFinite(seconds)||seconds<=0)return false;
    flush();
    if(s.mode==='drive')Drive.cool(drive,thermal.ambient,seconds);
    // No shaft ticks or sound packets during a soak. A 1 s maximum step
    // resolves block/coolant heat exchange even for the ten-minute button.
    for(let remaining=seconds;remaining>0;){
      const dt=Math.min(1,remaining);
      Thermal.advance(thermal,dt,s,0,0,0);controls(dt);
      remaining-=dt;
    }
    return true;
  };
  s.selectMode = mode => {
    if (mode !== 'free' && mode !== 'dyno' && mode !== 'drive') throw new RangeError('Unknown stand mode');
    if (mode === s.mode) return;
    // Retain the absorber while the throttle closes and the manifold empties.
    // Releasing the brake first would turn stored charge into a spurious rev flare.
    unloading = s.mode === 'dyno' && s.brakeNm > 0 && s.st === 'run';
    if(mode==='drive'||s.mode==='drive')s.resetDrive();
    s.thr = 0;
    s.mode = mode;
  };
  s.stop = () => {
    flush();Thermal.stop(thermal);s.accessoryNm=0;
    unloading = false;
    s.st = 'off'; s.stT = 0; s.cut = s.fcut = s.burn = false;
    s.flare = s.adv = s.grossNm = s.brakeNm = s.nm = s.kw = s.ps = 0;
  };
  s.halt = () => {
    /* Enter service with the crank still at its current angle. The time
       and angle remain continuous across hand rotation and reassembly. */
    s.stop(); s.events = []; s.map = AMBIENT;
    s.rpm = s.thr = s.thS = s.plate = s.load = s.avcs = s.exAvcs = 0;
    s.frictionNm = s.dragNm = 0;
    s.roll = rollRate = 0;
    if(s.mode==='drive')s.resetDrive();
    thermal.oilBar=thermal.fan=thermal.vapor=thermal.exhaustFlow=0;
  };
  s.start = () => {
    if(s.st!=='off'||s.rpm>5)return false;
    if(s.mode==='drive'&&Math.min(drive.clutch,drive.clutchPedal)<.85)return false;
    drive.stalled=false;
    flush();Thermal.start(thermal,s.angle);
    s.st = 'crank'; s.stT = 0; s.adv = 5;controls(0);return true;
  };
  s.idle = () => {
    s.stop(); s.events = []; s.st = 'run'; s.burn = true; s.rpm = IDLE; s.stT = 2;
    s.roll = rollRate = 0;
    s.plate = IDLE_PLATE; s.thS = 0; s.avcs = s.exAvcs = 0; s.adv = 10;
    s.map = manifold(IDLE, (1 - Math.cos(FULL * s.plate)) / AREA_SCALE);
    s.load = charge(s.map);
    s.frictionNm = friction(IDLE);
    s.dragNm = s.grossNm = s.frictionNm + pumping(s.map);
    controls(0);
  };

  function tick() {
    const r = s.rpm, a0 = s.angle, adv0 = s.adv, was = valveEvents(s);
    s.time = ++ticks / HZ;
    s.stT += H;
    s.thS = lag(s.thS, sat(s.thr), s.thr>s.thS ? 32 : 16);
    const t=thermal,driving=s.mode==='drive';
    if(driving&&s.st==='crank'&&drive.clutch<.78)s.stop();
    if(s.st==='crank'){
      t.cranked=s.angle-t.startAngle;
      t.startProgress=sat(t.cranked/(t.catchAngle-t.startAngle));
      // The first combustible compression must be reached by the real crank.
      if(r>50&&a0>=t.catchAngle-12){
        t.lastStart=s.stT;t.startProgress=1;
        s.st='run';s.stT=0;s.flare=1;
        s.load=charge(s.map);s.burn=true;controls(0);
      }
    }
    const run=s.st==='run',crank=s.st==='crank',dyno=s.mode==='dyno';
    // A short initial pedal travel opens the electronic throttle more
    // quickly in the car than on the dyno, easing low-speed modulation.
    const pedal=driving?s.thS*(1+.22*(1-s.thS)):s.thS;
    s.plate=run?throttlePlate(pedal,r,s.flare,dyno||driving,t):s.thS;
    // Close the butterfly during a mechanically driven overrun.
    if(driving&&run&&r>LIMIT&&s.cut)s.plate=Math.min(s.plate,.045);
    if(s.flare)s.flare=s.flare<1e-7?0:lag(s.flare,0,1.65-.4*t.cold);
    const area = (1 - Math.cos(s.plate * FULL)) / AREA_SCALE;
    const spinning = run || r > 80;
    const targetMap = crank ? 78 : spinning ? manifold(r, area) : AMBIENT;
    s.map = lag(s.map, targetMap, crank ? 5 : spinning ? 6 + 0.003 * r + 28 * area : 2.8);
    // Traction control scales the firing charge. Share the intervention
    // with fuel delivery, combustion pressure, heat and acoustic events.
    s.load = run ? charge(s.map)*(driving?drive.torqueScale:1) : 0;

    /* Single ECU decision for the shaft, pressure trace, visuals and sound. */
    s.cut = run && (r >= LIMIT || (s.cut && r > LIMIT - 110));
    const beforeBurn=s.burn;
    s.fcut = run && (s.fcut ? r > Math.max(1250,t.idleTarget+260) && s.thS < .035 :
      r > Math.max(1700,t.idleTarget+550) && s.thS < .015 && s.stT > 1);
    s.burn = run && !s.cut && !s.fcut;
    if(s.burn!==beforeBurn)controls(0);
    s.adv = run ? clamp(12 + 24 * sat((r - 800) / 3200) - 11 * s.load-t.retard, -6, 40) : crank ? 5 : 0;
    const band = run ? sat((r - 1000) / 1800) * (1 - 0.7 * sat((r - 4500) / 2000)) : 0;
    const hydraulic=clamp(t.oilBar/1.25,.06,1)/(1+.15*t.oilDrag);
    s.avcs = lag(s.avcs, 18 * band * (0.3 + 0.7 * s.load), 4*hydraulic);
    s.exAvcs = lag(s.exAvcs, 4 * band * (1 - 0.5 * s.load), 3.5*hydraulic);

    /* Full-charge data already include mechanical losses. Restore those
       before scaling by charge, then subtract actual friction and pumping. */
    const baseFriction=friction(r);
    s.frictionNm=r>0||crank||run?baseFriction+t.oilDrag*(1+.38*r/LIMIT):0;
    s.accessoryNm=run?t.accessoryNm:0;
    s.dragNm=s.frictionNm+s.accessoryNm+(r>0||crank||run?pumping(s.map):0);
    const phase=2*a0*DEG;
    // Repeatable cycle variation from mixture preparation at cold idle.
    // Smooth unequal impulses, without adding or deleting crank events.
    const uneven=t.cold&&r<2600?
      t.cold*(.019*Math.sin(.25*phase+.4)+.012*Math.sin(.703*phase))*sat((2600-r)/1200):0;
    const mixture=1-.45*Math.max(0,Math.abs((t.lambda||1)-1)-.16);
    s.grossNm=s.burn?(torque(r)+baseFriction)*s.load*t.efficiency*mixture*(1+uneven):0;
    // Combustion becomes unstable below sustainable idle.
    if(driving&&run&&s.stT>.38&&r<620)s.grossNm*=sat((r-210)/410);
    s.nm = run ? s.grossNm - s.dragNm : 0;

    /* The virtual absorber can hold speed or slow the engine but cannot
       drive it. Free revving and cranking use only the engine's inertia. */
    const target = clamp(s.targetRPM, IDLE, LIMIT);
    s.brakeNm = dyno && run && target < LIMIT ? clamp(s.nm + 1.2 * (r - target), 0, 300) : 0;
    if (unloading && (s.nm <= 0 || s.thr > 0)) unloading = false;
    if (unloading) s.brakeNm = s.nm;
    const inertia = 0.185 + (dyno && run ? 0.055 : 0); // kg·m²
    let net=s.nm-s.brakeNm;
    if(crank)net=t.starterTorque*sat(1-r/t.starterFree)-s.dragNm+(20-4*t.cold)*Math.sin(phase);
    else if(!run)net=-s.dragNm;
    else if(s.burn)net+=(.65+.09*t.cold)*s.grossNm*sat((1400+580*t.cold-r)/(660+190*t.cold))*Math.sin(phase);
    if(driving){
      // Stronger cylinder-to-cylinder variation under high load at low rpm.
      if(s.burn)net+=drive.lug*s.grossNm*(.17*Math.sin(phase)+.07*Math.sin(phase*.25));
      s.rpm=Drive.step(drive,s,H,net,inertia);
    }else s.rpm = Math.max(0, r + net * H * RPM_PER_RAD_S / inertia);
    s.angle += (r + s.rpm) * 3 * H;

    // Housing reaction opposes positive crank rotation (+Z). The block
    // carries torque used to accelerate the shaft AND torque sent to the
    // external absorber, even when the dyno holds the shaft at constant RPM.
    const reaction = -inertia * (s.rpm - r) / (H * RPM_PER_RAD_S) - s.brakeNm - (driving?drive.torque:0);
    rollRate += (reaction - ROLL_STIFFNESS * s.roll - ROLL_DAMPING * rollRate) * H / ROLL_INERTIA;
    s.roll += rollRate * H; // radians, semi-implicit Euler at the crank tick
    if (!s.rpm && Math.abs(s.roll) < 1e-8 && Math.abs(rollRate) < 1e-7) s.roll = rollRate = 0;

    if(driving){
      // Separate fore/aft rocking about the transverse mount axis. Assume
      // a 155 kg assembly with its centre 0.13 m above the support line.
      // The mount pair is a damped spring driven by chassis acceleration.
      pitchRate+=(20.15*drive.accel-14200*s.pitch-285*pitchRate)*H/8.6;
      s.pitch+=H*pitchRate;
      if(!drive.speed&&Math.abs(s.pitch)<1e-8&&Math.abs(pitchRate)<1e-7)s.pitch=pitchRate=0;
    }
    s.kw = s.nm * s.rpm * Math.PI / 30000;
    s.ps = s.kw / 0.73549875;
    schedule(s, a0, r, was, adv0, pressure);
    // Sum delivered fuel and work at the shaft clock, including limiter cuts.
    // Keep expensive thermal and ECU math off the 1,200 Hz hot path.
    const delivered=t.feed*H,evap=Math.min(t.film,t.evaporated*H);
    t.film+=delivered*t.filmFraction-evap;
    t.fuelLitres+=delivered/Thermal.DENSITY;
    if(driving){
      drive.fuel+=delivered/Thermal.DENSITY;
      drive.avg=drive.distance>=100?100000*drive.fuel/drive.distance:null;
    }
    if(s.burn)fuel+=delivered*(1-t.filmFraction)+evap;
    const radians=(s.angle-a0)*DEG;
    work+=s.grossNm*radians*.001;
    frictionHeat+=s.frictionNm*radians*.001;
    if(++sub===24)flush();
    if(driving&&run&&(s.rpm<55||(s.rpm<345&&s.stT>.38))){
      s.stop();drive.stalled=true;
    }
  }

  /* The caller supplies elapsed simulation seconds. Wall-clock time never
     changes ignition or crank position. Keep fractional ticks across calls. */
  s.step = (dt, t) => {
    s.events = [];
    if (!Number.isFinite(dt) || dt <= 0) return s;
    remainder += dt * HZ;
    const count = Math.floor(remainder + 1e-9);
    remainder -= count;
    for (let i = 0; i < count; i++) tick();
    s.events.sort((a, b) => a.time - b.time);
    return s;
  };
  return s;
}
const api = {create, torque, throttleForRPM, valveEvents, CY, GEARS, LIMIT, IDLE, HZ};
if (typeof window !== 'undefined') window.FBSim = api;
if (typeof module !== 'undefined') module.exports = api;
})();

;
/* One-degree cylinder pressure preview. The crankshaft model is authoritative.
   Integrate the motored and heat-release terms independently, then scale the
   heat input so the area of the p-V loop agrees with the net indicated work. */
(function(){
'use strict';
const area=Math.PI/4*.084**2, radius=.045, rod=.1305, displacement=area*2*radius;
const clearance=displacement/9.5, V=new Float64Array(721);
for(let i=0;i<=720;i++){
  const t=(i-360)*Math.PI/180;
  V[i]=clearance+area*(radius*(1-Math.cos(t))+rod-Math.sqrt(rod**2-(radius*Math.sin(t))**2));
}
const burnDuration=(load,cold)=>56+16*(1-load)+5*cold;
function fraction(elapsed,load,cold=0){
  return elapsed<=0?0:1-Math.exp(-5*(elapsed/burnDuration(load,cold))**3);
}
// Brightest during the fastest heat release. A steady motoring cycle stays dark.
function glow(s,ageDegrees){
  if(!s.burn||ageDegrees<0||ageDegrees>100)return 0;
  return Math.min(1,(fraction(ageDegrees+2,s.load,s.thermal?.cold)-fraction(ageDegrees-2,s.load,s.thermal?.cold))*7);
}
// The inspection crank turns at 1/40 speed while the ignition map still
// changes in real time. Find the latest firing angle, even on a long frame.
// Once a plug fires, a timing adjustment cannot undo or repeat that spark.
function inspectionSpark(angle,advance,sparkAt){
  let latest=-Infinity,current=0;
  for(const {n,fire} of FBSim.CY){
    const phase=fire-advance;
    const candidate=phase+720*Math.floor((angle-phase)/720);
    // The timing map spans less than half a 720° cycle.
    if(candidate-sparkAt[n]>360)sparkAt[n]=candidate;
    if(sparkAt[n]>latest){latest=sparkAt[n];current=n}
  }
  return current;
}
function create(){
  const base=new Float64Array(721),heat=new Float64Array(721),p=new Float32Array(721);
  function compute(s){
    const ev=FBSim.valveEvents(s),ivc=ev.inO+ev.inD-720,evo=ev.exO;
    const pin=s.map*1000,pex=101300,gamma=1.32;
    if(s.st==='off'&&s.rpm<1){
      p.fill(0);
      return {p,ivc,evo,burn:false,stopped:true,peak:0,peakAt:0,imep:0,indicated:0};
    }
    let w0=0,w1=0;
    for(let i=0;i<=720;i++){
      const t=i-360;
      if(t<=ivc){base[i]=pin;heat[i]=0}
      else if(t<=evo){
        const ratio=(V[i-1]/V[i])**gamma;
        base[i]=base[i-1]*ratio;
        heat[i]=heat[i-1]*ratio+(gamma-1)*(fraction(t+s.adv,s.load,s.thermal?.cold)-fraction(t-1+s.adv,s.load,s.thermal?.cold))/V[i];
      }else{
        const fade=Math.exp(-1/16);
        base[i]=pex+(base[i-1]-pex)*fade;heat[i]=heat[i-1]*fade;
        // A gradual transfer during valve overlap avoids a discontinuity at the plot seam.
        if(t>ev.inO){
          const mix=(t-ev.inO)/(360-ev.inO);
          base[i]+=mix*(pin-base[i]);heat[i]*=1-mix;
        }
      }
      if(i){
        const dv=(V[i]-V[i-1])*.5;
        w0+=(base[i]+base[i-1])*dv;
        w1+=(heat[i]+heat[i-1])*dv;
      }
    }
    // Four identical cylinders, 4π radians per complete cycle.
    const q=s.burn&&w1>0?Math.max(0,((s.nm+s.frictionNm+(s.accessoryNm||0))*Math.PI-w0)/w1):0;
    let peak=0,peakAt=0;
    for(let i=0;i<=720;i++){
      p[i]=(base[i]+heat[i]*q)*1e-5;
      if(p[i]>peak){peak=p[i];peakAt=i-360}
    }
    const work=w0+w1*q;
    return {p,peak,peakAt,imep:work/displacement/1e5,indicated:work/Math.PI,ivc,evo,burn:s.burn,stopped:false};
  }
  // Sample the closed part of the same p-V loop once per permitted fire.
  // The final whole degree precedes the exhaust valve's opening ramp.
  function acousticPulse(s,event){
    const curve=compute(s);
    let rise=0;
    for(let i=325;i<=425;i++)rise=Math.max(rise,p[i]-p[i-1]);
    event.rise=rise;                     // bar per crank degree
    event.peakAt=curve.peakAt;           // degrees after firing TDC
    event.releaseBar=p[360+Math.floor(curve.evo)];
  }
  return {compute,p,acousticPulse};
}
window.FBCycle={create,glow,inspectionSpark};
})();

;
/* FB20 head casting. One unit is 10 mm. Illustrative port sections and wall
   thicknesses, registered to the bore, valve, plug and manifold hard points. */
(function () {
'use strict';
const T = THREE, K = FBK, PI = Math.PI, tau = 2 * PI;
// FB20 included valve angle 27°, cam spacing 104 mm. The height of the
// chamber roof and the lateral position of the cam carrier are estimates.
const layout=Object.freeze({VA:13.5*PI/180,VHX:22.1476,VY:1.85,VZ:1.6,HX:32.25,CAMY:5.2});
const N = K.detail < .75 ? 16 : 32;
const ring = (n, point) => Array.from({length:n}, (_,j) => point(tau * j / n, j));

// Join matching cross sections without end caps. The valve guide window and
// splitter edges are part of the surface, not patches over a blocked passage.
function loft(rows, closed = true, omit) {
  const g = new T.BufferGeometry(), pos = [], index = [], n = rows[0].length;
  for (let i = 0; i < rows.length; i++) {
    for (const p of rows[i]) pos.push(...p);
    if (!i) continue;
    for (let j = 0; j < n - (closed ? 0 : 1); j++) {
      if (omit && omit(i - 1, j)) continue;
      const a = (i - 1) * n + j, b = (i - 1) * n + (j + 1) % n;
      index.push(a, b, a + n, b, b + n, a + n);
    }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index); g.computeVertexNormals();
  return g;
}

// Upper half of the intake runner's rounded rectangle, or the header circle.
// Traverse across X from the deck side to the cam side. Mirror in Z below.
function flange(s, t) {
  if (s < 0) return [-1.02 * Math.cos(t), 1.02 * Math.sin(t)];
  if (t <= 0 || t >= PI) return [t <= 0 ? -1.1 : 1.1, 0];
  if (Math.abs(t - PI / 2) < 1e-6) return [0, 1.5];
  return [-Math.sign(Math.cos(t)) * .2 - .9 * Math.cos(t), .6 + .9 * Math.sin(t)];
}

function build({a, b, cs, A, DECK, BL, VA, VHX, VY, VZ}) {
  const co = Math.cos(VA), si = Math.sin(VA), fx = DECK + 4.6;
  const X = x => b * x, half = N * 3 / 4;
  A.ports = A.ports || {};
  const bolts = b > 0 ? [-13.675,-2.825,8.025] : [-8.025,2.825,13.675];
  const wall = 6.84, edge = 7.20;
  function deck(w, h, bore) {
    const sh = K.rrect(w, h, 1.05);
    for (const c of cs) {
      sh.holes.push(K.circ(bore,-c.z,0));
      for (const deg of [35,90,145,215,270,325]) {
        const t = deg * PI / 180;
        sh.holes.push(K.circ(.38, -c.z + 5.2 * Math.cos(t), 5.2 * Math.sin(t)));
      }
    }
    for (const z of bolts) for (const s of [1,-1]) sh.holes.push(K.circ(.48,-z,s*5.35));
    return sh;
  }
  // Preserve at least 24 segments around the bore at reduced detail so
  // polygon chords never clip the raised piston crown at top dead centre.
  const minCurve = Math.ceil(12 / K.detail);
  a(K.ext(deck(BL,13.8,4.26),X(DECK),X(DECK+.12),'x',0,1,minCurve),'gasket');
  a(K.ext(deck(BL,14.4,4.20),X(DECK+.12),X(DECK+.29),'x',0,1,Math.max(14,minCurve)),'mach');
  for (const c of cs) {
    a(K.xf(K.torus(4.31,.058,'x',48,6),[X(DECK+.06),0,c.z]),'steel');
    A.ports[c.n] = {in:[],ex:[]};
  }
  // Cast outer walls. Punch the *same* aperture through the flange, pad
  // and exterior wall so the open head can be inspected from either end.
  const start = DECK + .29, end = DECK + 9.62;
  for (const s of [1,-1]) {
    const top = K.rrect(end - start,BL,.43,X((start+end)/2),0);
    for (const c of cs) {
      const hole = () => s > 0 ? K.rrHole(2.24,3.04,.92,X(fx),-c.z) : K.circ(1.04,X(fx),-c.z);
      top.holes.push(hole());
      const boss = K.hole(K.rrect(4.45,5.15,.56,X(fx),-c.z),hole());
      const face = K.hole(K.rrect(3.8,4.62,.5,X(fx),-c.z),hole());
      for (const dz of [-1,1]) {
        const z = c.z + dz * (s>0 ? 1.85 : 1.75);
        face.holes.push(K.circ(.205,X(fx),-z));
        boss.holes.push(K.circ(.205,X(fx),-z));
        top.holes.push(K.circ(.205,X(fx),-z));
        a(K.place(K.rib(5.5,.63,.36,.16),[X(DECK+4.95),s*7.17,c.z+dz*3.3],[0,s,0],[1,0,0]),'cast');
      }
      a(K.ext(boss,s*7.18,s*7.55,'y',.04,1,9),'cast');
      a(K.ext(face,s*7.55,s*7.85,'y',.035,1,10),'mach');
      port(c,s);
    }
    a(K.ext(top,s*wall,s*edge,'y',.06,1,10),'cast');
    a(K.place(K.rib(BL-2.6,.68,.4,.16),[X(DECK+1.95),s*7.17,0],[0,s,0],[0,0,1]),'cast');
    // Shallow tilted carrier floor under the spring seats. Its local X axis
    // is the valve axis. The upper wall leaves the rocker gallery open.
    const floor = K.rrect(BL-1.05,4.54,.24,0,s*.61);
    for (const c of cs) for (const side of [-1,1]) floor.holes.push(K.circ(.495,-c.z-side*VZ,0));
    const tray = K.ext(floor,X(3.24),X(3.35),'x',.01,1,10);
    a(tray.rotateZ(b*s*VA).translate(X(VHX),s*VY,0),'cast');
    // Perimeter webs connect the tray to the cover rail between the ports.
    for (const z of [cs[0].z-3.65, (cs[0].z+cs[1].z)/2,cs[1].z+3.65]) {
      a(K.xf(K.cbox(1.45,1.65,.44,.07),[X(DECK+4.04),s*5.87,z]),'cast');
    }
    const cap = K.rrect(end-start,13.35,.46,X((start+end)/2),0);
    a(K.ext(cap,s*(BL/2-.54),s*BL/2,'z',.05,1,8),'cast');
  }
  for (const z of bolts) for (const s of [1,-1]) {
    const pillar = K.lathe([[.48,0],[.73,0],[.62,2.86],[.73,3.02],[.73,3.22],[.48,3.22],[.48,0]],20,'x');
    if (b < 0) pillar.rotateY(PI);
    a(pillar.translate(X(start),s*5.35,z),'cast');
    a(K.xf(K.hex(.61,.29,'x'),[X(start+3.365),s*5.35,z]),'bolt');
  }
  for (const c of cs) {
    // Open plug well, threaded nose and the transition into the chamber.
    const tube = K.lathe([[.637,1.75],[.86,1.75],[.86,3.2],[1.11,3.35],[1.11,9.46],
      [1.02,9.55],[.922,9.55],[.922,3.38],[.637,3.25],[.637,1.75]],30,'x');
    if (b < 0) tube.rotateY(PI);
    a(tube.translate(X(DECK),0,c.z),'cast');
    for (const s of [1,-1]) chamber(c,s);
  }

  // Pent-roof halves tilted normal to the matching valves. Triangulate in
  // the deck projection with two seat holes and a central half plug hole.
  function chamber(c,s) {
    const roof = y => VHX + (.04 + (VY-y)*si) / co;
    const seatOD = s>0 ? 1.56 : 1.36;
    const arc = (r,n) => Array.from({length:n+1},(_,j)=>[r*Math.cos(PI*j/n),r*Math.sin(PI*j/n)]);
    const outer = arc(4.055,N), spark = arc(.637,N/2);
    const shape = K.poly(outer.concat(spark.slice().reverse()));
    for (const side of [-1,1]) {
      const hole = ring(N,t => [side*VZ+seatOD*Math.cos(t),VY+.04*si+co*seatOD*Math.sin(t)]);
      shape.holes.push(K.poly(hole));
    }
    const g = new T.ShapeGeometry(shape,1), p = g.attributes.position;
    for (let i=0;i<p.count;i++) {
      const y = p.getY(i), z = p.getX(i);
      p.setXYZ(i,X(roof(y)),s*y,c.z+z);
    }
    g.computeVertexNormals(); a(g,'carbon');
    a(loft([
      outer.map(([z,y])=>[X(roof(y)),s*y,c.z+z]),
      arc(4.16,N).map(([z,y])=>[X(DECK+.48),s*y,c.z+z]),
      arc(4.20,N).map(([z,y])=>[X(start),s*y,c.z+z])
    ],false),'cast');
    a(loft([spark.map(([z,y])=>[X(roof(y)),s*y,c.z+z]),
      spark.map(([z,y])=>[X(DECK+1.75),s*y,c.z+z])],false),'mach');
  }

  function port(c,s) {
    const key = s>0 ? 'in' : 'ex', mat = s>0 ? 'portIn' : 'portEx';
    const path = A.ports[c.n][key];
    const R = 1.34, u0 = .64, elbow = PI/2 - VA, rad = s>0 ? .98 : .87;
    const world = (x,y,z) => [X(x),s*y,c.z+z];
    const local = (u,v,z) => world(VHX+u*co-v*si,VY+u*si+v*co,z);
    for (const side of [-1,1]) {
      const z = side * VZ;
      const axial = (profile,material) => {
        // Match the moving valve's lathe facets at both detail settings.
        const g = K.alignY(K.lathe(profile,28),new T.Vector3(b*co,s*si,0));
        a(g.translate(...local(0,0,z)),material);
      };
      const r = s>0 ? 1.50 : 1.25, od = s>0 ? 1.56 : 1.36;
      // Seat insert: relief, contact taper and smaller throat into the bowl.
      axial([[r+.012,.04],[od,.04],[od,.49],[r-.25,.49],[r-.23,.38],
        [r-.12,.26],[r,.12],[r+.012,.04]],'oilSteel');
      axial([[.30,1.86],[.365,1.86],[.45,2.04],[.45,3.98],[.49,4.03],
        [.49,4.11],[.30,4.11],[.30,1.86]],'bronze');
      axial([[.30,3.93],[.555,3.93],[.555,4.21],[.435,4.36],[.30,4.36],[.30,3.93]],'seal');
      axial([[.484,3.16],[.57,3.16],[.57,3.34],[.484,3.34],[.484,3.16]],'mach');

      // Circular throat turns away from the stem, then changes into a D at
      // the knife edge of the splitter. Each half has its own genuine exit.
      const rows = [], polar = (f) => ring(N,t => f(t-PI/4));
      rows.push(polar(t=>local(.49,(r-.25)*Math.cos(t),z+side*(r-.25)*Math.sin(t))));
      for (let i=0;i<=8;i++) {
        const d = elbow*i/8, radius = rad + (r-.30-rad)*Math.max(0,1-i/3);
        rows.push(polar(t => {
          const bend = R-radius*Math.cos(t);
          return local(u0+bend*Math.sin(d),R-bend*Math.cos(d),z+side*radius*Math.sin(t));
        }));
      }
      // Omit an outer window in the elbow, then map its perimeter onto the
      // exact intersection of the curved duct and a straight guide bore.
      const j0=N/2, j1=3*N/4, window=[];
      for(let j=j0;j<j1;j++)window.push(rows[4][j]);
      for(let i=4;i<9;i++)window.push(rows[i][j1]);
      for(let j=j1;j>j0;j--)window.push(rows[9][j]);
      for(let i=9;i>4;i--)window.push(rows[i][j0]);
      const rim=window.map(([x,y,w])=>{
        const v=(s*y-VY)*co-(b*x-VHX)*si, dz=w-c.z-z, k=.48/Math.hypot(v,dz);
        const u=u0+Math.sqrt((R+Math.sqrt(rad*rad-(dz*k)**2))**2-(R-v*k)**2);
        return local(u,v*k,z+dz*k);
      });
      a(loft([window,rim]),mat);
      a(loft([rim,rim.map(([x,y,w])=>local(3.25,(s*y-VY)*co-(b*x-VHX)*si,w-c.z))]),'cast');

      const rx=s>0?.90:.81, rz=s>0?1.98:1.71;
      const split = Array.from({length:N},(_,j)=>{
        if (j<=half) return world(23.59-rx*Math.cos(j*PI/half),5.24,side*rz*Math.sin(j*PI/half));
        return world(23.59+rx*(1-2*(j-half)/(N-half)),5.24,0);
      });
      const oval=polar(t=>world(23.68-rx*Math.cos(t),4.18,side*(1.38+rad*Math.sin(t))));
      rows.push(oval);
      rows.push(oval.map((p,j)=>p.map((v,i)=>.5*(v+split[j][i]))));
      rows.push(split);
      a(loft(rows,true,(i,j)=>i>=4&&i<9&&j>=j0&&j<j1),mat);
      // Two half-perimeters share the crown and floor of the common throat.
      const trunk=[split.slice(0,half+1)];
      for (const [x,y,mix] of [[23.74,5.67,.17],[24.35,6.06,.6],[25.05,6.31,.90],[fx,6.54,1],[fx,7.85,1]]) {
        trunk.push(Array.from({length:half+1},(_,j)=>{
          const t=j*PI/half,[u,v]=flange(s,t);
          return world(x+mix*u-(1-mix)*rx*Math.cos(t),y,side*(mix*v+(1-mix)*rz*Math.sin(t)));
        }));
      }
      a(loft(trunk,false),mat);
      path.push([
        world(fx,7.85,0),world(fx,6.58,side*.32),world(24.35,6.06,side*.57),
        world(23.74,5.67,side*.79),world(23.59,5.24,side*.96),
        world(23.68,4.18,side*1.38),local(u0+R*Math.sin(elbow),R*(1-Math.cos(elbow)),z),
        local(1.38,.55,z),local(.78,.75,z),local(.07,.88,z)
      ]);
    }
  }
}

// A bored cam bridge with an actual annular bearing surface. Both cams share
// the bridge but get separate retaining bolts and polished bearing lands.
function bearing(a,b,hx,cy,z,deck) {
  const x0=deck+8.15, x1=hx+1.68;
  const shape=K.rrect(x1-x0,14.96,.44,b*(x0+x1)/2,0);
  for(const s of [1,-1]) {
    shape.holes.push(K.circ(1.53,b*hx,s*cy));
    const bush=K.lathe([[1.474,-.56],[1.54,-.56],[1.54,.56],[1.474,.56],[1.474,-.56]],32,'z');
    a(bush.translate(b*hx,s*cy,z),'oilSteel');
  }
  shape.holes.push(K.rrHole(2.9,2.04,.66,b*(hx-.52),0));
  a(K.ext(shape,z-.58,z+.58,'z',.05,1,16),'cast');
}
window.FBHeads={layout,build,bearing};
})();

;
/* 2012 naturally aspirated FB20 front crossover, based on the federal
   44620AC780 assembly. Routing and sections between visible hard points are
   illustrative. One unit is 10 mm. The rest of the car starts at the outlet. */
(function () {
'use strict';
const T=THREE, K=FBK, pi=Math.PI, tau=2*pi, full=K.detail>.7;
const V=(x,y,z)=>new T.Vector3(x,y,z), N=full?28:20;
const Y=-22.15, Z=-18.95, dy=1.78, dz=1.72;
const R=1.595, PIPE=2.22, WALL=.16, IN=-2.45, MID=2.15, OUT=7.35;
const clamp=x=>Math.min(1,Math.max(0,x));
const ease=x=>{const t=clamp(x);return t*t*(3-2*t);};
const ring=(fn,n=N)=>Array.from({length:n},(_,i)=>fn(i*tau/n,i));
const samples=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n,i));

// Matching cross sections keep an uninterrupted inside wall through each bend
// and fork. Reverse winding on the gas side. No cap triangles block the flow.
function loft(rows,reverse=false,closed=true,omit) {
  const g=new T.BufferGeometry(), pos=[], idx=[], n=rows[0].length;
  rows.forEach((row,i)=>{
    for (const p of row) pos.push(p.x,p.y,p.z);
    if (!i) return;
    for (let j=0;j<n-(closed?0:1);j++) {
      if (omit && omit(i-1,j)) continue;
      const a=(i-1)*n+j, b=(i-1)*n+(j+1)%n;
      if (reverse) idx.push(a,a+n,b,b,a+n,b+n);
      else idx.push(a,b,a+n,b,b+n,a+n);
    }
  });
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

// Walk the frame back from the outlet. This fixes the angular seam even
// where two tubes turned in different planes before arriving side by side.
function tube(add,points,radius,endAxis,startAxis=V(0,-1,0)) {
  const cv=K.curve(points), len=cv.getLength(), n=Math.ceil(len*(full?1.26:.92));
  const centres=cv.getSpacedPoints(n), normals=[], sides=[];
  let u=V(0,1,0), tangent=endAxis;
  const q=new T.Quaternion();
  for (let i=n;i>=0;i--) {
    const next=i===n?endAxis:i===0?startAxis:cv.getTangentAt(i/n);
    u=u.clone().applyQuaternion(q.setFromUnitVectors(tangent,next)).normalize();
    tangent=next; normals[i]=u; sides[i]=tangent.clone().cross(u);
  }
  for (const depth of [0,WALL]) {
    const rows=centres.map((p,i)=>{
      const r=radius(len*i/n)-depth;
      return ring(a=>p.clone().addScaledVector(normals[i],r*Math.cos(a)).addScaledVector(sides[i],r*Math.sin(a)));
    });
    add(loft(rows,!!depth),depth?'exhaustDark':'heat');
  }
  return cv;
}

// A slightly irregular crown and repeated shallow ripples catch the light
// along the circular fusion line between the two formed sections.
function seam(add,p,axis,r,width=.10) {
  const n=full?96:48, roll=1.74*p[0]+.53*p[1]+p[2];
  const g=loft(samples(5,t=>{
    const a=(t-.5)*pi;
    return ring(phi=>{
      const f=1+.122*Math.sin(22*phi+2.6*a+roll)+.066*Math.sin(7*phi);
      const rr=r+width*(f*Math.cos(a)-.15);
      const offset=width*(1.19*Math.sin(a)+.11*Math.sin(5*phi+roll));
      return V(rr*Math.cos(phi),offset,rr*Math.sin(phi));
    },n);
  }),true);
  add(K.alignY(g,axis).translate(...p),'weld');
  // A straw-coloured heat-affected zone feathers out around the bead. Keep
  // the outside edge irregular and let each end run back into the pipe.
  if (r<1.45) return;
  const band=loft([-1,-.69,0,.69,1].map(t=>ring(phi=>{
    const w=2.12+.31*Math.sin(7*phi+roll)+.23*Math.cos(3*phi-roll);
    const rr=r+(Math.abs(t)===1?-.035:.013);
    return V(rr*Math.cos(phi),t*w*width,rr*Math.sin(phi));
  },full?56:32)),true);
  add(K.alignY(band,axis).translate(...p),'weldTint');
}

// Two round necks form two D sections sharing a single knife edge, then a
// racetrack section contracts into the round outlet. Pair front cylinders
// across the engine first, then rear cylinders. The last Y joins those pairs.
function junction(add,x0,x1,y,z,splitZ,spread,rIn,rOut) {
  const axis=(x,u,v)=>splitZ?V(x,y+v,z+u):V(x,y+u,z+v);
  const wide=splitZ?2.41:2.64, high=splitZ?1.62:1.96;
  for (const depth of [0,WALL]) {
    const key=depth?'exhaustDark':'heat', edge=depth ? .657 : .61;
    const x=t=>x0+(x1-x0)*t;
    for (const s of [-1,1]) {
      const rows=samples(full?10:6,t=>ring(a=>{
        const u=Math.cos(a), v=Math.sin(a), w=ease(t*.82)+t*t*(1-ease(.82));
        const l=(1-w)*(spread+u*(rIn-depth))+w*Math.max(0,u)*(wide-depth);
        return axis(x(t*edge),s*l,v*(rIn-depth+w*(high-rIn)));
      }));
      const flip=(s<0)!==splitZ;
      add(loft(rows,flip!==!!depth),key);
    }
    const rows=samples(6,t=>ring(a=>{
      const w=ease(t);
      return axis(x(edge+t*(1-edge)),Math.cos(a)*(wide+(rOut-wide)*w-depth),
        Math.sin(a)*(high+(rOut-high)*w-depth));
    }));
    add(loft(rows,splitZ!==!!depth),key);
  }
}

function primary(c,fx) {
  const front=c.n<=2, y=Y+(front?dy:-dy), z=Z+c.b*dz, x=c.b*fx;
  const start=[[x,-8.68,c.z],[x,-9.68,c.z]];
  if (c.b<0) {
    const bend=front?
      [[-24.75,y+5.65,-3.52],[-22.32,y+1.77,-6.22],[-19.61,y,-11.3],[-17.6,y,-17.2],[-15.5,y,-19.95]]:
      [[-24.91,y+8.38,7.6],[-22.5,y+2.88,4.9],[-19.45,y,-.36],[-16.93,y,-8.55],[-14.52,y,-17.6],[-12.85,y,-19.97]];
    return start.concat(bend,[[front?-13.2:-10.65,y,z],[-7.4,y,z],[IN,y,z]]);
  }
  const bend=front?
    [[24.48,y+5.17,-8.54],[21.4,y+.91,-8.84],[16.74,y,-9.53],[7.5,y,-11.18]]:
    [[24.64,y+8.1,2.5],[21.66,y+2.81,.36],[16.4,y,-3.18],[10.6,y,-8.39],[4.5,y,-11.15]];
  // The right runners turn back through 180 degrees ahead of the sump.
  const back=samples(8,t=>[IN-2-3*Math.sin(pi*t),y,z+3+3*Math.cos(pi*t)]);
  return start.concat(bend,[[-1,y,z+6]],back,[[IN,y,z]]);
}

function flanges(add,cs,fx) {
  // One plate per bank with a relieved bridge between the two port pads.
  // Retain the simulation's four studs and register on its existing bores.
  const mid=(cs[0].z+cs[1].z)/2, x=cs[0].b*fx;
  const edge=[[0,-8.06],[.97,-7.91],[1.51,-7.09],[1.86,-5.66],[1.62,-4.55],
    [1.13,-2.35],[1.02,0],[1.13,2.35],[1.62,4.55],[1.86,5.66],[1.51,7.09],[.97,7.91],[0,8.06]];
  const shape=K.loopShape(edge.concat(edge.slice(1,-1).reverse().map(([u,v])=>[-u,v])).map(([u,v])=>[x+u,v-mid]));
  shape.holes.push(K.rrHole(.86,3.41,.40,x,-mid));
  for (const c of cs) {
    shape.holes.push(K.circ(1.026,x,-c.z));
    for (const s of [-1,1]) {
      const z=c.z+s*1.75;
      shape.holes.push(K.circ(.206,x,-z));
      const nut=K.poly(ring(a=>[x+.329*Math.cos(a),-z+.329*Math.sin(a)],6));
      nut.holes.push(K.circ(.158,x,-z));
      add(K.ext(nut,-9.06,-8.76,'y',.024,1,7),'oxidized');
      add(K.lathe([[.16,-8.76],[.42,-8.76],[.42,-8.68],[.16,-8.68]],16).translate(x,0,z),'stain');
      add(K.cyl(.15,.56,12).translate(x,-9.02,z),'oxidized');
    }
    seam(add,[x,-8.68,c.z],V(0,1,0),1.17,.101);
  }
  add(K.ext(shape,-7.94,-7.85,'y',.012,1,18),'gasket');
  add(K.ext(shape,-8.68,-7.94,'y',.065,2,18),'oxidized');
}

// The manifold shield is folded, stamped sheet with two distinct skins,
// short return folds and a rolled edge. Its open back clears the return bends.
function shield(add) {
  const xmin=-12.45, xmax=7.42, sections=full?144:92;
  const profile=[];
  for (const s of [-1,1]) {
    const strip=[[s*3.73,1.40,s,0],[s*3.73,1.05,s,0],[s*3.96,.80,s,0],
      [s*3.96,.20,s,0],[s*3.96,-1.12,s,0],[s*3.96,-2.6,s,0]];
    for (let j=1;j<6;j++) {
      const t=j*pi/12, dy=Math.cos(t), dz=-Math.sin(t);
      strip.push([s*(2.6+1.36*dy),-2.6+1.36*dz,s*dy,dz]);
    }
    if (s<0) {
      profile.push(...strip);
      const facets=full?20:14;
      for (let j=0;j<=facets;j++) profile.push([2.6*(2*j/facets-1),-3.96,0,-1]);
    } else profile.push(...strip.reverse());
  }
  const skin=d=>samples(sections,f=>{
    const x=xmin+(xmax-xmin)*f, taper=1-.28*ease((x-2.5)/5.4);
    return profile.map(([y,z,ny,nz])=>{
      // A die-pressed flat crown, drafted shoulders and round run-outs.
      // The repeated impressions stop before the stiff perimeter swage.
      const edge=Math.min(x-xmin,xmax-x), side=Math.abs(y);
      const wave=x+9.00+.57*y;
      const offset=Math.abs(wave-4.285*Math.round(wave/4.285));
      const ribs=.435*ease((1.10-Math.hypot(offset,Math.max(0,side-1.23)))/.74)
        *ease((edge-.71)/.7);
      const border=.16*Math.exp(-(((edge-.46)/.25)**2));
      const rail=.119*Math.exp(-(((side-2.56)/.21)**2))*ease((edge-.21)/.62);
      const bump=(z<0?ribs+rail:0)+border-d;
      const cut=.62*ease((z+2.9)/3)+.38*ease((side-2.25)/1.37);
      return V(x+cut*(1-2*f),Y+taper*y+ny*bump,Z+taper*z+nz*bump);
    });
  });
  const out=skin(0), inside=skin(.082);
  add(loft(out,false,false),'shield');
  add(loft(inside,true,false),'aluminum');
  for (const k of [0,-1]) {
    add(loft([out.at(k),inside.at(k)],k===0,false),'stain');
    const lip=out.map(row=>row.at(k));
    add(loft([lip,inside.map(row=>row.at(k))],k!==0,false),'stain');
    // Roll the blank back on itself to form a captured edge. The second
    // layer has a short flat return instead of a solid round bead.
    const side=k===0?-1:1, edge=lip.filter((_,i)=>i%3===0||i===lip.length-1);
    const folded=(depth,reach)=>edge.map(p=>V(p.x,p.y-side*depth,p.z+reach));
    const hem=samples(6,t=>folded(.143*(1-Math.cos(pi*t)),.143*Math.sin(pi*t)));
    const back=samples(6,t=>folded(.143+.062*Math.cos(pi*t),.062*Math.sin(pi*t)));
    add(loft([...hem,folded(.286,-.52),folded(.205,-.52),...back],side>0,false),'stain');
    add(K.pipe(out.at(k).map(v=>v.toArray()),.075,34,8),'stain');
  }
  // Mounting tabs sit on formed bosses that stand off the hot pipe.
  for (const s of [-1,1]) for (const x of [-9.27,1.78]) {
    const z=Z+(x<0?-1.76:0), y=Y+s*3.96;
    add(K.cyl(.57,.56,16).translate(x,y-s*.35,z),'oxidized');
    const tab=K.rrect(1.97,2.40,.44,x,-z);
    tab.holes.push(K.circ(.22,x,-z));
    add(K.ext(tab,y,y+s*.115,'y',.025,1,8),'shield');
    const mount=(g,key)=>add(K.alignY(g,V(0,s,0)).translate(x,y+s*.115,z),key);
    mount(K.cyl(.20,.73,16).translate(0,-.32,0),'bolt');
    mount(K.lathe([[.215,0],[.645,0],[.674,.045],[.617,.091],[.42,.125],[.215,.125],[.215,0]],24),'stain');
    mount(K.hex(.405,.274).rotateY(x*.41+s).translate(0,.243,0),'zinc');
    mount(K.torus(.226,.023,'y',20,6).translate(0,.38,0),'bolt');
  }
  // Small spot welds outside the main press lines.
  for (const x of [-10.84,-6.63,-2.38,1.64]) for (const s of [-1,1])
    add(K.cyl(.103,.058,12,'z').translate(x,Y+s*2.6,Z-4.084),'weld');
}

function catalyst(add) {
  const axial=(p,key)=>add(K.lathe(p,Math.round(48/K.detail),'x').translate(0,Y,Z),key);
  // Fill the narrow edge exposed by sectioning the sheet at the crank-facing
  // plane. These strips sit entirely inside the metal when the can is closed.
  function sectionEdge(profile,inner,key) {
    for (const s of [-1,1]) {
      const rows=profile.map(([r,x])=>[V(x,Y+s*r,Z+.004),V(x,Y+s*inner(r),Z+.004)]);
      add(loft(rows,s<0,false),key);
    }
  }
  // Spun end cones and the lap joints of the outer stainless can.
  const cone=[[PIPE,9.65],[2.26,9.91,1],[2.49,10.20,1],[3.78,11.14,1],[4.16,11.31,1],
    [4.29,11.53],[4.29,11.91]];
  for (const exit of [false,true]) {
    const profile=exit?cone.map(([r,x,s])=>[r,30.4-x,s]).reverse():cone;
    axial(profile,'heat');
    axial(profile.map(([r,x,s])=>[r-WALL,x,s]).reverse(),'exhaustDark');
    sectionEdge(profile,r=>r-WALL,'stain');
    // The rolled thickness at both sensor necks also closes the visible
    // circular cut faces, irrespective of the viewer's tessellation level.
    const neck=exit?20.75:9.65;
    axial([[PIPE-WALL,neck],[PIPE,neck]],'stain');
  }
  const jacket=[[4.29,11.86],[4.45,11.94],[4.49,12.05],[4.49,12.41],[4.405,12.51],[4.405,17.89],
    [4.49,17.99],[4.49,18.35],[4.45,18.46],[4.29,18.54]];
  axial(jacket,'stain');
  sectionEdge(jacket,()=>4.13,'stain');
  axial([[4.13,18.54],[4.13,11.86]],'exhaustDark');
  for (const x of [11.90,18.50]) seam(add,[x,Y,Z],V(1,0,0),4.35,.119);
  for (const x of [12.65,17.75])
    add(K.torus(4.40,.028,'x',52,6).translate(x,Y,Z),'weld');
  // Open square passages through the monolith. Coarsened cell pitch for
  // visibility through the outlet, keeping even the centre passage open.
  axial([[3.93,11.94],[4.13,11.94],[4.13,18.46],[3.93,18.46],[3.93,11.94]],'carbon');
  sectionEdge([[4.13,11.94],[4.13,18.46]],()=>3.93,'carbon');
  // Retaining lips stay visible at both ends of the cutaway.
  for (const x of [11.94,18.46]) {
    axial([[3.83,x-.046],[4.13,x-.046],[4.13,x+.046],[3.83,x+.046],[3.83,x-.046]],'anodized');
  }
  const cells=full?34:22;
  for (let i=0;i<cells;i++) {
    const t=7.86*((i+.5)/cells-.5), l=2*Math.sqrt(3.94**2-t*t);
    add(K.box(6.42,.037,l).translate(15.2,Y+t,Z),'substrate');
    add(K.box(6.42,l,.037).translate(15.2,Y,Z+t),'substrate');
  }
  // Flat ticket welded to the front of the can.
  const tag=K.rrect(3.51,1.3,.18,15.2,Y);
  add(K.ext(tag,Z-4.475,Z-4.34,'z',.027,1,7),'aluminum');
  for (const x of [13.67,16.73]) add(K.cyl(.11,.047,12,'z').translate(x,Y,Z-4.48),'weld');
}

// Perforated double-wall nose around the ceramic element. The two rows of
// intake slots are offset so the gas reaches the element through a baffle.
function probe(place,spin,front) {
  const n=front?24:32;
  const p=(r,h,j)=>V(r*Math.cos(tau*j/n),h,r*Math.sin(tau*j/n));
  const heights=[1.17,1.24,1.46,1.59,1.81,1.95];
  const slot=(i,j)=>(i===1&&j%4===0)||(i===3&&j%4===2);
  const layers=[.384,.313].map((r,i)=>{
    const rows=heights.map(h=>ring((a,j)=>p(r,h,j),n));
    place(loft(rows,!i,true,slot),i?'exhaustDark':'stain');
    return rows;
  });
  for (const i of [1,3]) for (let j=0;j<n;j++) if(slot(i,j)) {
    const hole=layers.map(rows=>[rows[i][j],rows[i+1][j],rows[i+1][j+1],rows[i][j+1]]);
    place(loft(hole),'stain');
  }
  spin([[.103,1.037],[.24,1.037],[.336,1.084,1],[.384,1.17],[.313,1.17],
    [.23,1.107],[.103,1.107],[.103,1.037]],'stain');
  spin([[0,1.16],[.126,1.16],[.187,1.25],[.187,1.98],[0,1.98]],'ceramic');
  spin([[0,1.946],[.384,1.946],[.535,2],[.535,2.8],[0,2.8]],'stain');
}

function harness(add,points) {
  const line=K.curve(points), length=line.getLength();
  add(K.pipe(points,.217,50,12),'loom');
  // Woven overbraid on the hot end of each pigtail. Winding follows a
  // parallel-transport frame so the crossing strands stay on the sheath.
  const turns=Math.round(length*(full?1.7:1.25)), n=turns*9;
  const frame=line.computeFrenetFrames(n,false), centres=line.getSpacedPoints(n);
  for (const s of [-1,1]) {
    const strand=centres.map((p,i)=>{
      const phi=s*tau*turns*i/n, r=.217+.009*s*Math.cos(2*phi);
      return p.clone().addScaledVector(frame.normals[i],r*Math.cos(phi))
        .addScaledVector(frame.binormals[i],r*Math.sin(phi)).toArray();
    });
    add(K.pipe(strand,.024,Math.round(n/K.detail),6),'satinPlastic');
  }
  for (const f of [.189,.774]) {
    const cuff=K.lathe([[.20,-.34],[.258,-.34],[.27,-.28],[.27,.28],[.258,.34],
      [.20,.34],[.20,-.34]],14);
    add(K.alignY(cuff,line.getTangentAt(f)).translate(...line.getPointAt(f).toArray()),'rubber');
  }
}

function sensors(add) {
  // The front A/F probe and downstream oxygen probe straddle the substrate.
  // Each threaded boss opens through the neck, with its tip in the gas stream.
  const a=-pi/4, dir=V(0,Math.cos(a),Math.sin(a));
  for (const front of [true,false]) {
    const lo=front?OUT:20.75, hi=front?9.65:22.80, x=(lo+hi)/2;
    for (const d of [0,WALL]) {
      const rows=[lo,x-.54,x+.54,hi].map(v=>ring(phi=>
        V(v,Y+(PIPE-d)*Math.cos(phi+a),Z+(PIPE-d)*Math.sin(phi+a)),48));
      add(loft(rows,!!d,true,(i,j)=>i===1&&(j<2||j>=46)),d?'exhaustDark':'heat');
    }
    const pt=t=>[x,Y+dir.y*t,Z+dir.z*t];
    const place=(g,key,t=0)=>add(K.alignY(g,dir).translate(...pt(t)),key);
    const spin=(profile,key)=>place(K.lathe(profile,24),key);
    spin([[.555,1.922],[.755,1.922],[.91,2.19],[.91,2.68],[.83,2.77],[.555,2.77],[.555,1.922]],'oxidized');
    seam(add,pt(2.185),dir,.90,.10);
    probe(place,spin,front);
    spin([[.53,2.76],[.87,2.76],[.917,2.8],[.917,2.865],[.86,2.90],[.53,2.90]],'copper');
    place(K.hex(.885,.6),'zinc',3.19);
    spin([[0,3.49],[.675,3.49],[.61,3.67],[.61,4.88],[.532,5.09],[.532,5.54],
      [.47,5.62],[.37,5.62],[.37,5.48],[0,5.48]],'stain');
    place(K.cyl(.366,.22,18),'ceramic',5.60);
    for (const a of [3.81,4.65,5.29])
      place(K.torus(a>5?.53:.608,.047,'y',20,6),'zinc',a);
    const boot=[[0,5.7],[.389,5.7],[.401,5.83]];
    for(let i=0;i<4;i++){
      const r=.376-.021*i, h=5.87+.155*i;
      boot.push([r-.055,h],[r,h+.045],[r,h+.108]);
    }
    spin([...boot,[.286,6.5],[0,6.5]],'rubber');
    const e=front?21.45:23.37;
    const tail=[e,-6.65,-19.84], lead=front?
      [[10.25,Y+6.9,-24.4],[14.12,-11.85,-23.49],[18.77,-8.45,-22.52],[e,-6.65,-21.5]]:
      [[22.47,Y+6.91,-24.38],[23.78,-11.65,-23.91],[23.82,-7.76,-22.62],[e,-6.65,-21.5]];
    harness(add,[pt(6.42),pt(7.22),...lead,tail]);
    add(K.cyl(.315,.86,16,'z').translate(e,-6.65,-19.98),'rubber');
    for (let j=0;j<3;j++) add(K.torus(.31,.049,'z',14,6).translate(e,-6.65,-20.25+j*.17),'satinPlastic');
    add(K.rbox(1.50,1.38,2.28,.16).translate(e,-6.65,-18.64),front?'plugGrey':'satinPlastic');
    add(K.rbox(1.67,1.54,.24,.09).translate(e,-6.65,-18.83),'rubber');
    add(K.cbox(.65,.29,1.02,.08).translate(e,-7.41,-18.47),front?'redBoot':'plugGrey');
    for(const s of [-1,1]) {
      add(K.cbox(.164,.206,1.35,.035).translate(e+s*.462,-7.384,-18.42),'satinPlastic');
      add(K.cbox(.25,.49,.19,.04).translate(e+s*.449,-6.65,-19.818),'rubber');
    }
  }
  const bracket=K.rrect(5.74,1.28,.28,22.41,-6.85);
  add(K.ext(bracket,-17.55,-17.32,'z',.056,1,8),'anodized');
  for (const x of [20.10,24.72]) {
    add(K.torus(.42,.061,'z',20,6).translate(x,-6.65,-17.578),'galvanized');
    add(K.boltGeo(.28,.18).rotateX(-pi/2).translate(x,-6.65,-17.55),'zinc');
  }
}

// Modelled outlet stay. The lower fastener goes through the welded ear.
// A dogleg clears the timing cover and returns onto the underside of the
// right head. The upper slot allows a small amount of thermal travel.
function outletStay(add,x,y) {
  const half=.87, z=-12.87, top=-7.20;
  const leg=new T.Shape();
  leg.moveTo(x-half,y+3.84); leg.lineTo(x-half,y);
  leg.absarc(x,y,half,Math.PI,2*Math.PI,false);
  leg.lineTo(x+half,y+3.84); leg.closePath();
  leg.holes.push(K.circ(.402,x,y));
  add(K.ext(leg,-15.02,-14.74,'z',0,1,12),'anodized');
  // Constant 2.8 mm stock, two radiused offset bends and a right-angle foot.
  const profile=new T.Shape();
  profile.moveTo(15.02,y+3.84); profile.lineTo(15.02,-12.6);
  profile.quadraticCurveTo(15.02,-12.31,14.85,-12.06);
  profile.lineTo(14.23,-11.12); profile.quadraticCurveTo(14.08,-10.90,14.08,-10.61);
  profile.lineTo(14.08,-7.73); profile.quadraticCurveTo(14.08,top,13.55,top);
  profile.lineTo(13.55,top-.28); profile.quadraticCurveTo(13.80,top-.28,13.80,-7.73);
  profile.lineTo(13.80,-10.61); profile.quadraticCurveTo(13.80,-10.98,14.00,-11.27);
  profile.lineTo(14.62,-12.21); profile.quadraticCurveTo(14.74,-12.39,14.74,-12.60);
  profile.lineTo(14.74,y+3.84); profile.closePath();
  add(K.ext(profile,x-half,x+half,'x',0,1,10),'anodized');
  const foot=new T.Shape();
  foot.moveTo(x-half,13.55); foot.lineTo(x-half,12.51);
  foot.quadraticCurveTo(x-half,12.06,x-.42,12.06);
  foot.lineTo(x+.42,12.06); foot.quadraticCurveTo(x+half,12.06,x+half,12.51);
  foot.lineTo(x+half,13.55); foot.closePath();
  foot.holes.push(K.rrHole(.75,.96,.36,x,-z));
  add(K.ext(foot,top-.28,top,'y',0,1,12),'anodized');
  // Stiffening swage runs up the outer face, following both bends.
  const rib=[[x,y+1.2,-14.88],[x,y+1.54,-15.00],[x,-12.71,-15.00],
    [x,-12.11,-14.85],[x,-11.12,-14.21],[x,-10.62,-14.06],
    [x,-8.55,-14.06],[x,-8.21,-13.94]];
  add(K.pipe(rib,.14,32,9),'anodized');
  add(K.cyl(.342,1.63,18,'z').translate(x,y,-14.36),'bolt');
  add(K.boltGeo(.545,.38).rotateX(-pi/2).translate(x,y,-15.02),'galvanized');
  add(K.cyl(.712,.09,24,'z').translate(x,y,-14.385),'stain');
  add(K.hex(.57,.46,'z').translate(x,y,-14.11),'oxidized');
  for (let i=0;i<3;i++) add(K.torus(.343,.030,'z',18,5).translate(x,y,-13.82+i*.096),'zinc');
  add(K.cyl(.323,.42,18).translate(x,top-.21,z),'bolt');
  add(K.boltGeo(.54,.38).rotateX(pi).translate(x,top-.28,z),'galvanized');
}

function outlet(add) {
  // Turn aft and terminate at the three-ear flange to the second converter.
  const x=26.65, z=-12.23;
  const bend=samples(8,t=>[22.8+3.85*Math.sin(t*pi/2),Y,Z+3.85*(1-Math.cos(t*pi/2))]);
  const pts=bend.concat([[x,Y,z-.84],[x,Y,z]]);
  tube(add,pts,()=>PIPE,V(0,0,1),V(1,0,0));
  seam(add,pts[0],V(1,0,0),PIPE,.11);
  const holes=ring(phi=>[x+3.28*Math.cos(phi+.24),Y+3.28*Math.sin(phi+.24)],3);
  const outline=K.wrap([{x,y:Y,r:2.68},...holes.map(([x,y])=>({x,y,r:.91}))],80);
  const plate=K.loopShape(outline.pts,[K.circ(PIPE-WALL,x,Y),...holes.map(([x,y])=>K.circ(.446,x,y))]);
  add(K.ext(plate,z,z+.78,'z',.071,2,20),'oxidized');
  add(K.ext(plate,z+.78,z+.84,'z',0,1,20),'mach');
  add(K.torus(2.35,.056,'z',42,8).translate(x,Y,z+.842),'gasket');
  for (const [u,v] of holes) {
    add(K.cyl(.37,2.30,16,'z').translate(u,v,z+1.02),'zinc');
    add(K.boltGeo(.586,.37).rotateX(-pi/2).translate(u,v,z),'bolt');
    for (let j=0;j<6;j++) add(K.torus(.376,.027,'z',14,4).translate(u,v,z+1.62+j*.09),'oxidized');
  }
  seam(add,[x,Y,z],V(0,0,1),PIPE,.129);
  // Folded support eye welded to the outboard shoulder of the outlet.
  const eye=K.wrap([{x:28.24,y:Y+4.20,r:.82},{x:28.34,y:Y+1.55,r:.37},
    {x:26.75,y:Y+2.13,r:.38}],40);
  const lug=K.loopShape(eye.pts,[K.circ(.415,28.24,Y+4.20)]);
  add(K.ext(lug,-14.74,-14.43,'z',.043,1,12),'oxidized');
  add(K.pipe([[26.64,Y+2.26,-14.43],[27.61,Y+2.04,-14.43],[28.32,Y+1.51,-14.43]],.091,16,7),'weld');
  outletStay(add,28.24,Y+4.20);
  return pts.concat([[x,Y,z+.84]]);
}

function build({A,CY,DECK,part,hb,mark}) {
  const exhaust=(id,name,spec,desc)=>part(id,'exh',2,name,[0,-14,0],spec,desc,{veil:true});
  const pipes=exhaust('headers','Exhaust manifold','Four runners · two paired flanges',
    'Each cylinder sends its exhaust pulse down a separate runner. The right pair bends back ahead of the oil pan. Follow the different distances to the shared collector to see why the pulses arrive at different times.');
  const cat=exhaust('coll','Collector and front catalyst','Two merges · two sensors',
    'Four runners feed a ceramic honeycomb through two stages of merging. The upstream air–fuel sensor measures the mixture. The downstream oxygen sensor helps monitor the catalyst. The three-bolt outlet continues towards the second converter.');
  const cover=exhaust('heatShields','Crossover heat shield','Stamped sheet · four fixings',
    'A pressed cover sits off the hot tubes. The air gap limits heat transfer and diagonal ribs stiffen the sheet. Remove it to inspect how the pipes join.');
  const add=hb(cat,0), fx=DECK+4.6;
  for (const b of [1,-1]) flanges(hb(pipes,b),CY.filter(c=>c.b===b),fx);
  for (const s of [-1,1]) {
    junction(add,IN,MID,Y+s*dy,Z,true,dz,R,1.62);
    seam(add,[MID,Y+s*dy,Z],V(1,0,0),1.62,.078);
  }
  junction(add,MID,OUT,Y,Z,false,dy,1.62,PIPE);
  seam(add,[OUT,Y,Z],V(1,0,0),PIPE,.093);
  shield(hb(cover,0));
  catalyst(add); sensors(add);
  // A section through the can and mat keeps the cell walls intact. Use the
  // same three planes for rendering and pointer selection.
  A.catalyst={
    center:V(15.2,Y,Z),
    shell:k=>['heat','stain','weld','weldTint','exhaustDark','aluminum','carbon'].includes(k)||k.startsWith('mark'),
    cut:[new T.Plane(V(-1,0,0),9.65),new T.Plane(V(1,0,0),-20.75),new T.Plane(V(0,0,1),-Z)]
  };
  mark(cat,cat.h[0],'FCA46',2.51,.68,[15.2,Y,Z-4.483],[0,0,-1],0,'exhaustDark');
  const tail=outlet(add);
  A.headerLengths={};
  for (const c of CY) {
    const a=hb(pipes,c.b), pts=primary(c,fx), s=c.n<=2?1:-1;
    const cv=tube(a,pts,d=>1.186+(R-1.186)*ease((d-1)/3.6),V(1,0,0));
    const t=c.b>0 ? .405 : .528, p=cv.getPointAt(t), axis=cv.getTangentAt(t);
    seam(a,p.toArray(),axis,R,.084);
    seam(a,pts.at(-1),V(1,0,0),R,.076);
    // The streamline stays inside its own half until the knife edge ends.
    const path=[[c.b*fx,-7.85,c.z],...pts,[-1,Y+s*dy,Z+c.b*1.51],
      [.60,Y+s*dy,Z+c.b*.98],[MID,Y+s*dy,Z],[3.74,Y+s*1.52,Z],
      [5.54,Y+s*1.06,Z],[OUT,Y,Z]];
    A.headerLengths[c.n]=K.curve(path).getLength()/100;
    A.paths.ex[c.n]=path.concat([[9.65,Y,Z],[15.2,Y,Z],[20.75,Y,Z]],tail);
  }
}
window.FBExhaust={build};
})();

;
/* FB20 teardown: the engine model. 1 unit = 10 mm. Crank axis = Z, front (timing drive) = -Z,
   right bank (cylinders 1 and 3) = +X, intake on top, exhaust underneath. */
(function () {
'use strict';
const T = THREE, K = FBK, D = Math.PI / 180, TAU = Math.PI * 2;

/* ---------- engine constants ---------- */
const R = 4.5, L = 13.05, DECK = 20.85;
const {VA,VHX,VY,VZ,HX,CAMY}=FBHeads.layout, RB=1.8, LIFT=.9;
// A finger follower lets the cam sit off the valve axis. Locate it in the
// same stem/normal frame used by the pivot, roller and lobe envelope.
const CAM_U=(HX-VHX)*Math.cos(VA)+(CAMY-VY)*Math.sin(VA);
const CAM_V=(CAMY-VY)*Math.cos(VA)-(HX-VHX)*Math.sin(VA);
/* 113 mm between cylinders of a bank, throws 56.5 mm apart along the crank */
const CY = [{n: 1, b: 1, z: -8.475}, {n: 2, b: -1, z: -2.825},
            {n: 3, b: 1, z: 2.825}, {n: 4, b: -1, z: 8.475}];
const ZL = 14.4, BL = ZL * 2;
const MAINS = [-11.3, -5.65, 0, 5.65, 11.3];
const JR = {'1': [-12.4, -2.825, 7.175, 12.8], '-1': [-12.4, -7.175, 2.825, 12.8]};
const ZS = {'1': -15.3, '-1': -15.9};
/* Read shared timing and gear data once at build time. */
let EV, GEARS, CH, RP_CRANK, RP_CAM;
/* timing chain: 17-tooth crank sprocket, 34-tooth cam sprockets. The crank pitch radius is tuned (near 17.3 mm) so
   the loop holds a whole, even number of links, which keeps every roller seated as it laps the sprockets. */
const chainLoop = (r, b) => K.beltPath(b > 0
  ? [{x: 0, y: 0, r, s: 1}, {x: HX, y: -CAMY, r: 2 * r, s: 1}, {x: HX, y: CAMY, r: 2 * r, s: 1}]
  : [{x: 0, y: 0, r, s: 1}, {x: -HX, y: CAMY, r: 2 * r, s: 1}, {x: -HX, y: -CAMY, r: 2 * r, s: 1}], 1400);
function makeChain() {
  const P = r => TAU * r / GEARS.crank, f = (r, n) => chainLoop(r, 1).len - n * P(r);
  let r = 1.73; const n = Math.round(chainLoop(r, 1).len / P(r) / 2) * 2;
  for (let k = 0; k < 8; k++) { const e = f(r, n), d = (f(r + 1e-4, n) - e) / 1e-4; r -= e / d; }
  return {r, n, P: P(r), loop: {'1': chainLoop(r, 1), '-1': chainLoop(r, -1)}};
}
const chainSpeed = rpm => rpm / 60 * TAU * RP_CRANK / 100;
/* angle of the first roller seat on pulley j of bank b's chain loop, with every roller at (i + 1/2) pitches */
const seat = (b, j) => { const w = CH.loop[b], R = j ? RP_CAM : RP_CRANK; return w.a0[j] + (CH.P / 2 - w.s0[j]) / R; };
// Pitch circles estimated from the frontal reference. The viewer looks along +Z.
// The cord line touches each circle. s=-1 indicates a roller on the smooth back.
const DAMP = {x: 0, y: 0, r: 6.48, s: 1}, ALT = {x: 10.35, y: 16.75, r: 2.68, s: 1};
const AC = {x: -14.1, y: 16.45, r: 5.46, s: 1}, PUMP = {x: -13.8, y: -12.80, r: 4.38, s: 1};
const TENS = {x: -2.58, y: 11.96, r: 3.16, s: -1}, IDL = {x: -9.64, y: 5.72, r: 3.51, s: -1};
const BELTZ = -21.8, RIB_PITCH = 0.35, BELT_HALF = 3 * RIB_PITCH;
/* The valve motion law drives the rocker and its conjugate cam profile. q is
   the fraction of a half-event measured from full lift toward the seat. */
const NOSE = 0.48, RAMP = 0.12, RATE = LIFT / (1 - (NOSE + RAMP) / 2);
function liftAt(q) {
  if (q >= 1) return 0;
  if (q < NOSE) return LIFT - RATE * q * q / (2 * NOSE);
  if (q > 1 - RAMP) return RATE * (1 - q) ** 2 / (2 * RAMP);
  return LIFT - RATE * (q - NOSE / 2);
}
const lift = (a, o, d) => liftAt(Math.abs(2 * (((a - o) % 720 + 720) % 720) / d - 1));

const ASM = [['blk', 'Crankcase'], ['rot', 'Rotating assembly'], ['hd', 'Heads and valvetrain'], ['tim', 'Timing drive'],
  ['acc', 'Accessory drive'], ['ind', 'Intake and fuel'], ['ign', 'Ignition'], ['exh', 'Exhaust'], ['oil', 'Oil and cooling']];
const LAYERS = ['Intake manifold and fuel rails off', 'Accessory drive, exhaust and oil filter off', 'Coil packs and cam covers off',
  'Timing cover off', 'Camshafts out · springs seat the valves', 'Heads, valves and rockers off', 'Crankcase split, oil pan off', 'Pistons and rods out'];

/* ---------- part plumbing ---------- */
const ENG = new T.Group();
const parts = [], P = {}, A = {};
const pending = [];
function part(id, asm, layer, name, dir, spec, desc, o) {
  const g = new T.Group(); ENG.add(g);
  const h = {'1': new T.Group(), '-1': new T.Group(), '0': new T.Group()};
  g.add(h['1'], h['-1'], h['0']);
  const p = Object.assign({id, asm, layer, name, dir, spec, desc, g, h, meshes: [], mats: {}, casing: false, veil: false}, o || {});
  parts.push(p); P[id] = p; return p;
}
const M = (p, k) => p.mats[k] || (p.mats[k] = FBLook.material(k));
function reg(p, m) { m.castShadow = true; m.receiveShadow = true; m.userData.p = p; p.meshes.push(m); return m; }
function batch(p, parent) {
  const acc = {};
  const f = (g, k) => { (acc[k] = acc[k] || []).push(g); return f; };
  f.done = () => {
    for (const k in acc) {
      parent.add(reg(p, new T.Mesh(K.merge(acc[k]), M(p, k))));
      delete acc[k];
    }
  };
  pending.push(f); return f;
}
const hb = (p, b) => { p._hb = p._hb || {}; return p._hb[b] || (p._hb[b] = batch(p, p.h[b])); };
const grp = (p, b, pos) => { const g = new T.Group(); if (pos) g.position.set(pos[0], pos[1], pos[2]); p.h[b].add(g); return g; };
function inst(p, parent, geo, k, mats) {
  const m = new T.InstancedMesh(geo, M(p, k), mats.length);
  mats.forEach((x, i) => m.setMatrixAt(i, x)); m.instanceMatrix.needsUpdate = true;
  m.frustumCulled = false; parent.add(reg(p, m)); return m;
}
const latheX = (prof, b, seg) => { const g = K.lathe(prof, seg || 40, 'x'); if (b < 0) g.rotateY(Math.PI); return g; };
/* Don't let reduced detail flatten a close-fit bore into its moving part. */
const boreSegments = n => Math.ceil(n / K.detail);
/* real fastener sizes: M8 flange bolts (12 mm hex), M6 (10 mm hex), M8 nuts on studs */
const BOLT = K.boltGeo(0.62, 0.5), BOLTS = K.boltGeo(0.5, 0.42), NUT = K.nutStudGeo(0.55);
/* spring hose clamp: band round the hose at pt, axis along dir, with its two squeeze tabs */
const clampG = (pt, dir, R0) => {
  const d = new T.Vector3(dir[0], dir[1], dir[2]).normalize(), t = new T.Vector3(0, 1, 0).cross(d);
  if (t.lengthSq() < 1e-4) t.set(1, 0, 0); t.normalize();
  const o = R0 + 0.28, q = [pt[0] + t.x * o, pt[1] + t.y * o, pt[2] + t.z * o];
  return K.merge([K.alignY(K.torus(R0 + 0.06, 0.07, 'y', 28, 6), d).translate(pt[0], pt[1], pt[2]),
    K.alignY(K.box(0.16, 0.42, 0.5), t).translate(q[0] - d.x * 0.14, q[1] - d.y * 0.14, q[2] - d.z * 0.14),
    K.alignY(K.box(0.16, 0.42, 0.5), t).translate(q[0] + d.x * 0.14, q[1] + d.y * 0.14, q[2] + d.z * 0.14)]);
};
/* a shape's outline as an anticlockwise [[x, y]] loop */
const shapeLoop = (sh, div) => {
  let l = sh.getPoints(div || 6).map(v => [v.x, v.y]);
  if (l.length > 2 && Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]) < 1e-6) l.pop();
  let ar = 0; for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length]; ar += a[0] * b[1] - b[0] * a[1]; }
  return ar < 0 ? l.reverse() : l;
};
/* mould parting line: a low flat bead round a loop, half sunk into the wall it runs along */
const parting = (loop, zc, w = 0.14, h = 0.07) => K.band(K.offset(loop, -0.02), zc, w, h);
/* plastic transport cap pushed over an open hose neck */
const capG = (pt, dir, r) => K.alignY(K.lathe([[0, 0], [r + 0.1, 0], [r + 0.14, 0.08], [r + 0.14, 0.62], [r + 0.04, 0.72], [0, 0.72]], 28), new T.Vector3(dir[0], dir[1], dir[2])).translate(pt[0], pt[1], pt[2]);
const bolts = (p, parent, list, k, geo) => list.length && inst(p, parent, geo || BOLT, k || 'zinc', list.map(q => K.mtx(q[0], q[1], q[2] || 0)));

/* cast-in marks: raised lettering on a plane lying just off a cast face (dir = face normal) */
function mark(p, holder, text, w, h, pos, dir, spin, key) {
  const k = 'mark' + Object.keys(p.mats).length, m = p.mats[k] = FBLook.castMark(text, w / h, key);
  const g = new T.PlaneGeometry(w, h);
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(dir[0], dir[1], dir[2]).normalize());
  if (spin) q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), spin));
  g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(pos[0], pos[1], pos[2]), q, new T.Vector3(1, 1, 1)));
  const mesh = reg(p, new T.Mesh(g, m)); mesh.castShadow = false; holder.add(mesh); return mesh;
}
/* Ribbed split conduit with end sleeves, and short pieces of harness tape.
   Use a swept diameter profile to keep the ribs perpendicular through bends. */
function conduit(a, pts, r=.39, pitch=.255, material='loom') {
  const cv=K.curve(pts), length=cv.getLength(), n=Math.min(110,Math.max(4,Math.floor(length/pitch)));
  const steps=n*(K.detail>.7?4:3), face=K.detail>.7?12:9;
  const fr=cv.computeFrenetFrames(steps,false), positions=[], index=[];
  const vertex=new T.Vector3();
  for(let i=0;i<=steps;i++){
    const t=i/steps, p=cv.getPointAt(t), u=fr.normals[i], v=fr.binormals[i];
    const radius=r*(.925-.075*Math.cos(TAU*t*n));
    for(let j=0;j<face;j++){
      const f=TAU*j/face;
      vertex.copy(p).addScaledVector(u,radius*Math.cos(f)).addScaledVector(v,radius*Math.sin(f));
      positions.push(vertex.x,vertex.y,vertex.z);
      if(i<steps){
        const k=i*face+j, l=i*face+(j+1)%face;
        index.push(k,l,k+face,l,l+face,k+face);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setIndex(index);g.computeVertexNormals();a(g,material);
  for(const f of [.05,.95]){
    const p=cv.getPointAt(f), dir=cv.getTangentAt(f);
    a(K.alignY(K.cyl(r*1.025,Math.min(.86,length*.095),16),dir).translate(p.x,p.y,p.z),'wire');
  }
}

/* ================= crankcase ================= */
function buildCase() {
  for (const b of [1, -1]) {
    const p = part(b > 0 ? 'caseR' : 'caseL', 'blk', 7, (b > 0 ? 'Right' : 'Left') + ' crankcase half', [4, 0, 0], `Cylinders ${b > 0 ? '1 and 3' : '2 and 4'}`,
      `A boxer block splits down the middle, along the crankshaft. This aluminium half carries cylinders ${b > 0 ? '1 and 3' : '2 and 4'} and half of every main bearing bore; bolted to its twin it clamps the crankshaft in place.`, {casing: true});
    const a = hb(p, b), cs = CY.filter(c => c.b === b), X = v => b * v;
    /* cylinder section: a cast outline that hugs the two bores, swells round each head bolt and runs out to
       full height at the open end (the other bank's cylinder sits opposite), then the machined deck face */
    const bz = b > 0 ? [-13.675, -2.825, 8.025] : [-8.025, 2.825, 13.675];
    const mid = (cs[0].z + cs[1].z) / 2, endZ = b > 0 ? 9.6 : -9.6;
    const outline = (g, f, n = 640) => K.blob(cs.map(c => ({x: -c.z, y: 0, r: 6.1 + g}))
      .concat([{x: -mid, y: 0, r: 5.7 + g}, {x: -endZ, y: 0, w: 9.6 + 2 * g, h: 12.0 + 2 * g, r: 1.6 + g}])
      .concat(bz.flatMap(z => [{x: -z, y: 5.35, r: 1.05 + g}, {x: -z, y: -5.35, r: 1.05 + g}])), f, n, [-ZL, ZL, -9, 9]);
    const DECKO = outline(0, 0.6);
    const deck = () => {
      const s = K.loopShape(DECKO);
      cs.forEach(c => {
        s.holes.push(K.circ(4.6, -c.z, 0));
        /* Jacket windows follow the bore. Six bridges retain the cylinder wall.
           The smaller holes in the gasket meter flow into the head. */
        for (const d of [35, 90, 145, 215, 270, 325]) {
          const slot = [], a = (d-15)*D, b = (d+15)*D;
          const add = (t,u) => slot.push([-c.z+5.2*Math.cos(t)+.38*Math.cos(u),5.2*Math.sin(t)+.38*Math.sin(u)]);
          for (let j=0;j<8;j++) { const t=a+(b-a)*j/8; add(t,t); }
          for (let j=0;j<8;j++) add(b,b+Math.PI*j/8);
          for (let j=0;j<8;j++) { const t=b-(b-a)*j/8; add(t,t+Math.PI); }
          for (let j=0;j<8;j++) add(a,a+Math.PI*(1+j/8));
          s.holes.push(K.loopPath(slot));
        }
      });
      bz.forEach(z => { s.holes.push(K.circ(0.48, -z, 5.35)); s.holes.push(K.circ(0.48, -z, -5.35)); });
      return s;
    };
    a(K.ext(deck(), X(9.0), X(DECK - 0.06), 'x', 0.1, 2), 'cast');
    a(K.ext(deck(), X(DECK - 0.06), X(DECK), 'x', 0), 'mach');
    /* engine mount pad on the underside, with two studs */
    a(K.xf(K.rbox(3.8, 2.4, 5.4, 0.55), [X(12.6), -6.3, 0]), 'cast');
    a(K.xf(K.rbox(3.2, 0.12, 4.8, 0.05), [X(12.6), -7.52, 0]), 'mach');
    bolts(p, p.h[b], [[[X(12.6), -7.58, -1.5], [0, -1, 0]], [[X(12.6), -7.58, 1.5], [0, -1, 0]]], 'bolt', NUT);
    /* rubber engine mount on its bracket */
    a(K.xf(K.rbox(4.4, 0.35, 5.0, 0.12), [X(12.6), -8.35, 0]), 'dsteel');
    a(K.xf(K.lathe([[0, 0], [1.5, 0], [1.75, 0.35, 1], [1.75, 1.25, 1], [1.5, 1.6], [0, 1.6]], 32), [X(12.6), -10.15, 0]), 'rubber');
    a(K.xf(K.rbox(3.6, 0.35, 3.6, 0.12), [X(12.6), -10.35, 0]), 'dsteel');
    a(K.xf(K.cyl(0.32, 1.4, 12), [X(12.6), -11.1, 0]), 'bolt');
    /* coolant passage boss and hose stub on the top of the barrel at the open end */
    a(K.xf(K.lathe([[0, 0], [1.05, 0], [1.05, 0.9], [0.95, 1.0], [0, 1.0]], 32), [X(17.6), 5.55, endZ + (b > 0 ? 0.6 : -0.6)]), 'cast');
    a(K.xf(K.lathe([[0.42, 0.9], [0.62, 0.9], [0.62, 1.7], [0.7, 1.8], [0.7, 1.95], [0.55, 2.1], [0.42, 2.1]], 24), [X(17.6), 5.55, endZ + (b > 0 ? 0.6 : -0.6)]), 'mach');
    /* The rod caps sweep past the case split. Leave room inside both rails
       and machine the through holes in the split faces as well as the flanges. */
    const inside = 7.90;
    for (const sy of [-1, 1]) {
      const rail = K.rrect(BL, 8.2 - inside, 0.12, 0, sy * (8.2 + inside) / 2);
      a(K.ext(rail, X(0.56), X(9.0), 'x', 0.04), 'cast');
      const fl = K.rrect(BL, 9.7 - inside, 0.65, 0, sy * (9.7 + inside) / 2);
      for (let z = -12.8; z <= 12.81; z += 3.2) fl.holes.push(K.circ(0.3, -z, sy * 8.95));
      a(K.ext(fl, X(0.04), X(0.6), 'x', 0.06), 'cast');
      a(K.ext(fl, 0, X(0.04), 'x', 0), 'mach');
    }
    /* Split bulkheads, with true semicircular passages at both crank exits.
       The two seal lips sit past the corresponding shaft shoulder. */
    const from = -Math.PI / 2, to = from + b * Math.PI;
    const halfWall = (r, width) => {
      const s = new T.Shape(), y = inside + 0.05;
      s.moveTo(0, r); s.lineTo(0, y); s.lineTo(X(width), y);
      s.lineTo(X(width), -y); s.lineTo(0, -y); s.lineTo(0, -r);
      s.absarc(0, 0, r, from, to, b < 0);
      return s;
    };
    const halfRing = (ri, ro) => {
      const s = new T.Shape();
      s.absarc(0, 0, ro, from, to, b < 0); s.lineTo(0, ri);
      s.absarc(0, 0, ri, to, from, b > 0); s.closePath();
      return s;
    };
    for (const end of [-1, 1]) {
      const front = end < 0, r = front ? 2.4 : 3.6, lip = front ? 1.68 : 2.36;
      a(K.ext(halfWall(r, 8.9), end * (ZL - 1.1), end * ZL, 'z', 0.065, 2, 24), 'cast');
      a(K.ext(halfRing(r - 0.1, r + 0.01), end * 13.32, end * 14.42, 'z', 0.018, 1, 24), 'mach');
      a(K.ext(halfRing(lip, r - 0.1), end * (front ? 14.03 : 13.72), end * 14.27, 'z', 0.04, 2, 24), 'rubber');
    }
    /* the barrels grow out of the case: the end of the ring is closed round the bores, and a cast fillet
       steps the barrel section down from the case outline instead of leaving a ledge */
    const shut = K.rrect(BL - 1.9, 16.04, 0.5); cs.forEach(c => shut.holes.push(K.circ(4.6, -c.z, 0)));
    a(K.ext(shut, X(8.3), X(9.3), 'x', 0), 'cast');
    const fil = K.loopShape(outline(1.6, 0.9, 360)); cs.forEach(c => fil.holes.push(K.circ(4.6, -c.z, 0)));
    a(K.ext(fil, X(8.9), X(10.3), 'x', 0.55, 4), 'cast');
    /* main bearing bulkheads with half shells */
    MAINS.forEach(mz => {
      const s = halfWall(2.7, 5.8);
      s.holes.push(K.circ(1.1, X(4.0), 4.3)); s.holes.push(K.circ(1.1, X(4.0), -4.3));
      a(K.ext(s, mz - 0.7, mz + 0.7, 'z', 0.08), 'cast');
      a(K.axis(new T.CylinderGeometry(2.68, 2.68, 1.4, 28, 1, true, b > 0 ? 0 : Math.PI, Math.PI), 'z').translate(0, 0, mz), 'zinc');
      for (const sy of [1, -1]) a(K.place(K.rib(7.6, 0.75, 0.38, 0.18), [X(4.8), sy * 8.2, mz], [0, sy, 0], [1, 0, 0]), 'cast');
    });
    mark(p, p.h[b], b > 0 ? 'A 12' : 'B 12', 2.6, 0.9, [X(15.2), 6.13, cs[0].z], [0, 1, 0], b > 0 ? -Math.PI / 2 : Math.PI / 2);
    mark(p, p.h[b], 'DATE', 1.4, 1.4, [X(12.0), 6.12, cs[1].z], [0, 1, 0]);
    /* bosses, cylinder ribs, knock sensor */
    cs.forEach(c => { for (const sy of [1, -1]) a(K.place(K.rib(10.6, 0.85, 0.42, 0.2), [X(15.6), sy * 6.02, c.z], [0, sy, 0], [1, 0, 0]), 'cast'); });
    if (b > 0) {
      a(K.xf(K.lathe([[0, 0], [0.75, 0], [0.75, 0.6], [0.5, 0.75], [0, 0.75]], 24), [5.2, 8.2, -2.4]), 'plastic');
      a(K.xf(K.rbox(1.2, 0.7, 0.8, 0.15), [5.2, 8.6, -1.4]), 'plastic');
    }
    /* flange bolts through both halves: heads on the right, nuts on the left */
    const list = [];
    for (let z = -12.8; z <= 12.81; z += 3.2) for (const sy of [1, -1]) list.push([[X(0.6), sy * 8.95, z], [b, 0, 0]]);
    bolts(p, p.h[b], list, b > 0 ? 'zinc' : 'bolt', b > 0 ? BOLT : NUT);
  }
  const p = part('liners', 'blk', 7, 'Cylinder liners', [4, 0, 0], 'Bore 84.0 mm',
    'Cast-iron sleeves give the pistons a hard-wearing bore inside the aluminium block. The 84 mm bore is smaller than the 90 mm stroke, a long-stroke layout chosen for low and mid-range torque.');
  CY.forEach(c => {
    const a=hb(p,c.b);
    a(latheX([[4.26,9],[4.6,9],[4.6,DECK-.02],[4.25,DECK-.02]], c.b, boreSegments(80)).translate(0,0,c.z), 'iron');
    a(latheX([[4.25,DECK-.02],[4.2,DECK-.09],[4.2,9.12],[4.26,9]], c.b, boreSegments(80)).translate(0,0,c.z), 'honed');
  });
}

/* ================= rotating assembly ================= */
function webShape() {
  const s = new T.Shape();
  s.absarc(R, 0, 3.0, -77 * D, 77 * D, false);
  s.absarc(0, 0, 6.2, 118 * D, 242 * D, false);
  s.closePath(); return s;
}
function buildRotating() {
  /* crankshaft */
  let p = part('crank', 'rot', 8, 'Crankshaft', [0, 0, 0], 'Stroke 90.0 mm · 5 main bearings',
    'Turns the pistons\u2019 back-and-forth motion into rotation. Opposed pistons move outward and inward together, so their forces cancel: that is why a flat-four runs smoothly without balance shafts. The shaft runs in five main bearings, and drilled passages carry oil from the mains to the crankpins.');
  let rg = grp(p, 0); A.crank = rg;
  let a = batch(p, rg);
  const jl = (r, w) => [[0, -w / 2], [r - 0.15, -w / 2], [r, -w / 2 + 0.15], [r, w / 2 - 0.15], [r - 0.15, w / 2], [0, w / 2]];
  const mainHalf = 0.8, pinHalf = 0.9, lap = 0.02;
  MAINS.forEach(z => {
    a(K.xf(K.lathe(jl(2.6, 2 * mainHalf), 48, 'z'), [0, 0, z]), 'oilSteel');
    a(K.xf(K.alignY(K.cyl(0.26, 0.02, 12), new T.Vector3(0, 1, 0)), [0, 2.6, z]), 'carbon');
  });
  CY.forEach((c, i) => {
    const f = c.phi * D, co = Math.cos(f), si = Math.sin(f);
    a(K.xf(K.lathe(jl(2.4, 2 * pinHalf), 48, 'z'), [R * co, R * si, c.z]), 'oilSteel');
    a(K.xf(K.alignY(K.cyl(0.24, 0.02, 12), new T.Vector3(co, si, 0)), [(R + 2.4) * co, (R + 2.4) * si, c.z]), 'carbon');
    /* Span the two actual journal faces, leaving the bearing lands free. */
    for (const side of [-1, 1]) {
      const from = c.z + side * (pinHalf - lap);
      const to = MAINS[side < 0 ? i : i + 1] - side * (mainHalf - lap);
      a(K.xf(K.ext(webShape(), from, to, 'z', 0.26, 3), null, [0, 0, f]), 'forged');
    }
  });
  const nose = MAINS[0] - mainHalf + lap, tail = MAINS[MAINS.length - 1] + mainHalf - lap;
  a(K.lathe([[0, -19.2], [1.4, -19.2], [1.4, -16.4], [1.6, -16.4], [1.6, -13.9], [2.2, -13.9], [2.2, nose - 0.16], [2.36, nose], [0, nose]], 40, 'z'), 'steel');
  a(K.xf(K.box(0.4, 0.24, 2.4), [0, 1.5, -15.1]), 'dsteel');
  a(K.lathe([[0, tail], [2.36, tail], [2.2, tail + 0.16], [2.2, 12.8], [3.4, 12.8], [3.4, 13.6], [0, 13.6]], 40, 'z'), 'forged');

  /* connecting rods: I-beam outline with a pocket, split cap, nuts and bush */
  p = part('rods', 'rot', 8, 'Connecting rods', [3, 0, 0], 'About 130 mm centre to centre (modelled)',
    'Link each piston to its crankpin. Because the rod swings as the crank turns, piston motion is not a pure sine wave: the piston moves faster near the top of its stroke than near the bottom. The big end splits so it can be bolted round the crankpin.');
  const rodO = () => { const s = new T.Shape(); s.absarc(0, 0, 3.2, 50 * D, 310 * D, false); s.absarc(L, 0, 1.65, 260 * D, 460 * D, false); s.closePath(); return s; };
  const slot = [[4.4, -0.95], [L - 2.7, -0.62], [L - 2.7, 0.62], [4.4, 0.95]];
  const rs = rodO(); rs.holes.push(K.circ(2.5), K.circ(1.18, L, 0), K.loopPath(slot));
  const web = K.poly(slot);
  const rodBody = K.merge([K.ext(rs, -0.75, 0.75, 'z', 0.12, 2, boreSegments(32)), K.ext(web, -0.26, 0.26, 'z', 0.04)]);
  const rodDark = K.merge([-1,1].flatMap(s => [
    K.xf(K.box(0.08, 0.68, 1.52), [0, s * 2.84, 0]),
    K.xf(K.hex(0.35, 0.42, 'x'), [-1.91, s * 2.34, 0]),
    K.xf(K.cyl(0.16, 0.24, 10, 'x'), [-2.19, s * 2.34, 0])]));
  const rodBush = K.xf(K.lathe([[1.003, -0.78], [1.18, -0.78], [1.18, 0.78], [1.003, 0.78], [1.003, -0.78]], boreSegments(48), 'z'), [L, 0, 0]);
  const bigBush=K.lathe([[2.402,-.755],[2.5,-.755],[2.5,.755],[2.402,.755],[2.402,-.755]],boreSegments(80),'z');
  A.rods = {};
  for (const b of [1, -1]) {
    const n = CY.filter(c => c.b === b).length, I = new T.Matrix4(), list = Array(n).fill(I);
    A.rods[b] = [inst(p, p.h[b], rodBody, 'forged', list), inst(p, p.h[b], rodDark, 'bolt', list), inst(p, p.h[b], rodBush, 'bronze', list), inst(p,p.h[b],bigBush,'oilSteel',list)];
  }

  /* pistons: ring lands and grooves, cut-away skirt, pin bosses, wrist pin, rings */
  p = part('pistons', 'rot', 8, 'Pistons', [7, 0, 0], 'Compression 10.5 : 1',
    'Aluminium pistons with two compression rings and an oil-control ring. At 10.5 : 1 compression they squeeze each charge to under a tenth of its volume before the spark. A short, coated skirt keeps each piston square in its bore.');
  // Estimated dome matched to this model's chamber and nominal 10.5:1 ratio.
  // [radius, distance from the pin axis, smooth shading] in 10 mm units.
  A.crown = [[4.13,3.08],[4,3.2],[3.82,3.58],[3.25,3.62,1],[2.85,3.69,1],[1.45,3.952,1],[0,3.98]];
  const up = [[0, 1.84], [1.5, 1.84], [2.4, 1.4], [3.55, 1.4], [3.55, 0.9], [4.13, 0.9], [4.13, 1.6], [3.85, 1.6], [3.85, 1.95], [4.13, 1.95], [4.13, 2.3], [3.85, 2.3], [3.85, 2.45], [4.13, 2.45],
    [4.13, 2.75], [3.85, 2.75], [3.85, 2.9], [4.13, 2.9], ...A.crown];
  const sk = [[3.75, .92],[3.75,-2.55],[4.10,-2.55],[4.15,-2.48],[4.17,-.6],[4.15,.92]];
  const cheeks = K.rrect(3.45,5.3,.45,-.82,0);
  cheeks.holes.push(K.circ(1.06,0,0));
  const boss=K.lathe([[1.005,1.25],[1.36,1.25],[1.36,3.25],[1.28,3.35],[1.005,3.35],[1.005,1.25]],boreSegments(48),'z');
  const pBody = K.merge([K.lathe(up, 80, 'x'),
    K.lathe(sk, 32, 'x', 40 * D, 100 * D), K.lathe(sk, 32, 'x', 220 * D, 100 * D),
    K.ext(cheeks,2.8,3.1,'z',.055),K.ext(cheeks,-3.1,-2.8,'z',.055),boss,boss.clone().rotateY(Math.PI)]);
  const coating=K.merge([46,226].map(a=>K.lathe([[4.16,-2.34],[4.18,-.6],[4.16,.68]],32,'x',a*D,88*D)));
  /* Stagger the end gaps. Two thin rails flank the recessed oil expander. */
  const ring=(lo,hi,a,r=4.195)=>K.lathe([[3.86,lo],[r-.014,lo],[r,lo+.012],[r,hi-.012],[r-.014,hi],[3.86,hi],[3.86,lo]],96,'x',a*D,TAU-.009);
  const pRing=K.merge([ring(2.76,2.89,18),ring(2.31,2.44,168),ring(1.62,1.68,68),ring(1.87,1.93,248)]);
  const expander=K.merge([ring(1.68,1.87,270,4.035), ...Array.from({length:48},(_,i)=>
    K.lathe([[4.03,1.69],[4.10,1.71],[4.10,1.84],[4.03,1.86]],3,'x',TAU*i/48,.064))]);
  const pPin = K.lathe([[0.62, -3.0], [1.0, -3.0], [1.0, 3.0], [0.62, 3.0], [0.62, -3.0]], 28, 'z');
  A.pistons = {};
  for (const b of [1, -1]) {
    const list = Array(2).fill(new T.Matrix4());
    A.pistons[b] = [inst(p, p.h[b], pBody, 'piston', list), inst(p, p.h[b], pRing, 'dsteel', list), inst(p, p.h[b], pPin, 'oilSteel', list),
      inst(p,p.h[b],coating,'anodized',list),inst(p,p.h[b],expander,'bronze',list)];
  }

  /* flywheel */
  p = part('fly', 'rot', 8, 'Flywheel', [0, 0, 9], 'Turns at engine speed',
    'A heavy disc on the rear of the crankshaft that smooths the gaps between power strokes and carries the starter ring gear. The machined face is where the clutch grips. Versions with an automatic gearbox use a lighter flexplate.');
  rg = grp(p, 0); A.fly = rg; a = batch(p, rg);
  a(K.lathe([[0, 13.6], [2.3, 13.6], [2.3, 15.75], [4.2, 15.75], [4.6, 15.95], [12.7, 15.95], [12.95, 16.1], [12.95, 16.62], [12.8, 16.75], [12.4, 16.8], [7.2, 16.8], [7.0, 16.55], [3.4, 16.55], [3.4, 16.4], [0, 16.4]], 96, 'z'), 'forged');
  a(K.lathe([[7.3, 16.78], [12.2, 16.78], [12.2, 16.86], [7.3, 16.86], [7.3, 16.78]], 96, 'z'), 'mach');
  a(K.ext(K.gear(GEARS.ring, 13.25, 13.72, 12.85), 15.98, 16.66, 'z', 0.03), 'steel');
  for (let i = 0; i < 6; i++) { const t = (i + 0.5) * TAU / 6; a(K.xf(K.lathe([[0, 16.55], [0.55, 16.55], [0.55, 16.82], [0, 16.82]], 16, 'z'), [5.3 * Math.cos(t), 5.3 * Math.sin(t), 0]), 'dsteel'); }
  bolts(p, rg, Array.from({length: 6}, (_, i) => [[1.7 * Math.cos(i * TAU / 6), 1.7 * Math.sin(i * TAU / 6), 16.4], [0, 0, 1]]), 'bolt', BOLTS);
  a(K.lathe([[2.3, 14.35], [3.0, 14.35], [3.0, 14.75], [2.3, 14.75], [2.3, 14.35]], 40, 'z'), 'rubber');

  /* crank pulley / harmonic damper */
  p = part('damper', 'rot', 2, 'Crank pulley and damper', [0, 0, -17.8], 'Turns at engine speed',
    'Drives the accessory belt from the front of the crankshaft. A rubber ring between the hub and the outer ring soaks up torsional vibration of the crank.');
  rg = grp(p, 0); A.damper = rg; a = batch(p, rg);
  const damperWeb = K.hole(K.circS(4.76), K.circ(2.32));
  for (let i = 0; i < 4; i++)
    damperWeb.holes.push(driveSlot(3.44, .575, .29 + i*TAU/4, .39));
  a(K.ext(damperWeb, -22.31, -21.58, 'z', .15, 2, 32), 'pulleyBlack');
  a(K.lathe([[4.19,-22.30],[4.38,-22.54,1],[4.56,-22.76],[4.64,-22.76],
    [4.64,-22.25],[4.19,-22.30]],64,'z'),'enamel');
  // The nose of the shaft fits inside the damper. The front bolt and
  // washer clamp the hub against it.
  a(K.lathe([[.78,-22.95],[1.94,-22.95],[2.27,-22.73,1],[2.42,-22.32],[2.42,-21.6],
    [1.86,-21.26],[1.86,-17.4],[1.425,-17.4],[1.425,-19.2],[.78,-19.2],
    [.78,-22.95]], boreSegments(40), 'z'), 'pulleyBlack');
  a(K.cyl(.75,3.82,24,'z').translate(0,0,-21.11),'steel');
  a(K.lathe([[4.51,-22.89],[4.98,-22.89],[5.09,-22.76],[5.09,-20.46],[4.65,-20.46],
    [4.51,-20.68],[4.51,-22.89]], 64, 'z'), 'pulleyBlack');
  a(K.lathe([[5.09,-22.67],[5.49,-22.67],[5.49,-20.64],[5.09,-20.64],[5.09,-22.67]], 64, 'z'), 'seal');
  a(sheave(DAMP, 5.49), 'pulleyBlack');
  a(K.torus(5.82, 0.088, 'z', 72, 5).translate(0, 0, -23.05), 'pulleyBlack');
  a(K.lathe([[.78,-23.17],[1.60,-23.17],[1.74,-23.09],[1.74,-22.95],
    [.78,-22.95],[.78,-23.17]],40,'z'),'mach');
  a(driveFastener(1.19,.94).rotateZ(.19).translate(0,0,-23.17),'galvanized');
  a(K.box(0.11, 0.43, 0.04).translate(0, 6.08, -23.07), 'ceramic');

  /* crank sprocket (two chains) */
  p = part('csprk', 'tim', 5, 'Crankshaft sprocket', [0, 0, -6], '2 : 1 reduction to the cams',
    'Drives both timing chains. It has half as many teeth as each cam sprocket, which halves the camshaft speed.');
  rg = grp(p, 0); A.csprk = rg; a = batch(p, rg);
  for (const b of [1, -1]) a(K.ext(K.sprocket(GEARS.crank, RP_CRANK, 0.19, RP_CRANK + 0.26, seat(b, 0), 1.2), ZS[b] - 0.14, ZS[b] + 0.14, 'z', 0.03), 'steel');
  a(K.lathe([[1.2, -16.3], [1.48, -16.3], [1.48, -14.9], [1.2, -14.9], [1.2, -16.3]], 40, 'z'), 'steel');
}

/* ================= heads and valvetrain ================= */
/* Estimated finger geometry in valve coordinates. U points up the valve stem
   toward the cam. V points away from the plug, toward the outside of the head.
   The circular pad wipes across the stem as the arm swings about the Z pin. */
const PIVOT_U = 7.82, ARM = 2.30, PAD = 0.23, ROLLER = 0.72, ROLLER_V = 1.0;
const ROLLER_U = CAM_U - Math.sqrt((RB + ROLLER) ** 2 - (ROLLER_V-CAM_V) ** 2);
const PIN_X = ROLLER_U - PIVOT_U, PIN_Y = ROLLER_V - ARM;
const SPRING_BASE = 3.6, RETAINER = 6.65;

/* Follow the centre of the roller in the rotating cam frame. The cam surface
   is one roller radius inward, normal to this path. Its relative arc length
   also determines the roller's no-slip rotation, including in reverse. */
function rollerProfile(hand, duration) {
  const w = duration * D / 4, n = 720, step = TAU / n;
  const pts = [], spin = new Float64Array(n + 1);
  let lastRate = 0;
  for (let i = 0; i <= n; i++) {
    const t = -Math.PI + i * step, q = Math.abs(t) / w;
    const dl = q >= 1 ? 0 : -Math.sign(t) * RATE / w * Math.min(q / NOSE, 1, (1 - q) / RAMP);
    const sn = liftAt(q) / ARM, co = Math.sqrt(1 - sn * sn), dAngle = dl / (ARM * co);
    const ru = PIN_X * co + PIN_Y * sn, rv = PIN_Y * co - PIN_X * sn;
    const x = PIVOT_U + ru - CAM_U, y = hand * (ARM + rv - CAM_V);
    const dx = rv * dAngle + y, dy = -hand * ru * dAngle - x, speed = Math.hypot(dx, dy);
    const rate = 1 - speed / ROLLER;
    if (i) spin[i] = spin[i - 1] + (lastRate + rate) * step / 2;
    lastRate = rate;
    if (i === n || (q > 1 && i % 4)) continue;
    const px = x + ROLLER * dy / speed, py = y - ROLLER * dx / speed;
    pts.push([px * Math.cos(t) + py * Math.sin(t), py * Math.cos(t) - px * Math.sin(t)]);
  }
  const shape = K.poly(pts.reverse());
  function spinAt(angle) {
    const cycle = (angle + Math.PI) / TAU, turns = Math.floor(cycle);
    const f = (cycle - turns) * n, i = Math.min(n - 1, Math.floor(f));
    return turns * spin[n] + spin[i] + (f - i) * (spin[i + 1] - spin[i]);
  }
  return {shape, spinAt};
}

/* The spring wire keeps its diameter. Compression changes the pitch of the
   active turns while both end coils stay seated on their respective faces. */
function springGeometry() {
  const turns = 6, wire = 0.13, radius = 0.90, pitch = 2 * wire + 0.014;
  const length = RETAINER - SPRING_BASE, free = length - 2 * wire - turns * pitch;
  const n = turns * (K.detail === 1 ? 28 : 16), sides = K.detail === 1 ? 12 : 8;
  const p = [], norm = [], delta = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const f = turns * i / n, t = TAU * f, cx = Math.cos(t), cz = Math.sin(t);
    const active = Math.max(0, Math.min(1, (f - 0.75) / (turns - 1.5)));
    for (let j = 0; j < sides; j++) {
      const a = TAU * j / sides, co = Math.cos(a), si = Math.sin(a), r = radius + wire * co;
      p.push(cx * r, wire + f * pitch + active * free + si * wire, cz * r);
      norm.push(cx * co, si, cz * co);
      delta.push(0, -LIFT * active, 0);
      if (i === n) continue;
      const k = i * sides + j, l = i * sides + (j + 1) % sides;
      idx.push(k, l, k + sides, l, l + sides, k + sides);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(norm, 3));
  g.setIndex(idx); g.morphTargetsRelative = true;
  g.morphAttributes.position = [new T.Float32BufferAttribute(delta, 3)];
  return g;
}

function buildFingers(b, items) {
  const p = part(b > 0 ? 'rockR' : 'rockL', 'hd', 6, 'Roller rockers, ' + (b > 0 ? 'right' : 'left') + ' bank', [5, 0, 0],
    '8 rollers · 23 mm pivot to valve (modelled)',
    'The lobe rolls against the centre of a forked arm. A fixed pivot supports one end and a rounded pad pushes the valve stem at the other. As the lobe moves away, the spring closes the valve and returns the roller to the base circle.');
  const pivots = items.map(it => new T.Matrix4().makeRotationFromQuaternion(it.basis).setPosition(it.pivot));
  const mesh = (geo, key) => inst(p, p.h[b], geo, key, pivots);
  const onPin = g => g.translate(PIN_X, PIN_Y, 0);
  /* Split cheeks straddle the lobe. Both bearing bores pass completely through
     the cheeks and have a visible bronze bush and a shouldered axle. */
  const outline = K.wrap([{x: 0, y: 0, r: 0.36}, {x: PIN_X, y: PIN_Y, r: 0.42}, {x: 0, y: -ARM, r: PAD}], 80).pts;
  const side = K.loopShape(outline, [K.circ(0.245), K.circ(0.22, PIN_X, PIN_Y)]);
  const arm = mesh(K.merge([K.ext(side, -0.95, -0.75, 'z', 0.035, 2), K.ext(side, 0.75, 0.95, 'z', 0.035, 2)]), 'forged');
  const pad = mesh(K.cyl(PAD, 1.78, 48, 'z').translate(0, -ARM, 0), 'oilSteel');
  const pedestal = mesh(K.merge([
    K.lathe([[0, -4.56], [0.49, -4.56], [0.49, -4.0], [0.42, -3.94], [0.42, -1.1],
      [0.47, -1.04], [0.47, -0.92], [0.35, -0.82], [0.35, 0], [0, 0]], 24, 'x'),
    K.lathe([[0.19, -0.72], [0.36, -0.72], [0.40, -0.64], [0.40, 0.64], [0.36, 0.72], [0.19, 0.72], [0.19, -0.72]], 24, 'z'),
    K.cyl(0.19, 2.04, 24, 'z')
  ]), 'castDk');
  const sleeve = (r, o) => K.lathe([[r, -0.97], [o, -0.97], [o, 0.97], [r, 0.97], [r, -0.97]], 24, 'z');
  const bush = mesh(K.merge([sleeve(0.19, 0.245), onPin(sleeve(0.16, 0.22))]), 'bronze');
  const axle = mesh(onPin(K.cyl(0.16, 2.02, 20, 'z')), 'zinc');
  const roller = mesh(K.lathe([[0.226, -0.70], [0.46, -0.70], [0.46, -0.67], [0.65, -0.67],
    [ROLLER, -0.62], [ROLLER, 0.62], [0.65, 0.67], [0.46, 0.67], [0.46, 0.70],
    [0.226, 0.70], [0.226, -0.70]], 72, 'z'), 'oilSteel');
  const oil = mesh(K.merge([-1, 1].flatMap(sign => [0, 1.8, 3.9].map(a =>
    K.cyl(0.052, 0.009, 10, 'z').translate(0.56 * Math.cos(a), 0.56 * Math.sin(a), sign * 0.67)))), 'carbon');
  return {items, arm, pad, axle, bush, roller, oil, pedestal};
}

function buildHeads() {
  A.valves = {}; A.rockers = {}; A.cams = []; A.sprk = [];
  for (const b of [1, -1]) {
    const X = v => b * v, cs = CY.filter(c => c.b === b);
    /* head casting */
    const p = part(b > 0 ? 'headR' : 'headL', 'hd', 6, (b > 0 ? 'Right' : 'Left') + ' cylinder head', [5, 0, 0], 'DOHC, 4 valves per cylinder',
      'Aluminium head with a pent-roof combustion chamber over each cylinder, intake ports on top, exhaust ports underneath and towers that carry two camshafts. A boxer needs a head for each bank, so it carries two of everything in the valvetrain. The multi-layer steel gasket seals it to the block.', {casing: true});
    const a = hb(p, b);
    FBHeads.build({a,b,cs,A,DECK,BL,VA,VHX,VY,VZ});
    /* the open end of the head (beyond its two cylinders): lifting eye and coolant outlet */
    const oz = b > 0 ? 1 : -1, ex = X(DECK + 5.6);
    const eye = K.loopShape(K.blob([{x: ex, y: 8.75, r: 1.0}, {x: ex, y: 7.65, w: 3.0, h: 1.3, r: 0.3}], 0.45, 200), [K.circ(0.48, ex, 8.75)]);
    a(K.ext(eye, oz * 12.3 - 0.3, oz * 12.3 + 0.3, 'z', 0.08, 2), 'cast');
    const co = [X(DECK + 3.0), 7.0, oz * 8.8];
    a(K.xf(K.lathe([[0, 0], [1.15, 0], [1.15, 0.75, 1], [0.8, 0.95], [0.72, 1.0]].concat([[0.72, 2.0], [0.82, 2.1], [0.82, 2.25], [0.6, 2.35], [0, 2.35]]), 36), co), 'cast');
    for (const dz of [-1.0, 1.0]) a(K.xf(K.cyl(0.38, 0.5, 18), [co[0] + X(1.0), 7.45, co[2] + dz]), 'cast');
    /* cam towers and bearing caps */
    const capBolt = K.boltGeo(.36,.17);
    JR[b].forEach(z => {
      FBHeads.bearing(a,b,HX,CAMY,z,DECK);
      bolts(p,p.h[b],[CAMY+1.85,CAMY-1.85,-CAMY+1.85,-CAMY-1.85].map(y =>
        [[X(HX+1.68),y,z],[b,0,0]]),'bolt',capBolt);
    });
    // The studs stay in the head when the header and its nuts are removed.
    for(const c of cs)for(const dz of [-1.75,1.75]){
      a(K.cyl(.15,1.34,16,'y').translate(X(DECK+4.6),-8.07,c.z+dz),'bolt');
    }

    /* Valves, springs, split keepers, retainers and roller followers. */
    const vp = part(b > 0 ? 'valR' : 'valL', 'hd', 6, 'Valves, ' + (b > 0 ? 'right' : 'left') + ' bank', [5, 0, 0], '8 valves, about 9 mm lift (modelled)',
      'Two intake valves above and two exhaust valves below serve each cylinder. A roller rocker opens each valve against its spring. The spring bears on the retainer, which locks to the stem with split keepers.');
    const tip = PIVOT_U - PAD;
    const valve = s => K.lathe([[0, 0], [s, 0], [s, 0.12], [s - 0.12, 0.26, 1], [0.6, 0.75, 1], [0.32, 1.5], [0.28, 2.0], [0.28, 6.76], [0.21, 6.81], [0.21, 7.03], [0.28, 7.08], [0.28, tip - 0.03], [0.25, tip], [0, tip]], 28);
    const keeper = [[0.29, 6.66], [0.33, 6.66], [0.42, 7.12], [0.29, 7.12], [0.29, 7.06],
      [0.22, 7.02], [0.22, 6.82], [0.29, 6.78], [0.29, 6.66]];
    const geo = {
      vin: valve(1.5), vex: valve(1.25), spr: springGeometry(),
      seat: K.lathe([[0.62, 3.25], [1.08, 3.25], [1.08, SPRING_BASE], [0.62, SPRING_BASE], [0.62, 3.25]], 32),
      ret: K.lathe([[0.33, RETAINER], [1.06, RETAINER], [1.06, 6.77], [0.97, 6.83], [0.57, 6.99], [0.48, 7.09], [0.42, 7.09], [0.33, RETAINER]], 36),
      keepers: K.merge([0, Math.PI].map(a => K.lathe(keeper, 20, 'y', a + 0.035, Math.PI - 0.07)))
    };
    const profiles = {1: rollerProfile(b, EV.inD), '-1': rollerProfile(-b, EV.exD)};
    const items = [];
    cs.forEach(c => { for (const s of [1, -1]) for (const dz of [-VZ, VZ]) {
      const u = new T.Vector3(b * Math.cos(VA), s * Math.sin(VA), 0);
      const v = new T.Vector3(-b * Math.sin(VA), s * Math.cos(VA), 0), hand = b * s;
      const p0 = new T.Vector3(X(VHX), s * VY, c.z + dz);
      const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u, v, new T.Vector3(0, 0, hand)));
      items.push({c, s, u, v, p0, hand, basis, profile: profiles[s], rollerRadius: ROLLER, padRadius: PAD,
        camCenter: new T.Vector3(X(HX),s*CAMY,p0.z), pivot: p0.clone().addScaledVector(u, PIVOT_U).addScaledVector(v, ARM),
        roller: new T.Vector3(), pad: new T.Vector3(), springSeat: p0.clone().addScaledVector(u, SPRING_BASE)});
    } });
    const I = items.map(() => new T.Matrix4());
    A.valves[b] = {items,
      vin: inst(vp, vp.h[b], geo.vin, 'steel', items.filter(i => i.s > 0).map(() => new T.Matrix4())),
      vex: inst(vp, vp.h[b], geo.vex, 'steel', items.filter(i => i.s < 0).map(() => new T.Matrix4())),
      spr: inst(vp, vp.h[b], geo.spr, 'zinc', items.map(it => K.mtx(it.springSeat.toArray(), it.u.toArray()))),
      seat: inst(vp, vp.h[b], geo.seat, 'dsteel', items.map(it => K.mtx(it.p0.toArray(), it.u.toArray()))),
      ret: inst(vp, vp.h[b], geo.ret, 'bolt', I), keepers: inst(vp, vp.h[b], geo.keepers, 'oilSteel', I)};
    A.rockers[b] = buildFingers(b, items);

    /* camshafts with AVCS phasers and sprockets */
    const cp = part(b > 0 ? 'camR' : 'camL', 'hd', 5, 'Camshafts, ' + (b > 0 ? 'right' : 'left') + ' bank', [9, 0, 0], 'Half crankshaft speed · dual AVCS',
      'An intake and an exhaust camshaft turn at half crankshaft speed, one lobe per valve. Oil-pressure phasers in the sprockets (dual AVCS) twist each cam against its sprocket to shift valve timing: more overlap and torque at low revs, better breathing at high revs.');
    for (const s of [1, -1]) {
      const g = grp(cp, b, [X(HX), s * CAMY, 0]), ca = batch(cp, g);
      const zs = ZS[b], front = zs + 0.25;
      ca(K.lathe([[0, front - 0.6], [1.1, front - 0.6], [1.1, 13.4], [0, 13.4]], 32, 'z'), 'steel');
      JR[b].forEach(z => ca(K.xf(K.lathe([[0, -0.5], [1.38, -0.5], [1.45, -0.43], [1.45, 0.43], [1.38, 0.5], [0, 0.5]], 36, 'z'), [0, 0, z]), 'steel'));
      cs.forEach(c => {
        const pk = c.fire + (s > 0 ? EV.inO + EV.inD / 2 : EV.exO + EV.exD / 2);
        const alpha = Math.atan2(s * Math.sin(VA), b * Math.cos(VA)) - pk * D / 2;
        for (const dz of [-VZ, VZ]) ca(K.ext(profiles[s].shape, c.z + dz - 0.6, c.z + dz + 0.6, 'z', 0.06).rotateZ(alpha), 'oilSteel');
      });
      const sgp = grp(cp, b, [X(HX), s * CAMY, 0]), sa = batch(cp, sgp), j = (b > 0) === (s < 0) ? 1 : 2;
      sa(K.lathe([[0, -14.5], [2.5, -14.5], [2.6, -14.6], [2.6, front], [2.0, front], [0, front]], 48, 'z'), 'cast');
      sa(K.ext(K.sprocket(GEARS.cam, RP_CAM, 0.19, RP_CAM + 0.27, seat(b, j), 1.2, [[2.2, 0, 0.45], [-1.1, 1.9, 0.45], [-1.1, -1.9, 0.45]]), zs - 0.14, zs + 0.14, 'z', 0.03), 'steel');
      sa(K.lathe([[0, zs - 0.14], [2.35, zs - 0.14], [2.35, zs - 0.38], [2.15, zs - 0.5], [0, zs - 0.5]], 48, 'z'), 'cast');
      for (let k = 0; k < 4; k++) sa(K.xf(K.hex(0.26, 0.16, 'z'), [1.65 * Math.cos(k * Math.PI / 2 + 0.4), 1.65 * Math.sin(k * Math.PI / 2 + 0.4), zs - 0.58]), 'bolt');
      A.sprk.push(sgp);
      ca(K.xf(K.hex(0.7, 0.45, 'z'), [0, 0, zs - 0.72]), 'bolt');
      A.cams.push({g, s, b});
    }

    /* cam cover */
    const vc = part(b > 0 ? 'covR' : 'covL', 'hd', 3, (b > 0 ? 'Right' : 'Left') + ' cam cover', [14, 0, 0], 'Seals the valvetrain in oil',
      'A ribbed cover over each head\u2019s camshafts. The coil packs reach the spark plugs through sealed tubes in the cover.', {casing: true});
    const c2 = hb(vc, b), root = DECK + 9.62, crest = HX + 3.16, web = HX + 2.52;
    // Thin-walled casting around the rotating lobes. The narrow centre web carries
    // the plug seals. X is measured outwards from the crank on either bank.
    const rim = (inner=14.18) => K.hole(K.rrect(BL + 0.14, 16.98, 0.82), K.rrHole(BL - 1.35, inner, 0.39));
    c2(K.ext(rim(), X(root), X(root + 0.11), 'x', 0.02, 1, 6), 'seal');
    c2(K.ext(rim(14.64), X(root + 0.11), X(root + 0.39), 'x', 0.055, 1, 6), 'valveCover');
    const shell = new T.Shape();
    shell.moveTo(root + 0.29, 8.39); shell.lineTo(HX + 1.06, 8.39);
    shell.quadraticCurveTo(crest, 8.39, crest, 6.43); shell.lineTo(crest, 2.86);
    shell.quadraticCurveTo(crest, 1.69, web, 1.14); shell.lineTo(web - 0.43, 1.14);
    shell.quadraticCurveTo(crest - 0.43, 1.88, crest - 0.43, 2.92);
    shell.lineTo(crest - 0.43, 6.38); shell.quadraticCurveTo(crest - 0.43, 7.95, HX + 1.06, 7.95);
    shell.lineTo(root + 0.29, 7.95); shell.closePath();
    const bridge = K.rrect(BL - 0.34, 2.32, 0.09);
    cs.forEach(c => bridge.holes.push(K.circ(0.99, -c.z, 0)));
    c2(K.ext(bridge, X(web - 0.43), X(web), 'x', 0.04, 1, 12), 'valveCover');
    // End walls close the cavity. The two front bores let the cam snouts
    // pass through to the timing drive without intersecting a solid end cap.
    const endProfile = [[root + 0.3, 8.34], [HX + 1.05, 8.34], [HX + 1.91, 8.17],
      [crest - 0.51, 7.76], [crest - 0.12, 7.13], [crest - 0.04, 6.40], [crest - 0.04, 2.88],
      [crest - 0.18, 2.0], [web - 0.06, 1.12]];
    const endWall = () => K.poly(endProfile.concat(endProfile.slice().reverse().map(([x, y]) => [x, -y])));
    const frontWall = endWall();
    for (const s of [1, -1]) frontWall.holes.push(K.circ(1.32, HX, s * CAMY));
    const bank = g => b < 0 ? g.rotateZ(Math.PI) : g;
    c2(bank(K.ext(frontWall, -14.39, -13.79, 'z', 0.045, 1, 14)), 'valveCover');
    c2(bank(K.ext(endWall(), 13.79, 14.39, 'z', 0.045)), 'valveCover');
    const cb = [];
    for (const sy of [1, -1]) {
      const wall = K.ext(shell, -14.36, 14.36, 'z', 0.05, 1, 12);
      c2(bank(sy === b ? wall : wall.rotateX(Math.PI)), 'valveCover');
      c2(K.place(K.rib(26.7, 0.23, 0.19, 0.08), [X(crest - 0.04), sy * 5.17, 0], [b, 0, 0], [0, 0, 1]), 'valveCover');
      for (const z of [-11.3, -5.8, 0, 5.8, 11.3]) {
        c2(K.place(K.rib(2.8, 0.35, 0.24, 0.10), [X(crest - 0.05), sy * 4.18, z], [b, 0, 0], [0, 1, 0]), 'valveCover');
      }
      for (const z of [-12.4, -6.2, 0, 6.2, 12.4]) {
        const y = sy * 8.67;
        c2(K.xf(K.cyl(0.78, 1.23, 16, 'x'), [X(root + 0.75), y, z]), 'valveCover');
        c2(K.xf(K.cyl(0.73, 0.11, 16, 'x'), [X(root + 1.41), y, z]), 'seal');
        cb.push([[X(root + 1.46), y, z], [b, 0, 0]]);
      }
    }
    cs.forEach(c => {
      c2(latheX([[0.98, web - 0.1], [1.23, web - 0.1], [1.17, crest], [0.98, crest], [0.98, web - 0.1]], b, 24).translate(0, 0, c.z), 'valveCover');
      c2(latheX([[0.88, crest - 0.17], [1.01, crest - 0.17], [1.08, crest + 0.11], [0.88, crest + 0.11], [0.88, crest - 0.17]], b, 24).translate(0, 0, c.z), 'seal');
    });
    bolts(vc, vc.h[b], cb, 'bolt', BOLTS);
    /* cam angle sensor on the back of the head, reading the intake cam */
    c2(K.xf(K.lathe([[0, 14.35], [0.95, 14.35], [0.95, 14.85], [0, 14.85]], 28, 'z'), [X(30.2), 5.3, 0]), 'cast');
    c2(K.xf(K.rbox(2.2, 0.9, 0.25, 0.1), [X(30.2) - b * 0.8, 5.3, 14.95]), 'plastic');
    c2(K.xf(K.cyl(0.55, 1.1, 24, 'z'), [X(30.2), 5.3, 15.55]), 'plastic');
    c2(K.xf(K.rbox(0.9, 1.0, 0.9, 0.15), [X(30.2), 6.15, 15.9]), 'plastic');
    bolts(vc, vc.h[b], [[[X(30.2) - b * 1.55, 5.3, 15.08], [0, 0, 1]]], 'bolt', BOLTS);
    // Oil filler sits above the front timing case. The side walls have
    // separate raised inspection lands, a seam and exposed plug-tube fasteners.
    for(const sy of [-1,1]){
      for(const z of [-9.25,0,9.25]){
        const boss=K.rrect(3.1,4.0,1.28,-z,sy*4.48);
        c2(K.ext(boss,X(crest-.34),X(crest+.31),'x',.18,3,9),'valveCover');
        c2(K.cyl(.69,.26,20,'x').translate(X(crest+.34),sy*4.47,z),'aluminum');
        c2(K.hex(.53,.47,'x').translate(X(crest+.61),sy*4.47,z),'zinc');
      }
    }
    if(b<0){
      // Pressed bracket supporting the harness, folded edge and two retaining ears.
      c2(K.rbox(4.42,.20,11.45,.082).translate(-34.63,8.76,3.7),'galvanized');
      c2(K.rbox(.18,2.22,11.45,.07).translate(-36.75,7.7,3.7),'galvanized');
      for(const z of [-1,8.25]){
        c2(K.rbox(.25,.54,1.22,.10).translate(-33.1,8.61,z),'galvanized');
        c2(K.hex(.57,.36).translate(-33.55,9.04,z),'zinc');
      }
      for(const z of [.23,2.32,4.41,6.5]){
        c2(K.cyl(.43,.12,18,'x').translate(-36.87,7.87,z),'zinc');
      }
    }
  }
}

/* ================= timing drive ================= */
function buildTiming() {
  const p = part('chains', 'tim', 5, 'Timing chains', [0, 0, -12], (CH.P * 10).toFixed(2) + ' mm pitch · ' + CH.n + ' links per chain (modelled)',
    'Two roller chains link the crankshaft to the four camshafts, one chain per bank. Unlike the toothed belt on the earlier EJ-series boxers, a chain has no scheduled replacement. Watch the links travel at sprocket speed.');
  A.chains = [];
  /* inner links carry the rollers, outer links the pins; plates have the waisted figure-eight outline.
     Phones get plain box plates: the chain is hundreds of instances and only shows once the cover is off. */
  const pitch = CH.P, hp = pitch / 2;
  const plate = (hw, hr) => {
    const up = [], k = 14;
    for (let i = 0; i <= k; i++) {
      const x = -hp - hr + (2 * hp + 2 * hr) * i / k, c = r0 => Math.sqrt(Math.max(0, hr * hr - (Math.abs(x) - r0) ** 2));
      up.push([x, Math.max(Math.abs(x) > hp ? c(hp) : hr, hw + (hr - hw) * (x / hp) ** 2 * (Math.abs(x) < hp ? 1 : 0))]);
    }
    return K.poly(up.concat(up.slice().reverse().map(q => [q[0], -q[1]])));
  };
  const simple = K.detail < 1, pl = (sh, z0, z1) => simple ? K.xf(K.box(2 * hp + 0.4, 0.46, z1 - z0), [0, 0, (z0 + z1) / 2]) : K.ext(sh, z0, z1, 'z', 0);
  const pin = (r, l, seg) => [K.xf(K.cyl(r, l, seg, 'z'), [hp, 0, 0]), K.xf(K.cyl(r, l, seg, 'z'), [-hp, 0, 0])];
  const innerL = K.merge([pl(plate(0.2, 0.25), 0.16, 0.22), pl(plate(0.2, 0.25), -0.22, -0.16), ...pin(0.17, 0.32, simple ? 6 : 12)]);
  const outerL = K.merge([pl(plate(0.21, 0.26), 0.225, 0.285), pl(plate(0.21, 0.26), -0.285, -0.225), ...pin(0.085, 0.66, simple ? 5 : 8),
    ...(simple ? [] : [K.xf(K.cyl(0.12, 0.04, 8, 'z'), [hp, 0, 0.3]), K.xf(K.cyl(0.12, 0.04, 8, 'z'), [-hp, 0, 0.3]), K.xf(K.cyl(0.12, 0.04, 8, 'z'), [hp, 0, -0.3]), K.xf(K.cyl(0.12, 0.04, 8, 'z'), [-hp, 0, -0.3])])]);
  const gd = part('guides', 'tim', 5, 'Chain guides and tensioners', [0, 0, -12], 'Oil-fed tensioners',
    'Nylon-faced guides steer each chain and an oil-pressure tensioner keeps it taut, so cam timing does not drift as the chain wears or the engine warms up.');
  for (const b of [1, -1]) {
    const w = CH.loop[b], n = CH.n, mk = g => inst(p, p.h[0], g, 'dsteel', Array.from({length: n / 2}, () => new T.Matrix4()));
    A.chains.push({m: [mk(innerL), mk(outerL)], pts: w.pts, len: w.len, n, z: ZS[b]});
    /* guides along the long straight spans */
    const h = w.hull, ga = hb(gd, 0);
    for (let i = 0; i < h.length; i++) {
      const q0 = h[i], q1 = h[(i + 1) % h.length], l = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]);
      if (l < 6) continue;
      const ang = Math.atan2(q1[1] - q0[1], q1[0] - q0[0]), nx = Math.sin(ang), ny = -Math.cos(ang);
      const mx = (q0[0] + q1[0]) / 2 + nx * 0.5, my = (q0[1] + q1[1]) / 2 + ny * 0.5;
      ga(K.xf(K.rbox(l * 0.72, 0.5, 0.8, 0.18), [mx, my, ZS[b]], [0, 0, ang]), 'plastic');
      ga(K.xf(K.rbox(l * 0.72, 0.35, 0.95, 0.1), [mx + nx * 0.42, my + ny * 0.42, ZS[b]], [0, 0, ang]), 'castDk');
      if (ny > 0 === b > 0) {
        const tx = mx + nx * 1.4 - Math.cos(ang) * l * 0.18, ty = my + ny * 1.4 - Math.sin(ang) * l * 0.18;
        ga(K.xf(K.rbox(2.4, 1.3, 1.3, 0.25), [tx, ty, ZS[b]], [0, 0, ang]), 'cast');
        ga(K.xf(K.cyl(0.35, 1.1, 14), [tx - nx * 0.9, ty - ny * 0.9, ZS[b]], [0, 0, ang]), 'steel');
      }
    }
  }
  /* one-piece front cover: each bank's chain envelope, mirrored and joined with a fillet at the crank */
  const cv = part('cover', 'tim', 4, 'Timing cover', [0, 0, -15.8], 'Cast aluminium, carries the oil pump',
    'Seals the chain drive in oil at the front of the engine. It also houses the crank-driven oil pump and the front crankshaft seal.', {casing: true});
  /* the casting is full across the top (oil pump and water pump bosses sit there), so the flywheel does not show
     through above the crank in a front view */
  // The gasket and the flange follow the same scalloped outline.
  const loop = bowtie([{x: 0, y: 0, r: 3.3}, {x: HX, y: CAMY, r: 4.15}, {x: HX, y: -CAMY, r: 4.15},
    {x: HX + 4.28, y: 0, r: 2.30}, {x: HX + 4.28, y: 2.14, r: 2.30},
    {x: 0, y: -5.2, r: 2.0}, {x: 0, y: 4.7, r: 3.4}], 0.45)
    .filter((_, i) => i % (simple ? 3 : 2) === 0).map(([x, y]) => {
      const v = Math.abs(Math.abs(x) - 21.12) / 4.52;
      if (v < 1) y += Math.sign(y) * 0.53 * (1 + Math.cos(v * Math.PI));
      return [x, y];
    });
  const outer = K.offset(loop, 0.55), a = hb(cv, 0);
  const face = (path, bore) => {
    const sh = K.loopShape(path, [K.circ(bore)]);
    for (const b of [1, -1]) for (const s of [1, -1]) sh.holes.push(K.circ(2.48, b * HX, s * CAMY));
    return sh;
  };
  a(K.ext(face(outer, 1.75), -17.05, -16.67, 'z', 0.11, 2), 'cast');
  a(K.ext(K.loopShape(outer, [K.loopPath(loop)]), -16.70, -14.55, 'z', 0.08), 'cast');
  a(K.ext(K.loopShape(K.offset(outer, 0.35), [K.loopPath(K.offset(outer, -0.05))]), -14.75, -14.55, 'z', 0.03), 'cast');
  a(K.band(K.offset(loop, 0.06), -14.475, 0.15, 0.67), 'seal');
  a(K.ext(face(K.offset(loop, -0.74), 2.2), -17.32, -17.01, 'z', 0.10, 2), 'cast');
  mark(cv, cv.h[0], '\u25B2 TOP', 3.4, 1.0, [8, 3.7, -17.34], [0, 0, -1]);
  mark(cv, cv.h[0], '07', 1.5, 0.9, [9.8, -4.6, -17.34], [0, 0, -1]);
  mark(cv, cv.h[0], 'DATE', 1.3, 1.3, [13.2, -4.8, -17.34], [0, 0, -1]);
  const rib = (x, y, x1, y1, h = 0.34, t = 0.23) => {
    a(K.place(K.rib(Math.hypot(x1 - x, y1 - y), h, t, 0.09),
      [(x + x1) / 2, (y + y1) / 2, -17.27], [0, 0, -1], [x1 - x, y1 - y, 0]), 'cast');
  };
  // Soft cast relief over the guide tracks. The radii taper into the
  // pressure gallery bosses. Leave the crank seal and all four valve bores open.
  const access = [];
  for (const side of [1, -1]) {
    const land=(profile,z)=>{
      const outline=K.blob(profile.map(([x,y,r,w,h])=>({x:side*x,y,r,w,h})),.72,110);
      a(K.ext(K.loopShape(outline),z,-17.18,'z',.20,3),'cast');
    };
    land([[6.4,-2.8,1.15,7.8,2.3],[10.65,-3.12,1.32],[14.26,-3.61,1.1,7.1,2.2],
      [18.37,-4.08,1.32],[20.3,-4.46,1.31],[24.32,-4.61,1.17,6.3,2.55],[26.58,-4.73,1.54]],-17.74);
    land([[6.48,2.5,1.34,8.2,2.7],[11.31,2.97,1.45],[14.24,3.64,1.3,5.42,2.72],
      [16.63,3.82,1.67],[19.33,4.46,1.12,5.45,2.34],[23.12,4.86,1.34,6.25,2.7],[26.2,4.9,1.66]],-17.71);
    // Raised curved oil passages, with softer shoulders than the machined plugs.
    const line=[[3.5,-2.27],[7.62,-2.47],[11.03,-2.78],[15.34,-3.45],
      [18.74,-4.01],[21.48,-4.34],[24.85,-4.38],[27.66,-4.72]];
    a(K.pipe(line.map(([x,y])=>[x*side,y,-17.49]),.49,52,14),'cast');
    a(K.pipe([[14.88*side,.1,-17.47],[15.64*side,2.19,-17.46],[17.03*side,3.64,-17.53],
      [20.97*side,4.46,-17.48],[26.4*side,4.96,-17.53]],.44,40,14),'cast');
    rib(side*14.9,0,side*10.25,-2.8,.37,.3);
    rib(side*23,0,side*24.60,-4.31,.41,.31);
    rib(side*23,0,side*24.85,4.03,.41,.31);
    rib(side*14.9,0,side*23,0,.28,.24);
    for (const x of [14.9, 23]) {
      a(K.lathe([[0, -17.87], [0.84, -17.87], [0.96, -17.76], [1.02, -17.28], [0, -17.28]], 22, 'z').translate(side * x, 0, 0), 'cast');
      a(K.cyl(0.73, 0.10, 20, 'z').translate(side * x, 0, -17.92), 'mach');
      access.push([[side * x, 0, -17.97], [0, 0, -1]]);
    }
  }
  a(parting(outer, -15.5), 'cast');
  // Sensor and harness sit behind the rotating crank pulley.
  a(K.cyl(.77,.84,20,'z').translate(-5.17,-4.37,-17.7),'cast');
  a(K.cyl(.56,1.4,20,'z').translate(-5.17,-4.37,-18.56),'plastic');
  a(K.rbox(.98,1.09,1.04,.12).translate(-5.17,-3.6,-18.93),'satinPlastic');
  const ocv=part('ocv','tim',3,'Oil control valves and leads',[0,0,-23],'4 solenoids · dual AVCS',
    'One oil control valve at the end of each camshaft meters oil to the phaser. The plastic plugs connect to a clipped wiring harness on each side of the timing case.');
  const cab=hb(ocv,0);
  for (const s of [1, -1]) {
    /* A raised, blended casting wraps both phaser pockets. A flange and
       a rolled lip surround each pressed-steel valve housing. */
    const x=s*HX;
    const hull = K.blob([{x,y:CAMY,r:3.94},{x,y:-CAMY,r:3.94},
       {x:x-s*1.86,y:0,w:8.52,h:9.36,r:2.54},{x:x-s*5.4,y:.14,w:6.47,h:9.32,r:2.15},
       {x:x-s*9.3,y:.28,w:6.23,h:7.02,r:2.55}],.74,156);
    a(K.ext(K.loopShape(hull,[K.circ(2.36,x,CAMY),K.circ(2.36,x,-CAMY)]),-18.15,-17.05,'z',.31,4),'cast');
    for (const sy of [1,-1]) {
      const y=sy*CAMY;
      a(K.lathe([[2.24,-18.66],[2.96,-18.66],[3.17,-18.59,1],[3.46,-18.28,1],
        [3.68,-17.68],[3.76,-17.25],[2.43,-17.25],[2.24,-17.98],[2.24,-18.66]],56,'z').translate(x,y,0),'cast');
      a(K.lathe([[2.04,-18.8],[2.87,-18.8],[2.99,-18.67],[2.99,-18.57],[2.04,-18.57],[2.04,-18.8]],56,'z').translate(x,y,0),'mach');
      a(K.torus(2.19,.115,'z',40,8).translate(x,y,-18.81),'seal');
      const ears=[.42,2.51,4.60].map(t=>[x+s*2.88*Math.cos(t),y+sy*2.88*Math.sin(t)]);
      for(const [bx,by] of ears){
        a(K.cyl(.84,1.2,18,'z').translate(bx,by,-18.16),'cast');
        cab(K.lathe([[0,-19.12],[.70,-19.12],[.73,-18.77],[0,-18.77]],22,'z').translate(bx,by,0),'galvanized');
        cab(K.hex(.56,.47,'z').translate(bx,by,-19.35),'zinc');
      }
      const flange=K.blob([{x,y,r:2.54},...ears.map(([x,y])=>({x,y,r:.75}))],.34,88);
      cab(K.ext(K.loopShape(flange),-19.06,-18.81,'z',.038,1),'galvanized');
      cab(K.lathe([[0,-21.65],[1.77,-21.65],[1.96,-21.55,1],[2.04,-21.32,1],[2.06,-19.37],
        [2.18,-19.27],[2.18,-19.05],[2.04,-19.0],[2.04,-18.39],[0,-18.39]],52,'z').translate(x,y,0),'passivated');
      // A crimped edge and faint pad print on each solenoid end cap.
      cab(K.torus(1.745,.032,'z',48,6).translate(x,y,-21.655),'passivated');
      mark(ocv,ocv.h[0],sy>0?'AVCS   IN':'AVCS   EX',2.34,.49,[x,y-.38,-21.674],[0,0,-1],s*.12,'aluminum');
      for(let j=0;j<3;j++)cab(K.box(.21+j*.078,.074,.018).translate(x+.43*(j-1),y+.77,-21.651),'castDk');
      cab(K.torus(1.92,.079,'z',46,6).translate(x,y,-21.60),'zinc');
      cab(K.torus(2.05,.058,'z',40,6).translate(x,y,-19.72),'zinc');
      // Sealed electrical socket with moulded locking tab and grey retainer.
      const tilt=s<0?.66:.54,up=Math.sin(tilt),inward=Math.cos(tilt);
      const place=(g,r,z,key)=>cab(g.rotateZ(-tilt).translate(x-inward*r,y+up*r,z),key);
      place(K.rbox(1.58,1.61,2.06,.25),2.11,-20.41,'plastic');
      place(K.rbox(1.83,1.36,1.69,.22),3.45,-20.37,'satinPlastic');
      place(K.rbox(.46,1.41,1.81,.115),3.10,-20.33,'plugGrey');
      place(K.rbox(1.09,.59,.34,.086),3.42,-21.23,'plastic');
      for(const distance of [3.13,3.49,3.85])place(K.box(.12,.42,.08),distance,-21.42,'satinPlastic');
      const feed=[x-inward*4.19,y+up*4.19,-20.41];
      let wire;
      if(s>0)wire=sy<0?[feed,[27.15,-1.41,-20.79],[26.21,-.36,-20.87],[25.45,1.08,-20.31]]:
        [feed,[26.92,6.41,-20.48],[25.44,5.7,-20.31]];
      else wire=sy<0?[feed,[-36.84,-1.08,-20.75]]:
        [feed,[-36.68,7.50,-20.94],[-36.83,8.86,-19.57],[-37.45,8.15,-19.04]];
      conduit(cab,wire,.39,.218);
      for (const d of [-1,1]) {
        const cx=x-s*5.8,cy=sy*3.11+d*1.72;
        a(K.cyl(.82,1.06,20,'z').translate(cx,cy,-18.38),'cast');
        access.push([[cx,cy,-18.93],[0,0,-1]]);
      }
    }
    if(s>0){
      conduit(cab,[[25.45,1.08,-20.31],[25.0,2.55,-20.26],[25.27,4,-20.32],
        [25.44,5.7,-20.31],[25.52,7.44,-20.08],[25.9,9,-19]],.48);
    }else{
      const branch=[[-25.45,1.08,-20.31],[-26.24,-.01,-20.51],[-29.13,-.49,-20.69],
        [-33.94,-.04,-20.9],[-36.84,-1.08,-20.75]];
      conduit(cab,branch,.32,.205);
      // Harness retainer on the inner edge of the cam oil gallery.
      cab(K.rbox(1.52,1.42,1.14,.17).translate(-25.04,1.76,-20.16),'plastic');
      a(K.cyl(.71,1.2,16,'z').translate(-24.58,1.81,-18.61),'cast');
      cab(K.rbox(.68,.75,.90,.14).translate(-24.58,1.81,-19.49),'plastic');
      // Protective flex sleeve between the top cam signal lead and the main loom.
      conduit(cab,[[-36.84,-1.08,-20.75],[-37.05,1.88,-21.81],[-37.56,4.67,-21.25],
        [-36.68,7.5,-20.94]],.49,.235,'plugGrey');
      cab(K.rbox(1.08,.62,1.42,.16).translate(-37.52,4.65,-20.68),'satinPlastic');
    }
    if(s>0){
      cab(K.rbox(1.42,.89,1.02,.18).translate(25.02,2.58,-20.15),'plastic');
      a(K.cyl(.76,1.2,16,'z').translate(24.43,2.58,-18.59),'cast');
      cab(K.rbox(.68,.75,.90,.14).translate(24.43,2.58,-19.49),'plastic');
    }
    const seam=[[s*28.8,-1.10,-18.13],[s*24.6,-.93,-18.13],[s*22.36,-.71,-17.97],[s*18.99,-1.04,-17.46]];
    a(K.pipe(seam,.245,36,12),'cast');
    a(K.pipe(seam.map(([x,y,z])=>[x,y+.61,z]),.19,36,12),'cast');
  }
  bolts(cv, cv.h[0], access, 'bolt', BOLTS);
  a(K.lathe([[1.75, -17.39], [2.7, -17.39], [2.7, -17.05], [1.75, -17.05], [1.75, -17.39]], 48, 'z'), 'mach');
  a(K.lathe([[1.42, -17.36], [1.75, -17.36], [1.75, -17.1], [1.42, -17.1], [1.42, -17.36]], 40, 'z'), 'seal');
  // The lower edge of the oil pump housing returns onto the sump casting.
  // Leave a circular machined recess around the crank seal.
  const pumpFlange=K.blob([{x:0,y:0,r:4.32},{x:0,y:-4.38,r:4.04},
    {x:.07,y:-7.5,w:10.11,h:3.4,r:1.57},{x:5.34,y:-6.62,r:1.46},
    {x:-5.52,y:-7.48,r:1.22},{x:-1.52,y:-8.45,r:1.43}],.92,156);
  a(K.ext(K.loopShape(pumpFlange,[K.circ(2.75)]),-17.55,-16.99,'z',.16,3),'cast');
  const foot=K.blob([{x:0,y:-8.45,w:9.32,h:2.76,r:1.25},{x:5.2,y:-7.72,r:1.23},
    {x:-5.42,y:-8.2,r:1.3},{x:-1.41,y:-9.1,r:1.48}],.64,94);
  a(K.ext(K.loopShape(foot),-17.44,-14.41,'z',.38,3),'cast');
  // Two pads span the joint either side of the central case bolts.
  for(const s of [-1,1])a(K.rbox(3.26,1.62,1.6,.14).translate(s*3.58,-8.9,-13.63),'cast');
  a(K.band(K.offset(foot,-.20),-16.92,.33,.54),'cast');
  for(const [x,y] of [[5.34,-6.62],[-5.52,-7.48],[-1.42,-9.12]]){
    a(K.lathe([[0,-18.11],[.91,-18.11],[1.08,-17.98,1],[1.21,-17.25],[0,-17.25]],28,'z').translate(x,y,0),'cast');
    a(K.boltGeo(.57,.45).rotateY(.39*x).rotateX(-Math.PI/2).translate(x,y,-18.11),'zinc');
  }
  a(K.lathe([[0, -17.8], [2.59, -17.8], [2.86, -17.66], [2.86, -17.5], [0, -17.5]], 44, 'z').translate(0, -5.7, 0), 'cast');
  a(K.lathe([[0, -18.15], [0.7, -18.15], [0.7, -17.77], [0, -17.77]], 20, 'z').translate(.72, -5.84, 0), 'mach');
  const cb = [], ob = K.offset(loop, 0.19);
  for (let i = 0; i < 36; i++) {
    const [x, y] = ob[Math.floor(i * ob.length / 36)];
    // The accessory carrier occupies these lands and shares its fasteners.
    if(y>0 && Math.abs(x)<18.7 && (x< -5.8 || x> -3.4))continue;
    // Clearance for the two coolant necks and the bypass return.
    if (Math.hypot(x-23.16,y-8.4)<3 || Math.hypot(x+18.7,y+9.3)<2.35 ||
        Math.hypot(x+10.1,y+8.1)<2.2 || Math.hypot(x+14.55,y+7.83)<1.5) continue;
    if ((y < 0 && Math.abs(x) < 6.75) || (y > 0 && Math.abs(x - ALT.x) < 5.25) ||
      Math.hypot(x - PUMP.x, y - PUMP.y) < 3.1 || Math.hypot(x - IDL.x, y - 6.9) < 3.12) continue;
    a(K.lathe([[0, -17.24], [0.77, -17.24], [0.86, -17.08], [0.86, -16.71], [0, -16.71]], 18, 'z').translate(x, y, 0), 'cast');
    cb.push([[x, y, -17.24], [0, 0, -1]]);
  }
  for (const t of [0.39, 2.75, 3.65, 4.53, 5.51]) cb.push([[2.2 * Math.cos(t), -5.7 + 2.2 * Math.sin(t), -17.8], [0, 0, -1]]);
  bolts(cv, cv.h[0], cb, 'bolt', BOLTS);
}
/* outline of the right bank's hull, cut at x = 0, mirrored to the left and smoothed so the pinch gets a fillet */
function bowtie(circles, fillet) {
  const P = K.wrap(circles, 900).pts, N = P.length;
  let s = 0;
  for (let i = 0; i < N; i++) if (P[i][0] < 0 && P[(i + 1) % N][0] >= 0) { s = i; break; }
  const cross = (q, r) => [0, q[1] + (r[1] - q[1]) * (-q[0] / (r[0] - q[0]))];
  const arc = [cross(P[s], P[(s + 1) % N])];
  for (let k = 1, i = (s + 1) % N; k < N; k++, i = (i + 1) % N) {
    const nx = (i + 1) % N; arc.push(P[i]);
    if (P[nx][0] < 0) { arc.push(cross(P[i], P[nx])); break; }
  }
  let loop = arc.concat(arc.slice(1, -1).reverse().map(q => [-q[0], q[1]]));
  /* resample evenly, then smooth */
  const cum = [0];
  for (let i = 1; i <= loop.length; i++) { const q = loop[i - 1], r = loop[i % loop.length]; cum.push(cum[i - 1] + Math.hypot(r[0] - q[0], r[1] - q[1])); }
  const len = cum[cum.length - 1], n = 480, out = [];
  for (let i = 0, j = 0; i < n; i++) { const d = i / n * len; while (cum[j + 1] < d) j++; const q = loop[j], r = loop[(j + 1) % loop.length], t = (d - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]); out.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); }
  loop = out;
  const h = len / n, passes = Math.round(2 * (fillet / h) * (fillet / h) * 4);
  for (let k = 0; k < passes; k++) loop = loop.map((q, j) => { const a = loop[(j - 1 + n) % n], b = loop[(j + 1) % n]; return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4]; });
  let ar = 0; for (let j = 0; j < n; j++) { const q = loop[j], r = loop[(j + 1) % n]; ar += q[0] * r[1] - r[0] * q[1]; }
  return ar < 0 ? loop.reverse() : loop;
}

/* ================= accessory drive ================= */
/* The tensile cord, not the outside of the rubber, sets the speed ratio.
   The rib flanks and mating sheaves share one pitch and one axial datum. */
// Round-ended punched slots following an arc on the pulley face.
function driveSlot(radius, halfWidth, center, span) {
  const pts = [], lo = center-span/2, hi = center+span/2;
  const add = (t,n) => pts.push([radius*Math.cos(t)+halfWidth*Math.cos(n), radius*Math.sin(t)+halfWidth*Math.sin(n)]);
  for(let i=0;i<6;i++) { const t=lo+span*i/6; add(t,t); }
  for(let i=0;i<7;i++) add(hi,hi+Math.PI*i/7);
  for(let i=0;i<6;i++) { const t=hi-span*i/6; add(t,t+Math.PI); }
  for(let i=0;i<7;i++) add(lo,lo+Math.PI*(1+i/7));
  return K.loopPath(pts);
}
// Local seat at z=0. Roll the flange edge, then cut a chamfer across the six
// flats. The nut version has a through bore and the exposed end of its stud.
function driveFastener(r,h,nut=false) {
  const hex = K.loopShape(Array.from({length:6},(_,i)=>[r*Math.cos(i*TAU/6),r*Math.sin(i*TAU/6)]));
  if(nut) hex.holes.push(K.circ(.50*r));
  const g = [K.lathe([[0,-.22*r],[1.17*r,-.22*r],[1.34*r,-.15*r],
    [1.34*r,-.035*r],[1.28*r,0],[0,0]],24,'z'), K.ext(hex,-h,-.195*r,'z',.074*r,1,7)];
  if(nut) {
    g.push(K.lathe([[0,-h-.29*r],[.39*r,-h-.29*r],[.49*r,-h-.18*r],[.49*r,-.20*r],
      [0,-.20*r]],16,'z'));
  }
  return K.merge(g);
}
function sheave(q, bore) {
  const r = q.r, z = BELTZ - BELT_HALF, back = BELTZ + BELT_HALF;
  const prof = [[bore,z-.21], [r-.31,z-.21], [r-.24,z-.255], [r-.12,z-.255],
    [r-.045,z-.18], [r-.045,z-.06], [r-.107,z]];
  for (let k = 0; k < 6; k++)
    prof.push([r-.374, z+(k+.5)*RIB_PITCH], [r-.107, z+(k+1)*RIB_PITCH]);
  prof.push([r-.045,back+.055], [r-.045,back+.14], [r-.15,back+.21], [bore,back+.21], prof[0]);
  return K.lathe(prof, r > 4 ? 80 : 56, 'z');
}
function moveBelt(th) {
  const {pts, len, marks, offsets} = A.belt;
  const travel = th * DAMP.r;
  for (let j = 0; j < offsets.length; j++) {
    const u = ((travel + offsets[j]) % len + len) % len / len * pts.length;
    const i = Math.floor(u), a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0]-a[0], dy = b[1]-a[1];
    _v.set(a[0]+dx*(u-i), a[1]+dy*(u-i), BELTZ);
    _q.setFromAxisAngle(_z, Math.atan2(dy, dx));
    marks.setMatrixAt(j, _m.compose(_v, _q, _s));
  }
  marks.instanceMatrix.needsUpdate = true;
}
function buildAccessory() {
  let p = part('belt', 'acc', 2, 'Drive belt and tensioner', [0, 0, -17.8], 'Six-rib serpentine belt',
    'The crank drives the alternator, A/C pulley and water pump with the ribbed face of the belt. The smooth back runs over the spring tensioner above the crank and the fixed idler above the pump. Both rollers turn opposite the crank.');
  let a = hb(p, 0);
  function rotor(key, wheel) {
    const g = grp(p, 0, [wheel.x, wheel.y, 0]);
    A[key] = {g, ratio: wheel.s * DAMP.r / wheel.r};
    return batch(p, g);
  }
  const wheels = [DAMP, TENS, ALT, AC, PUMP, IDL];
  const path = K.beltPath(wheels, K.detail < 1 ? 640 : 960);
  const bp = [[.17,BELTZ+BELT_HALF], [.17,BELTZ-BELT_HALF], [-.085,BELTZ-BELT_HALF]];
  for (let k = 0; k < 6; k++) {
    const z = BELTZ - BELT_HALF + k * RIB_PITCH;
    bp.push([-.30,z+RIB_PITCH/2], [-.085,z+RIB_PITCH]);
  }
  // Use the original tangent endpoints for the sweep. Evenly spaced samples
  // are only needed to interpolate the moving print along the belt.
  a(K.profBand(path.hull, bp), 'beltRubber');
  // Faint ink bars follow the cord on its continuous path, including in reverse.
  const offsets = [0,.38,1.22, 51,51.44, 97, 139,139.39,139.78];
  const ink = K.merge([K.box(.165,.016,1.49).translate(0,-.168,0), K.box(.165,.224,.023).translate(0,-.035,-BELT_HALF)]);
  const marks = inst(p, p.h[0], ink, 'castDk', offsets.map(() => new T.Matrix4()));
  A.belt = {wheels, pts: path.pts, len: path.len, wrap: path.wrap, marks, offsets};
  moveBelt(0);

  // Smooth rollers run on bearings. Their inner races and mounting bolts stay fixed.
  for (const q of [IDL,TENS]) {
    const idler = q === IDL, ab = rotor(idler ? 'idl' : 'tens', q);
    const r = q.r - .183;
    if (idler) {
      // Deep drawn steel shell, turned-over lip, recessed seal and dust shield.
      ab(K.lathe([[1.60,-22.48],[1.86,-22.48],[1.97,-22.37,1],[2.03,-21.84,1],
        [2.17,-21.7,1],[2.53,-21.72,1],[2.78,-21.95,1],[2.98,-22.90,1],
        [3.07,-23.02,1],[r-.09,-23.05,1],[r,-22.95],[r,-20.71],[r-.12,-20.59],
        [r-.27,-20.59],[r-.32,-21.50],[2.36,-21.37],[2.01,-21.37],[1.78,-20.87],
        [1.60,-20.87],[1.60,-22.48]],64,'z'),'passivated');
      ab(K.lathe([[1.37,-22.55],[1.56,-22.55],[1.62,-22.49],[1.62,-20.88],
        [1.37,-20.88],[1.37,-22.55]],36,'z'),'steel');
    } else {
      // The injection moulded tensioner has open pockets between its webs.
      ab(K.lathe([[r-.29,-23.02],[r-.09,-23.02],[r,-22.88],[r,-20.72],
        [r-.11,-20.61],[r-.29,-20.61],[r-.29,-23.02]],56,'z'),'resin');
      ab(K.lathe([[1.36,-22.92],[1.64,-22.92],[1.68,-22.80],[1.68,-20.75],
        [1.36,-20.75],[1.36,-22.92]],40,'z'),'resin');
      ab(K.fins(18,i=>K.box(1.14,.141,1.83).rotateZ(.16).translate(2.18,0,-21.80).rotateZ(i*TAU/18)),'satinPlastic');
      ab(K.lathe([[1.66,-21.52],[r-.25,-21.52],[r-.25,-21.28],[1.66,-21.28],
        [1.66,-21.52]],36,'z'),'resin');
    }
    ab(K.lathe([[.79,-22.45],[1.41,-22.45],[1.41,-21.03],[.79,-21.03],[.79,-22.45]],36,'z'),'seal');
    const seat = (g,k) => a(g.translate(q.x,q.y,0),k);
    seat(K.cyl(.75,2.72,24,'z').translate(0,0,-21.69),'steel');
    seat(K.lathe([[.74,-23.05],[1.06,-23.05],[1.16,-22.96,1],[1.25,-22.77],
      [1.33,-22.73],[1.33,-22.61],[1.05,-22.61],[.74,-22.81],[.74,-23.05]],36,'z'),'galvanized');
    seat(driveFastener(.81,.66).rotateZ(idler ? .68 : .16).translate(0,0,-23.05),'zinc');
  }
  a(K.lathe([[0,-20.41],[1.35,-20.41],[1.76,-19.93],[1.91,-18.03],[2.18,-17.77],
    [2.18,-17.3],[0,-17.3]], 36, 'z').translate(IDL.x,IDL.y,0), 'aluminum');
  {
    const pv = {x:-1.9, y:16.45}, drum = (g,k) => a(g.translate(pv.x,pv.y,0),k);
    drum(K.lathe([[0,-19.51],[3.08,-19.51],[3.4,-19.16],[3.4,-15.96],[3.06,-15.6],
      [2.94,-15.42],[2.94,-11.21],[2.72,-10.97],[2.39,-10.86],[1.64,-10.86],
      [1.58,-10.35],[0,-10.35]],48,'z'),'cast');
    drum(K.torus(3.36,.12,'z',40,6).translate(0,0,-18.56),'seal');
    drum(K.torus(2.94,.086,'z',36,6).translate(0,0,-11.54),'galvanized');
    drum(K.fins(8,i=>K.box(.36,.24,4).translate(3,0,-13.75).rotateZ(i*TAU/8)),'cast');
    drum(K.cyl(2.88,.22,36,'z').translate(0,0,-19.56),'castDk');
    const springPlate=K.hole(K.circS(3.19),K.circ(1.29));
    for(let i=0;i<4;i++) springPlate.holes.push(driveSlot(2.40,.38,i*TAU/4-.18,.86));
    drum(K.ext(springPlate,-20.18,-19.51,'z',.084,1,24),'aluminum');
    const arm = K.wrap([{...pv,r:1.76},{...TENS,r:1.37}],60).pts;
    a(K.ext(K.loopShape(arm),-20.34,-19.52,'z',.09),'aluminum');
    drum(driveFastener(.95,.76,true).translate(0,0,-20.38),'galvanized');
    a(K.rbox(2.49,5.03,2.12,.35).translate(-1.91,10.95,-16.63),'cast');
  }
  // The mounting ears seat on a shared ribbed casting. The stepped upper
  // edge follows the bottom of each end bell, leaving slots for cooling
  // and a passage for the crank sensor loom beside the tensioner pivot.
  const carrier=(outline,pockets)=>{
    const loop=K.blob(outline.map(([x,y,r,w,h])=>({x,y,r,w,h})),.60,138);
    const holes=pockets.map(([x,y,w,h])=>K.rrHole(w,h,h*.47,x,y));
    a(K.ext(K.loopShape(loop,holes),-17.87,-16.56,'z',.19,3),'cast');
    a(K.band(K.offset(loop,-.21),-17.87,.29,.31),'cast');
  };
  carrier([[-1.76,9.54,1.18,2.64,5.27],[.46,9.2,1.92],[2.85,8.38,1.44,4.77,3.9],
    [5.30,8.57,1.61],[6.74,7.64,1.72],[10.48,7.6,1.04,8.25,2.68],
    [14.18,8.28,1.38],[16.31,8.17,1.66,3.58,5.1]],[[2.21,8.63,3.02,1.29],[10.59,7.97,4.24,.78]]);
  carrier([[-7.37,9.51,1.41,3.43,5.3],[-9.64,9.18,1.55,4.06,3.78],
    [-12.36,8.09,1.18,5.68,3.62],[-16.14,8.12,1.71,3.6,4.84]],
    [[-8.63,9.93,2.41,.96],[-13.74,8.68,2.79,1.00]]);
  for(const [x,y] of [[.01,8.39],[-7.21,10.54],[14.06,8.05]]){
    a(K.cyl(.8,1.84,20,'z').translate(x,y,-17.75),'cast');
    a(driveFastener(.52,.44).translate(x,y,-18.67),'zinc');
  }
  // Triangulated cast brackets tie each mounting ear into the timing housing.
  function support(x,y,foot) {
    const at = [{x,y,r:1.05}, {x:foot,y:6.32,r:.98}];
    const web = K.loopShape(K.wrap(at,40).pts);
    const cut = [.31,.69].map(t=>({x:x+(foot-x)*t,y:y+(6.32-y)*t,r:.53-.15*t}));
    web.holes.push(K.loopPath(K.wrap(cut,28).pts));
    a(K.ext(web,-19.13,-18.04,'z',.11),'cast');
    for(const side of [-1,1]) {
      const len = Math.hypot(foot-x,6.32-y), nx=(y-6.32)/len, ny=(foot-x)/len;
      const line = at.map(c=>({x:c.x+.78*side*nx,y:c.y+.78*side*ny,r:.13}));
      a(K.ext(K.loopShape(K.wrap(line,28).pts),-19.55,-19.02,'z',.058),'aluminum');
    }
    a(K.cyl(1.05,6.40,24,'z').translate(x,y,-16.60),'aluminum');
    a(K.cyl(1.01,2.60,24,'z').translate(foot,6.32,-18.59),'cast');
    for (const [u,v,z] of [[x,y,-19.86],[foot,6.32,-19.97]]) {
      a(driveFastener(.68,.53,v===6.32).rotateZ(.55*u).translate(u,v,z+.08),'zinc');
    }
  }

  /* alternator */
  p = part('alt', 'acc', 2, 'Alternator', [0, 6, -15.8, 8], (DAMP.r/ALT.r).toFixed(2) + ' × crank speed',
    'The pulley drives a rotor and cooling fan. Copper windings stay fixed inside the ventilated aluminium housing. The insulated red terminal connects the charging output to the battery.');
  a = hb(p, 0);
  const barrel = (g,key) => a(g.translate(ALT.x,ALT.y,0),key);
  const bell = K.hole(K.circS(6.53), K.circ(1.20)), vents = 16;
  for (let i=0; i<vents; i++) {
    const t = i * TAU / vents, at = (r,u) => [r*Math.cos(t+u),r*Math.sin(t+u)];
    for (const [r,R] of [[2.05,3.69],[4.11,5.97]]) {
      bell.holes.push(K.loopPath([at(r,.07), at(r+.12,.027), at(R-.14,.070), at(R,.103),
        at(R,.330), at(R-.14,.365), at(r+.12,.301), at(r,.262)]));
    }
    // Through-slots between the end-bell ribs expose the stator end turns.
    barrel(K.box(.45,.51,3.65).rotateX(.10).translate(6.29,0,-17.84).rotateZ(t),'aluminum');
    barrel(K.box(.46,.48,2.25).translate(6.2,0,-12.68).rotateZ(t),'aluminum');
    barrel(K.torus(.93,.245,'x',16,6).translate(5.22,0,-16.72).rotateZ(t),'copper');
    barrel(K.torus(.85,.22,'x',14,6).translate(5.13,0,-13.26).rotateZ(t),'copper');
  }
  barrel(K.ext(bell,-20.02,-19.58,'z',.065,1,36),'aluminum');
  barrel(K.lathe([[1.19,-20.34],[1.83,-20.34],[1.93,-20.14],[1.93,-19.92],[1.19,-19.92],[1.19,-20.34]],40,'z'),'mach');
  // Clamped stator stack with an open bore for the rotating pole shoes.
  const laminations = [[4.43,-16.06],[6.28,-16.06]];
  for(let k=0;k<9;k++) {
    const z=-16.06+k*.238;
    laminations.push([6.41,z+.038],[6.41,z+.2],[6.28,z+.238]);
  }
  laminations.push([4.43,-13.918],[4.43,-16.06]);
  barrel(K.lathe(laminations,44,'z'),'iron');
  for (const z of [-16.13,-13.89]) barrel(K.lathe([[5.54,z-.18],[6.53,z-.18],
    [6.60,z-.11],[6.60,z+.11],[6.53,z+.18],[5.54,z+.18],[5.54,z-.18]],52,'z'),'cast');
  barrel(K.lathe([[0,-11.90],[6.45,-11.90],[6.45,-11.21],[5.48,-10.67],[0,-10.67]],52,'z'),'aluminum');
  // A flat on the rear shield lets the regulator lead clear the rectifier.
  const back = K.circS(4.93).getPoints(28).map(({x,y})=>{
    const trim = Math.max(.542*x+.84*y-3.94,0);
    return [x-.542*trim,y-.84*trim];
  });
  barrel(K.ext(K.loopShape(back),-10.72,-9.60,'z',.09),'plastic');
  for(let i=-2;i<=2;i++)
    barrel(K.box(2.91,.16,.19).translate(-1.48,i*.51,-9.57),'satinPlastic');
  for (let i=0;i<4;i++) {
    const t = i * TAU/4 + .174;
    barrel(K.cyl(.47,8.63,16,'z').translate(6.22,0,-15.76).rotateZ(t),'aluminum');
    barrel(driveFastener(.42,.35).translate(6.22,0,-20.08).rotateZ(t),'zinc');
  }
  support(ALT.x-5.24,12.32,6.75);
  support(ALT.x+5.24,12.32,16.32);
  // Triangular upper ear and folded support for the short discharge line.
  const stay = K.loopShape(K.wrap([{x:17.01,y:20.19,r:.85},{x:16.91,y:24.33,r:.47},
    {x:14.01,y:23.94,r:.58},{x:15.15,y:20.91,r:.87}],48).pts);
  a(K.ext(stay,-19.58,-18.72,'z',.09),'aluminum');
  a(K.rbox(5.36,.36,1.56,.11).translate(14.83,24.39,-19.54),'galvanized');
  a(K.rbox(.37,4.11,1.32,.09).translate(17.20,22.26,-19.42),'galvanized');
  a(K.cyl(.84,1.87,24,'z').translate(17.01,20.19,-19.42),'cast');
  a(driveFastener(.54,.47,true).translate(17.01,20.19,-20.34),'zinc');
  // B+ terminal with an insulating elbow and corrugated strain relief.
  const terminal=(g,key)=>barrel(g.translate(-.52,.37,.54),key);
  terminal(K.rbox(2.22,2.16,2.27,.30).translate(-2.96,5.62,-11.82),'plastic');
  terminal(K.cyl(.84,.92,20).translate(-3,6.61,-11.53),'seal');
  terminal(K.rbox(2.05,1.69,2.51,.50).translate(-3,7.11,-11.53),'redBoot');
  terminal(K.rbox(2.13,.20,2.38,.098).translate(-3,6.72,-11.54),'redBoot');
  terminal(K.rbox(.58,.66,.22,.08).translate(-3,6.78,-12.75),'redBoot');
  terminal(K.cyl(.68,.99,24,'z').translate(-3,7.11,-10.04),'redBoot');
  for (let i=0; i<3; i++)
    terminal(K.torus(.67,.072,'z',20,5).translate(-3,7.11,-9.78-.20*i),'redBoot');
  barrel(K.rbox(2.05,1.59,1.61,.25).translate(2.64,4.09,-11.13),'plastic');
  barrel(K.rbox(2.18,1.68,.27,.105).translate(2.64,4.09,-10.56),'satinPlastic');
  barrel(K.rbox(.90,.35,1.13,.12).translate(2.64,4.88,-10.93),'plugGrey');
  barrel(K.rbox(.74,.19,.45,.06).translate(2.64,5.05,-10.74),'plastic');
  let ab = rotor('alt',ALT);
  ab(sheave(ALT,1.89),'pulleyBlack');
  ab(K.lathe([[0,-22.52],[1.43,-22.52],[1.71,-22.01],[1.91,-21.87],[1.91,-20.87],
    [.98,-20.87],[.98,-18.13],[0,-18.13]],40,'z'),'pulleyBlack');
  ab(K.lathe([[0,-23.61],[1.35,-23.61],[1.58,-23.39],[1.58,-22.19],[0,-22.19]],36,'z'),'plastic');
  ab(K.torus(1.23,.051,'z',36,5).translate(0,0,-23.61),'resin');
  ab(K.lathe([[0,-18.22],[1.06,-18.22],[1.06,-17.66],[3.84,-17.66],
    [3.84,-17.13],[3.26,-17.13],[3.26,-12.77],[3.84,-12.77],[3.84,-12.24],
    [1.06,-12.24],[1.06,-11.96],[0,-11.96]],40,'z'),'dsteel');
  // The two interleaved sets of six claws are fixed to opposite pole plates.
  ab(K.fins(12,i=>{
    const tooth=K.loopShape([[-.86,-2.37],[.86,-2.37],[.32,1.98],[-.32,1.98]]);
    return K.ext(tooth,3.45,4.22,'x',.055).rotateX(i%2 ? Math.PI : 0)
      .rotateX(Math.PI/2).translate(0,0,-14.95).rotateZ(TAU*i/12);
  }),'forged');
  ab(K.cyl(3.78,.19,36,'z').translate(0,0,-18.05),'dsteel');
  ab(K.fins(11,i=>K.box(3.33,.117,.79).rotateZ(.37).translate(3.37,0,-18.37).rotateZ(i*TAU/11)),'steel');

  /* water pump */
  p = part('pump', 'acc', 2, 'Water pump', [0, 0, -15.8, -4], (DAMP.r/PUMP.r).toFixed(2)+' × crank speed',
    'Three bolts fasten the pressed pulley to the pump hub. The belt turns the impeller to circulate coolant through the block, cylinder heads and radiator.');
  a = hb(p,0);
  // Four cast ears leave the side of the bearing flange relieved where the
  // return pipe enters. Clock the bolts away from the thermostat fastener.
  const ears = [0,1,2,3].map(i=>({x:2.60*Math.cos((i+.5)*TAU/4),
    y:2.60*Math.sin((i+.5)*TAU/4),r:.62}));
  const foot = K.wrap([{x:0,y:0,r:2.36},...ears],64).pts;
  a(K.ext(K.loopShape(foot,[K.circ(1.03)]),-18.42,-17.40,'z',.093,1,24)
    .translate(PUMP.x,PUMP.y,0),'cast');
  a(K.lathe([[1.03,-20.32],[1.58,-20.32],[1.70,-20.14],[1.85,-18.68],
    [1.94,-18.42],[1.94,-18.33],[1.03,-18.33],[1.03,-20.32]],36,'z').translate(PUMP.x,PUMP.y,0),'cast');
  bolts(p,p.h[0],ears.map(({x,y})=>[[PUMP.x+x,PUMP.y+y,-18.42],[0,0,-1]]),
    'zinc',K.boltGeo(.42,.35));
  ab = rotor('pump',PUMP);
  ab(sheave(PUMP,3.76),'pulleyBlack');
  ab(K.lathe([[0,-23.44],[2.84,-23.44],[2.99,-23.31,1],[3.16,-22.76,1],[3.41,-22.43],
    [3.78,-22.43],[3.78,-22.11],[2.95,-22.11],[2.04,-23.05],[0,-23.05]],56,'z'),'pulleyBlack');
  ab(K.cyl(.95,5.6,32,'z').translate(0,0,-20.65),'steel');
  ab(K.lathe([[0,-23.54],[.37,-23.54],[.45,-23.61],[.79,-23.61],[.88,-23.55],
    [.88,-23.43],[0,-23.43]],30,'z'),'oxidized');
  ab(K.torus(2.86,.056,'z',56,6).translate(0,0,-23.40),'enamel');
  for (let i=0;i<3;i++) {
    const t = i*TAU/3 + 1.78;
    ab(driveFastener(.54,.48).translate(2.17,0,-23.44).rotateZ(t),'galvanized');
  }

  /* The A/C pulley runs on its own bearing with the clutch open. */
  p = part('ac', 'acc', 2, 'A/C compressor', [6, 8, -12, -4], 'Belt-driven pulley · clutch open',
    'The outer pulley turns with the belt. The magnetic clutch is disengaged, so the spring plate and compressor shaft stay still.');
  a = hb(p,0);
  const compressor = (g,k) => a(g.translate(AC.x,AC.y,0),k);
  compressor(K.lathe([[0,-20.31],[2.92,-20.31],[3.47,-19.76],[4.81,-19.31],[4.91,-18.21],
    [4.56,-18],[4.56,-11.84],[4.97,-11.63],[4.97,-10.28],[4.41,-9.57],[3.38,-9.2],[0,-9.2]],48,'z'),'aluminum');
  for (const z of [-18.07,-11.71])
    compressor(K.cyl(4.77,.14,44,'z').translate(0,0,z),'seal');
  for (let i=0;i<6;i++) {
    const t = i*TAU/6+.17;
    compressor(K.cyl(.51,8.65,16,'z').translate(4.65,0,-14.9).rotateZ(t),'cast');
    compressor(driveFastener(.45,.37).rotateX(Math.PI).translate(4.65,0,-10.58).rotateZ(t),'zinc');
    compressor(K.box(.47,.28,6.96).translate(4.67,0,-14.95).rotateZ(t+.43),'aluminum');
  }
  support(AC.x-3.86,12.62,-16.42);
  support(AC.x+3.86,12.62,-13.11);
  // Suction and discharge stubs. Both have capped ends where the rest of
  // the refrigerant circuit would connect in the vehicle.
  compressor(K.rbox(5.17,1.96,2.77,.31).translate(0,4.64,-12.13),'cast');
  for (const side of [-1,1]) {
    const x = side*1.22, r = side<0 ? .91 : .69;
    compressor(K.cyl(r,.81,26).translate(x,5.82,-12.16),'mach');
    compressor(K.cyl(r-.17,.09,26).translate(x,6.22,-12.16),'seal');
    compressor(K.hex(r-.11,.49).translate(x,6.47,-12.16),'aluminum');
    compressor(K.lathe([[0,6.68],[r-.10,6.68],[r-.10,6.78],[r-.24,6.91],[0,6.91]],20)
      .translate(x,0,-12.16),'galvanized');
  }
  compressor(driveFastener(.42,.36).rotateX(Math.PI/2).translate(0,5.62,-11.77),'zinc');
  const suction = [[AC.x-1.22,AC.y+6.60,-12.16],[-15.36,24.41,-12.54],[-16.10,24.98,-13.00],
    [-17.96,25.14,-13.49],[-19.53,25.14,-13.49]];
  a(K.pipe(suction,.59,26,14),'aluminum');
  a(K.hex(.91,.73,'x').translate(-19.52,25.14,-13.49),'mach');
  a(K.lathe([[.57,-19.21],[.78,-19.21],[.78,-19.08],[.71,-19.03],
    [.71,-18.55],[.68,-18.49],[.57,-18.49],[.57,-19.21]],22,'x').translate(0,25.14,-13.49),'galvanized');
  a(capG([-19.85,25.14,-13.49],[-1,0,0],.63),'plastic');
  const discharge = [[AC.x+1.22,AC.y+6.60,-12.16],[-12.78,24.96,-12.93],[-12.62,25.52,-15.39],
    [-11.75,25.64,-18.42],[-8.67,25.52,-19.52],[-2.86,22.86,-20.43],
    [1.57,21.84,-20.84],[7.15,22.78,-20.91],[10.65,24.39,-20.78],
    [13.62,24.39,-20.78],[17.52,24.39,-20.78]];
  a(K.pipe(discharge,.235,96,12),'aluminum');
  a(K.hex(.41,.61,'x').translate(17.48,24.39,-20.78),'mach');
  a(capG([17.74,24.39,-20.78],[1,0,0],.28),'plastic');
  for (const x of [13.14,16.52]) {
    a(K.torus(.30,.08,'x',20,6).translate(x,24.39,-20.78),'seal');
    a(K.rbox(.41,.32,.38,.07).translate(x,24.39,-20.44),'seal');
  }
  const socket = (g,key) => compressor(g.rotateZ(.71).translate(-3.58,3.78,-17.44), key);
  socket(K.rbox(2.08,2.05,2.56,.24),'cast');
  socket(K.rbox(1.77,2.11,2.15,.24).translate(0,1.69,0),'oxidized');
  socket(K.rbox(1.92,.36,2.30,.11).translate(0,2.12,0),'oxidized');
  socket(K.rbox(1.30,.16,1.55,.07).translate(0,2.78,0),'plastic');
  socket(K.rbox(.73,1.22,.29,.11).translate(0,1.34,-1.14),'oxidized');
  socket(K.rbox(.6,.22,.23,.08).translate(0,1.61,-1.31),'seal');
  for (const s of [-1,1])
    socket(K.rbox(.14,1.16,1.98,.069).translate(.89*s,1.58,0),'oxidized');
  ab = rotor('ac', AC);
  ab(sheave(AC,4.69),'pulleyBlack');
  ab(K.lathe([[1.35,-22.91],[4.71,-22.91],[4.71,-21.43],[3.08,-20.62],
    [1.35,-20.62],[1.35,-22.91]],54,'z'),'pulleyBlack');
  compressor(K.cyl(1.25,3.11,32,'z').translate(0,0,-21.69),'steel');
  // Air gap behind the stationary armature, interrupted flux paths and
  // tangential leaf springs between the inner carrier and the friction ring.
  const armature = K.hole(K.circS(4.50),K.circ(2.52));
  for (let i=0;i<3;i++) {
    const t = i*TAU/3+.29;
    armature.holes.push(driveSlot(3.34,.121,t+1.67,1.04));
    armature.holes.push(driveSlot(4.03,.094,t+1.66,1.23));
    const pads = [{x:1.93,y:0,r:.48},{x:2.91,y:2.31,r:.51}];
    const leaf = K.loopShape(K.wrap(pads,32).pts);
    compressor(K.ext(leaf,-23.77,-23.61,'z',.046).rotateZ(t),'anodized');
    for (const {x,y} of pads) {
      compressor(K.lathe([[0,-23.81],[.42,-23.81],[.45,-23.65],[.45,-23.43],[0,-23.43]],16,'z')
        .translate(x,y,0).rotateZ(t),'pulleyBlack');
      compressor(K.lathe([[0,-23.87],[.109,-23.87],[.165,-23.93],[.295,-23.93],
        [.362,-23.86],[.362,-23.79],[0,-23.79]],20,'z').translate(x,y,0).rotateZ(t),'zinc');
    }
  }
  compressor(K.ext(armature,-23.54,-23.02,'z',.042,1,32),'enamel');
  compressor(K.lathe([[0,-23.94],[1.10,-23.94],[1.22,-23.83],[1.26,-23.55],
    [2.25,-23.55],[2.34,-23.46],[2.34,-23.07],[0,-23.07]],44,'z'),'pulleyBlack');
  compressor(K.torus(4.38,.05,'z',52,5).translate(0,0,-23.54),'pulleyBlack');
  compressor(driveFastener(.57,.48).translate(0,0,-23.94),'zinc');

  /* starter motor */
  p = part('starter', 'acc', 2, 'Starter motor', [6, -5, 13.8], 'Engages the flywheel ring gear',
    'An electric motor whose small pinion slides into the flywheel\u2019s ring gear to crank the engine. The solenoid on top throws the pinion in and switches the heavy current.');
  a = hb(p, 0);
  const axis = -40 * D, ratio = GEARS.ring / GEARS.pinion;
  const ringR = 13.5, pinR = ringR / ratio, mod = 2 * ringR / GEARS.ring;
  const sx = (ringR + pinR) * Math.cos(axis), sy = (ringR + pinR) * Math.sin(axis);
  a(K.xf(K.lathe([[0, 17.65], [1.15, 17.65], [1.3, 17.8], [1.3, 18.0], [2.0, 18.0], [2.0, 18.3], [1.9, 18.3], [1.9, 22.1], [1.6, 22.7], [0, 22.7]], 40, 'z'), [sx, sy, 0]), 'castDk');
  a(K.xf(K.lathe([[0, 17.5], [1.05, 17.5], [1.05, 21.3], [0.8, 21.6], [0, 21.6]], 32, 'z'), [sx + 0.6, sy + 2.55, 0]), 'cast');
  a(K.xf(K.cyl(0.22, 0.6, 10), [sx + 0.6, sy + 3.75, 20.7]), 'copper');
  /* K.gear puts tooth tips at 0.48 of a pitch and spaces at 0.98. Put a tip
     opposite a space and counter-rotate the pinion while it is in mesh. */
  const phase = axis + Math.PI + (axis * GEARS.ring - 1.46 * TAU) / GEARS.pinion;
  const pinion = grp(p, 0, [sx, sy, 0]), pb = batch(p, pinion);
  pb(K.ext(K.gear(GEARS.pinion, pinR - 1.25 * mod, pinR + mod, 0.32), 15.98, 16.66, 'z', 0.02), 'steel');
  pb(K.lathe([[0, 15.92], [0.33, 15.92], [0.33, 16.66], [0.57, 16.66], [0.57, 17.85], [0, 17.85]], 24, 'z'), 'steel');
  A.starter = {g: pinion, phase, ratio, engagement: 0, time: 0};
  pinion.rotation.z = phase;
}

/* ================= intake and fuel ================= */
function buildIntake() {
  A.paths = {in: {}, ex: {}};
  // Dimensions and routing approximate the naturally aspirated port-injected engine.
  // Each pair leaves the common chamber almost parallel and fans out over its bank.
  const PY = 21.45, span = 5.32, pitch = 2.825, foot = DECK + 4.6;
  const ports = [-pitch, pitch], front = -6.14, back = 6.42;
  A.plenumBounds={halfWidth:span,roof:PY+3.22,front,back};
  const Y = [0,1,0], X = [1,0,0], Z = [0,0,1], vec = (...xyz) => new T.Vector3(...xyz);
  const smallBolt = K.boltGeo(.38,.28);
  let p = part('plenum', 'ind', 1, 'Intake plenum', [0, 20, 0], 'Moulded resin manifold',
    'The common chamber supplies all four runners. A sensor measures absolute pressure here. At idle the throttle restricts the inlet, so manifold pressure falls. At full throttle it approaches atmospheric pressure.', {veil: true});
  let a = hb(p, 0);
  // Hollow body with a rounded roof, an open rear neck and two mouths per flank.
  const skin = .27;
  for (const sign of [-1,1]) {
    const lip = new T.Shape();
    lip.moveTo(-span,2.45);
    lip.quadraticCurveTo(-span,3.22,-4.54,3.22);
    lip.lineTo(4.54,3.22);
    lip.quadraticCurveTo(span,3.22,span,2.45);
    lip.lineTo(span-skin,2.45);
    lip.quadraticCurveTo(span-skin,2.95,4.54,2.95);
    lip.lineTo(-4.54,2.95);
    lip.quadraticCurveTo(-span+skin,2.95,-span+skin,2.45);
    lip.closePath();
    a(K.ext(lip,front+.16,back-.16,'z',.015,1,8).rotateZ(sign>0?0:Math.PI).translate(0,PY,0),'resin');
    const side = K.rrect(back-front-.32,4.96,.05,-(front+back)/2,PY);
    for (const z of ports) side.holes.push(K.rrHole(4.78,4.60,2.24,-z,PY));
    a(K.ext(side,sign*(span-skin),sign*span,'x',.025,1,8),'resin');
    // Split line and the short gussets between the mouths.
    a(K.cbox(.43,5.1,.25,.06).translate(sign*span,PY,0),'resin');
    for (const z of [-5.68,5.84]) a(K.cbox(.44,5.23,.22,.05).translate(sign*span,PY,z),'resin');
  }
  const end = () => K.rrect(span*2,6.44,.78,0,PY);
  a(K.ext(end(),front,front+skin,'z',.11,2,7),'resin');
  a(K.ext(K.hole(end(),K.circ(2.68,0,PY)),back-skin,back,'z',.09,2,17),'resin');
  const throat = boreSegments(36);
  a(K.lathe([[2.66,6.35],[3.08,6.35],[3.08,6.65],[3.23,6.71],[3.23,6.90],
    [3.04,6.91],[3.04,7.57],[2.66,7.57],[2.66,6.35]],throat,'z').translate(0,PY,0),'resin');
  const flange = () => {
    const sh = K.hole(K.rrect(7.49,7.17,1.16,0,PY),K.circ(2.66,0,PY));
    for (const sx of [-1,1]) for (const sy of [-1,1]) sh.holes.push(K.circ(.30,sx*2.76,PY+sy*2.60));
    return sh;
  };
  a(K.ext(flange(),7.45,8.14,'z',.08,1,14),'resin');
  a(K.ext(flange(),8.14,8.25,'z',.01,1,14),'seal');
  for (const sx of [-1,1]) for (const sy of [-1,1])
    a(K.cyl(.78,1.23,14,'z').translate(2.76*sx,PY+sy*2.60,6.96),'resin');
  // Orthogonal ribs die into the curved face. The MAP sensor sits in a raised
  // horseshoe-shaped surround at the rear, with space left for the connector.
  const roof = PY+3.18;
  for (const x of [-4.87,-2.49,0,2.49,4.87]) {
    const zEnd = x===0 ? .81 : 6.18;
    const web = new T.Shape();
    web.moveTo(-zEnd,roof-.19); web.lineTo(-zEnd,roof+.58);
    web.lineTo(4.86,roof+.58); web.quadraticCurveTo(6.60,roof+.58,6.60,roof-1.38);
    web.lineTo(6.60,PY-2.42); web.lineTo(6.03,PY-2.80); web.lineTo(6.03,roof-1.2);
    web.quadraticCurveTo(6.03,roof-.19,4.98,roof-.19); web.closePath();
    a(K.ext(web,x-.132,x+.132,'x',.046,1,8),'resin');
  }
  for (const z of [-4.1,-2.34,-.69,.82])
    a(K.place(K.rib(9.8,.62,.24,.10),[0,roof,z],Y,X),'resin');
  for (const sy of [-1,1]) a(K.cbox(10.9,.19,.36,.04).translate(0,PY+sy*1.01,front-.14),'resin');
  const pad = K.hole(K.rrect(5.04,5.2,1.35,0,-3.38),K.rrHole(4.49,4.62,1.12,0,-3.38));
  a(K.ext(pad,roof-.16,roof+.49,'y',.053,1,7),'resin');
  a(K.ext(K.rrect(4.56,4.75,1.03,0,-3.36),roof-.15,roof+.13,'y',.05,1,6),'satinPlastic');
  a(K.ext(K.rrect(3.87,2,1,.17,-3.27),roof+.11,roof+.48,'y',.08,1,6),'plastic');
  a(K.cyl(.91,.38,20).translate(-.24,roof+.52,3.28),'satinPlastic');
  a(K.lathe([[0,.02],[.68,.02],[.68,.18],[.56,.26],[.40,.26],[.40,.16],[0,.16]],22).translate(-.24,roof+.68,3.28),'bluePlastic');
  a(K.cbox(1.38,.83,1.83,.14).translate(-.27,roof+.61,4.79),'plastic');
  a(K.cbox(.73,.17,1.32,.05).translate(-.27,roof+1.03,4.82),'satinPlastic');
  bolts(p,p.h[0],[[[1.28,roof+.48,3.28],Y]],'anodized',smallBolt);

  // Crankcase ventilation rises from the rear of the block to a spigot beside
  // the throttle. The smaller purge valve mounts beneath the front edge.
  const pcv = [[5.8,9.11,10.5],[6.86,11.24,11.23],[6.9,14.3,11.55],
    [6.52,17.75,10.47],[5.56,19.43,9.74],[4.72,19.7,8.74],[4.72,19.7,7.18]];
  a(K.cyl(.77,1.21,18).translate(5.8,8.76,10.5),'cast');
  a(K.hex(.80,.45).translate(5.8,9.33,10.5),'zinc');
  a(K.cyl(.65,1.39,16,'z').translate(4.72,19.7,6.89),'resin');
  a(K.pipe(pcv,.60,38,12),'rubber');
  a(clampG([6.23,9.78,10.79],[.44,1,.34],.60),'zinc');
  a(clampG([4.72,19.70,7.77],Z,.60),'zinc');
  a(K.cbox(3.56,1.25,1.93,.20).translate(-2.91,18.22,-5.76),'resin');
  a(K.cyl(.85,2.76,20,'x').translate(-2.86,17.36,-5.82),'plastic');
  a(K.cbox(1.28,1.22,1.84,.16).translate(-3.62,17.36,-6.47),'satinPlastic');
  a(K.pipe([[-1.59,17.36,-5.82],[-.32,17.52,-5.53],[.40,18.48,-5.04]],.34,18,10),'rubber');
  a(K.pipe([[-4.22,17.36,-5.82],[-5.22,17.14,-5.74],[-6.84,16.84,-4.74]],.33,18,10),'rubber');
  a(capG([-6.72,16.86,-4.82],[-1,-.17,.6],.33),'plastic');

  // Rear-facing bore. The two shaft ends and the motor stay fixed while the
  // butterfly, its central shaft and the retainer screws pivot as one.
  p = part('throttle','ind',1,'Throttle body',[0,16,12],'Electronic throttle',
    'Look into the round inlet at the rear. Moving the throttle turns the butterfly and changes the amount of air that enters the common chamber.',{veil:true});
  a = hb(p,0);
  a(K.ext(flange(),8.25,8.96,'z',.12,2,15),'aluminum');
  a(K.lathe([[2.66,8.85],[3.22,8.85],[3.22,9.6],[3.08,9.68],[3.08,12.65],[3.22,12.75],
    [3.22,13.06],[2.99,13.19],[2.84,13.19],[2.66,12.8],[2.66,8.85]],throat,'z').translate(0,PY,0),'mach');
  const screws = [];
  for (const sx of [-1,1]) for (const sy of [-1,1]) {
    const x = sx*2.76, y = PY+sy*2.60;
    a(K.cyl(.64,1.49,16,'z').translate(x,y,9.63),'aluminum');
    screws.push([[x,y,10.38],Z]);
  }
  bolts(p,p.h[0],screws,'zinc',BOLTS);
  a(K.cyl(.86,1.7,20,'x').translate(3.51,PY,10.88),'aluminum');
  a(K.cyl(.66,.21,18,'x').translate(4.39,PY,10.88),'anodized');
  a(K.cbox(2.04,4.24,3.24,.52).translate(-3.79,PY,10.83),'aluminum');
  a(K.cyl(1.39,4.87,24).translate(-4.02,PY-.48,10.61),'aluminum');
  a(K.cbox(1.38,5.04,3.10,.47).translate(-5.21,PY-.1,10.61),'plastic');
  a(K.cyl(1.32,.34,24,'x').translate(-5.87,PY+.91,10.61),'satinPlastic');
  a(K.cbox(2.28,1.42,1.87,.21).translate(-6.07,PY-1.77,10.66),'satinPlastic');
  // A short section of the air boot stays on the throttle. Its open end
  // leaves the butterfly visible, with a clamp sitting in the front recess.
  const boot = [[3.08,11.93],[3.61,11.93],[3.65,12.21],[3.55,12.26],
    [3.55,13.16],[3.73,13.22],[3.73,15.07],[3.48,15.24]];
  for (let i=0;i<4;i++) {
    const z = 15.24+i*.59;
    boot.push([3.48,z+.04,1],[3.85,z+.18,1],[3.85,z+.38,1],[3.48,z+.54,1]);
  }
  boot.push([3.51,17.68],[3.66,17.72],[3.66,18.34],[3.59,18.42],
    [3.10,18.42],[3.10,14.11],[2.86,13.17],[3.22,13.04],[3.22,12.67],[3.08,12.54],[3.08,11.93]);
  a(K.lathe(boot,throat,'z').translate(0,PY,0),'hose');
  a(K.lathe([[3.54,12.29],[3.64,12.29],[3.64,13.12],[3.54,13.12]],throat,'z').translate(0,PY,0),'galvanized');
  a(K.cbox(1.72,.58,.84,.13).translate(.88,PY+3.60,12.70),'zinc');
  a(K.cyl(.30,1.93,14,'x').translate(.84,PY+3.75,12.7),'steel');
  a(K.hex(.36,.39,'x').translate(1.91,PY+3.75,12.7),'zinc');
  for (const b of [1,-1]) {
    a(K.cyl(.91,1.29,20,'x').translate(4.01*b,PY,14.14),'hose');
    a(K.cyl(.64,1.04,18,'x').translate(4.92*b,PY,14.14),'satinPlastic');
    a(K.cyl(.51,1.21,16).translate(1.23*b,18.21,10.93),'aluminum');
    a(K.cyl(.39,.87,14).translate(1.23*b,17.33,10.93),'steel');
  }
  const g = grp(p,0,[0,PY,10.88]); A.plate = g;
  const blade = batch(p,g);
  blade(K.cyl(2.617,.085,throat,'z'),'bronze');
  blade(K.cyl(.26,5.79,18,'x'),'steel');
  for (const x of [-1.21,1.21]) blade(K.cyl(.225,.18,12,'z').translate(x,0,.26),'zinc');

  p = part('runners','ind',1,'Intake runners',[3,15,0],'Four tuned runners',
    'The paired plastic runners spread apart over each head. Each duct narrows to a rounded rectangular opening that matches its intake port. The ribs help the thin moulded walls resist flexing.',{veil:true});
  // The same section planes serve both ducts, their mould seams and the
  // webs between them. This keeps the last section parallel to the head.
  const rings = Math.max(24,Math.round(56*K.detail));
  for (const b of [1,-1]) {
    const cs = CY.filter(c=>c.b===b), r = hb(p,b), x = b*foot;
    // Fresh air comes from ahead of the butterfly. Two moulded elbows and
    // a rigid crossover on each bank lead to the breather above the camshaft.
    const ventZ = b>0 ? 8.55 : 10.33, lineZ = b>0 ? 11.45 : 13.31;
    const elbow = [[5.07*b,PY,14.14],[6.61*b,21.41,14.14],[8.20*b,20.53,13.98],
      [9.81*b,18.39,lineZ+.53],[11.64*b,17.69,lineZ],[13.22*b,17.69,lineZ]];
    const pipe = [[12.57*b,17.69,lineZ],[15.55*b,17.69,lineZ],[18.49*b,17.47,lineZ+.13],
      [20.54*b,16.93,lineZ+.45],[22.01*b,16.93,lineZ+.45]];
    const vent = [[21.35*b,16.93,lineZ+.45],[24.12*b,16.87,lineZ+.45],
      [28.23*b,16.74,ventZ+1.45],[31.47*b,14.37,ventZ+.20],[32.30*b,11.61,ventZ],[32.30*b,9.34,ventZ]];
    r(K.pipe(elbow,.78,32,14),'hose');
    r(K.pipe(pipe,.54,24,14),'anodized');
    r(K.pipe(vent,.79,38,14),'hose');
    r(K.lathe([[0,7.31],[1.10,7.31],[.98,8.20],[.79,8.42],[.66,8.42],
      [.66,9.65],[.78,9.71],[.78,9.91],[0,9.91]],18).translate(32.30*b,0,ventZ),'valveCover');
    for (const [cx,cy,cz] of [[5.73,PY,14.14],[12.65,17.69,lineZ],[21.99,16.93,lineZ+.45]])
      r(clampG([cx*b,cy,cz],X,.78),'zinc');
    r(clampG([32.30*b,10.08,ventZ],Y,.79),'zinc');
    // A P-clip on the crossover attaches to the return side of the fuel rail.
    const zBase = b>0 ? 12.09 : 12.61;
    r(K.torus(.59,.11,'x',18,6).translate(16.56*b,17.63,lineZ+.02),'galvanized');
    r(K.pipe([[16.56*b,17.13,lineZ+.06],[16.56*b,15.63,lineZ+.18],
      [16.56*b,14.71,zBase],[16.56*b,13.94,zBase]],.18,14,8),'galvanized');
    r(K.cyl(.49,.68,16,'x').translate(16.56*b,13.94,zBase),'rubber');
    // The two small hoses under the throttle connect to the coolant fittings
    // at the unused end of each bank. Stagger their bends around the PCV line.
    const water = b>0
      ? [[1.23,17.28,10.93],[1.53,15.82,10.24],[3.11,15.40,8.12],
        [7.22,15.31,7.36],[14.33,14.92,7.12],[19.30,15.40,7.08],
        [23.08,14.73,7.76],[23.85,11.72,8.8],[23.85,9.06,8.8]]
      : [[-1.23,17.28,10.93],[-1.48,15.74,10.39],[-3.62,14.85,8.52],
        [-10.43,14.39,7.55],[-14.56,14.08,4.68],[-16.37,13.99,-2.5],
        [-17.11,13.81,-6.74],[-20.56,12.42,-8.7],[-23.85,11.21,-8.8],[-23.85,9.06,-8.8]];
    r(K.pipe(water,.54,61,12),'rubber');
    r(K.cyl(.79,1.59,18).translate(23.85*b,9.79,8.8*b),'rubber');
    r(clampG([23.85*b,9.63,8.8*b],Y,.79),'zinc');
    r(clampG([1.28*b,16.88,10.87],Y,.54),'zinc');
    const curves = cs.map((c,i)=>{
      const z0 = ports[i], z = c.z;
      const pts = [[4.87,PY,0],[6.75,PY,0],[11.32,21.59,0],[14.63,21.51,.08],
        [18.23,20.86,.44],[21.71,19.46,.82],[24.04,17.24,.985],
        [25.18,14.34,1],[foot,11.18,1],[foot,8.57,1]]
        .map(([x,y,t])=>[b*x,y,z0+(z-z0)*t]);
      A.paths.in[c.n] = [[0,PY,18.74],[0,PY,10.88],[0,PY,7.19],[0,PY,z0+1.72],[1.96*b,PY,z0]].concat(pts);
      return K.curve(pts);
    });
    const section = t => {
      const points = curves.map(c=>c.getPoint(t)), d = curves[0].getTangent(t);
      const out = vec(-b*d.y,b*d.x,0).normalize();
      const u = Math.max(0,Math.min(1,(t-.39)/.57)), mix = u*u*(3-2*u);
      return {points,out,w:4.78-1.48*mix,h:4.60-1.84*mix,corner:2.24-1.14*mix};
    };
    const planes = Array.from({length:rings+1},(_,i)=>section(i/rings));
    const profile = ({w,h,corner},offset) => K.rrProf(w+2*offset,h+2*offset,corner+offset,K.detail<.60?3:5);
    const surface = (rows,reverse) => {
      const geo = new T.BufferGeometry(), data = [], idx = [], size = rows[0].length;
      rows.forEach((row,i)=>{
        row.forEach(([a,b,c],j)=>{
          data.push(a,b,c);
          if (!i) return;
          const h = (i-1)*size+j, k = (i-1)*size+(j+1)%size;
          if (reverse) idx.push(h,h+size,k,k,h+size,k+size);
          else idx.push(h,k,h+size,k,k+size,h+size);
        });
      });
      geo.setAttribute('position',new T.Float32BufferAttribute(data,3));
      geo.setIndex(idx); geo.computeVertexNormals(); return geo;
    };
    for (const [i,c] of cs.entries()) {
      for (const inward of [false,true]) {
        const rows = planes.map(s=>profile(s,inward?-.27:0).map(([dy,dz])=>{
          const v = s.points[i].clone().addScaledVector(s.out,dy);
          return [v.x,v.y,v.z+dz];
        }));
        r(surface(rows,inward?b>0:b<0),inward?'plastic':'resin');
      }
      // The weld line follows the outer parting plane all the way down each elbow.
      const side = i?1:-1;
      const seam = planes.map(s=>{
        const v = s.points[i], z = v.z+side*s.w/2;
        return [[-.19,-.10],[.19,-.10],[.15,.28],[.052,.37],[-.052,.37],[-.15,.28]]
          .map(([dy,dz])=>[v.x+s.out.x*dy,v.y+s.out.y*dy,z+side*dz]);
      });
      r(surface(seam,side!==b),'resin');
      const annulus = (s,overhang,depth,lip) => {
        const {w,h,corner,out,points} = s;
        const band = K.hole(K.rrect(h+2*overhang,w+2*overhang,corner+overhang),
          K.rrHole(h-2*lip,w-2*lip,corner-lip));
        const tangent = out.clone().cross(vec(0,0,1));
        const frame = new T.Matrix4().makeBasis(out,vec(0,0,1),tangent).setPosition(points[i]);
        // At phone scale the sub-millimetre bevel is smaller than a pixel.
        r(K.ext(band,-depth/2,depth/2,'z',K.detail<.7?0:.025,1,4).applyMatrix4(frame),'resin');
      };
      annulus(planes[0],.055,.12,.27);
      for (const t of [.062,.156,.249,.361,.46,.564,.678,.814]) annulus(section(t),.40,.22,.09);
      annulus(section(.898),.24,.34,.09);
      // Separate elastomer seal and through-bolted mounting flange.
      const flange = K.hole(K.rrect(3.79,4.62,.68,x,-c.z),K.rrHole(2.22,3.02,.91,x,-c.z));
      const mounts = [];
      for (const sign of [-1,1]) {
        flange.holes.push(K.circ(.205,x,-c.z+sign*1.85));
        mounts.push([[x,8.57,c.z+sign*1.85],Y]);
      }
      r(K.ext(flange,7.85,7.96,'y',.01,1,6),'seal');
      r(K.ext(flange,7.96,8.57,'y',.046,1,7),'resin');
      bolts(p,p.h[b],mounts,'bolt',K.boltGeo(.211,.28));
    }
    const bridge = planes.map(({points,w,out})=>{
      const v = points[0], lo = v.z+w/2-.14, hi = points[1].z-w/2+.14;
      return [[-.095,lo],[.095,lo],[.095,hi],[-.095,hi]].map(([dy,z])=>[v.x+out.x*dy,v.y+out.y*dy,z]);
    });
    r(surface(bridge,b<0),'resin');
    for (const t of [.062,.156,.249,.361,.46,.564,.678,.814,.898]) {
      const {points,out,w,h} = section(t), v = points[0], gap = points[1].z-v.z;
      const d = gap-w, lift = .43*h;
      const web = K.poly([[-d/2-.16,.05],[-d/2-.77,lift],[-d/2-.23,.78*lift],
        [-d/2+.17,.53*lift],[d/2-.17,.53*lift],[d/2+.23,.78*lift],[d/2+.77,lift],[d/2+.16,.05]]);
      const normal = out.clone().cross(vec(0,0,1)).negate();
      const basis = new T.Matrix4().makeBasis(vec(0,0,1),out,normal);
      basis.setPosition(v.x,v.y,v.z+gap/2);
      r(K.ext(web,-.096,.096,'z',.022).applyMatrix4(basis),'resin');
    }
    const mid = (cs[0].z+cs[1].z)/2;
    // Metal inserts in moulded bosses provide hard points for the harness stay.
    for(const dz of [-1.49,1.49]) {
      r(K.cyl(.79,1.98,16,'x').translate(26.16*b,16.03,mid+dz),'resin');
      r(K.cyl(.51,.14,16,'x').translate(27.19*b,16.03,mid+dz),'bronze');
      r(K.cyl(.30,.15,12,'x').translate(27.20*b,16.03,mid+dz),'rubber');
    }
    r(K.ext(K.rrect(2.97,6.88,.32,x,-mid),7.98,8.57,'y',.045,1,4),'resin');
    for (const dz of [-2.77,0,2.77]) {
      r(K.cbox(3.17,.26,.32,.05).translate(x,8.61,mid+dz),'resin');
      r(K.cbox(.53,1.96,.28,.05).translate(x,9.19,mid+dz),'resin');
    }
  }

  p = part('inj','ind',1,'Injectors and fuel rails',[6,12,0],'Port injection',
    'Each rail feeds two injectors. An electrical pulse opens each injector briefly to spray fuel into the port upstream of the intake valves. A pressed guard protects the fittings on each bank.');
  // The rail centre is on the axis of each tilted injector. Stamped guards
  // wrap over the outboard edges of the flanges and share two mounting feet.
  const railX = 21.16, railY = 13.68;
  for (const b of [1,-1]) {
    const r = hb(p,b), cs = CY.filter(c=>c.b===b), mz = (cs[0].z+cs[1].z)/2;
    const dir = vec(-b*.59,.807,0).normalize();
    for (const c of cs) {
      const base = vec(b*railX,railY,c.z).addScaledVector(dir,-4.67);
      const add = (key,profile) => r(K.alignY(K.lathe(profile,18),dir).translate(...base.toArray()),key);
      add('resin',[[.39,-.54],[.92,-.54],[.83,.72],[.98,.79],[.98,1.03],[.39,1.03],[.39,-.54]]);
      add('seal',[[.34,1.0],[.77,1.0],[.78,1.24],[.34,1.24]]);
      add('steel',[[0,-.35],[.36,-.35],[.36,1.68],[.52,1.76],[.52,3.65],[.58,3.79],[.58,4.63],[0,4.63]]);
      add('plastic',[[.49,1.47],[.70,1.47],[.78,1.65],[.78,3.48],[.68,3.63],[.49,3.63]]);
      add('bluePlastic',[[.48,3.65],[.66,3.65],[.66,3.81],[.48,3.81]]);
      add('stain',[[.49,3.84],[.82,3.84],[.82,4.77],[.49,4.77]]);
      r(K.cbox(1.59,1.15,1.27,.16).translate(b*21.42,11.79,c.z),'satinPlastic');
      r(K.cbox(.94,1.30,1.41,.13).translate(b*20.50,11.79,c.z),'plastic');
      r(K.cbox(.68,.19,.82,.05).translate(b*20.48,12.46,c.z),'seal');
    }
    r(K.cbox(1.39,1.29,16.03,.32).translate(b*railX,railY,mz),'stain');
    for (const dz of [-7.96,7.96]) {
      r(K.cyl(.61,.33,16,'z').translate(b*railX,railY,mz+dz),'zinc');
      r(K.cyl(.49,.16,16,'z').translate(b*railX,railY,mz+dz*1.025),'steel');
    }
    // A thin folded sheet with flanged edges and raised press lines.
    const guard = K.poly([[26.9,14.67],[28.70,14.28],[29.42,13.63],[30.31,10.93],
      [31.53,10.66],[31.49,10.45],[30.13,10.75],[29.22,13.51],[28.59,14.05],[26.90,14.44]]);
    const mirror = g=>g.rotateY(b<0?Math.PI:0).translate(0,0,mz);
    r(mirror(K.ext(guard,-7.76,7.76,'z',.055)),'galvanized');
    // Fold back the cut edges. One stamped stay straddles the elbows, with a
    // pair of bolted feet against the bosses in the moulded bridge.
    for (const sign of [-1,1]) {
      r(mirror(K.ext(guard,sign*7.44,sign*7.81,'z',.07).translate(-.14,-.11,0)),'passivated');
      r(K.hex(.45,.34,'x').translate(27.58*b,16.03,mz+1.49*sign),'bolt');
    }
    const stay=K.poly([[27.04,14.52],[27.04,16.42],[26.46,17.03],[24.68,17.39],
      [24.71,17.64],[26.65,17.21],[27.38,16.52],[27.38,14.44]]);
    r(mirror(K.ext(stay,-2.21,2.21,'z',.055)),'passivated');
    r(K.cbox(.36,1.44,1.35,.12).translate(27.39*b,15.48,mz),'plastic');
    const screws = [];
    for (const dz of [-7.23,7.23]) {
      const z = mz+dz;
      r(K.cbox(4.32,.43,.93,.11).translate(28.28*b,10.12,z),'zinc');
      r(K.cyl(.66,2.86,14).translate(28.32*b,8.64,z),'aluminum');
      r(K.cbox(.57,1.27,.82,.08).translate(30.16*b,10.38,z),'shield');
      screws.push([[31*b,10.81,z],Y]);
    }
    bolts(p,p.h[b],screws,'zinc',smallBolt);
    for (const dz of [-5.97,-2.12,2.12,5.97]) {
      r(mirror(K.cyl(.59,.18,16,'x').rotateZ(.32).translate(29.66,13.13,dz)),'passivated');
      r(mirror(K.cyl(.40,.12,16,'x').rotateZ(.32).translate(29.78,13.17,dz)),'zinc');
    }
  }
  a = hb(p,0);
  a(K.pipe([[railX,railY,5.20],[21.16,13.68,9.2],[18.2,13.93,11.86],[7.47,14.0,12.73],
    [-8.62,13.43,12.85],[-17.6,13.72,12.44],[-20.3,13.66,12.08],[-railX,railY,10.82]],.33,48,10),'stain');
  a(K.pipe([[railX,railY,8.3],[21.47,13.68,10.78],[21.3,13.78,13.95]],.34,16,10),'stain');
  a(K.lathe([[0,13.84],[.74,13.84],[.74,14.78],[.53,15.08],[.53,15.64],[0,15.64]],16,'z').translate(21.3,13.78,0),'plastic');

  p = part('loom','ind',1,'Engine wiring loom',[0,14,-6],'Corrugated conduit and moulded clips',
    'The main harness follows the front of the manifold and the left cam cover. Smaller branches carry the signals for the injectors, throttle, pressure sensor and camshaft sensors.');
  a = hb(p,0);
  const cable = (path,r=.24,key='wire') => a(K.pipe(path,r,Math.max(16,Math.ceil(K.curve(path).getLength()*1.83)),10),key);
  const sleeve = (point,axis,r,length=.83,key='satinPlastic') =>
    a(K.alignY(K.cyl(r,length,14),vec(...axis)).translate(...point),key);
  // Short flat crowns and recessed valleys distinguish the split conduit
  // from smooth hoses. Each rib sits perpendicular to the local cable axis.
  const corrugation=(path,r,pitch)=>{
    const curve=K.curve(path), count=Math.round(curve.getLength()/pitch);
    const sides=K.detail>.7?12:9, segments=4*count;
    const frame=curve.computeFrenetFrames(segments,false);
    const pos=[],norm=[],outer=[],valley=[],dir=vec(),pt=vec();
    for(let i=0;i<=segments;i++){
      const c=curve.getPointAt(i/segments), k=i%4, radius=r*(k===1||k===2?1:.81);
      const tangent=frame.tangents[i],faces=k===3?valley:outer;
      for(let j=0;j<sides;j++){
        const t=TAU*j/sides;
        dir.copy(frame.normals[i]).multiplyScalar(Math.cos(t)).addScaledVector(frame.binormals[i],Math.sin(t));
        pt.copy(c).addScaledVector(dir,radius);
        pos.push(pt.x,pt.y,pt.z);
        dir.addScaledVector(tangent,k<2?-.54:.54).normalize();
        norm.push(dir.x,dir.y,dir.z);
        if(i===segments)continue;
        const h=i*sides+j,l=i*sides+(j+1)%sides;
        faces.push(h,l,h+sides,l,l+sides,h+sides);
      }
    }
    const points=new T.Float32BufferAttribute(pos,3),normals=new T.Float32BufferAttribute(norm,3);
    for(const [faces,key] of [[outer,'satinPlastic'],[valley,'rubber']]){
      const g=new T.BufferGeometry();
      g.setAttribute('position',points);g.setAttribute('normal',normals);g.setIndex(faces);a(g,key);
    }
  };
  // Each leg terminates inside a taped sleeve at a mounting point.
  corrugation([[-35.32,9.73,1.47],[-33.54,11.61,-1.64],[-32.17,13.65,-3.58],
    [-29.66,15.70,-5.13],[-27.14,15.46,-6.92],[-23.76,16.27,-7.78],
    [-20.46,18.81,-7.42],[-16.21,20.62,-7.39],[-13.27,21.56,-7.75],[-10.82,22.39,-7.44]],.76,.34);
  corrugation([[10.71,22.79,-7.50],[12.92,21.44,-7.71],[15.14,21.36,-7.91],
    [17.28,20.83,-8.39],[19.06,18.84,-9.24],[18.71,14.27,-9.91]],.61,.31);
  const trunk=[[-10.82,22.39,-7.44],[-9.37,23.18,-7.21],[-6.91,23.23,-7.15],
    [-4.28,23.81,-7.62],[-.16,24.18,-7.68],[3.92,24.03,-7.61],[6.89,23.25,-7.05],
    [9.36,23.26,-7.03],[10.71,22.79,-7.50]];
  corrugation(trunk,.71,.32);
  sleeve(trunk[0],[1,.49,.14],.79,.94,'wire');
  sleeve(trunk.at(-1),[1,-.49,-.21],.74,.98,'wire');
  sleeve([18.71,14.27,-9.91],[-.12,-1,-.16],.66,1.08,'wire');
  // Narrow wraparound clips seat against a stepped mounting foot. The
  // fasteners face upward, leaving the backs of the saddles open.
  const retainers=[];
  for (const [x,y,z,slope] of [[-16.21,20.62,-7.39,.27],[-9.37,23.18,-7.21,.21],
      [-4.28,23.81,-7.62,.16],[3.92,24.03,-7.61,-.17],[9.36,23.26,-7.03,-.16],[12.92,21.44,-7.71,-.35]]) {
    const r=x < -10 ? .76 : x>10 ? .61 : .71;
    const clip=K.lathe([[r-.04,-.30],[r+.09,-.30],[r+.16,-.23],[r+.16,.23],
      [r+.09,.30],[r-.04,.30],[r-.04,-.30]],20);
    a(K.alignY(clip,vec(1,slope,0)).translate(x,y,z),'plastic');
    a(K.cbox(.67,.54,.31,.06).translate(x,y-.11,z-r-.12),'satinPlastic');
    a(K.cbox(.45,.15,.11,.035).translate(x,y-.04,z-r-.30),'wire');
    const base=Math.min(21.17,y-1.28);
    const leg=K.poly([[0,-r+.16],[-.65,-r+.16],[-1.01,-r-.11],[-1.14,base-y+.09],
      [-1.97,base-y+.09],[-1.97,base-y-.10],[-.99,base-y-.10],[-.83,-r-.19],[-.62,-r],[0,-r]]);
    a(K.ext(leg,x-.33,x+.33,'x',.03).translate(0,y,z),'passivated');
    a(K.cbox(1.01,.43,1.62,.11).translate(x,base-.27,z+1.91),'resin');
    a(K.cyl(.54,.14,16).translate(x,base+.05,z+1.54),'passivated');
    retainers.push([[x,base+.12,z+1.54],Y]);
  }
  bolts(p,p.h[0],retainers,'zinc',K.boltGeo(.34,.23));
  // Alternator regulator and compressor clutch branches leave on opposite
  // sides of the bracket, clear of the belt and the refrigerant fittings.
  conduit(a,[[12.99,20.84,-10.33],[12.99,20.84,-9.42],[13.49,20.96,-8.56],
    [14.93,21.36,-7.88]],.35,.24);
  conduit(a,[[-19.49,22.35,-17.44],[-20.44,23.32,-17.42],[-21.77,23.09,-16.17],
    [-22.17,21.25,-13.41],[-21.91,19.58,-10.08],[-20.46,18.81,-7.42]],.38,.26);
  sleeve([-22.17,21.25,-13.41],[0,-.59,1],.45,1.08);
  // Insulated B+ lead, crank position sensor, purge solenoid and timing-cover looms.
  cable([[6.83,24.23,-9.01],[6.83,24.23,-8.51],[6.52,23.64,-8.28],
    [4.63,22.46,-8.22],[1.22,22.75,-8.30],[-2.05,22.51,-8.53],[-4.07,22.57,-8.23],
    [-5.93,23.32,-7.34]],.49);
  cable([[-5.17,-3.60,-18.93],[-6.31,-2.77,-18.93],[-7.31,.36,-18.45],
    [-6.66,4.36,-18.14],[-4.32,8.39,-16.75],[-3.77,12.54,-10.55],[-3.62,17.36,-7.18]],.14);
  cable([[-3.62,17.36,-7.18],[-3.38,18.61,-7.48],[-3.12,20.43,-7.41],[-4.07,22.57,-8.23]],.24);
  // Taped three-way junction at the outer cam lead. The upper branch
  // follows the gap between the filter and the filler neck.
  A.leftLoom=[-37.45,8.15,-19.04];
  corrugation([A.leftLoom,[-36.18,9.47,-20.53],[-34.67,9.57,-20.55],
    [-29.89,8.99,-20.87],[-29.84,10.52,-19.94],[-29.74,11.55,-17.79],
    [-29.41,12.23,-14.14],[-28.54,12.83,-9.58],[-27.14,15.46,-6.92]],.44,.248);
  sleeve(A.leftLoom,[.2,.76,-.95],.56,1.43,'wire');
  sleeve([-27.14,15.46,-6.92],[1,.06,-.57],.81,.92,'wire');
  conduit(a,[[25.9,9,-19],[25.84,10.19,-15.79],[23.76,11.38,-12.12],
    [21.07,12.09,-11.06],[18.71,14.27,-9.91]],.47,.35);
  cable([[-20.46,18.81,-7.42],[-19.68,16.72,-7.94],[-18.62,14.46,-7.91],[-18.56,11.69,-7.76]],.44);
  cable([[18.71,14.27,-9.91],[18.61,12.82,-10.22],[18.56,11.69,-9.26],[18.56,11.69,-7.76]],.44);
  for (const b of [1,-1]) {
    const x = 18.56*b;
    conduit(a,[[x,11.69,-7.76],[x,11.69,1.38],[x,11.69,10.91],
      [x*.94,10.97,13.69],[x*.62,10.37,14.56],[0,10.37,14.56]],.43,.38);
    for (const c of CY.filter(c=>c.b===b)) {
      cable([[x,11.69,c.z+1.41],[x+b*.50,11.53,c.z+.48],[20.27*b,11.79,c.z]],.20);
      sleeve([x,11.69,c.z+1.4],Z,.48);
    }
    cable([[30.2*b,6.6,15.9],[29.57*b,7.53,14.55],[26.46*b,7.84,13.61],
      [22.87*b,8.73,13.74],[17.45*b,10.97,13.69]],.18);
  }
  cable([[5.2,8.9,-.95],[5.7,9.33,3.21],[5.85,9.32,9.65],[5.93,10.27,14.59]],.18);
  cable([[-.27,25.20,5.36],[-.51,25.28,6.73],[-3.68,25.74,7.73],[-6.62,24.35,8.49],
    [-7.83,21.52,9.84],[-7.41,19.68,10.66],[-8.67,14.72,10.72],[-10.22,10.63,14.67]],.24);
  sleeve([-7.38,19.68,10.66],X,.49,1.04,'plugGrey');
  sleeve([-35.32,9.73,1.47],Z,.84,1.59);
}

/* ================= ignition ================= */
function buildIgnition() {
  const p = part('plugs', 'ign', 6, 'Spark plugs', [5, 0, 0], 'Firing order 1-3-2-4',
    'Fire in the order 1-3-2-4, one every 180\u00b0 of crankshaft rotation. Each plug sits in the centre of its pent-roof chamber between the four valves. Turn on slow motion to see each spark.');
  A.tips = {};
  const pl = [[0, 1.45], [0.6, 1.45], [0.6, 3.4], [0.5, 3.4], [0.5, 4.25], [0.55, 4.3], [0.55, 4.7], [0.48, 4.75], [0.48, 4.95], [0.55, 5.0], [0.55, 5.4], [0.48, 5.45], [0.48, 5.65], [0.53, 5.7], [0.53, 6.2], [0.25, 6.2], [0.25, 6.6], [0, 6.6]];
  CY.forEach(c => {
    const b = c.b, a = hb(p, b), x0 = b * DECK;
    const body = K.lathe(pl.slice(0, 3).concat([[0, 3.4]]), 24, 'x'), ins = K.lathe([[0, 3.4]].concat(pl.slice(3)), 24, 'x');
    if (b < 0) { body.rotateY(Math.PI); ins.rotateY(Math.PI); }
    a(body.translate(x0, 0, c.z), 'bolt'); a(ins.translate(x0, 0, c.z), 'ceramic');
    a(K.xf(K.hex(0.9, 0.8, 'x'), [b * (DECK + 3.8), 0, c.z]), 'bolt');
    // Insulator nose, bent ground strap and centre electrode with a visible spark gap.
    a(latheX([[.08,1.29],[.19,1.29],[.28,1.45],[.08,1.45]],b,24).translate(x0,0,c.z),'ceramic');
    a(K.pipe([[1.49,.44],[1.18,.44],[1.03,.35],[1.01,.16],[1.01,-.05]].map(([x,y])=>[b*(DECK+x),y,c.z]),.065,22,8),'steel');
    const helix=Array.from({length:186},(_,i)=>[b*(DECK+1.53+i*.0096),.6*Math.cos(TAU*i/13),c.z+.6*Math.sin(TAU*i/13)]);
    a(K.pipe(helix,.027,185,6),'zinc');
    const tm = p.mats['tip' + c.n] = FBLook.material('steel');
    const tip = new T.Mesh(K.xf(K.cyl(.078,.18,16,'x'), [b*(DECK+1.27),0,c.z]), tm);
    p.h[b].add(reg(p, tip)); A.tips[c.n] = tip.material;
  });
  const cp = part('coils', 'ign', 3, 'Ignition coils', [19, 0, 0], 'One coil per plug',
    'Each coil sits directly on its plug and turns 12 volts into the tens of thousands of volts needed to jump the plug gap. The loom carries the trigger signal from the engine computer.');
  for (const b of [1, -1]) {
    const cs = CY.filter(c => c.b === b), a = hb(cp, b);
    // The coil looms run around the outside of the banks, out of the belt plane.
    const rear=cs[1].z, nose=cs[0].z;
    const lp=[[b*37.55,4.48,rear],[b*37.93,4.69,rear-2.18],
      [b*37.68,4.21,nose+5.49],[b*37.51,4.48,nose],[b*37.45,4.28,nose-1.67]];
    const route=b<0?[[-37.55,4.18,-10.4],[-37.82,5.32,-15.38],A.leftLoom]:
      [[37.91,4.70,-13.2],[36.3,7.36,-16.14],[32.07,9.81,-17.8],[28.32,9.55,-18.47],[25.9,9,-19]];
    conduit(a,lp.concat(route),.44,.26);
    // A soft boot seals against the plug well. The single mounting ear has a
    // steel crush sleeve, so its flange bolt bears on metal instead of resin.
    const fasteners=[];
    for(const c of cs){
      const z=c.z, at=(g,x,y,dz,key)=>a(g.translate(x*b,y,z+dz),key);
      const shell=(s,x1,x2,r,key)=>a(K.ext(s,b*x1,b*x2,'x',r,1,6).translate(0,0,z),key);
      at(latheX([[.53,27.20],[.71,27.20],[.77,27.63],[.72,30.61],[.79,30.68],
        [.79,31.03],[.52,31.03],[.53,27.20]],b,18),0,0,0,'rubber');
      at(latheX([[0,30.56],[.83,30.56],[.83,35.17],[1.31,35.38],[0,35.38]],b,20),0,0,0,'plastic');
      at(latheX([[.81,35.16],[1.32,35.16],[1.53,35.36],[1.52,35.56],[.81,35.56]],b,24),0,0,0,'seal');
      const ear=K.wrap([{x:.89,y:.53,r:.80},{x:2.75,y:-.13,r:.95},{x:.98,y:-.96,r:.63}],32).pts;
      shell(K.loopShape(ear,[K.circ(.59,2.75,-.13)]),35.34,36.91,.07,'satinPlastic');
      at(K.cyl(.82,.32,16,'x'),35.24,-.13,-2.75,'valveCover');
      at(K.cyl(.57,1.72,16,'x'),36.15,-.13,-2.75,'mach');
      fasteners.push([[37.02*b,-.13,z-2.75],[b,0,0]]);
      const body=K.poly([[-1.98,-.93],[-1.26,-1.73],[1.43,-1.73],[1.92,-1.12],
        [1.92,1.14],[1.38,1.67],[-1.58,1.67],[-1.98,1.22]]);
      shell(body,35.48,37.92,.21,'satinPlastic');
      shell(K.hole(K.rrect(3.65,3.12,.69),K.rrHole(3.22,2.71,.52)),37.81,38.17,.055,'plastic');
      shell(K.rrect(3.24,2.74,.51),37.88,38.02,.035,'carbon');
      for (const dz of [-1.18,1.18]) {
        at(K.cyl(.16,.046,12,'x'),38.03,.94,dz,'satinPlastic');
        at(K.cbox(.73,.18,.26,.045),37.61,-1.59,dz,'plastic');
      }
      // Stepped plug shroud, weather seal, latch and three insulated leads.
      at(K.cbox(1.94,.97,2.36,.21),36.83,1.87,0,'plastic');
      at(K.cbox(2,.24,2.39,.08),36.83,2.26,0,'seal');
      at(K.cbox(1.78,1.18,2.11,.19),36.83,2.91,0,'plugGrey');
      at(K.cbox(.36,1.18,.95,.09),37.74,2.68,0,'plastic');
      at(K.cbox(.32,.27,.96,.055),37.88,3.04,0,'satinPlastic');
      for (const dz of [-.53,0,.53]) {
        at(K.cyl(.23,.34,10),36.93,3.48,dz,'seal');
        a(K.pipe([[36.93*b,3.54,z+dz],[36.96*b,3.98,z+dz],
          [37.32*b,4.34,z+dz*.62],[37.55*b,4.48,z+dz*.42]],.132,12,7),dz===0?'satinPlastic':'wire');
      }
      at(K.cyl(.51,1.28,16,'z'),37.55,4.48,0,'wire');
    }
    bolts(cp,cp.h[b],fasteners,'zinc',K.boltGeo(.56,.36));
    a(K.cyl(.52,.73,14,'z').translate(...lp[2]),'satinPlastic');
    a(K.cbox(1.54,.33,.67,.08).translate(36.96*b,4.27,lp[2][2]),'plastic');
    a(K.cbox(.32,.86,.62,.06).translate(36.34*b,4.27,lp[2][2]),'plastic');
    const bend=route[1];
    a(K.rbox(1.58,1.06,1.96,.21).translate(...bend),'plastic');
    a(K.rbox(1.76,.36,.91,.13).translate(bend[0],bend[1]+.42,bend[2]),'satinPlastic');
    if(b<0){
      // Terminated multi-pin harness connector and the stamped mounting clip.
      const loom=[[-35.32,9.73,1.47],[-35.57,9.84,4.34],[-35.80,11.24,6.81],
        [-36.58,12.69,9.43],[-37.42,13.03,11.96],[-38.31,12.56,14.24]];
      conduit(a,loom,.77,.32);
      a(K.alignY(K.cyl(.82,1.23,16),new T.Vector3(-.39,-.20,1)).translate(-38.17,12.64,13.85),'wire');
      for(let i=0;i<8;i++){
        const q=(i-3.5)*.378;
        a(K.pipe([[-38.31+q*.32,12.59+.12*(i%2),14.24],[-38.62+q*.48,12.31+.13*(i%3),15.37],
          [-38.85+q*.9,11.21,17.38+.19*(i%3)],[-38.73+q,9.56,18.12+.18*(i%2)]],.105,15,7),
          ['wire','redBoot','bluePlastic','wire','yellowPlastic','translucent','wire','seal'][i]);
      }
      a(K.rbox(4.43,2.86,2.28,.32).translate(-38.73,8.19,18.12),'plugGrey');
      a(K.rbox(4.63,.66,2.54,.14).translate(-38.73,8.71,18.12),'plastic');
      a(K.cbox(4.27,.44,2.19,.10).translate(-38.73,9.53,18.12),'satinPlastic');
      a(K.rbox(2.23,1.31,.34,.09).translate(-38.73,7.63,16.92),'satinPlastic');
      const tab=K.poly([[-36.63,8.92],[-36.52,6.34],[-40.15,6.12],[-40.15,6.37],[-36.8,6.58],[-36.89,8.92]]);
      a(K.ext(tab,17.76,18.83,'z',.05),'galvanized');
      a(K.cbox(.27,1.81,9.14,.08).translate(-36.65,7.71,13.37),'galvanized');
      a(K.rbox(2.13,.39,1.5,.09).translate(-35.41,9.19,3.14),'plastic');
      a(K.cyl(.82,.76,14,'z').translate(-35.45,9.79,3.14),'wire');
    }
  }
}

/* ================= exhaust ================= */
function buildExhaust() {
  FBExhaust.build({A,CY,DECK,part,hb,mark});
}

/* ================= oil and cooling ================= */
function buildOil() {
  let p = part('pan', 'oil', 7, 'Oil pan', [0, -8, 0], 'Wet sump',
    'Holds the engine oil under the crankcase. The pick-up draws from the bottom of the pan and the pump feeds the bearings, the cam phasers and the chain tensioners.', {casing: true});
  let a = hb(p, 0);
  const pb = [];
  a(K.ext(K.hole(K.rrect(18.6, BL - 1.8, 1.2), K.rrHole(15, BL - 5.4, 1.2)), -8.75, -8.25, 'y', 0.06), 'cast');
  a(K.ext(K.rrect(17.4, 3.8, 1.2, 0, -10.15), -12.9, 12.9, 'z', 0.3, 2), 'cast');
  for (const sx of [1, -1]) for (let z = -10; z <= 10.01; z += 5) a(K.place(K.rib(3.0, 0.6, 0.32, 0.14), [sx * 8.7, -10.2, z], [sx, 0, 0], [0, 1, 0]), 'cast');
  for (const sx of [1, -1]) {
    mark(p, p.h[0], sx > 0 ? '21' : '22', 1.6, 1.0, [sx * 8.72, -10.25, -2.5], [sx, 0, 0]);
    mark(p, p.h[0], 'DATE', 1.2, 1.2, [sx * 8.72, -10.25, 2.5], [sx, 0, 0]);
  }
  // Pressed lower sump. The flange is wider than the draw, with a
  // rolled lip, a narrow seal, and clearance around the bolt washers.
  a(K.ext(K.rrect(14.68,21.33,1.18,0,-.90),-12.24,-12.00,'y',.066,2),'seal');
  a(K.ext(K.rrect(14.83,21.47,1.22,0,-.90),-12.55,-12.22,'y',.103,3),'panEnamel');
  const draw=K.ext(K.rrect(12.38,19.45,2.04,0,-.9),-18.6,-12.34,'y',.92,5);
  // Taper the deep draw and lift the front shoulder clear of the crossover.
  const pos=draw.attributes.position;
  for(let i=0;i<pos.count;i++){
    const y=pos.getY(i),z=pos.getZ(i),u=(-y-12.34)/6.26;
    pos.setXYZ(i,pos.getX(i)*(1-.075*u),y+1.14*u*Math.max(0,(-z-3)/5.8),z+.6*u);
  }
  a(K.smoothExt(draw),'panEnamel');
  for(const [x,z,len] of [[-3.57,3.18,10.68],[-.56,3.31,11.14],[2.6,.97,6.37]]){
    a(K.ext(K.rrect(1.31,len,.63,x,-z),-18.98,-18.36,'y',.18,3),'panEnamel');
  }
  // Embossed drain recess, crush washer and removable hex plug.
  a(K.lathe([[0,-18.42],[1.65,-18.42],[1.51,-18.67,1],[1.16,-18.86,1],
    [.84,-18.92],[0,-18.92]],32).translate(2.6,0,6.5),'panEnamel');
  a(K.cyl(.93,.115,30).translate(2.6,-18.96,6.5),'bronze');
  a(K.boltGeo(.72,.53).rotateX(Math.PI).translate(2.6,-19.01,6.5),'zinc');
  for (let z = -8.4; z <= 10.3; z += 3.1) for (const s of [1, -1]) pb.push([[s * 6.75, -12.55, z], [0, -1, 0]]);
  for (let z = -12.0; z <= 12.01; z += 3.0) for (const s of [1, -1]) pb.push([[s * 8.6, -8.75, z], [0, -1, 0]]);
  bolts(p, p.h[0], pb, 'bolt', BOLTS);

  const face=hb(P.cover,0);
  // The filter pad and filler neck grow out of the front casting. The removable
  // spin-on steel can, sealing ring and cap are independent of that casting.
  const fx=-25.32,fz=-19.02,gx=-32.72,gz=-18.22;
  const canLift=2.04,capLift=2.10,sx=-22.96,sy=6.24;
  // Blend the bases into the gallery casting and leave room for the pressure tapping.
  const saddle=K.blob([{x:fx,y:7.96,r:1.51},{x:sx,y:sy,r:1.64},
    {x:-29.75,y:7.9,r:1.12},{x:gx,y:8.53,r:1.34}],.74,112);
  face(K.ext(K.loopShape(saddle),-18.28,-16.29,'z',.38,3),'cast');
  face(K.lathe([[0,6.22],[2.74,6.22],[2.64,7.88,1],[2.76,8.62,1],[3.87,9.12,1],[4.01,9.36],
    [4.01,10.1],[3.79,10.15],[3.70,9.61],[2.49,9.61],[2.39,9.89],[0,9.89]],60).translate(fx,canLift,fz),'cast');
  face(K.torus(3.88,.119,'y',56,8).translate(fx,10.10+canLift,fz),'mach');
  face(K.cyl(.74,1.01,28).translate(fx,10.17+canLift,fz),'zinc');
  for(const x of [fx-1.54,fx+1.54]){
    face(K.place(K.rib(3.2,.68,.36,.13),[x,9.51,fz-1.60],[0,0,-1],[0,1,0]),'cast');
  }
  face(K.lathe([[1.42,5.78],[2.55,5.78],[2.31,8.11,1],[1.89,11.62,1],[1.91,12.38],
    [2.31,12.88,1],[2.56,13.22],[2.56,13.61],[1.59,13.61],[1.48,13.54],[1.42,5.78]],44).translate(gx,capLift,gz),'cast');
  face(K.rbox(4.12,1.18,2.08,.43).translate(-29.14,7.95,-17.34),'cast');
  face(K.torus(1.98,.095,'y',42,8).translate(gx,13.66+capLift,gz),'seal');
  face(K.torus(2.32,.07,'y',42,8).translate(gx,13.61+capLift,gz),'mach');
  // Switch threaded into the machined land below the spin-on filter.
  face(K.lathe([[0,-20.16],[1.15,-20.16],[1.23,-19.99],[1.36,-18.19],[0,-18.19]],26,'z').translate(sx,sy,0),'cast');
  p=part('oilSwitch','oil',2,'Oil pressure switch',[0,2,-16,-6],'Single terminal · warning lamp circuit',
    'A diaphragm responds to oil pressure in the gallery. The switch supplies an on or off signal for the warning light.');
  a=hb(p,0);
  a(K.cyl(1.06,.18,28,'z').translate(sx,sy,-20.2),'copper');
  a(K.hex(.975,1.16,'z').translate(sx,sy,-20.88),'bronze');
  a(K.lathe([[0,-21.38],[.78,-21.38],[.82,-22.02],[.96,-22.11],[.91,-23.58,1],[.45,-23.96],[0,-23.96]],28,'z').translate(sx,sy,0),'plastic');
  a(K.torus(.904,.058,'z',28,7).translate(sx,sy,-22.47),'seal');
  a(K.pipe([[sx,sy,-23.6],[sx,sy-.63,-23.71],[-22.37,4.24,-23.51]],.44,14,12),'rubber');
  conduit(a,[[-22.37,4.36,-23.51],[-22.64,3.15,-23.50],[-24.56,1.45,-22.68],[-25.45,1.08,-20.31]],.27,.18);
  p=part('fillCap','oil',2,'Oil filler cap',[0,11,-5],'Moulded cap · rubber seal',
    'The cap seals the oil fill passage at the front of the left bank. Raised grip bars let it turn by hand.');
  a=hb(p,0);p.h[0].position.y=capLift;
  a(K.lathe([[0,13.79],[2.67,13.79],[2.76,13.86],[2.76,14.36],[2.47,14.66,1],[2.28,15.0,1],[0,15.04]],56).translate(gx,0,gz),'yellowPlastic');
  for(let j=0;j<30;j++){
    const t=TAU*j/30;
    a(K.cyl(.105,.47,8).translate(gx+2.73*Math.sin(t),14.11,gz+2.73*Math.cos(t)),'yellowPlastic');
  }
  a(K.rbox(4.43,1.19,1.26,.29).rotateY(-.37).translate(gx,15.33,gz),'yellowPlastic');
  for(const sign of [-1,1]){
    a(K.rbox(.32,1.07,2.4,.13).rotateY(-.37).translate(gx+1.48*sign,15.12,gz+.57*sign),'yellowPlastic');
  }
  p = part('filter','oil',2,'Oil filter',[0,10,-7,-6],'Spin-on · painted steel canister',
    'Oil from the pump enters through the outer holes in the base plate, passes through the filter and returns through the centre. The rolled rim retains the base plate and its rubber seal.');
  a=hb(p,0);p.h[0].position.y=canLift;
  a(K.torus(2.44,.164,'y',42,8).translate(fx,9.994,fz),'seal');
  const plate=K.circS(3.09,fx,-fz);
  plate.holes.push(K.circ(.82,fx,-fz));
  for(let k=0;k<8;k++)plate.holes.push(K.circ(.27,fx+1.73*Math.sin(k*TAU/8),-fz+1.73*Math.cos(k*TAU/8)));
  a(K.ext(plate,10.11,10.33,'y',.035,1,9),'galvanized');
  a(K.lathe([[3.06,10.12],[3.33,10.12],[3.4,10.22],[3.4,10.41],[3.235,10.57,1],[3.235,14.75],[0,14.75]],64).translate(fx,0,fz),'enamel');
  a(K.torus(3.325,.077,'y',54,7).translate(fx,10.26,fz),'zinc');
  const knurl=K.cyl(3.27,1.72,14).translate(fx,15.52,fz);
  a(knurl,'enamel');
  a(K.lathe([[0,16.27],[3.15,16.27],[3.15,16.43,1],[3.02,16.7,1],[2.55,16.93,1],[1.4,17.0,1],[0,17]],56).translate(fx,0,fz),'enamel');
  mark(p,p.h[0],'OIL FILTER',2.61,.51,[fx,17.023,fz],[0,1,0],-.45,'plugGrey');
  if(FBLook.printBand){
    const m=p.mats.print=FBLook.printBand();
    const geo=new T.CylinderGeometry(3.246,3.246,3.15,64,1,true,0,TAU).translate(fx,12.82,fz);
    p.h[0].add(reg(p,new T.Mesh(geo,m)));
  }
  p=part('dip','oil',2,'Dipstick',[0,10,0,3],'Oil level check',
    'The dipstick runs down a steel guide tube from the front of the right bank into the sump.');
  a=hb(p,0);
  // The visible guide enters a bored land on the timing case. The blade
  // continues down inside the sump, clear of the chain and the pan flange.
  const tube=[[11.01,-6.27,-18.23],[11.94,-5.41,-18.59],[13.26,-3.86,-18.89],
    [17.53,2.21,-18.94],[19.09,8.26,-19.31],[19.15,12.93,-19.23],[20.42,16.85,-18.30],[21.40,20.56,-17.81]];
  face(K.lathe([[.38,-18.58],[.86,-18.58],[1.2,-18.07],[1.32,-17.12],[.38,-17.12],[.38,-18.58]],28,'z').translate(10.97,-6.27,0),'cast');
  a(K.torus(.50,.151,'z',28,9).translate(10.97,-6.27,-18.61),'seal');
  a(K.pipe(tube,.31,95,16),'galvanized');
  const shaft=new T.Vector3(.332,.939,.102).normalize();
  const stick=(g,key)=>a(K.alignY(g,shaft).translate(...tube.at(-1)),key);
  stick(K.lathe([[0,-.78],[.43,-.78],[.43,-.52],[.358,-.42],[.36,.1],[.49,.16],[.49,.53],[0,.53]],28),'zinc');
  stick(K.cyl(.49,.47,20).translate(0,.65,0),'seal');
  stick(K.lathe([[0,.82],[.48,.82],[.46,1.04],[.34,1.33],[.38,1.88],[0,1.88]],22),'yellowPlastic');
  stick(K.torus(1.12,.259,'z',42,12).scale(1,.86,1).rotateY(.23).translate(0,2.64,0),'yellowPlastic');
  a(K.rbox(2.88,.36,1.71,.13).translate(18.57,9.35,-19.35),'zinc');
  a(K.hex(.53,.54).translate(17.71,9.71,-19.35),'bolt');

  p=part('hoses','oil',2,'Coolant crossover and thermostat',[0,3,-16,-4],'Cast coolant outlets · spring clamps',
    'Cast passages collect coolant from the two banks. A short bypass keeps coolant moving until the thermostat opens. The upper and lower radiator hoses can be removed to inspect the belt drive.');
  a=hb(p,0);
  const xp=PUMP.x, yp=PUMP.y;
  const body=K.blob([{x:xp,y:yp,r:3.46},{x:-16.8,y:-12.51,r:2.34},{x:-19.45,y:-12.18,r:1.68},
    {x:-13.38,y:-8.08,r:1.78},{x:-9.68,y:-8.20,r:1.80},{x:-18.6,y:-9.2,r:1.42}],.82,124);
  a(K.ext(K.loopShape(body),-17.42,-13.64,'z',.38,3),'cast');
  a(K.band(K.offset(body,.03),-14.42,.16,.44),'cast');
  for(const [x,y] of [[-10.1,-8.1],[-18.21,-9.3],[-17.62,-12.23]]){
    a(K.cyl(.84,1.12,18,'z').translate(x,y,-17.34),'cast');
    a(K.boltGeo(.54,.42).rotateX(-Math.PI/2).translate(x,y,-17.89),'zinc');
  }
  const end=[22.56,11.27,-18.48],lower=[-28.31,-16.84,-19.84];
  const inlet=[[-16.44,-12.34,-16.38],[-18.46,-12.43,-16.53],[-20.67,-12.49,-16.9],[-24.23,-12.79,-16.93],
    [-26.65,-13.61,-17.09],[-28.23,-15.23,-17.98],lower];
  const returnDir=K.curve(inlet).getTangent(1);
  a(K.pipe(inlet,1.78,56,32),'aluminum');
  a(K.pipe(inlet,1.49,56,32),'iron');
  a(K.alignY(K.lathe([[1.48,-.34],[1.83,-.34],[1.87,-.21],[1.83,0],[1.48,0],[1.48,-.34]],36),returnDir).translate(...lower),'mach');
  const flange=K.wrap([{x:16.68,y:-12.49,r:2.24},{x:15.39,y:-10.62,r:.86},{x:17.91,y:-14.37,r:.86}],48).pts;
  for(const [x,k] of [[-19.16,'cast'],[-19.45,'seal'],[-19.64,'aluminum']]){
    a(K.ext(K.loopShape(flange,[K.circ(1.52,16.67,-12.46)]),x-.19,x+.10,'x',.04,1),k);
  }
  for(const [y,z] of [[-10.62,-15.39],[-14.37,-17.91]])
    a(K.boltGeo(.53,.44).rotateZ(Math.PI/2).translate(-19.84,y,z),'zinc');
  a(K.torus(1.79,.16,'x',32,8).translate(-21.41,-12.51,-16.91),'cast');
  a(K.lathe([[0,8.36],[1.83,8.36],[2.14,8.47],[2.19,9.05],[1.97,9.58],[0,9.58]],32).translate(23.16,0,-16.48),'cast');
  const outlet=[[23.16,9.11,-16.48],[23.16,10.45,-16.50],[22.84,11.24,-17.24],end];
  a(K.pipe(outlet,1.77,26,28),'aluminum');
  a(K.pipe(outlet,1.56,26,28),'iron');
  const endDir=K.curve(outlet).getTangent(1);
  a(K.alignY(K.lathe([[1.56,-.08],[1.77,-.08],[1.77,.02],[1.56,.02],[1.56,-.08]],32),endDir).translate(...end),'mach');
  a(K.torus(1.76,.142,'z',32,8).translate(22.67,11.27,-17.97),'galvanized');
  const bypass=[[-16.94,-10.10,-17.30],[-17.27,-10.33,-19.48],[-20.24,-6.58,-19.61],
    [-20.28,.61,-19.28],[-20.24,6.47,-19.37],[-20.30,10.24,-18.33],[-19.50,10.82,-13.02],[-17.64,9.56,-10.18]];
  a(K.pipe(bypass,.53,62,16),'rubber');
  a(clampG(bypass[6],[1,0,3],.56),'zinc');
  const heater=[[22.8,9.56,-14.98],[21.6,10.54,-13.12],[19.65,10.12,-8.95],[17.43,10.61,-10.32],
    [12.60,10.95,-8.87],[4.71,10.98,-8.61],[-.94,10.91,-7.5],[-12.34,10.87,-8.92],[-17.64,9.56,-10.18]];
  a(K.pipe(heater,.71,100,18),'aluminum');
  a(clampG(heater[1],[-1,.2,2],.72),'zinc');
  a(clampG(heater.at(-1),[1,.4,.4],.72),'zinc');
  p=part('radiator','oil',2,'Radiator hoses',[0,1,-24],'Reinforced moulded rubber',
    'The large hose carries hot coolant towards the radiator. The lower return feeds the pump through the thermostat. Their open ends show where the radiator connects in the car.');
  a=hb(p,0);
  // Rise past the tensioner before turning the open neck forward, outside
  // the swept face of the compressor clutch. Retain the same tube resolution.
  A.upperHose=[end,[22.55,11.45,-21.46],[20.94,13.34,-24.71],[17.81,14.22,-26.02],[11.7,13.62,-26.16],
    [5.59,13.37,-26.19],[1.38,13.98,-26.05],[-.0693,13.9009,-26.168],[-4.0677,13.6397,-25.5809],
    [-5.5965,14.2578,-25.2849],[-6.0164,14.5106,-25.2622],[-6.2575,14.6731,-25.2809],[-6.449,14.8123,-25.3187],
    [-6.629,14.9517,-25.3757],[-6.8308,15.1163,-25.4616],[-6.9954,15.2553,-25.545]];
  for (const pts of [A.upperHose,
    [lower,[-28.35,-17.85,-21.65],[-28.67,-18.39,-24.64],[-29.16,-19.26,-26.51],[-29.14,-19.93,-29.55]]
  ]) {
    const curve=K.curve(pts), axis=curve.getTangent(1), ring=curve.getPoint(1);
    a(K.pipe(pts,1.985,80,26),'hose');
    a(K.pipe(pts,1.625,80,26),'rubber');
    // A thin line of reinforcement is visible on the cut end of the rubber.
    a(K.alignY(K.torus(1.814,.024,'y',40,6),axis).translate(...ring.toArray()),'loom');
    a(K.alignY(K.lathe([[1.62,-.16],[1.99,-.16],[1.99,-.025],[1.96,0],[1.65,0],[1.62,-.02],[1.62,-.16]],36),axis).translate(ring.x,ring.y,ring.z),'seal');
    const base=curve.getPointAt(1.12/curve.getLength());
    a(clampG(base.toArray(),curve.getTangentAt(1.12/curve.getLength()).toArray(),1.995),'zinc');
    for(const s of [1.25,1.49]){
      const band=curve.getPointAt(1-s/curve.getLength());
      a(K.alignY(K.torus(1.982,.048,'y',28,6),curve.getTangentAt(1-s/curve.getLength())).translate(...band.toArray()),'rubber');
    }
  }
}

/* anchors for labels: centre of each part's own geometry, per bank holder */
function anchors() {
  const box = new T.Box3(), tmp = new T.Box3(), mtx = new T.Matrix4();
  ENG.updateMatrixWorld(true);
  for (const p of parts) {
    const key = ['1', '0', '-1'].find(k => p.meshes.some(m => isIn(m, p.h[k])));
    box.makeEmpty();
    for (const m of p.meshes) {
      if (!isIn(m, p.h[key])) continue;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (m.isInstancedMesh) for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, mtx); tmp.copy(m.geometry.boundingBox).applyMatrix4(mtx).applyMatrix4(m.parent.matrixWorld); box.union(tmp); }
      else { tmp.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld); box.union(tmp); }
    }
    p.anchor = box.getCenter(new T.Vector3()); p.anchorKey = key;
    p.size = box.getSize(new T.Vector3()).length();
  }
}
function isIn(o, h) { while (o) { if (o === h) return true; o = o.parent; } return false; }

/* ================= per-frame kinematics ================= */
const _m = new T.Matrix4(), _q = new T.Quaternion(), _v = new T.Vector3(), _s = new T.Vector3(1, 1, 1), _z = new T.Vector3(0, 0, 1), _y = new T.Vector3(0, 1, 0);
const springWeight = {morphTargetInfluences: [0]};
function moveFinger(rock, it, i, camAngle) {
  it.rockAngle = Math.asin(it.lift / ARM);
  _q.setFromAxisAngle(_z, -it.hand * it.rockAngle).multiply(it.basis);
  _m.compose(it.pivot, _q, _s);
  rock.arm.setMatrixAt(i, _m); rock.bush.setMatrixAt(i, _m);
  rock.pad.setMatrixAt(i, _m); rock.axle.setMatrixAt(i, _m);
  it.pad.set(0, -ARM, 0).applyMatrix4(_m);
  it.roller.set(PIN_X, PIN_Y, 0).applyMatrix4(_m);
  if(camAngle!==null)it.rollerAngle = it.profile.spinAt(camAngle);
  _q.setFromAxisAngle(_z, it.rollerAngle);
  _m.compose(it.roller, _q, _s);
  rock.roller.setMatrixAt(i, _m); rock.oil.setMatrixAt(i, _m);
}
function update(th, st) {
  const thd = th / D, ev = FBSim.valveEvents(st);
  /* In service mode disconnected components keep their last local transforms.
     Their parent groups are still free to move during the teardown. */
  const layer = st.service ? st.tear || 0 : 0;
  A.crank.rotation.z = th;
  if (layer <= 7) A.fly.rotation.z = th;
  if (layer <= 1) {
    A.damper.rotation.z = th;
    for (const p of [A.alt, A.pump, A.ac, A.idl, A.tens]) p.g.rotation.z = th * p.ratio;
    moveBelt(th);
  }
  const starter = A.starter, engage = !st.service && (st.crank || st.st === 'crank');
  const dt = Number.isFinite(st.time) ? Math.max(0, st.time - starter.time) : 1;
  starter.time = st.time || 0;
  /* Hand rotation may stop the simulation clock mid-crank. Always uncouple first. */
  starter.engagement = st.service ? 0 : Math.min(1, Math.max(0, starter.engagement + dt / (engage ? 0.055 : -0.085)));
  starter.g.position.z = (1 - starter.engagement) * 0.88;
  if (engage || starter.engagement > 0) starter.g.rotation.z = starter.phase - th * starter.ratio;
  if (layer <= 4) {
    A.csprk.rotation.z = th;
    A.cams.forEach(c => {
      const shift = c.s > 0 ? EV.inO - ev.inO : EV.exO - ev.exO;
      c.g.rotation.z = (th + shift * D) / 2;
    });
  }
  if (layer === 0) A.plate.rotation.x = (st.thr || 0) * 82 * D;
  const ang = {};
  CY.forEach(c => { ang[c.n] = ((thd - c.fire) % 720 + 720) % 720; });
  // A disconnected roller stops spinning, but the unloaded spring must still
  // return its valve to the seat. Use the displayed removal travel during the fade.
  // Live separation only moves the display groups. The cam remains
  // coupled to its follower unless the user chose the Service bench.
  const gap=st.service?(st.camGap??(layer>4?9:0)):0;
  for (const b of [1, -1]) {
    let k = 0;
    if(layer<=6)CY.forEach(c => {
      if (c.b !== b) return;
      const f = th + c.phi * D, px = R * Math.cos(f), py = R * Math.sin(f), xp = px + b * Math.sqrt(L * L - py * py);
      _q.setFromAxisAngle(_z, Math.atan2(-py, xp - px)); _v.set(px, py, c.z); _m.compose(_v, _q, _s);
      A.rods[b].forEach(m => m.setMatrixAt(k, _m));
      _q.setFromAxisAngle(_z, b > 0 ? 0 : Math.PI); _v.set(xp, 0, c.z); _m.compose(_v, _q, _s);
      A.pistons[b].forEach(m => m.setMatrixAt(k, _m));
      k++;
    });
    if(layer<=6)A.rods[b].concat(A.pistons[b]).forEach(m => { m.instanceMatrix.needsUpdate = true; });
    const V = A.valves[b], rock = A.rockers[b]; let ki = 0, ke = 0;
    if(layer>4&&gap>1&&V.items.every(it=>it.lift===0))continue;
    V.items.forEach((it, i) => {
      const open = it.s > 0 ? ev.inO : ev.exO, duration = it.s > 0 ? ev.inD : ev.exD;
      if(layer<=4)it.drivenLift=lift(ang[it.c.n],open,duration);
      const l=Math.max(0,it.drivenLift-gap*ARM/(ARM-ROLLER_V));
      _q.setFromUnitVectors(_y, it.u);
      _v.copy(it.p0).addScaledVector(it.u, -l); _s.set(1, 1, 1); _m.compose(_v, _q, _s);
      (it.s > 0 ? V.vin : V.vex).setMatrixAt(it.s > 0 ? ki++ : ke++, _m);
      V.ret.setMatrixAt(i, _m); V.keepers.setMatrixAt(i, _m);
      springWeight.morphTargetInfluences[0] = l / LIFT;
      V.spr.setMorphAt(i, springWeight);
      it.lift = l;
      moveFinger(rock, it, i, layer>4?null:(th - (it.c.fire + open + duration / 2) * D) / 2);
    });
    V.spr.morphTexture.needsUpdate = true;
    for (const mesh of [V.vin, V.vex, V.ret, V.keepers, rock.arm, rock.pad, rock.bush, rock.axle, rock.roller, rock.oil]) mesh.instanceMatrix.needsUpdate = true;
  }
  if (layer > 4) return ang;
  A.sprk.forEach(g => { g.rotation.z = th / 2; });
  /* each link spans two roller centres on the pitch line, so on a sprocket it sits as a chord with rollers in the seats */
  A.chains.forEach(ch => {
    const N=ch.pts.length, L=ch.len, off=th*RP_CRANK-CH.P/2;
    // Adjacent links share one roller. Sample it once and use the unit
    // chord directly as the rotation basis, including on the return span.
    let x0,y0;
    for(let i=0;i<=ch.n;i++){
      const u=((off+i*CH.P)%L+L)%L/L*N, j=Math.floor(u), t=u-j;
      const a=ch.pts[j%N], b=ch.pts[(j+1)%N];
      const x=a[0]+(b[0]-a[0])*t, y=a[1]+(b[1]-a[1])*t;
      if(i){
        const dx=x-x0, dy=y-y0, inv=1/Math.sqrt(dx*dx+dy*dy);
        const c=dx*inv, s=dy*inv;
        _m.set(c,-s,0,(x0+x)/2, s,c,0,(y0+y)/2, 0,0,1,ch.z, 0,0,0,1);
        ch.m[(i-1)&1].setMatrixAt((i-1)>>1,_m);
      }
      x0=x;y0=y;
    }
    ch.m[0].instanceMatrix.needsUpdate = ch.m[1].instanceMatrix.needsUpdate = true;
  });
  return ang;
}

/* ================= build ================= */
async function build(progress) {
  EV = FBSim.valveEvents({});
  GEARS = FBSim.GEARS;
  CY.forEach(c => {
    c.fire = FBSim.CY.find(item => item.n === c.n).fire;
    c.phi = ((c.b > 0 ? 0 : 180) - c.fire + 720) % 360;
  });
  CH = makeChain(); RP_CRANK = CH.r; RP_CAM = 2 * CH.r;
  const steps = [['crankcase', buildCase], ['rotating assembly', buildRotating], ['heads and valvetrain', buildHeads], ['timing drive', buildTiming],
    ['accessory drive', buildAccessory], ['intake', buildIntake], ['ignition', buildIgnition], ['exhaust', buildExhaust], ['oil and cooling', buildOil]];
  for (let i = 0; i < steps.length; i++) {
    progress && progress(steps[i][0], i / (steps.length + 1));
    await new Promise(r => setTimeout(r, 0));
    steps[i][1]();
  }
  progress && progress('finishing', steps.length / (steps.length + 1));
  await new Promise(r => setTimeout(r, 0));
  // One branch of each symmetric head port plus the path to the common merge.
  A.acousticLengths = Object.fromEntries(CY.map(({n}) =>
    [n, A.headerLengths[n] + K.curve(A.ports[n].ex[0]).getLength() * .01]));
  // Valve to runner bell, including the flange gap between the animated
  // intake path and the cylinder head. The common plenum has its own mode.
  A.acousticIntake=Object.fromEntries(CY.map(({n})=>{
    const runner=K.curve(A.paths.in[n].slice(5));
    const port=A.ports[n].in[0];
    const join=runner.getPoint(1).distanceTo(new T.Vector3(...port[0]));
    return [n,(runner.getLength()+join+K.curve(port).getLength())*.01];
  }));
  // Only the merged geometry is needed from this point on.
  pending.forEach(f => f.done());
  pending.length=0;
  for (const p of parts) delete p._hb;
  update(0, {});
  anchors();
  return {ENG, parts, P, A, ASM, LAYERS, CY, update, lift, EV, DECK, VHX, HX, CAMY, chainSpeed, beltSpeed: rpm => rpm * TAU * DAMP.r / 6000, chainPitchMm: CH.P * 10};
}
window.FBModel = {build};
})();

;
/* FB20 · stepped section. Retain the actual simulated parts, their pose and pick targets.
   Z offsets follow the stagger of the selected cylinder and never move with the camera. */
(function () {
'use strict';
const T=THREE;
function create(M, renderer) {
  const {parts,CY,ENG}=M;
  let cylinder=null, focus='cycle', shown=new Set(), changes=[];
  const slices=new T.Group();
  ENG.add(slices);
  // The cut faces across the sleeve are closed explicitly. The bevels follow the liner profile.
  const face=new T.MeshStandardMaterial({color:0xa69178,metalness:.42,roughness:.41,side:T.DoubleSide});
  const outline=[[9,4.26],[9.12,4.2],[M.DECK-.09,4.2],[M.DECK-.02,4.25],[M.DECK-.02,4.6],[9,4.6]];
  for(const side of [-1,1]){
    const geo=new T.ShapeGeometry(FBK.loopShape(outline.map(([x,y])=>[x,y*side])));
    slices.add(new T.Mesh(geo,face));
  }
  slices.visible=false;
  const front = (p,k)=>{
    if(p.id==='crank')return k==='oilSteel'?-.91:-.84;
    if(p.id==='liners')return 0;
    if(p.id.startsWith('case'))return .15;
    if(p.id.startsWith('head')){
      if(k==='portIn'||k==='portEx')return -1.60;
      if(['seal','bronze','oilSteel'].includes(k))return -2.21;
      if(k==='gasket')return 0;
      return 1.86; // expose the near branch and keep the far wall of the casting
    }
    if(p.id.startsWith('cam'))return -2.49;
    if(p.id==='pistons')return -4.24;
    // Peel away the near cheek to see the roller on its axle in the close view.
    if(focus==='rocker'&&p.id.startsWith('rock')&&k==='forged')return -2.33;
    return -3.49;
  };
  function set(n,detail='cycle'){
    for(const {m,base} of changes){
      m.clippingPlanes=null;m.clipShadows=false;m.needsUpdate=true;
      if(base)m.color.copy(base);
    }
    changes=[];
    cylinder=CY.find(c=>c.n===n)||null;
    focus=detail;
    renderer.localClippingEnabled=!!cylinder;
    slices.visible=!!cylinder&&focus==='cycle';
    shown.clear();
    if(!cylinder)return;
    const {b,z}=cylinder, suffix=b===1?'R':'L';
    slices.position.z=z;slices.scale.x=b;
    shown=new Set(['head','cam','val','rock'].map(k=>k+suffix));
    if(focus!=='rocker')shown.add('plugs');
    if(focus==='cycle')for(const id of ['case'+suffix,'crank','rods','pistons','liners'])shown.add(id);
    // Full bank groups contain both cylinders. Two parallel planes select exactly one.
    const far=new T.Plane(new T.Vector3(0,0,-1),z+5.10);
    const bank=new T.Plane(new T.Vector3(b,0,0),0);
    for(const p of parts){
      if(!shown.has(p.id))continue;
      for(const [key,m] of Object.entries(p.mats)){
        const near=new T.Plane(new T.Vector3(0,0,1),-z-front(p,key));
        m.clippingPlanes=(p.id==='crank'||p.id==='rods')?
          [near,new T.Plane(new T.Vector3(0,0,-1),z+2.80)]:[near,far,bank];
        if(focus==='rocker')m.clippingPlanes.push(new T.Plane(new T.Vector3(0,1,0),-.04));
        // Colour is an inspection aid. Restore the physical finish on leaving section.
        const tint={portIn:0x55a3cc,portEx:0xce7243,bronze:0xe9ad5c};
        const base=tint[key]||key==='cast'?m.color.clone():null;
        if(tint[key])m.color.setHex(tint[key]);
        if(key==='cast')m.color.multiplyScalar(.63);
        m.clipShadows=true;m.needsUpdate=true;
        changes.push({m,base});
      }
    }
  }
  function fit(target,w,h){
    // Choose the distance from the active frustum including the controls' reserved margins.
    const {b,z}=cylinder;
    const [x,y,dz,halfW,halfH]=focus==='rocker'?[28.45,3.85,-1.6,7.9,4.18]:
        focus==='head'?[27.5,0,-.95,8.8,8.35]:[13.55,0,0,22.55,10.6];
    target.c.set(b*x,y,z+dz);
    const usableH=Math.max(.45,1-116/Math.max(1,h));
    const aspect=Math.max(.25,w/Math.max(1,h));
    target.r=Math.max(halfW/Math.max(1,aspect),halfH*Math.min(1,aspect)/usableH)*1.20+.5;
  }
  function accepts(hit){
    return !cylinder||hit.object.material.clippingPlanes.every(plane=>plane.distanceToPoint(hit.point)>=-1e-5);
  }
  const v=new T.Vector3();
  function leaders(svg,cam,w,h,enable){
    if(!enable||!cylinder||w<486||h<320){svg.style.display='none';return}
    svg.style.display='';
    if(!svg.firstChild)svg.innerHTML='<g><path/><circle r="3.3"/><text/></g>'.repeat(4);
    const {b,z,n}=cylinder;
    const item=M.A.valves[b].items.find(it=>it.c===cylinder&&it.s>0);
    let count=0;
    // Keep labels at the margins. Project their actual pick points so leaders follow motion and orbit.
    function add(name,p,side,y){
      const g=svg.children[count++], [path,point,text]=g.children;
      v.copy(p).project(cam);
      const x=(1+v.x)*w/2,py=(1-v.y)*h/2,left=side*b<0;
      if(x<4||x>w-4||py<12||py>h-12){g.style.display='none';return}
      g.style.display='';
      const start=left?19:w-19,end=start+(left?1:-1)*(7.2*name.length+5);
      if(text.textContent!==name)text.textContent=name;
      text.setAttribute('x',start);text.setAttribute('y',y-5);
      text.setAttribute('text-anchor',left?'start':'end');
      path.setAttribute('d','M'+start+' '+y+'H'+end+'L'+x.toFixed(1)+' '+py.toFixed(1));
      point.setAttribute('cx',x);point.setAttribute('cy',py);
    }
    if(focus==='rocker'){
      add('PIVOT',item.pivot,-1,87);
      add('CAM LOBE',v.copy(item.camCenter).add(new T.Vector3(1.42*b,.6,-.60)),-1,h*.49);
      add('ROLLER',item.roller,1,93);
      add('SPRING',v.copy(item.springSeat).addScaledVector(item.u,1.02),1,h-87);
    }else if(focus==='head'){
      add('INTAKE',v.fromArray(M.A.ports[n].in[0][3]),1,94);
      add('EXHAUST',v.fromArray(M.A.ports[n].ex[0][3]),1,h-83);
      add('ROCKER',item.roller,-1,108);
      add('SPARK PLUG',v.set(b*(M.DECK+4.4),0,z),-1,h*.56);
    }else{
      const off=n>2?16:0;
      const pin=M.A.pistons[b][0].instanceMatrix.array[off+12];
      const rod=M.A.rods[b][0].instanceMatrix.array;
      add('VALVE GEAR',item.roller,-1,75);
      add('WRIST PIN',v.set(pin,0,z-3),-1,h-75);
      add('CRANKPIN',v.set(rod[off+12],rod[off+13],z-.9),1,75);
    }
    while(count<svg.children.length)svg.children[count++].style.display='none';
  }
  return {set,fit,accepts,leaders,includes:p=>!cylinder||shown.has(p.id),get active(){return !!cylinder},
    get focus(){return focus},get n(){return cylinder?.n||1},get c(){return cylinder}};
}
window.FBSection={create};
})();

;
/* FB20 teardown: airflow particles along the real gas path, and the combustion flash. */
(function () {
'use strict';
const T = THREE;

function airflow(parent, paths, CY, N, ports, valves) {
  const tab = pts => { const c = FBK.curve(pts, false); return {sp: c.getSpacedPoints(239), len: c.getLength()}; };
  const IN = {}, EX = {}, ducts = {};
  CY.forEach(({n,b}) => {
    // Stop free-running particles upstream of the seat. The last stretch in the
    // sectional illustration bends around the moving valve instead of crossing its face.
    IN[n] = ports[n].in.map(branch=>tab(paths.in[n].concat(branch.slice(0,-1))));
    EX[n] = ports[n].ex.map(branch=>tab(branch.slice(0,-1).reverse().concat(paths.ex[n])));
    const trail=(key,s)=>ports[n][key].map(branch=>{
      const val=valves[b].items.find(it=>it.c.n===n&&it.s===s&&Math.abs(it.p0.z-branch.at(-1)[2])<1e-4);
      const r=s>0?1.5:1.25, approach=tab(branch.slice(0,-1)).sp;
      // Each sample has a fixed seat coordinate and the fraction of lift that
      // carries it away from the seat. Reverse sample order for the exhaust.
      const samples=approach.map(p=>({p,k:0}));
      const lip=[[.78,.75,0],[.47,r-.31,.3],[.26,r-.12,.5],[.10,r,.5],[-.055,r+.085,.8],[-.16,r+.06,1]];
      for(let m=1;m<lip.length;m++)for(let j=1;j<=10;j++){
        const [u,v,k]=lip[m].map((x,i)=>lip[m-1][i]+(x-lip[m-1][i])*j/10);
        samples.push({p:val.p0.clone().addScaledVector(val.u,u).addScaledVector(val.v,v),k});
      }
      return {val,samples:s>0?samples:samples.reverse()};
    });
    ducts[n] = {in:trail('in',1),ex:trail('ex',-1)};
  });
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), siz = new Float32Array(N), alp = new Float32Array(N);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setAttribute('aCol', new T.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new T.BufferAttribute(siz, 1));
  geo.setAttribute('aAlpha', new T.BufferAttribute(alp, 1));
  const mat = new T.ShaderMaterial({
    uniforms: {uScale: {value: 600}},
    vertexShader: `attribute vec3 aCol; attribute float aSize, aAlpha; uniform float uScale; varying vec3 vC; varying float vA;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*uScale/max(1.0,-mv.z); gl_Position=projectionMatrix*mv; vC=aCol; vA=aAlpha; }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ vec2 d=gl_PointCoord-0.5; float a=smoothstep(0.25,0.0,dot(d,d))*vA; if(a<0.01) discard;
        gl_FragColor=vec4(pow(vC,vec3(2.2)),a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false
  });
  const pts = new T.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 5; parent.add(pts);
  const P = Array.from({length: N}, () => ({live: false, u: 0, path: null, ex: false, cyl: null, jit: 0}));
  let next = 0;
  const branchIndex={};
  const acc = {};
  CY.forEach(c => { acc['i' + c.n] = 0; acc['e' + c.n] = 0; });
  function spawn(c, ex, hot) {
    for (let k = 0; k < N; k++) {
      const q = P[(next + k) % N];
      if (q.live) continue;
      next = (next + k + 1) % N;
      const key=(ex?'e':'i')+c.n;
      branchIndex[key]=(branchIndex[key]||0)^1;
      Object.assign(q, {live: true, hot, u: 0, path: (ex ? EX : IN)[c.n][branchIndex[key]], ex, cyl: c, jit: (Math.random() - 0.5) * 0.9, jy: (Math.random() - 0.5) * 0.9});
      return;
    }
  }
  function refresh(){
    geo.attributes.position.needsUpdate = geo.attributes.aCol.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = geo.attributes.aAlpha.needsUpdate = true;
  }
  // These are direction markers, not a CFD solution. In section they are driven by
  // crank angle, so a hand crank can be backed up without a stale puff of exhaust.
  function sectionFlow(n,angle,lifts){
    alp.fill(0);
    let i=0;
    for(const kind of ['in','ex']){
      const lift=lifts[n][kind];
      if(lift<=.005)continue;
      for(const branch of ducts[n][kind]){
        for(let j=0;j<14;j++,i++){
          const t=(angle/76+j/14)%1,{p,k}=branch.samples[Math.round((branch.samples.length-1)*t)];
          const offset=k*branch.val.lift;
          pos[i*3]=p.x-offset*branch.val.u.x;pos[i*3+1]=p.y-offset*branch.val.u.y;pos[i*3+2]=p.z;
          col[i*3]=kind==='in'?.13:1;col[i*3+1]=kind==='in'?.7:.39;col[i*3+2]=kind==='in'?1:.08;
          siz[i]=k>0?.16+.63*lift:.54+.29*lift;
          alp[i]=Math.min(1,10*t,10*(1-t))*(.45+.55*lift);
        }
      }
    }
    refresh();
  }
  function step(dt, s, lifts) {
    const k = s.slow ? 1 / 40 : 1, rate = (60 + s.rpm * 0.05) * (0.4 + s.load) * k * (s.small ? 0.5 : 1);
    if (s.running) CY.forEach(c => {
      const li = lifts[c.n].meanIn, le = lifts[c.n].meanEx;
      if ((!s.iso || s.iso === 'ind') && li > 0.05) { acc['i' + c.n] += rate * dt * li; while (acc['i' + c.n] >= 1) { acc['i' + c.n]--; spawn(c, false); } }
      if ((!s.iso || s.iso === 'exh') && le > 0.05) { acc['e' + c.n] += rate * 1.2 * dt * le; while (acc['e' + c.n] >= 1) { acc['e' + c.n]--; spawn(c, true, s.burn); } }
    });
    const base = (6 + s.rpm * 0.009) * k;
    for (let i = 0; i < N; i++) {
      const q = P[i], j = i * 3;
      if (!q.live) { alp[i] = 0; continue; }
      const l = lifts[q.cyl.n][q.ex ? 'ex' : 'in'];
      const sp = q.ex ? base * (q.u < 0.12 ? 0.5 + 1.6 * l : 1.3) : base * (q.u > 0.55 ? 0.25 + 2.2 * l : 0.9 + 0.8 * l);
      q.u += sp * dt / q.path.len;
      if (q.u >= 1) { q.live = false; alp[i] = 0; continue; }
      const f = q.u * 239, a = Math.floor(f), t = f - a, A = q.path.sp[a], B = q.path.sp[Math.min(239, a + 1)];
      pos[j] = A.x + (B.x - A.x) * t + q.jit * 0.6; pos[j + 1] = A.y + (B.y - A.y) * t + q.jy * 0.6; pos[j + 2] = A.z + (B.z - A.z) * t + q.jit * 0.4;
      if (q.ex && q.hot) { const h = Math.max(0, 1 - q.u * 1.6); col[j] = 0.45 + 0.55 * h; col[j + 1] = 0.36 + 0.14 * h; col[j + 2] = 0.34 - 0.24 * h; siz[i] = 1.2 + 0.7 * h; }
      else { col[j] = 0.12; col[j + 1] = 0.5; col[j + 2] = 1.0; siz[i] = 1.1; }
      alp[i] = Math.min(1, q.u * 14, (1 - q.u) * 10) * 0.9;
    }
    refresh();
  }
  function clear() { for(const k in acc) acc[k]=0; P.forEach(q => { q.live = false; }); alp.fill(0); geo.attributes.aAlpha.needsUpdate = true; }
  return {points: pts, step, clear, sectionFlow, setScale: v => { mat.uniforms.uScale.value = v; }};
}

/* one warm point light that jumps to whichever chamber is firing, plus a glow sprite in each chamber */
function flame(parent, CY, DECK, pistons) {
  const light = new T.PointLight(0xff8a3c, 0, 26, 2); parent.add(light);
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.3, 'rgba(255,150,60,.8)'); g.addColorStop(1, 'rgba(255,80,20,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(cv), sp = {}; tex.colorSpace = T.SRGBColorSpace;
  CY.forEach(cy => {
    const s = new T.Sprite(new T.SpriteMaterial({map: tex, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0}));
    s.position.set(cy.b * (DECK + 0.2), 0, cy.z); s.scale.set(7, 7, 1); parent.add(s); sp[cy.n] = s;
  });
  function step(degrees, sparkAt, s, on, section, exposed=0) {
    let best = 0, bc = null;
    CY.forEach(cy => {
      const age = degrees - sparkAt[cy.n];
      const sprite=sp[cy.n];
      const v = on&&(!section||section.n===cy.n) ? FBCycle.glow(s, age) * (0.35 + 0.65 * s.load + .35*exposed) : 0;
      sprite.material.opacity = Math.min(v,1); sprite.visible = v > 0.01;
      if(sprite.visible){
        // Move the heat-release marker with the crown as the crankcase clears.
        // Each bank stores the front piston first, then the rear piston.
        const deck=cy.b*(DECK+.2);
        const pin=exposed?pistons[cy.b][0].instanceMatrix.array[cy.n>2?28:12]:0;
        sprite.position.x=deck+exposed*(pin+cy.b*4.6-deck);
        sprite.scale.set(7+2*exposed,7+2*exposed,1);
      }
      if (v > best) { best = v; bc = cy; }
    });
    light.intensity = best * 170; /* candela: physical inverse-square falloff */
    if (bc) light.position.set(sp[bc.n].position.x+bc.b*(2.4*exposed-1.7), 0, bc.z);
  }
  return {step, light};
}

window.FBFx = {airflow, flame};
})();

;
/* The dashboard and offline preview send the same scalar observations.
   Keep the full thermal model on the simulation thread. Events already own
   the pressure measurements for each individual firing. */
function FBAudioPacket(s,mix){
  const o={time:s.time,angle:s.angle,rpm:s.rpm,load:s.load,thr:s.plate,
    cut:+s.cut,fcut:+s.fcut,crank:+(s.st==='crank'),on:+(s.st==='run'),
    ...mix,events:s.events};
  const d=s.mode==='drive'&&s.drive;
  o.drive=+!!d;
  if(d){
    // Snapshot the two shafts independently. The road can keep moving
    // with the engine stopped or the clutch disengaged.
    o.gear=d.gear;o.shifts=d.shiftCount;
    o.shaft=d.shaftRPM;o.input=d.inputRPM;o.vehicle=d.speed;
    o.transmitted=d.torque;o.slipPower=d.slipPower;
    o.sync=d.sync;o.brake=d.brake;o.lug=d.lug;
    o.surface=d.surface;o.clutchTemp=d.clutchTemp;
    o.frontSlip=d.frontSlip;o.rearSlip=d.rearSlip;
    o.patch=Math.max(Math.abs(d.front*.309-d.speed),Math.abs(d.rear*.309-d.speed));
    o.absActive=d.absActive;
    o.relief=d.absActive?Math.max(0,d.brake-Math.min(d.frontPressure,d.rearPressure)):0;
    o.grindCount=d.grindCount;o.grindSeverity=d.grindSeverity;
    o.impactCount=d.impactCount;o.impactSeverity=d.impactSeverity;
  }
  const a=s.thermal;
  if(a){
    o.gasK=273.15+a.egt;
    o.midK=273.15+a.midGas;
    o.rearK=273.15+a.tail;
    // Use the same charge temperature as the speed-density estimate.
    o.inletK=273.15+a.inlet;
    o.oilBar=a.oilBar;
    o.coolOil=Math.max(0,Math.min(1,(75-a.oil)/85));
    o.afterStart=a.heatRequest;
    o.fan=a.fan;
    o.accessory=+a.accessory;
  }
  return o;
}

/* Event-driven FB20 audio. This class is serialized into the browser worklet
   and runs unchanged in the fallback and the offline renderer. All distances
   are in metres. The resonators and listening positions are estimates. */
class FBDSP {
  constructor(sr, gears={}) {
    this.sr=sr;
    this.gears={crank:17,ring:132,pinion:10,altRatio:6.48/2.68,...gears};
    this.t={rpm:0,load:0,thr:0,cut:0,fcut:0,crank:0,on:0,rumble:0,
      gasK:0,midK:0,rearK:0,inletK:0,oilBar:2,coolOil:0,afterStart:0,fan:0,accessory:0,
      vol:.8,mechMix:1,intakeMix:1,exhaustMix:1,view:0};
    this.p={...this.t};
    this.s=0x2545f491; this.n=this.ph=this.cum=this.base=this.prevCrank=0;
    this.timeline=null;
    this.scale=sr/48000;
    this.noiseScale=Math.sqrt(this.scale);
    // Elapsed-time smoothing at the 32 sample control cadence.
    this.smoothRPM=1-Math.exp(-32/(.006*sr));
    this.smooth=1-Math.exp(-32/(.009*sr));
    this.mixFade=1-Math.exp(-1/(.014*sr));
    this.viewFade=1-Math.exp(-1/(.033*sr));
    this.volume=.8;this.mechMix=this.intakeMix=this.exhaustMix=1;
    this.cabin=0;this.tail=0;
    this.attack=1-Math.exp(-1/(.0025*sr));
    this.release=1-Math.exp(-1/(.125*sr));
    this.env=0;
    this.cyl=[{n:1,o:0},{n:3,o:.25},{n:2,o:.5},{n:4,o:.75}];
    this.index=[];this.cyl.forEach((c,i)=>{this.index[c.n]=i});
    // Only used by scalar/offline callers. Browser playback follows the ECU.
    const OFF={fire:0,evo:130/720,inj:220/720,ivo:340/720,evc:380/720,ivc:590/720};
    this.E=[];this.ei=0;
    this.cyl.forEach((c,i)=>{for(const k in OFF)this.E.push([(c.o+OFF[k])%1,i,k])});
    this.E.sort((a,b)=>a[0]-b[0]);
    this.charge=new Float64Array(4);
    this.bark=new Float64Array(4);
    this.cw=new Float64Array(4);
    const lengths=(name,defaults)=>this.cyl.map(({n})=>this.gears[name]?.[n]??defaults[n-1]);
    this.hdr={q:lengths('headerLengths',[.69061,.60030,.75161,.71354]),u:[.61,1.48,.68,1.31]};
    this.runner=lengths('intakeLengths',[.39442,.38147,.38147,.39442]);
    this.gq=[1.133,.896,1.097,.881];this.gu=[1.03,.84,1,.8];
    // 32 ms covers the longest delay, including the optional asymmetric header.
    this.L=1<<Math.ceil(Math.log2(sr*.045+2));this.m=this.L-1;this.w=0;
    for(const k of ['bx','bb','bp','echo','bi','bk','bv','bm','side','clutch','compression'])
      this[k]=new Float32Array(this.L);
    // The two downstream pipes carry outgoing and returning pressure waves.
    // Distinct time constants for hot primaries, underfloor run and back box.
    this.hot=520*520/(1.34*289);this.midK=495;this.rearK=395;
    this.speed=520; this.gas=0;this.scatter=0;
    this.thermal=false;this.mechanical=1;this.inletSpeed=350;
    this.fanPhase=this.fanGain=this.fanStep=0;
    this.fanSeed=0x2f8ac9e1;
    this.lines=['forward','back','outlet','return','chamber','body','air','tip','room'];
    for(const k of this.lines)this[k]=new Float32Array(this.L);
    this.D=2.02*sr/Math.sqrt(1.36*289*this.midK);
    this.D2=.71*sr/Math.sqrt(1.38*289*this.rearK);
    this.dd=this.dd2=0;
    const hz=f=>1-Math.exp(-2*Math.PI*f/sr);
    const decay=ms=>Math.exp(-1000/(ms*sr));
    this.blend=hz(2950); this.cat=hz(1850);this.wall=hz(1150);
    this.vent=hz(580); this.absorb=hz(870);this.backBox=hz(620);
    this.wakeK=1-decay(11.5);this.plumeK=1-decay(4.6);
    this.jetK=decay(1.5);this.flowK=decay(4.6);this.impactK=decay(1.85);
    this.clutchK=decay(5.5);this.starterK=decay(36);
    this.dc=decay(12);this.cabinLP=hz(740);
    this.throttleK=decay(51); this.inletPole=hz(640);
    this.jet=this.flow=this.impact=this.disk=this.opening=0;
    this.y1=this.y2=this.preCat=this.ceramic=0;
    this.rev=this.tipRef=this.loss=this.baffle=0;
    this.air1=this.air2=this.ticks=this.plume=this.wake=0;
    this.lBody=this.lTail=this.lIntake=this.bayTail=0;
    this.chain=this.alt=this.mesh=this.comm=this.starterRpm=0;
    this.dc1=this.dcx1=this.dc2=this.dcx2=0;
    this.prevThr=0;
    const B=(...args)=>this.bq(...args);
    this.runnerSpan=this.runner.reduce((s,l)=>s+l,0);
    const runnerHz=350/this.runnerSpan;
    this.f={
      // Exhaust shell, rear muffler and tip radiation.
      exhHP:B('hp',19,.75), rearHP:B('hp',18,.77), box:B('bp',118,2.35),
      tip:B('bp',338,1.7), rasp:B('bp',1550,.83), gas:B('bp',715,.67),
      exhBody:B('bp',265,1.65), skin:B('bp',1070,1.4),
      // Side chamber attenuation and turbulence created near the tip.
      midNotch:B('peak',259,1.94,-6.2),lowEnd:B('lowshelf',41,.72,4.8),
      eddy:B('bp',334,.74),lip:B('bp',1010,1.22),stream:B('bp',3530,1.45),
      puff:B('bp',105,1.08),metal:B('bp',820,1.85),
      // Intake ducts and airbox. Quarter-wave frequencies include head ports.
      helm:B('bp',126,1.58),runner:B('bp',runnerHz,2.45),runner3:B('bp',runnerHz*3,2.2),
      suction:B('hp',54,.72),rush:B('bp',970,.83),hiss:B('bp',2950,1.35),
      // Individual block, head, drive and starter modes.
      valve:B('bp',3370,3.1),tappet:B('bp',5470,3.4),inj:B('bp',4270,3.1),
      bank:B('bp',2340,1.8),block:B('bp',346,3.1),block2:B('bp',754,3.9),
      block3:B('bp',1590,3.4),knock:B('bp',2730,2.2),chain:B('bp',3750,1.15),
      race:B('bp',660,.81),drive:B('bp',1620,.94),case:B('bp',181,2.1),
      clunk:B('bp',392,2.2),click:B('bp',1900,2.5),brush:B('bp',2870,1.28),
      starter:B('bp',523,1.65),crank:B('bp',118,1.46),
      shroud:B('bp',420,.62),fins:B('bp',1670,.78),
      cabinFloor:B('bp',85,1.6),firewall:B('lp',1350,.64),cabinWall:B('bp',233,1.51),
      outL:B('lp',11900,.66),outR:B('lp',11900,.66)
    };
    // The angular speeds come from the simulated gearbox. Estimated
    // driven-wheel tooth counts are consistent with the rounded ratios.
    this.road={
      teeth:[40,0,38,34,35,35,31],pawl:new Float32Array(this.L),
      active:false,remaining:0,seed:0x412fa73d,shifts:0,
      shaft:0,input:0,vehicle:0,angle:0,step:0,gear:0,tooth:0,
      mesh:0,final:0,reverse:0,sliding:0,lug:0,spinning:0,
      roll:0,wind:0,brake:0,impact:0,center:0,spread:0,stick:0,
      grindCount:0,grind:0,grindStep:0,teethLeft:0,contact:0,rasp:0,
      impactCount:0,lash:0,hit:0,judder:0,judderPhase:0,judderStep:0,ring:0,
      spray:0,gravel:0,stones:0,skid:0,abs:0,pump:1,pulse:0,pumpStep:0,squealHz:920,
      surfaceMix:1-Math.exp(-32/(.057*sr)),
      contactK:decay(.73),lashK:decay(7),pumpK:decay(9),
      rattle:B('bp',1720,3.1),scrape:B('bp',3550,1.6),shaftCase:B('bp',94,3.2),
      sprayBand:B('bp',2620,.76),stone:B('bp',1290,4.4),squeal:B('bp',920,22),
      hydraulic:B('bp',242,1.85),
      thud:B('bp',148,2.3),lever:B('bp',1390,1.7),lining:B('bp',348,.9),
      tunnel:B('bp',69,2.2),tyre:B('bp',224,3.2),tread:B('bp',876,.81),
      buffeting:B('bp',380,.73),mirror:B('bp',1980,.63)
    };
  }
  controls(o) {
    // Keep nonnumeric packet fields out of the smoothing loop.
    for(const k in this.t)if(o[k]!=null&&Number.isFinite(+o[k]))this.t[k]=+o[k];
    const road=this.road;
    if(o.drive){
      // Event counters change once per mechanical contact. Repeated worklet
      // interpolation and resetting the trip cannot replay an old sound.
      if(road.active&&o.grindCount>road.grindCount){
        const energy=o.grindSeverity||0;
        road.grind=energy;
        road.grindStep=(85+200*energy)/this.sr;
        road.teethLeft=(.065+.145*energy)*this.sr;
        road.contact=1;
        road.ring=road.remaining=this.sr*.36;
      }
      if(road.active&&o.impactCount>road.impactCount){
        road.hit=Math.max(road.hit,o.impactSeverity||0);
        road.ring=road.remaining=this.sr*.36;
      }
      road.grindCount=o.grindCount||0;road.impactCount=o.impactCount||0;
      if(road.active&&o.shifts>road.shifts){
        // Two short impacts from the lever and the selected gear's detent.
        // The counter avoids replaying them as packets are interpolated.
        const hit=(o.gear ? .74 : .44)+.22*Math.min(1,Math.abs(road.input-o.input)/2000);
        this.put(road.pawl,0,hit);
        this.put(road.pawl,.018*this.sr,-.68*hit);
        road.remaining=this.sr*.36;
      }
      road.active=true;road.shifts=o.shifts;road.gear=o.gear;
      road.input=o.input;road.vehicle=o.vehicle;road.shaft=o.shaft;
      road.frame=o;
    }else if(o.drive===0){
      road.frame=null;road.active=false;
    }
    const t=this.t;
    if(!this.thermal&&t.gasK>0&&t.midK>0&&t.rearK>0&&t.inletK>0){
      // Start the delay lines at the actual soak temperature. No sweep
      // from a default warm value when the very first packet is cold.
      this.thermal=true;
      this.p.gasK=this.hot=t.gasK;this.p.midK=this.midK=t.midK;
      this.p.rearK=this.rearK=t.rearK;this.p.inletK=t.inletK;
      this.speed=Math.sqrt(1.34*289*this.hot);
      this.D=2.02*this.sr/Math.sqrt(1.36*289*this.midK);
      this.D2=.71*this.sr/Math.sqrt(1.38*289*this.rearK);
      this.dd=this.dd2=0;
    }
    if(!this.mixed){
      this.volume=t.vol;
      this.mechMix=t.mechMix;this.intakeMix=t.intakeMix;this.exhaustMix=t.exhaustMix;
      this.cabin=t.view===1?1:0;this.tail=t.view===2?1:0;
      this.mixed=true;
    }
  }
  set(o) {
    if (!Number.isFinite(o.time) || !Array.isArray(o.events)) {
      // Original scalar API, including partial updates. The old "lim" hint is intentionally ignored.
      this.controls(o);
      return;
    }
    const start = o.events.length ? Math.min(o.time, o.events[0].time) : o.time;
    // The parked clock can resume at the very same sample as the last off packet.
    // Accept that starter edge only once, after the preceding queue has drained.
    const old = this.timeline, prev = old?.prev;
    const restart = o.live && o.crank && !o.events.length && prev && !prev.crank &&
      !prev.on && !prev.rpm && !prev.vehicle && o.time >= old.latest;
    if (!old || (!old.frames.length && (restart || start - old.latest > 0.25))) {
      this.charge.fill(0);
      this.bark.fill(0);
      // Live packets arrive every 10 ms. Keep 6 ms of jitter margin there,
      // retaining the original timing for offline renders and slower senders.
      this.timeline = {frames: [], prev: null, at: start - (o.live ? .016 : .032), start, index: 0, latest: -Infinity,
        step: 1 / this.sr, gap: 0};
    }
    const q = this.timeline;
    if (o.time <= q.latest) return;
    const dt = o.time - q.latest;
    q.latest = o.time;
    q.frames.push(o);
    // A blocked main thread can leave a long queue behind. Compress just
    // the excess buffered time, without dropping or replaying crossings.
    const reserve = o.live ? Math.max(.016, dt + .006) : Math.max(.05, dt + .012);
    const excess = Math.max(0, o.time - q.at - reserve);
    q.step = (1 + (o.live ? Math.min(.05, excess * 2) : Math.min(.02, excess * .5))) / this.sr;
  }
  playback() {
    const q = this.timeline;
    if (q.at < q.start) { q.at += q.step; return; }
    const b = q.frames[0];
    if (!b) {
      // Fade sustained sources if the page stalls. Don't invent any new firings.
      if (++q.gap === Math.round(this.sr * 0.15)) this.t.vol = 0;
      return;
    }
    q.gap = 0;
    const a = q.prev;
    const f = a ? Math.min(1, (q.at - a.time) / (b.time - a.time)) : 1;
    if (!(this.n & 31)) {
      this.controls(a && f < 0.5 ? a : b);
      if (a) {
        this.t.rpm = a.rpm + f * (b.rpm - a.rpm);
        this.t.load = a.load + f * (b.load - a.load);
        this.t.thr = a.thr + f * (b.thr - a.thr);
        if(a.drive&&b.drive){
          this.road.shaft=a.shaft+f*(b.shaft-a.shaft);
          this.road.vehicle=a.vehicle+f*(b.vehicle-a.vehicle);
          if(a.gear===b.gear)this.road.input=a.input+f*(b.input-a.input);
        }
      }
    }
    // The real crank angle modulates the starter and accessory whine even in visual slow motion.
    const angle = a ? a.angle + f * (b.angle - a.angle) : b.angle - 6 * b.rpm * (b.time - q.at);
    this.cum = angle / 720;
    const end = q.at + 0.5 * q.step;
    while (q.index < b.events.length && b.events[q.index].time <= end) {
      const e = b.events[q.index++], i = this.index[e.cyl];
      if (i !== undefined && e.type !== 'spark') this.event(i, e.type, e.rpm, 120 / Math.max(30, e.rpm), e);
    }
    if (b.time <= end) {
      this.controls(b);
      if (!b.rpm && !b.on && !b.crank) this.charge.fill(0);
      q.prev = q.frames.shift();
      q.index = 0;
    }
    q.at += q.step;
  }
  rnd() { let x = this.s; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.s = x >>> 0; return this.s / 2147483648 - 1; }
  gauss() { return (this.rnd() + this.rnd() + this.rnd()) * 0.577; }
  /* RBJ biquads: bp (0 dB peak), peak, lp, hp, lowshelf */
  bq(type, f, q, g) {
    const w = 2 * Math.PI * Math.min(f, this.sr * 0.45) / this.sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, (g || 0) / 40);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else { const r = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) - (A - 1) * c + r); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - r); a0 = (A + 1) + (A - 1) * c + r; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - r; }
    return {b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0, z1: 0, z2: 0};
  }
  run(f, x) { const y = f.b0 * x + f.z1; f.z1 = f.b1 * x - f.a1 * y + f.z2; f.z2 = f.b2 * x - f.a2 * y; return y; }
  // Retune an existing unity-peak bandpass in place. Keep its delay states
  // so changes in intake temperature cannot restart the resonance.
  retune(f,hz,q){
    const w=2*Math.PI*hz/this.sr,a=Math.sin(w)/(2*q),d=1/(1+a);
    f.b0=a*d;f.b2=-f.b0;f.a1=-2*Math.cos(w)*d;f.a2=(1-a)*d;
  }
  /* drop an impulse into a future buffer, split between two samples for sub-sample timing */
  put(buf, d, a) { const i = Math.floor(d), fr = d - i, k = (this.w + i) & this.m; buf[k] += a * (1 - fr); buf[(k + 1) & this.m] += a * fr; }
  // Fractional circular delay. The caller writes to the current unconsumed slot.
  read(buf,d){
    const i=d|0, w=(this.w-i)&this.m;
    return buf[w]+(buf[(w-1)&this.m]-buf[w])*(d-i);
  }
  event(i,k,r,cycS,state){
    const p=this.p,t=state||this.t,sr=this.sr;
    const burn=t.on&&!t.crank&&!t.cut&&!t.fcut&&(t.burn==null||t.burn);
    const load=Math.max(0,Math.min(1,t.load??p.load)),rr=Math.min(1,r/6500);
    const bank=i<2?-1:1,side=bank*((i&1) ? .82 : 1);
    if(k==='fire'){
      this.charge[i]=this.bark[i]=0;
      if(r>15){
        // Compression torque and piston reversal still excite the case with
        // no fuel. They must never enqueue a combustion or injector event.
        this.put(this.compression,.00019*sr,(t.crank?1.04:.22+.32*load)*(.93+.11*this.rnd()));
      }
      if(!burn)return;
      const opening=Math.max(0,(t.releaseBar??(.19+5.36*load))-1.013);
      const release=Math.min(1.15,Math.sqrt(opening/4.52));
      const rise=Math.sqrt(Math.max(.01,t.rise??(.10+load*(1+1.9*rr)))/2.95);
      // Correlated variation by cylinder, strongest at idle. Neither the
      // firing angle nor a later fuel cut can invalidate this stored charge.
      this.cw[i]=.942*this.cw[i]+.019*this.gauss();
      const variation=Math.max(.55,1+this.cw[i]+(.12-.077*load+.037*p.afterStart)*this.gauss());
      this.charge[i]=(.105+.16*Math.sqrt(load)+.674*release+.072*rr)*variation;
      // Retarded catalyst-heating firings are already represented in the
      // pressure trace. Add texture only to their brief gas jet.
      this.bark[i]=(.026+.23*load+.61*release)*variation*(1+.29*p.afterStart);
      const phase=Math.min(.004,Math.max(0,t.peakAt??10)/(6*Math.max(250,r)));
      const d=(.00022+.28*phase+.00011*this.rnd())*sr;
      const impulse=(.146+.71*rise+.113*rr)*variation;
      this.put(this.bm,d,impulse);
      this.put(this.side,d,side*impulse*.38);
      return;
    }
    if(k==='inj'){
      if(burn){
        const d=sr*(.00021+.00007*this.rnd()),tick=(.84+.18*load)*(1+.22*this.rnd());
        this.put(this.bk,d,tick);
        this.put(this.side,d,side*tick*.22);
      }
      return;
    }
    if(k==='evo'){
      const ru=p.rumble>.5,hd=(ru?this.hdr.u:this.hdr.q)[i]/this.speed;
      // The Rumble option deliberately exaggerates pulse separation. Its
      // additional delay is capped at low rpm and never moves a crank event.
      const skew=ru&&(i&1)?Math.min(.006,(i===1?.041:.028)*cycS):0;
      const delay=(40/48000+hd+skew)*sr;
      if(this.charge[i]){
        const a=this.charge[i]*(ru?this.gu:this.gq)[i];
        this.put(this.bx,delay,a);
        this.put(this.bb,delay,this.bark[i]);
        // Valve curtain flow changes the attack of the pressure front. Keep
        // the first arrival locked to the calculated travel time.
        this.scatter=.87*this.scatter+.055*this.gauss();
        // First reflected rarefaction in each individual primary.
        this.put(this.echo,delay+sr*2*hd,-a*(.155+.038*load));
        this.charge[i]=this.bark[i]=0;
      }
      // Air exchange continues on coast. A separate, much softer bipolar
      // pulse avoids reusing an ignition event during overrun or cranking.
      if(r>30){
        const a=(.025+.103*rr+.054*(t.crank?1:0)+
          (t.fcut?.042+.072*rr:0))*(1+.13*this.rnd());
        this.put(this.bp,delay,a);
        this.put(this.bp,delay+sr*Math.min(.006,cycS*.077),-.58*a);
      }
    }
    if((k==='ivo'||k==='ivc')&&r>15){
      const air=(.18+.51*Math.sqrt(load)+.44*Math.sqrt(Math.max(0,t.thr??p.thr)))*
                (.32+.75*Math.sqrt(rr))*(1+.063*this.gauss());
      const d=(this.runner[i]/this.inletSpeed+.00034)*sr;
      this.put(this.bi,d,(k==='ivo'?-1:.34)*air);
    }
    if(r>30&&(k==='ivo'||k==='evo'||k==='ivc'||k==='evc')){
      const strike=(k==='ivo'||k==='evo' ? .31 : .90)*(.45+.55*Math.sqrt(rr))*(1+.23*this.gauss())*this.mechanical;
      const d=(.00014+.00024*Math.abs(this.rnd()))*sr;
      this.put(this.bv,d,strike);
      this.put(this.side,d,side*strike*.42);
    }
  }
  // All gains and frequency conversions run at the control rate. Let the
  // resonances die away after a stop, then skip the entire transmission.
  updateRoad(){
    const d=this.road,o=d.frame,s=this.smooth;
    const v=o?Math.abs(d.vehicle):0,shaft=o?Math.abs(d.shaft):0;
    const input=o?Math.abs(d.input):0,torque=o?o.transmitted:0;
    const lug=o?o.lug:0;
    if(v+shaft+input+Math.abs(torque)+lug+(o?o.slipPower:0)>.0001)d.remaining=this.sr*.36;
    else if((d.remaining-=32)<=0){
      d.remaining=d.center=d.spread=d.stick=0;
      return;
    }
    const load=Math.min(1,Math.abs(torque)/197);
    const speed=Math.min(1.75,v/28),rolling=Math.min(1,v*.18);
    const meshSpeed=Math.min(1,shaft/900),reverse=+(d.gear<0);
    // A sliding clutch radiates with dissipated power. A locked clutch
    // transmits torque but produces no friction sound.
    const friction=o?o.slipPower:0;
    const coast=Math.max(0,Math.min(1,-torque/24));
    const engaged=d.gear&&o&&!o.sync;
    const whine=(engaged?meshSpeed:0)*(.0014+.0065*load+.005*coast)*(1+reverse*3.1);
    const ratio=2*Math.PI/(60*this.sr);
    d.step+=this.smoothRPM*(Math.min(shaft,9700)*ratio-d.step);
    d.mesh+=s*(whine-d.mesh);
    d.final+=s*(meshSpeed*(.0014+.0045*load+.001*coast)-d.final);
    d.reverse+=s*(reverse-d.reverse);
    d.sliding+=s*(Math.min(1.25,Math.sqrt(friction/11))-d.sliding);
    d.lug+=s*(lug-d.lug);
    d.spinning+=s*(Math.min(1,input/5000)-d.spinning);
    d.roll+=s*(rolling*Math.sqrt(speed)-d.roll);
    d.wind+=s*(speed*speed-d.wind);
    d.brake+=s*((o?o.brake*rolling:0)-d.brake);
    // A hot, stationary lining cannot judder without dissipating energy.
    const heat=o?Math.min(1,Math.max(0,((o.clutchTemp||0)-130)/150)):0;
    d.judder+=s*(Math.min(1,friction/12)*Math.max(heat,Math.min(.55,(friction-12)/24))-d.judder);
    d.judderStep=(10+4*load+2*heat)/this.sr;
    if(d.judder>.0001)d.ring=Math.max(d.ring,.16*this.sr);
    else if(d.ring>0)d.ring-=32;
    // Blend surface textures smoothly. Skid energy needs both longitudinal
    // slip and relative motion at the patch, including wheelspin at rest.
    const wet=o&&o.surface==='wet',gravel=o&&o.surface==='gravel';
    const slip=o?Math.max(Math.abs(o.frontSlip||0),Math.abs(o.rearSlip||0)):0;
    const patch=o?o.patch??slip*Math.max(v,4.6):0;
    const scrub=Math.min(1,Math.max(0,slip-.048)*4)*Math.min(1,Math.sqrt(patch/4));
    const travel=Math.min(1.3,Math.sqrt((v+.6*patch)/18));
    d.skid+=s*((gravel?0:wet?.36:1)*scrub-d.skid);
    if(d.skid>.0001){
      const hz=810+Math.min(patch*29,395);
      d.squealHz+=s*(hz-d.squealHz);
      this.retune(d.squeal,d.squealHz,22);
    }
    const blend=travel>.1?d.surfaceMix:s;
    d.spray+=blend*((wet?travel*(travel+.35*scrub):0)-d.spray);
    d.gravel+=blend*((gravel?travel+.72*scrub:0)-d.gravel);
    d.stones=(45+440*travel+500*scrub)/this.sr;
    const relief=o?.relief||0;
    d.abs+=s*((o&&o.absActive?rolling*(.53+.69*relief):0)-d.abs);
    d.pumpStep=(15-4*relief)/this.sr;
  }
  // Excite the shaft housing as the gear teeth take up backlash. A bad
  // selection instead chatters against the synchronizer until it releases.
  transmissionNoise(d,a,b){
    let strike=2.8*d.hit*this.scale;
    d.lash=d.hit+d.lash*d.lashK;d.hit=0;
    let judder=0;
    if(d.judder>.0001){
      d.judderPhase+=d.judderStep;
      if(d.judderPhase>=1)d.judderPhase--;
      judder=d.judder*(1+Math.cos(2*Math.PI*d.judderPhase));
    }
    if(d.teethLeft>0){
      d.teethLeft--;
      d.contact+=d.grindStep*(.77+2.2*d.teethLeft/this.sr);
      if(d.contact>=1){
        d.contact-=1+.13*a;
        d.rasp=d.grind*(.84+.17*b)*Math.min(1,d.teethLeft/(.032*this.sr));
        strike+=.57*d.rasp*this.scale;
      }
    }
    d.rasp*=d.contactK;
    const housing=this.run(d.shaftCase,strike*4+(1.18*d.lash+.86*judder)*a);
    const chatter=1.7*this.run(d.rattle,b*d.rasp)+.47*this.run(d.scrape,a*d.rasp);
    return housing+chatter;
  }
  roadNoise(d,a,b,tunnel,tread){
    let sound=0;
    if(d.spray>.0001)sound+=d.spray*(.036*this.run(d.sprayBand,b)+.054*tread);
    if(d.gravel>.0001){
      // Sparse reflections from loose aggregate hitting the wheel well.
      const stone=(d.seed/4294967296<d.stones)?(.57+.5*a)*this.scale:0;
      sound+=d.gravel*(.44*tunnel+.069*tread+1.09*this.run(d.stone,stone));
    }
    if(d.skid>.0001)sound+=d.skid*(1.05*this.run(d.squeal,a)+.105*tread);
    if(d.abs>.0001){
      // Pressure relief drives intensity. Approximate the hydraulic unit's
      // pulse rhythm independently of the control packet cadence.
      d.pump+=d.pumpStep;
      if(d.pump>=1){d.pump--;d.pulse=1}
      d.pulse*=d.pumpK;
      sound+=d.abs*(.20+.94*d.pulse)*this.run(d.hydraulic,b);
    }
    return sound;
  }
  roadSample(force,ripple){
    const d=this.road,turn=2*Math.PI;
    d.angle+=d.step;
    if(d.angle>turn)d.angle-=turn;
    // Shaft eccentricity and loaded crank pulses put weak sidebands on
    // the mesh. The final drive pinion keeps turning through neutral.
    const count=d.teeth[d.gear+1],eccentric=.004*Math.sin(d.angle);
    d.tooth+=d.step*count;
    if(d.tooth>turn)d.tooth-=turn;
    const tooth=d.tooth+eccentric*count+.063*ripple;
    const gears=d.mesh*(Math.sin(tooth)+(.16+.32*d.reverse)*Math.sin(2*tooth))+
      d.final*Math.sin(9*(d.angle+eccentric));
    // Independent noise keeps the intake and exhaust identical in solo.
    let x=d.seed;x^=x<<13;x^=x>>>17;x^=x<<5;d.seed=x>>>0;
    const a=(d.seed/2147483648-1)*this.noiseScale;
    x^=x<<13;x^=x>>>17;x^=x<<5;d.seed=x>>>0;
    const b=(d.seed/2147483648-1)*this.noiseScale;
    const detent=d.pawl[this.w];d.pawl[this.w]=0;
    d.impact=d.impact*this.clutchK+Math.abs(detent);
    const shift=this.run(d.lever,detent*this.scale+.29*d.impact*a);
    const shudder=this.run(d.thud,detent*this.scale+(.55*d.lug+.12*d.sliding)*force);
    const slip=this.run(d.lining,b)*(.118*d.sliding+.022*d.spinning);
    const tunnel=this.run(d.tunnel,a),tread=this.run(d.tread,a);
    const tyre=.19*tunnel+.127*this.run(d.tyre,a)+.031*tread;
    const wind=.062*this.run(d.buffeting,b)+.027*this.run(d.mirror,b);
    const road=this.roadNoise(d,a,b,tunnel,tread);
    const rolling=tyre*(d.roll+.38*d.brake)+road;
    const contact=d.ring>0?this.transmissionNoise(d,a,b):0;
    d.center=rolling+wind*d.wind;
    d.spread=.36*rolling-.48*wind*d.wind;
    // A second path runs directly through the selector and cabin floor
    // instead of the engine bay's attenuated path through the firewall.
    d.stick=.49*shift+2.85*shudder+.41*slip+.68*gears+.81*contact;
    return gears+1.25*shift+5.4*shudder+slip*(1+.13*ripple)+contact;
  }
  // Recalculate slow controls once per 32 samples. Slope the read heads
  // between updates, so warming pipes do not jump across the waveform.
  update(){
    const p=this.p,t=this.t,dt=32/this.sr;
    if(this.road.active||this.road.remaining>0)this.updateRoad();
    for(const k in t)p[k]+=(t[k]-p[k])*(k==='rpm'?this.smoothRPM:this.smooth);
    const rr=Math.min(1,p.rpm/6500),q=p.load,run=p.on;
    this.rr=rr;this.spin=Math.min(1,p.rpm/370);
    this.gas+=(run*(1-p.cut)*(1-p.fcut)-this.gas)*(1-Math.exp(-dt/.037));
    if(this.thermal){
      this.hot=p.gasK;this.midK=p.midK;this.rearK=p.rearK;
      const inlet=Math.sqrt(1.4*287*p.inletK);
      if(Math.abs(inlet-this.inletSpeed)>.12){
        this.inletSpeed=inlet;
        this.retune(this.f.runner,inlet/this.runnerSpan,2.45);
        this.retune(this.f.runner3,3*inlet/this.runnerSpan,2.2);
      }
      // Brief extra chain and valve noise as the gallery fills, followed
      // by a smaller cold mechanical component as the oil warms.
      this.mechanical=1+.19*p.coolOil+.39*Math.max(0,1-p.oilBar/1.1);
      // Fan shaft speed comes from the cooling circuit. The blade count
      // and loaded speed are estimates. No phase lock to the crankshaft.
      const speed=p.fan*Math.min(1,p.on+this.spin*(1-p.crank));
      this.fanStep=2*Math.PI*7*30*speed/this.sr;
      this.fanGain=speed*speed;
    }else{
      // Older scalar callers can still use the local pipe estimate.
      const heat=this.gas*(.24+.76*q);
      this.hot+=(365+heat*(617+92*rr)-this.hot)*(1-Math.exp(-dt*(.08+rr*.49+heat*.41)));
      this.midK+=(316+.77*(this.hot-316)-this.midK)*(1-Math.exp(-dt/4.6));
      this.rearK+=(302+.68*(this.midK-302)-this.rearK)*(1-Math.exp(-dt/9.2));
    }
    this.speed=Math.sqrt(1.34*289*this.hot);
    this.dd=(2.02*this.sr/Math.sqrt(1.36*289*this.midK)-this.D)/32;
    this.dd2=(.71*this.sr/Math.sqrt(1.38*289*this.rearK)-this.D2)/32;
    const perMs=1000/this.sr;
    this.a=1-Math.exp(-perMs/(.185+.27*(1-q)+.11*(1-rr)));
    this.b=1-Math.exp(-perMs/(.63+2.87/(1+7.8*rr)+.61*(1-q)));
    this.inDecay=1-Math.exp(-perMs/(1.06+2.8/(1+6.7*rr)));
    this.opening=Math.max(this.opening,Math.max(0,p.thr-this.prevThr)/dt*.052);
    this.prevThr=p.thr;
    this.rushGain=(.046+.164*rr)*Math.sqrt(Math.max(0,p.thr))*(.11+.89*q);
    this.hissGain=.009*rr*(1-q)*this.spin;
    // A coasting engine still moves air, with markedly less jet energy.
    this.tailFlow=this.spin*(.0065+.058*rr**1.43)*(.45+.55*this.gas+.96*q);
    this.whine=(.0016+.0037*rr)*this.spin;
    this.clatter=(.004+.009*rr)*this.spin*this.mechanical;
    this.coast=p.fcut*(.18+.82*rr);
    if(t.crank>.5&&this.prevCrank<.5)this.put(this.clutch,0,1);
    if(t.crank<.5&&this.prevCrank>.5)this.put(this.clutch,0,-.47);
    this.prevCrank=t.crank;
  }
  process(left,n,right){
    const p=this.p,t=this.t,sr=this.sr,TAU=Math.PI*2,F=this.f;
    for(let i=0;i<n;i++){
      if(this.timeline)this.playback();
      if((this.n++&31)===0)this.update();
      const r=Math.max(0,p.rpm),rr=this.rr,load=p.load;
      if(!this.timeline){
        const cf=r/120;
        this.cum+=cf/sr;
        while(this.cum>=this.base+this.E[this.ei][0]){
          const e=this.E[this.ei];
          if(cf>.05)this.event(e[1],e[2],r,1/cf);
          if(++this.ei===this.E.length){this.ei=0;this.base++}
        }
        if(this.base>1e6){this.base-=1e6;this.cum-=1e6}
      }
      this.ph=this.cum-Math.floor(this.cum);
      const w=this.w,scale=this.scale,ns=this.noiseScale;
      const ix=this.bx[w],jet=this.bb[w],air=this.bp[w],echo=this.echo[w],ii=this.bi[w];
      const inj=this.bk[w],valve=this.bv[w],burn=this.bm[w],pan=this.side[w],click=this.clutch[w],tdc=this.compression[w];
      this.bx[w]=this.bb[w]=this.bp[w]=this.echo[w]=this.bi[w]=0;
      this.bk[w]=this.bv[w]=this.bm[w]=this.side[w]=this.clutch[w]=this.compression[w]=0;
      const gasNoise=this.rnd()*ns,airNoise=this.rnd()*ns,metalNoise=this.rnd()*ns;

      // Blowdown and gas displacement share a collector, with a fast pressure
      // front followed by a slower discharge. Suppress discrete impulse fizz.
      this.y1+=(ix+air+echo)-this.b*this.y1;
      this.y2+=this.a*(1+this.scatter)*(this.y1-this.y2);
      this.jet=this.jet*this.jetK+jet;
      this.flow=this.flow*this.flowK+ix+.5*air;
      const chuff=this.run(F.gas,gasNoise)*(.25*this.flow+.025*rr*this.spin);
      const hiss=this.run(F.rasp,gasNoise)*(.25*this.jet+.012*rr*this.gas);
      const source=this.run(F.exhHP,this.y2+chuff+hiss);
      this.preCat+=this.blend*(source-this.preCat);
      this.ceramic+=this.cat*(this.preCat-this.ceramic);
      const headers=.42*source+.32*this.run(F.exhBody,source)+.31*this.run(F.skin,source)+.19*hiss;

      // Mid-pipe and chambered silencer. Decouple counter-propagating waves,
      // absorb high frequencies on each return and invert at the open tip.
      this.D+=this.dd;this.D2+=this.dd2;
      this.forward[w]=this.ceramic+.44*this.read(this.back,this.D);
      const arrive=this.read(this.forward,this.D),ref=this.read(this.return,this.D2);
      this.rev+=this.wall*(arrive-this.rev);
      this.back[w]=-.47*this.rev+.27*ref;
      const returning=this.read(this.chamber,sr*.00236);
      this.baffle+=this.absorb*(returning-this.baffle);
      this.chamber[w]=.72*this.rev-.39*this.baffle+.16*ref;
      this.loss+=this.backBox*(this.rev-this.loss);
      this.outlet[w]=.47*this.loss+.26*this.rev+.29*this.baffle+.24*ref;
      const tip=this.read(this.outlet,this.D2);
      this.tipRef+=this.vent*(tip-this.tipRef);
      this.return[w]=-.69*this.tipRef;
      const radiation=this.run(F.rearHP,tip-.35*this.tipRef);
      // The muffler cannot attenuate noise created downstream of it.
      // The trailing wake outlasts each individual pressure pulse.
      this.plume+=this.plumeK*(Math.abs(radiation)-this.plume);
      this.wake+=this.wakeK*(this.plume-this.wake);
      const gust=this.rnd()*ns,swirl=this.run(F.puff,gasNoise);
      const flow=this.tailFlow+.20*this.plume+.058*this.wake;
      const lowJet=swirl*(.18*this.wake+.068*this.spin*(.2+rr));
      const airJet=(this.run(F.eddy,gust)*1.33+this.run(F.lip,gust)*.83+
        this.run(F.stream,gust)*(.34+.71*rr))*flow;
      const tone=this.run(F.lowEnd,this.run(F.midNotch,radiation+.58*this.run(F.box,radiation)+
        .22*this.run(F.tip,radiation)));
      const pipe=tone+lowJet+airJet;

      // Intake. The throttle progressively couples the runner pressure field
      // to the snorkel. Rapid opening creates an induction gulp that decays.
      this.air1+=ii-this.inDecay*this.air1;
      this.air2+=this.inletPole*(this.air1-this.air2);
      this.opening*=this.throttleK;
      const pulse=this.run(F.suction,this.air2);
      const ind=.31*pulse+.64*this.run(F.helm,pulse)+.86*this.run(F.runner,pulse)+.36*this.run(F.runner3,pulse);
      const breath=this.spin*this.run(F.rush,airNoise)*(this.rushGain+.052*this.opening)*(.67+.8*Math.abs(this.air2));
      const intake=(.22+.60*p.thr+.15*this.opening)*ind+breath+this.hissGain*this.run(F.hiss,airNoise);

      // The case receives the force at TDC, well before the travel through
      // the manifold. Impulse and broadband sources scale differently with sr.
      this.impact=this.impact*this.impactK+burn;
      this.ticks=this.ticks*this.impactK+valve+inj;
      const ticks=this.run(F.inj,inj*scale)*.19+this.run(F.valve,valve*scale)*.20+
                  this.run(F.tappet,valve*scale)*.13;
      const bank=this.run(F.bank,pan*scale);
      const force=burn*scale;
      const casing=3.8*this.run(F.block,force)+1.51*this.run(F.block2,force)+
                  .74*this.run(F.block3,force)+.28*this.run(F.knock,force);
      const main=this.run(F.case,(burn+.33*tdc)*scale);
      const phase=TAU*4*this.ph;
      const torqueRipple=Math.cos(phase);
      const crank=this.run(F.crank,tdc*scale);
      const crankSpeed=TAU*r/(60*sr);
      this.chain+=this.gears.crank*crankSpeed*(1+.003*metalNoise);
      this.alt+=this.gears.altRatio*12*crankSpeed;
      if(this.chain>TAU)this.chain-=TAU;
      if(this.alt>TAU)this.alt-=TAU;
      const gear=(Math.sin(this.chain+.19*torqueRipple)+(.38+p.on*(.12*p.accessory+.07*p.fan))*Math.sin(this.alt))*
                  this.whine*(1+.22*torqueRipple);
      const bearings=this.run(F.race,metalNoise)*(.017+.032*rr)*this.spin*(1+.23*torqueRipple);
      const head=this.run(F.chain,metalNoise)*(this.clatter+.012*this.ticks);
      const drive=this.run(F.drive,metalNoise)*(.009*rr+.104*this.impact)+
        this.run(F.metal,metalNoise)*this.spin*(.017+.027*rr+.139*this.impact);
      // Under closed-throttle engine braking the alternating compression
      // loads on the crank are still transmitted through the mounts.
      const decel=this.coast*(crank*5.2+1.6*main+.015*torqueRipple);
      let engine=ticks+casing+5.2*main+crank*2.1+decel+gear+bearings+head+drive;
      if(this.road.remaining>0)engine+=this.roadSample(force,torqueRipple);
      if(this.fanGain>1e-6){
        // Independent noise keeps fan activation out of the exhaust and
        // intake sources even when the user solos one of them.
        let x=this.fanSeed;x^=x<<13;x^=x>>>17;x^=x<<5;this.fanSeed=x>>>0;
        const wind=(this.fanSeed/2147483648-1)*ns;
        this.fanPhase+=this.fanStep;
        if(this.fanPhase>TAU)this.fanPhase-=TAU;
        const blade=Math.sin(this.fanPhase);
        const air=.045*this.run(F.shroud,wind)+.022*this.run(F.fins,wind);
        engine+=this.fanGain*((1+.14*blade)*air+.0028*blade);
      }

      // Solenoid engagement, brush noise, pinion load and a short run-down.
      // A disengaged starter does not follow the subsequent engine flare.
      this.disk=this.disk*this.clutchK+Math.abs(click);
      if(t.crank>.5)this.starterRpm=r*this.gears.ring/this.gears.pinion;
      else this.starterRpm*=this.starterK;
      const motor=this.starterRpm*TAU/(60*sr);
      this.mesh+=motor*this.gears.pinion;
      this.comm+=motor*24;
      if(this.mesh>TAU)this.mesh-=TAU;
      if(this.comm>TAU)this.comm-=TAU;
      const comp=.5+.5*Math.cos(phase+.38);
      // Higher gear load in thick oil, with the brush hiss following
      // motor speed. Keep tooth frequency locked to the simulated shaft.
      const pinion=(Math.sin(this.mesh+.35*comp)+.22*Math.sin(this.comm))*(.019+.004*p.coolOil);
      const spd=Math.min(1,this.starterRpm/2200);
      const brush=this.run(F.brush,airNoise);
      const start=5.6*this.run(F.clunk,click*scale)+1.4*this.run(F.click,click*scale)+
        .13*this.disk*brush+spd*(.51+comp)*(pinion+(.028+.018*spd)*brush+.086*this.run(F.starter,gasNoise))+
        (9.2*crank+2.8*main)*p.crank;

      // Smooth gains at sample rate. Direct sound and reflections use the
      // same source faders. Muting exhaust removes both header and tail.
      const a=this.mixFade;
      this.volume+=a*(t.vol-this.volume);
      this.mechMix+=a*(t.mechMix-this.mechMix);
      this.intakeMix+=a*(t.intakeMix-this.intakeMix);
      this.exhaustMix+=a*(t.exhaustMix-this.exhaustMix);
      this.cabin+=this.viewFade*((t.view===1?1:0)-this.cabin);
      this.tail+=this.viewFade*((t.view===2?1:0)-this.tail);
      const cab=this.cabin,rear=this.tail,bay=1-cab-rear;
      const body=(engine+start)*this.mechMix,duct=intake*this.intakeMix;
      const tail=pipe*this.exhaustMix,front=headers*this.exhaustMix;
      this.body[w]=body;this.air[w]=duct;this.tip[w]=tail;
      this.lBody+=this.cabinLP*(body-this.lBody);
      this.lTail+=this.cabinLP*(tail-this.lTail);
      this.lIntake+=this.cabinLP*(duct-this.lIntake);
      const far=this.read(this.tip,sr*.0087);
      this.bayTail+=this.cabinLP*(far-this.bayTail);
      const floor=this.run(F.cabinFloor,this.lBody+.72*this.lIntake+.93*this.lTail);
      const firewall=this.run(F.firewall,.38*body+.36*duct+.11*front+.46*this.lTail);
      const wall=this.run(F.cabinWall,firewall);
      const interior=firewall+.45*floor+.25*wall;
      const near=1.08*body+.50*duct+.43*front+.34*this.bayTail;
      const laggedBody=this.read(this.body,sr*.0092),laggedAir=this.read(this.air,sr*.0086);
      const behind=1.13*tail+.107*laggedBody+.092*laggedAir;
      const roadGain=this.mechMix*(.48*bay+cab+.65*rear);
      const center=bay*near+cab*(interior+this.mechMix*this.road.stick)+rear*behind+roadGain*this.road.center;
      const spread=bay*(.35*bank*this.mechMix+.17*(body-this.read(this.body,sr*.00026))+
        .16*(this.read(this.air,sr*.00021)-duct)+.036*front)+
        rear*(.045*tail+.069*(tail-this.read(this.tip,sr*.00013)))+cab*(.073*wall-.034*floor)+roadGain*this.road.spread;

      // Separate early reflections from the bulkhead/body and the ground.
      // Modest stereo width keeps the downmix usable on a single speaker.
      this.room[w]=center;
      const dry=center+(.105+.08*cab)*this.read(this.room,sr*.00467);
      const wetL=.133*this.read(this.room,sr*.00831)-.074*this.read(this.room,sr*.01613);
      const wetR=.117*this.read(this.room,sr*.00673)-.079*this.read(this.room,sr*.01347);
      const l=dry+spread+wetL,rt=dry-spread+wetR;
      this.dc1=l-this.dcx1+this.dc*this.dc1;this.dcx1=l;
      this.dc2=rt-this.dcx2+this.dc*this.dc2;this.dcx2=rt;
      // Stereo-linked attenuation prevents the image moving on loud peaks.
      const peak=Math.max(Math.abs(this.dc1),Math.abs(this.dc2));
      this.env+=(peak-this.env)*(peak>this.env?this.attack:this.release);
      const gain=2.1/Math.sqrt(1+9.2*this.env*this.env);
      const L=this.run(F.outL,Math.tanh(this.dc1*gain)*.84)*this.volume;
      const R=this.run(F.outR,Math.tanh(this.dc2*gain)*.84)*this.volume;
      left[i]=right?L:(L+R)*.5;
      if(right)right[i]=R;
      this.w=(w+1)&this.m;
    }
  }
}
if(typeof module!=='undefined'){
  module.exports=FBDSP;
  FBDSP.packet=FBAudioPacket;
}else{
  self.FBDSP=FBDSP;
  self.FBAudioPacket=FBAudioPacket;
}

;
/* FB20 teardown: sound output. AudioWorklet when the browser allows it, ScriptProcessor otherwise. */
(function () {
'use strict';
const S = {ac: null, node: null, gain: null, dsp: null, ready: false, on: true, paused: false, armed: false,
  pending: [], resetting: false, timer: null};
const canPost = () => S.armed && S.ready && !S.paused && !S.resetting && S.ac.state === 'running';
function flush() {
  if (!canPost()) return;
  for (const o of S.pending) S.post(o);
  S.pending.length = 0;
}
// The audio clock ramps even when a heavy WebGL frame stalls the UI. Only
// discard the old engine's filter memories or suspend once its output is quiet.
function gate() {
  if (!S.gain) return;
  clearTimeout(S.timer);
  // Anchor each ramp at this instant. An earlier completed ramp might end
  // many seconds in the past, and a rapid second click can interrupt a fade.
  const gain = S.gain.gain, now = S.ac.currentTime, value = gain.value;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(value, now);
  const quiet = S.paused || S.resetting;
  gain.linearRampToValueAtTime(S.armed && S.ready && S.on && !quiet ? 1 : 0, now + .012);
  if (quiet) S.timer = setTimeout(() => {
    if (S.resetting) {
      S.post({reset: true});
      S.resetting = false;
    }
    if (S.paused) S.ac.suspend().catch(() => {});
    else { gate(); flush(); }
  }, 22);
}
function snapshot(o) {
  // The simulation can reuse its events array next frame. postMessage already clones it.
  return o.events ? {...o, events: o.events.slice()} : {...o};
}
// Build the audio graph once during loading. Keep it suspended and muted
// until the starter gesture so the first press never waits on compilation.
async function init(prepare=false) {
  if (S.paused || (prepare && S.ac)) return;
  if (S.ac) {
    const first=!S.armed;
    if (first) { S.armed=true; gate(); }
    // A suspend request can still be in flight on an immediate first press.
    if (first || S.ac.state !== 'running') return S.ac.resume().then(flush).catch(() => {});
    flush();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try { S.ac = new AC({latencyHint: 'interactive'}); } catch { return; }
  S.ac.onstatechange = flush;
  S.armed = !prepare;
  if (prepare) S.ac.suspend().catch(() => {});
  else if (S.ac.state === 'suspended') S.ac.resume().catch(() => {});
  S.gain = S.ac.createGain(); S.gain.gain.value = 0; S.gain.connect(S.ac.destination);
  const gears = {...window.FBSim?.GEARS, ...S.geometry};
  try {
    const src = FBDSP.toString() + `
class FBP extends AudioWorkletProcessor {
  constructor(opts) {
    super();
    const gears = opts.processorOptions.gears;
    this.d = new FBDSP(sampleRate, gears);
    this.port.onmessage = e => {
      if (e.data.reset) this.d = new FBDSP(sampleRate, gears);
      else this.d.set(e.data);
    };
  }
  process(i, o) {
    const ch = o[0];
    if (ch.length) this.d.process(ch[0], ch[0].length, ch[1]);
    return true;
  }
}
registerProcessor('fb20', FBP);`;
    const url = URL.createObjectURL(new Blob([src], {type: 'application/javascript'}));
    try { await S.ac.audioWorklet.addModule(url); }
    finally { URL.revokeObjectURL(url); }
    S.node = new AudioWorkletNode(S.ac, 'fb20', {numberOfInputs: 0, outputChannelCount: [2], processorOptions: {gears}});
    S.post = o => S.node.port.postMessage(o);
  } catch (e) {
    S.dsp = new FBDSP(S.ac.sampleRate, gears);
    S.node = S.ac.createScriptProcessor(1024, 0, 2);
    S.node.onaudioprocess = ({outputBuffer}) => {
      const left = outputBuffer.getChannelData(0);
      S.dsp.process(left, left.length, outputBuffer.getChannelData(1));
    };
    S.post = o => {
      if (o.reset) S.dsp = new FBDSP(S.ac.sampleRate, gears);
      else S.dsp.set(snapshot(o));
    };
  }
  S.node.connect(S.gain); S.ready = true; gate(); flush();
}
function set(o) {
  if (S.paused) return;
  if (canPost()) { flush(); S.post(o); return; }
  // Hold the recent start-up packets while the browser compiles the worklet or unlocks audio.
  // Limit catch-up after a long wait for a gesture.
  if (!S.ac || !o.events) S.pending.length = 0;
  S.pending.push(snapshot(o));
  while (S.pending.length > 48 || o.time - S.pending[0].time > 0.1) S.pending.shift();
}
function reset() {
  S.pending.length = 0;
  if (S.ready) { S.resetting = true; gate(); }
}
function mute(on) { S.on = on; gate(); }
function pause(p) {
  if (p === S.paused) return;
  S.paused = p;
  if (!S.ac) return;
  gate();
  if (!p && S.armed) S.ac.resume().then(flush).catch(() => {});
}
function setHeaders(headerLengths, intakeLengths, altRatio) {
  S.geometry = {headerLengths: {...headerLengths}, intakeLengths: {...intakeLengths}};
  if (Number.isFinite(altRatio) && altRatio > 0) S.geometry.altRatio = altRatio;
}
window.FBSound = {setHeaders, prepare:()=>init(true), init, set, mute, pause, reset, get started() { return S.armed; }};
})();

;
/* Presentation policy. The simulation and the worklet never use the render
   cadence, pixel ratio or detail setting as their clock. */
(function(){
'use strict';
function create({small=false,force=false}={}){
  // 0 = full post processing, 1 = shadows only, 2–4 = direct rendering.
  // Handsets retain the original shadow-free path with baked contact shading.
  const best=small&&!force?2:0;
  let mode=force?'quality':'auto',level=best,good=0,wait=0,ms=0,count=0;
  let next=0,restoreAfter=4,slow=0;
  function invalidate(){
    ms=count=good=wait=next=slow=0;restoreAfter=4;
  }
  function select(value){
    mode=force?'quality':['quality','battery'].includes(value)?value:'auto';
    level=mode==='battery'?3:best;
    invalidate();
  }
  function observe(dt){
    // Ignore first-paint shader compilation, pauses and background throttling.
    if(mode!=='auto'||dt<=0||dt>.25)return false;
    // Avoid spending the first second of cranking in an unsustainable
    // shadow and occlusion pass. One compilation hitch is not enough.
    slow=dt>.042 ? slow+1 : 0;
    if(slow>=3&&level<2){
      level=2;
      invalidate();
      return true;
    }
    if(wait<.32){wait+=dt;return false}
    ms+=dt*1000;
    count++;
    if(ms<(level===0?720:1200))return false;
    const mean=ms/count,old=level;
    ms=count=0;
    // Move down quickly under sustained load. Restore resolution only after
    // sustained spare capacity. Avoid toggling costly shader variants repeatedly.
    if(mean>(small?35:21)){
      good=0;
      // A heavy multisampled pass can miss several refresh intervals.
      // Jump directly to baked contact shading on a severely loaded GPU.
      level=level===0&&mean>42?2:Math.min(4,level+1);
    }else if(mean<18&&level>best){
      if(++good>=restoreAfter){
        level--;good=0;
        restoreAfter=Math.min(48,2*restoreAfter);
      }
    }else good=0;
    if(old===level)return false;
    wait=0;
    return true;
  }
  function settings(w,h,dpr){
    const cap=[2,1.5,1.5,1.25,1][level];
    // Bound attachment memory on enlarged, high pixel density displays.
    // Use a common scale so the camera aspect and picking stay in CSS pixels.
    const budget=mode==='quality'?Infinity:level===4?850000:level===3?1250000:small?1800000:3200000;
    const scale=Math.min(dpr||1,cap,Math.sqrt(budget/Math.max(1,w*h)));
    return {ratio:scale,shadows:level<2,post:level===0};
  }
  function due(now,dirty){
    const period=mode==='battery'?1000/30:small&&mode==='auto'?1000/60:0;
    if(!period||dirty){next=0;return true}
    // Accumulate fractional frame time on 90 or 120 Hz screens. This cap
    // applies only to GPU draws, never to the crank clock or the worklet.
    if(now+.75<next)return false;
    next=(next>0&&next>now-period?next:now)+period;
    return true;
  }
  return {settings,select,observe,invalidate,due,get mode(){return mode},get level(){return level}};
}

// Coalesce input events. When nothing can move there is no animation frame
// callback pending. The first frame after a long sleep has zero elapsed time.
function scheduler(frame,request,cancel){
  let id=null,blocked=false,resting=true;
  function wake(){
    if(id===null&&!blocked)id=request(t=>{
      id=null;
      const first=resting;
      resting=false;
      const again=frame(t,first);
      if(again)wake();
      else if(id===null)resting=true;
    });
  }
  function hide(v){
    blocked=v;
    if(v){
      if(id!==null)cancel(id);
      id=null;resting=true;
    }else wake();
  }
  return {wake,hide,get resting(){return resting}};
}
// Keep audio and crank events moving between WebGL frames. An input edge
// integrates the old pedal position up to its timestamp, including short taps.
// Timers and frames share one monotonic cursor, never two physics clocks.
function engineClock(step,now=()=>performance.now(),start=setInterval,stop=clearInterval){
  let id=null,cursor=0;
  function flush(minimum=0){
    if(id===null)return;
    const time=now(),ms=time-cursor;
    if(ms<=0||ms<minimum)return;
    cursor=time;
    step(ms/1000,time);
  }
  function active(run){
    if(run&&id===null){
      cursor=now();
      id=start(()=>flush(1),10);
    }else if(!run&&id!==null){
      stop(id);id=null;
    }
  }
  return {active,flush,get running(){return id!==null}};
}

// Exaggerate mount travel only in the displayed pose. Keep a faint
// once-per-cycle tremor at low rpm and avoid fast strobing at high rpm.
function mountRoll(s){
  const deg=Math.PI/180,phase=s.angle*deg*.5;
  const pulse=s.burn?Math.min(1,s.rpm/600)*Math.max(0,1-s.rpm/2900)*
    (.14+.08*s.thermal.cold+.12*s.load)*Math.sin(phase):0;
  return 1.65*deg*Math.tanh((2.05*s.roll/deg+pulse)/1.65);
}
const api={create,scheduler,engineClock,mountRoll};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBPerformance=api;
})();

;
/* Camera gestures in CSS pixels. The dashboard owns the single frame loop. */
(function(){
'use strict';
function create({canvas,cam,cv,ct,fit,reduce,wake,tap,hover}){
  const pointers=new Map(),right=new THREE.Vector3(),up=new THREE.Vector3();
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
  let bounds,travel=0,pending=false,rate=0,lastInput=0;
  function begin(speed){
    if(!rate){
      // Interrupt a preset view where it is currently displayed.
      ct.y=cv.y;ct.p=cv.p;ct.z=cv.z;ct.pan.copy(cv.t).sub(fit.c);
    }
    rate=speed;
    lastInput=performance.now();
    wake(lastInput);
  }
  function translate(x0,y0,x1,y1,zoom){
    // Project both samples onto the camera's target plane. Scaling the
    // offset as well as the distance keeps the zoom focus under the fingers.
    const cx=bounds.left+bounds.width/2,cy=bounds.top+bounds.height/2;
    const scale=2*cam.position.distanceTo(cv.t)*Math.tan(cam.fov*Math.PI/360)/(bounds.height*cv.z);
    const z=clamp(zoom,.3,2.4);
    right.setFromMatrixColumn(cam.matrix,0);
    up.setFromMatrixColumn(cam.matrix,1);
    ct.pan.addScaledVector(right,scale*((x0-cx)*ct.z-(x1-cx)*z));
    ct.pan.addScaledVector(up,scale*((y1-cy)*z-(y0-cy)*ct.z));
    ct.z=z;
  }
  function sample(){
    if(!pending)return;
    pending=false;
    const [a,b]=pointers.values();
    if(!a)return;
    if(b){
      // The two touch events arrive separately. Use their latest positions
      // together, including the last pair before either finger lifts.
      const span=Math.hypot(a.x-b.x,a.y-b.y),old=Math.hypot(a.x0-b.x0,a.y0-b.y0);
      translate((a.x0+b.x0)/2,(a.y0+b.y0)/2,(a.x+b.x)/2,(a.y+b.y)/2,
        span>8&&old>8?ct.z*old/span:ct.z);
      b.x0=b.x;b.y0=b.y;
    }else if(a.pan){
      translate(a.x0,a.y0,a.x,a.y,ct.z);
    }else{
      const sensitivity=Math.min(.007,3.6/Math.min(bounds.width,bounds.height))*Math.min(1,Math.sqrt(ct.z));
      ct.y-=(a.x-a.x0)*sensitivity;
      ct.p=clamp(ct.p+(a.y-a.y0)*sensitivity,-1.2,1.54);
    }
    a.x0=a.x;a.y0=a.y;
  }
  canvas.addEventListener('pointerdown',ev=>{
    if(pointers.size>=2)return;
    sample();
    bounds=canvas.getBoundingClientRect();
    canvas.setPointerCapture(ev.pointerId);
    const {clientX:x,clientY:y}=ev;
    travel=pointers.size?Infinity:0;
    pointers.set(ev.pointerId,{x,y,x0:x,y0:y,pan:ev.button===2||ev.shiftKey});
    canvas.classList.add('drag');
  });
  canvas.addEventListener('pointermove',ev=>{
    const q=pointers.get(ev.pointerId);
    if(!q){
      if(!pointers.size&&!rate&&ev.pointerType==='mouse')hover(ev);
      return;
    }
    const dx=ev.clientX-q.x,dy=ev.clientY-q.y;
    if(!dx&&!dy)return;
    travel+=Math.abs(dx)+Math.abs(dy);
    q.x=ev.clientX;q.y=ev.clientY;
    pending=true;begin(60);
  });
  function end(ev){
    const q=pointers.get(ev.pointerId);
    if(!q)return;
    sample();
    pointers.delete(ev.pointerId);
    if(!pointers.size){
      canvas.classList.remove('drag');
      if(travel<6&&!q.pan&&ev.type==='pointerup')tap(ev);
    }
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,end);
  canvas.addEventListener('contextmenu',ev=>ev.preventDefault());
  canvas.addEventListener('wheel',ev=>{
    ev.preventDefault();
    if(!ev.deltaY||pointers.size)return;
    if(!rate)bounds=canvas.getBoundingClientRect();
    const unit=ev.deltaMode===1?16:ev.deltaMode===2?bounds.height:1;
    const pinch=ev.ctrlKey&&ev.deltaMode===0;
    const delta=ev.deltaY*unit*(pinch?.01:.0012);
    begin(pinch?60:32);
    const x=ev.clientX,y=ev.clientY;
    translate(x,y,x,y,ct.z*Math.exp(delta));
  },{passive:false});
  function cancel(){
    pending=false;rate=0;
    pointers.clear();
    canvas.classList.remove('drag');
  }
  function step(now,dt){
    sample();
    if(!rate)return 0;
    // Frame-rate independent tracking with a bounded tail. The first
    // frame after sleep has no timer delta but should already respond.
    if(reduce||now-lastInput>=6000/rate){rate=0;return 1}
    return 1-Math.exp(-rate*(dt||1/60));
  }
  return {step,cancel,get held(){return pointers.size>0}};
}
window.FBOrbit={create};
})();

;
// Lossless indexing of the static triangle lists produced by FBK.merge.
// Run once, after sampling the original vertices and before the first draw.
(function(){
'use strict';
const T=THREE;

function plain(a){
  return a && a.constructor===T.BufferAttribute && a.itemSize===3 && !a.normalized &&
    a.array instanceof Float32Array && a.usage===T.StaticDrawUsage && a.gpuType===T.FloatType;
}
function bits(a){
  return new Uint32Array(a.array.buffer,a.array.byteOffset,a.array.length);
}

// Hash to find candidates only. Compare all six words, including normal seams,
// before sharing a vertex. Keep the triangle order used by picking and groups.
function indexGeometry(g,work){
  const p=g.attributes.position,n=g.attributes.normal;
  const size=1<<Math.ceil(Math.log2(p.count)),mask=size-1;
  if(size>work.size){
    work.size=size;
    work.table=new Uint32Array(size);
    work.offset=new Uint32Array(size);
    work.index=new Uint32Array(size);
  }else work.table.fill(0,0,size);
  const {table,offset,index}=work;
  const P=bits(p),N=bits(n);
  let unique=0;
  for(let i=0,k=0;i<p.count;i++,k+=3){
    const x=P[k],y=P[k+1],z=P[k+2],a=N[k],b=N[k+1],c=N[k+2];
    const h=Math.imul(x,0x9e3779b1)^Math.imul(y,0x85ebca77)^Math.imul(z,0xc2b2ae3d)^a^b^c;
    let slot=(h^(h>>>16))&mask;
    while(table[slot]){
      const j=offset[table[slot]-1];
      if(P[j]===x&&P[j+1]===y&&P[j+2]===z&&N[j]===a&&N[j+1]===b&&N[j+2]===c)break;
      slot=(slot+1)&mask;
    }
    if(!table[slot]){
      offset[unique]=k;
      table[slot]=++unique;
      // Skip a mesh if the index would cost as much as the saved attributes.
      if(24*unique+(unique<=65535?2:4)*p.count>=24*p.count)return;
    }
    index[i]=table[slot]-1;
  }
  const xyz=new Uint32Array(3*unique),norm=new Uint32Array(3*unique);
  for(let i=0,k=0;i<unique;i++,k+=3){
    const j=offset[i];
    xyz[k]=P[j]; xyz[k+1]=P[j+1]; xyz[k+2]=P[j+2];
    norm[k]=N[j]; norm[k+1]=N[j+1]; norm[k+2]=N[j+2];
  }
  const Index=unique<=65535?Uint16Array:Uint32Array; // reserve WebGL's restart value
  g.setIndex(new T.BufferAttribute(new Index(index.subarray(0,p.count)),1));
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(xyz.buffer),3));
  g.setAttribute('normal',new T.BufferAttribute(new Float32Array(norm.buffer),3));
}

function compact(model){
  const seen=new Set(),work={size:0};
  let before=0,after=0,converted=0,verticesBefore=0,verticesAfter=0;
  model.ENG.traverse(mesh=>{
    if(!mesh.isMesh)return;
    // Part meshes move through their holders, instance matrices and morphs.
    // Cache only their local transforms. World matrices still follow each
    // parent during mount motion, cranking and teardown, even on shared geometry.
    if(mesh.userData.p&&mesh.children.length===0&&mesh.matrixAutoUpdate){
      mesh.updateMatrix();
      mesh.matrixAutoUpdate=false;
    }
    if(seen.has(mesh.geometry))return;
    const g=mesh.geometry;
    seen.add(g);
    const p=g.attributes.position,n=g.attributes.normal,attrs=Object.keys(g.attributes);
    const bytes=()=>attrs.reduce((s,k)=>s+(g.attributes[k].array?.byteLength||0),g.index?.array.byteLength||0);
    before+=bytes();
    verticesBefore+=p?.count||0;
    // Preserve UVs, morph targets, skinned and other specialized attributes.
    // Instanced assemblies animate their transforms, not these base vertices.
    if(!g.index && g.type==='BufferGeometry' && !mesh.isSkinnedMesh && !mesh.isBatchedMesh &&
       !Object.keys(g.morphAttributes).length && attrs.length===2 && plain(p) && plain(n) &&
       p.count===n.count && p.count>=24 && p.count%3===0){
      indexGeometry(g,work);
      if(g.index)converted++;
    }
    verticesAfter+=g.attributes.position?.count||0;
    after+=bytes();
  });
  return {before,after,converted,verticesBefore,verticesAfter};
}

window.FBGeometry={compact};
})();

;
// Display detail for a *closed*, assembled FB20. The physical assembly,
// instance matrices, pressure paths and animation are always kept intact.
(function(){
'use strict';
const T=THREE;
const buried=new Set(['liners','rods','pistons','valR','valL','rockR','rockL','plugs']);
// Only the internal materials of a mixed part are eligible. In particular,
// leave the crank nose, cam phasers and visible edges of the chain in place.
const inHead=new Set(['oilSteel','bronze','seal','portIn','portEx','carbon','steel']);
function enclosed(id,key){
  if(buried.has(id))return true;
  switch(id){
    case 'headR':case 'headL':return inHead.has(key);
    case 'camR':case 'camL':return key==='oilSteel';
    case 'crank':return key==='oilSteel'||key==='carbon';
    case 'runners':return key==='plastic'||key==='bronze';
    case 'headers':return key==='exhaustDark';
    case 'coils':return key==='rubber';
    default:return false;
  }
}

// Distant timing chains retain one moving instance for every link. Match the
// original pitch, two plate planes, roller axes and caps. At desktop detail
// the outline of each plate varies by ±0.025 around the mean half-height.
// Bound pin faceting separately. One model unit is ten millimetres.
function link(halfPitch,outer){
  const simple=FBK.detail<1,hr=outer ? .26 : .25, hw=outer ? .21 : .20;
  const width=2*(halfPitch+(simple ? .20 : hr)), height=simple ? .46 : hw+hr;
  const z=outer ? .255 : .19;
  const shapes=[-z,z].map(t=>FBK.box(width,height,.06).translate(0,0,t));
  const pin=(x,r,h,n,z)=>new T.CylinderGeometry(r,r,h,n).rotateX(Math.PI/2).translate(x,0,z);
  for(const x of [-halfPitch,halfPitch]){
    shapes.push(outer?pin(x,.085,.66,4,0):pin(x,.17,.32,6,0));
    if(outer&&!simple)for(const end of [-.30,.30])shapes.push(pin(x,.12,.04,6,end));
  }
  return FBK.merge(shapes);
}

// For the small corrugated wiring branches, keep every rib, material,
// normal and longitudinal sample. Only substitute a coarser angular index
// when the maximum distance from an omitted vertex to its chord is tiny.
function conduit(g){
  if(!g.index)return null;
  const ix=g.index.array,p=g.attributes.position.array;
  const sides=FBK.detail>.7?12:9,row=6*sides;
  if(ix.length%row)return null;
  const next=new ix.constructor(ix.length*6/sides);
  let out=0,error2=0;
  for(let first=0;first<ix.length;first+=row){
    for(let edge=0;edge<sides;){
      const skip=sides===12||edge%3===0;
      const a=first+edge*6,b=skip?a+6:a;
      if(skip){
        if(ix[a+1]!==ix[b]||ix[a+4]!==ix[b+2])return null;
        for(let end=0;end<2;end++){
          const left=3*ix[a+2*end],mid=3*ix[b+2*end],right=3*ix[b+1+3*end];
          let d2=0;
          for(let k=0;k<3;k++){
            const d=p[mid+k]-(p[left+k]+p[right+k])*.5;
            d2+=d*d;
          }
          error2=Math.max(error2,d2);
        }
      }
      next[out++]=ix[a];next[out++]=ix[b+1];next[out++]=ix[a+2];
      next[out++]=ix[b+1];next[out++]=ix[b+4];next[out++]=ix[a+2];
      edge+=skip?2:1;
    }
  }
  if(out!==next.length)return null;
  const geo=new T.BufferGeometry();
  for(const k in g.attributes)geo.setAttribute(k,g.attributes[k]);
  geo.setIndex(new T.BufferAttribute(next,1));
  geo.boundingSphere=g.boundingSphere;geo.boundingBox=g.boundingBox;
  return {geo,error:Math.sqrt(error2)};
}

function create(model){
  const hidden=[],levels=[];
  for(const part of model.parts)for(const mesh of part.meshes){
    const key=mesh.material.name;
    if(!mesh.visible)continue;
    if(enclosed(part.id,key))hidden.push(mesh);
    if(key==='loom'&&['loom','ocv','oilSwitch','coils'].includes(part.id)){
      const alt=conduit(mesh.geometry);
      if(alt)levels.push({mesh,original:mesh.geometry,...alt});
    }
  }
  for(let i=0;i<2;i++){
    const geo=link(model.chainPitchMm/20,i===1);
    for(const chain of model.A.chains){
      const mesh=chain.m[i];
      levels.push({mesh,original:mesh.geometry,geo,error:.03});
    }
  }
  let closed=false;
  // Hysteresis prevents switches at the boundary during tiny camera shifts.
  // The caller forces inspection for section views, transparency, selections,
  // service, teardown and assembly isolation, regardless of camera distance.
  function update({inspect,zoom,pixelsPerUnit,eyeDistance}){
    // A pinch across the outside of a closed engine still cannot expose
    // the internals. Restore them before the eye approaches the casing.
    // Distance to the engine origin accounts for two-finger panning.
    const outside=eyeDistance===undefined?zoom>=(closed?.74:.79):eyeDistance>(closed?55:57);
    const use=!inspect&&outside;
    let changed=use!==closed;
    if(changed){
      for(const mesh of hidden)mesh.visible=!use;
      closed=use;
    }
    for(const level of levels){
      const {mesh,original,geo,error}=level;
      const limit=mesh.geometry===geo ? .62 : .49;
      const distant=closed&&zoom>=.85&&error*pixelsPerUnit<limit;
      const desired=distant?geo:original;
      if(mesh.geometry!==desired){mesh.geometry=desired;changed=true}
    }
    return changed;
  }
  return {update};
}
window.FBDetail={create};
})();

;
// An illustration of the rear outlet, downstream of the displayed front
// catalyst. The simulator supplies visible condensate and water on the wall.
// No extra animation frame, second WebGL context or network assets.
(function(){
'use strict';
const sat=v=>Math.min(1,Math.max(0,v));
const sq=v=>v*v;
const smooth=v=>{v=sat(v);return v*v*(3-2*v)};
const shine=v=>1/sq(1+v*v);
const center=.85, lip=.258, oval=.62, pitch=.083;

function rng(seed){
  return ()=>{
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
    return (seed>>>0)/4294967296;
  };
}
function bitmap(canvas,w,h,paint){
  const layer=canvas.ownerDocument.createElement('canvas');
  layer.width=w;layer.height=h;
  const ctx=layer.getContext('2d'),image=ctx.createImageData(w,h);
  paint(image.data,w,h);
  ctx.putImageData(image,0,0);
  return layer;
}

// Static, softly lit underbody and brushed tube. Calculate the cylindrical
// reflections once at the size of the inset. Units are fractions of its height.
function steel(data,w,h){
  const rand=rng(3057);
  let i=0;
  for(let row=0;row<h;row++)for(let col=0;col<w;col++){
    const x=(col+.5)/h-center,y=(row+.5)/h-.53;
    const u=x+pitch*y,v=y-pitch*x;
    const grain=(rand()+rand()-1);
    const road=smooth((y-.009)/.29);
    let l=59+10*y-19*road-11*shine((y-.088)*8)+grain*(3+8*road);
    let tint=6,warm=0;
    const bumper=y+.22+.042*u+.22*sq(Math.max(0,x-.12))+.138*shine((x+.035)*2.7);
    if(bumper<0){
      l=13+13*smooth(-bumper*12)+18*shine((bumper+.028)*110)
        +37*shine((bumper+.145)*23)-22*shine((bumper+.089)*95)+grain*7;
      tint=3;
    }
    const shadow=smooth((.54-x)/.63);
    l*=1-.70*shadow;
    const r=Math.sqrt(sq(u/oval)+v*v);
    const radius=lip+Math.min(0,u)*.036;
    if(r<=lip){
      // The deep bore absorbs most incoming light. Light catches the inner
      // wall opposite the eye, then the rolled edge turns back to the body.
      const d=lip-r;
      const n=v/lip;
      if(d<.023){
        const a=d/.023;
        l=74+86*shine((a-.32)*4.7)-25*a+74*shine((n+.52)*3.5)
          +45*shine((n-.71)*9)+grain*35;
        l*=1-.45*shine((n-.23)*4)-.3*shine((n+.86)*9);
        tint=1;warm=6;
      }else{
        const depth=r/(lip-.023);
        const val=depth**5*(.35+.65*sat(u/.12+.32));
        l=5+val*(33+35*shine((n-.42)*6)+grain*12);
        warm=val*4;tint=1+3*val;
      }
    }else if(u<0&&Math.abs(v)<=radius){
      const n=v/radius;
      const edge=u+oval*Math.sqrt(Math.max(0,sq(radius)-v*v));
      const scratch=Math.sin(n*250+u*.83)+.6*Math.sin(n*477-u*7);
      l=60+123*shine((n+.45)*4)+83*shine((n+.53)*21)
        +40*shine((n+.073)*12)-36*shine((n-.21)*4)
        +52*shine((n-.65)*6)+38*shine((n-.85)*24)
        +grain*22+scratch*4;
      l+=55*shine((edge+.035)*122)-30*shine((edge+.051)*185);
      l*=.25+.75*smooth((x+.8)/.5);
      l*=.45+.55*smooth((1-Math.abs(n))*6);
      tint=5;warm=12*shine((n-.59)*3);
    }
    const vignette=1-.31*sat(sq(x/((w/h-center)*1.1))+sq(y*1.44));
    data[i++]=(l+warm-tint*.68)*vignette;
    data[i++]=(l+warm*.47)*vignette;
    data[i++]=(l+tint)*vignette;
    data[i++]=255;
  }
}

// Cache three irregular scattering masks with several scales of detail.
// These are water droplets suspended in air. Cold air alone is invisible.
const TILE=84;
function fog(data,w){
  const rand=rng(5923),noise=new Float32Array(64*64);
  for(let i=0;i<noise.length;i++)noise[i]=rand()-.5;
  function field(x,y){
    const a=x|0,b=y|0,k=a+64*b;
    const tx=smooth(x-a),ty=smooth(y-b);
    return ((1-tx)*noise[k]+tx*noise[k+1])*(1-ty)+
      ((1-tx)*noise[k+64]+tx*noise[k+65])*ty;
  }
  for(let y=0;y<TILE;y++)for(let x=0;x<w;x++){
    const u=(x%TILE+.5)/TILE,v=(y+.5)/TILE;
    const a=x/TILE,b=y/TILE;
    const grain=field(a*3,b*3)+.68*field(a*7,b*7)+.32*field(a*17,b*17);
    const t=sat(1-sq(2*u-1)-sq(2*v-1));
    const i=(x+y*w)*4;
    data[i]=227;data[i+1]=233;data[i+2]=240;
    data[i+3]=255*t*t*sat(.57+1.14*grain);
  }
}

function bead(ctx,x,y,r){
  ctx.fillStyle='rgba(21,28,35,.8)';
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='rgba(200,217,229,.8)';
  ctx.beginPath();ctx.arc(x+.12*r,y+.29*r,r*.64,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='white';
  ctx.beginPath();ctx.arc(x-.32*r,y-.36*r,r*.3,0,Math.PI*2);ctx.fill();
}

function create(canvas){
  const ctx=canvas.getContext('2d',{alpha:false});
  let still=null,masks=null,lastTime=-1,lastWet=-1,lastVapor=-1;
  let phase=0,drop=0,dripped=-1;
  const reduced=!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function clear(){lastTime=-1;lastWet=lastVapor=-1;phase=drop=0;dripped=-1}
  function draw(s){
    const t=s.thermal;
    if(!t||!ctx||!canvas.clientWidth||!canvas.clientHeight)return;
    const scale=Math.min(2,globalThis.devicePixelRatio||1);
    const w=Math.round(canvas.clientWidth*scale),h=Math.round(canvas.clientHeight*scale);
    const wet=sat(t.water),density=s.st==='run'?sat(t.vapor):0;
    const changed=wet!==lastWet||density!==lastVapor;
    const dt=lastTime<0?0:Math.max(0,Math.min(.15,s.time-lastTime));
    const resized=!still||canvas.width!==w||canvas.height!==h;
    if(!resized&&!changed&&(!dt||reduced||(!wet&&!density)))return;
    if(resized){
      canvas.width=w;canvas.height=h;
      still=bitmap(canvas,w,h,steel);
    }
    lastTime=s.time;lastWet=wet;lastVapor=density;
    ctx.globalAlpha=1;
    ctx.drawImage(still,0,0);
    if(!density&&!wet)return;

    // Apparent flow increases with displaced volume and gas expansion.
    // Integrate rather than multiplying by absolute time on throttle changes.
    const flow=sat(Math.sqrt(s.rpm/6500*(.14+.86*s.load)*(t.tail+273.15)/540));
    if(!reduced){
      phase=(phase+dt*(.38+flow*1.45))%1;
      if(wet>.01&&s.st==='run'){
        drop+=dt*.37*wet;
        if(drop>=1){drop-=1;dripped=s.time}
      }else if(!wet){drop=0;dripped=-1}
    }
    if(wet>.01){
      ctx.globalAlpha=Math.sqrt(wet);
      bead(ctx,(center-.097)*h,.727*h,.012*h);
      bead(ctx,(center+.011)*h,.764*h,.009*h);
      bead(ctx,(center+.059)*h,.741*h,.014*h);
      // A bead grows at the lower lip, then falls under gravity.
      bead(ctx,(center-.021)*h,(.779+.017*drop)*h,(.008+drop*.017)*h);
      const fall=s.time-dripped;
      if(fall>=0&&fall<.07)bead(ctx,(center-.021+fall*flow)*h,
        (.799+47*fall*fall)*h,.024*h);
    }
    if(density>.003){
      if(!masks)masks=bitmap(canvas,3*TILE,TILE,fog);
      const span=w/h-center;
      const opacity=Math.sqrt(density)*.31;
      // The widening plume entrains room air and loses momentum. Buoyancy
      // lifts the diluted far end more strongly when the outlet is hot.
      const rise=.17+.21*sat((t.tail-t.ambient)/160);
      for(let i=0;i<27;i++){
        const age=(phase+i/27)%1;
        const d=age*(1.38-.38*age);
        const swirl=Math.sin(12*age+1.7*i);
        const radial=.58+age*(.97+.32*swirl);
        const x=center+d*span;
        const y=.53+.085*d-.05*age-rise*age*age+.094*Math.sin(i*4.7)+.119*swirl*age;
        const size=h*radial;
        ctx.globalAlpha=opacity*smooth(age*25)*(1-age)**1.55*(.86+.25*swirl);
        ctx.drawImage(masks,(i%3)*TILE,0,TILE,TILE,x*h-size*.655,y*h-size*.5,size*1.31,size);
      }
    }
    ctx.globalAlpha=1;
  }
  return {draw,clear};
}

const api={create,mistAtlas:canvas=>bitmap(canvas,3*TILE,TILE,fog)};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBVapor=api;
})();

;
/* Side-view motion and condensation. Reuse the simulation clock, the
   camera's visible-only locator updates and the thermal panel's mist masks. */
(function(){
'use strict';
const sat=x=>Math.max(0,Math.min(1,x));
const width=216,height=186;

function create(body,canvas,reduced){
  let ctx,atlas,last=-1,phase=0,visible=false;
  function clear(){
    if(visible)ctx.clearRect(0,0,width,height);
    visible=false;
  }
  function draw(s,paused,service,dark=true){
    if(reduced||service||s.st==='off'){
      if(last>=0){body.style.transform='';clear();last=-1;phase=0}
      return;
    }
    if(paused||last===s.time)return;
    const dt=last<0?0:Math.max(0,s.time-last);
    last=s.time;
    const running=s.st==='run',t=s.thermal;
    const drive=s.mode==='drive',load=running?s.load*s.thS:0;
    // The 8.8 Hz mount mode makes a torque transient legible in a small
    // side view. Keep the once-per-cycle pulse below the display Nyquist.
    const reaction=Math.tanh(95*s.roll);
    const amplitude=sat(Math.abs(reaction)+.26*load);
    const vibration=55.3*s.time;
    const pulse=sat(1-s.rpm/1450)*Math.sin(s.angle*Math.PI/360);
    const sway=amplitude*Math.sin(vibration)+.23*pulse;
    const x=.0024*amplitude*Math.cos(vibration),y=.008*sway;
    // Screen y points down. Positive vehicle acceleration raises the nose.
    const pitch=.012*Math.tanh(.29*reaction+.25*sway-(drive?150*s.pitch:0));
    body.style.transform=`translate(${(100*x).toFixed(3)}%,${(100*y).toFixed(3)}%) rotate(${pitch.toFixed(5)}rad)`;

    const road=drive?sat(Math.abs(s.drive.speed)/24):0;
    const flow=sat(Math.sqrt(s.rpm/6500*(.19+.81*s.load)*(t.tail+273.15)/480));
    // Condensate dominates on cold starts. At a hot, dry outlet show only
    // a faint haze under throttle. Fuel cut lets the exhaust stream decay.
    const opacity=(Math.sqrt(sat(t.vapor))*(.48+.18*flow)+.09*load*t.exhaustFlow)/(1+.65*road);
    clear();
    if(!running||opacity<.012)return;
    if(!ctx){
      canvas.width=width;canvas.height=height;
      ctx=canvas.getContext('2d');
      if(!ctx)return;
      atlas=FBVapor.mistAtlas(canvas);
    }
    visible=true;
    phase=(phase+dt*(.82+1.32*flow+1.8*road))%1;
    const rise=(.33+.18*sat((t.tail-t.ambient)/150))/(1+flow+1.8*road);
    // The lip is at 3.8%, 80.5% of the 5:2 image. Only fresh exhaust
    // follows the moving outlet. Older eddies rise into the slipstream.
    const dx=.89*x/.24,dy=(y-.462*2.5*pitch)/.58;
    const tile=atlas.height;
    for(let i=0;i<24;i++){
      const age=(phase+i/24)%1,travel=age*(1.42-.42*age);
      const swirl=Math.sin(i*2.4+age*9),near=(1-age)**3;
      const a=.85+dx*near-travel*(.62+.13*flow+.12*road);
      const b=.733+dy*near+.038*travel-rise*age*age+.105*age*swirl;
      const size=height*(.115+age*(.52+.13*Math.sin(i*4.3)));
      ctx.globalAlpha=opacity*sat(36*age)*(1-age)**1.35*(.92+.22*swirl);
      ctx.drawImage(atlas,i%3*tile,0,tile,tile,a*width-size*.67,b*height-size*.5,size*1.34,size);
    }
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation='source-in';
    ctx.fillStyle=dark?'#e3e9f0':'#5f6a77';
    ctx.fillRect(0,0,width,height);
    ctx.globalCompositeOperation='source-over';
  }
  return {draw};
}
const api={create};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBVehicle=api;
})();

;
// The instruments sample simulated time, even while the panel is closed.
// Drawing and UI updates share the dashboard scheduler.
(function(){
'use strict';
const clamp01=n=>Math.min(1,Math.max(0,n));
const formatTime=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(Math.floor(s%60)).padStart(2,'0');
const degree=n=>Math.round(n)+'°C';
const percent=n=>Math.round(n*100)+'%';
const set=(el,value)=>{if(el.textContent!==value)el.textContent=value};

// Store at most one pair per simulated second. A manual cooling jump starts
// a fresh line rather than inventing samples in the skipped interval.
function timeline(){
  const count=601,history=new Float64Array(3*count);
  let size=0,head=0,last=-Infinity,revision;
  function record(t){
    const at=t.elapsed;
    if(revision!==t.revision||at<last||at-last>5){
      revision=t.revision;
      size=head=0;
      last=-Infinity;
    }
    if(at-last<1)return false;
    history[head*3]=last=at;
    history[head*3+1]=t.coolant;history[head*3+2]=t.oil;
    head=(head+1)%count;
    size=Math.min(size+1,count);
    return true;
  }
  function plot(t){
    const start=(head-size+count)%count;
    const duration=t.elapsed-history[3*start];
    const span=duration>300?600:duration>120?300:duration>60?120:60;
    let high=Math.max(120,t.oil,t.coolant);
    for(let j=0;j<size;j++){
      const i=3*((start+j)%count);
      high=Math.max(high,history[i+1],history[i+2]);
    }
    high=20*Math.ceil(high/20);
    const y=v=>(70-clamp01((v+20)/(high+20))*60).toFixed(1);
    let water='',oil='';
    for(let j=0;j<size;j++){
      const i=3*((start+j)%count);
      const age=t.elapsed-history[i];
      if(age>span||age<.01)continue;
      const x=(water?'L':'M')+(272-236*age/span).toFixed(1)+' ';
      water+=x+y(history[i+1]);oil+=x+y(history[i+2]);
    }
    const end=water?'L272 ':'M272 ';
    return {span:span/60,high,middle:(high-20)/2,water:water+end+y(t.coolant),
      oil:oil+end+y(t.oil),endWater:y(t.coolant),endOil:y(t.oil)};
  }
  return {record,plot};
}

function create({s,onReset,onCool,onLoad,onOpen,onCrank,onRelease}){
  const $=id=>document.getElementById(id);
  const panel=$('thermalPanel'),button=$('thermalOpen'),start=$('heatStart');
  const ambient=$('ambient'),note=$('thermalNote');
  const cold=$('coldSoak'),warm=$('warmStart'),cool=$('coolSoak');
  const right=document.querySelector('.right'),dock=matchMedia('(min-width:1101px)');
  const history=timeline();
  let paused=false,service=false,revision,pending=false;
  let lastGraph=-Infinity,lastVapor=-Infinity,vapor=null,visible=true;
  let held=null,action='';
  const fmt=new Intl.NumberFormat('en-US');
  function value(id,v){set($(id),String(v))}
  function graph(t){
    const a=history.plot(t);
    $('waterTrace').setAttribute('d',a.water);
    $('oilTrace').setAttribute('d',a.oil);
    $('waterEnd').setAttribute('cy',a.endWater);
    $('oilEnd').setAttribute('cy',a.endOil);
    value('heatMax',a.high);value('heatMid',a.middle);
    value('heatSpan','−'+a.span+' min');
  }
  function drawVapor(now=performance.now()){
    if(!panel.open||!visible||now-lastVapor<1000/24)return;
    if(!vapor)vapor=FBVapor.create($('exhaustView'));
    vapor.draw(s);
    lastVapor=now;
  }
  if('IntersectionObserver' in window){
    new IntersectionObserver(entries=>{
      visible=entries[entries.length-1].isIntersecting;
      if(visible)drawVapor(performance.now());
    },{root:panel}).observe($('exhaustView'));
  }

  const unlocked=()=>s.st==='off'&&s.rpm===0&&s.parked()&&!service;
  function lock(input,disabled){
    if(input.disabled!==disabled)input.disabled=disabled;
  }
  function setup(){
    const t=s.thermal,ready=unlocked();
    if(!ready||!pending){
      if(Number(ambient.value)!==t.ambient)ambient.value=String(t.ambient);
      pending=false;
    }
    const temp=Number(ambient.value);
    const air=temp+' °C';
    if($('ambientValue').value!==air){
      $('ambientValue').value=air;
      ambient.setAttribute('aria-valuetext',temp+' degrees Celsius');
    }
    lock(ambient,!ready);lock(cold,!ready);lock(warm,!ready);
    lock(cool,!ready||pending);
    const needClutch=s.st==='off'&&!service&&s.mode==='drive'&&s.drive.clutchPedal<.85;
    lock(start,needClutch||service||pending||(s.st==='off'&&s.rpm>0));
    note.classList.toggle('pending',pending);
    const hint=service?'Select Free rev or Dyno to set up a start.':
      !s.parked()?'Stop the car to change start conditions.':
      needClutch?'Press the clutch in Drive before starting.':
      !ready?'Stop the engine to change start conditions.':
      pending?'Current air '+degree(t.ambient)+'. Choose Cold soak or Warm engine to apply.':
      action||'Cold soak sets all temperatures to ambient.';
    set(note,hint);
  }
  function render(now,force=false){
    const t=s.thermal,run=s.st==='run',crank=s.st==='crank',coast=!run&&!crank&&s.rpm>0;
    setup();
    value('thermalRpm',paused?'Paused':service?'Service':fmt.format(Math.round(s.rpm))+' rpm');
    value('heatState',crank?'Cranking':run&&t.heatRequest>.1?'Catalyst heat':
      t.cold<.04?'Warm':run?'Warming up':Math.abs(t.block-t.ambient)<1?'Cold soak':
      t.block<40?'Cold':'Part warm');
    value('inletC',t.inlet.toFixed(1));
    const crankSeconds=crank?s.stT:t.lastStart;
    value('crankTime',crankSeconds>0?crankSeconds.toFixed(2)+' s':'–');
    value('coolantC',t.coolant.toFixed(1));value('oilC',t.oil.toFixed(1));
    value('oilBar',t.oilBar.toFixed(2));
    value('oilViscosity',t.viscosity<100?t.viscosity.toFixed(1):fmt.format(Math.round(t.viscosity)));
    value('thermostat',t.thermostat<.005?'Closed':percent(t.thermostat)+' open');
    value('fanState',t.fan<.005?'Off':percent(t.fan));
    value('plumeState',degree(t.tail)+(run&&t.vapor>.02?' · Mist':''));
    value('exhaustC',Math.round(t.egt));value('catalystC',Math.round(t.catalyst));
    value('fuelMode',crank?'Cranking':!run?'Off':s.cut?'Rev limit':s.fcut?'Fuel cut':t.closedLoop?'Closed loop':'Open loop');
    const firing=run&&s.burn&&t.lambda>0;
    value('lambda',firing?t.lambda.toFixed(2):'–');
    value('afr',firing?(14.7*t.lambda).toFixed(1)+' : 1':'–');
    value('fuelRate',t.fuelLph.toFixed(2));value('fuelUsed',t.fuelLitres.toFixed(3));
    value('enrichment',t.fuelLph>0?percent(t.enrichment):'–');
    value('sparkTime',s.burn||crank?Math.abs(s.adv).toFixed(1)+'° '+(s.adv<0?'ATDC':'BTDC'):'Off');
    value('idleTarget',fmt.format(Math.round(t.idleTarget)));value('runTime',formatTime(t.runningTime));
    value('elapsedTime',formatTime(t.elapsed));value('blockC',t.block.toFixed(1));
    if($('accessory').checked!==!!t.accessory)$('accessory').checked=!!t.accessory;
    const startText=service?'Service lock':coast?'Stopping…':crank?'Cranking…':run?'Stop engine':'Hold to start';
    start.classList.toggle('run',run);
    value('heatStartText',startText);
    $('heatFill').style.transform='scaleX('+(crank?clamp01(t.startProgress):0)+')';
    if(force||now-lastGraph>=1000){graph(t);lastGraph=now}
    if(force||!run)drawVapor(now);
  }
  function update(now,isPaused,inService){
    paused=isPaused;service=inService;
    const t=s.thermal;
    if(!t)return;
    const reset=revision!==t.revision;
    if(reset){
      revision=t.revision;
      pending=false;
      lastVapor=-Infinity;
      vapor?.clear();
    }
    if(s.st!=='off'||service){pending=false;action=''}
    history.record(t);
    value('thermalQuick',degree(t.coolant));
    if(panel.open)render(now,reset);
  }
  function apply(kind){
    if(!unlocked()||(kind==='cool'&&pending))return;
    if(kind==='cool')onCool();
    else onReset(kind,Number(ambient.value));
    pending=false;
    action=kind==='cool'?'Advanced 10 min with the engine off.':
      kind==='cold'?'Cold soak applied at '+degree(s.thermal.ambient)+'.':'Warm engine ready at '+degree(s.thermal.ambient)+' ambient.';
    lastGraph=lastVapor=-Infinity;
    update(performance.now(),paused,service);
  }
  ambient.oninput=()=>{
    pending=Number(ambient.value)!==s.thermal.ambient;
    action='';
    setup();
  };
  cold.onclick=()=>apply('cold');
  warm.onclick=()=>apply('warm');
  cool.onclick=()=>apply('cool');
  $('accessory').onchange=ev=>onLoad(ev.target.checked);

  function begin(key){
    if(held!==null||start.disabled||s.st==='crank')return;
    pending=false;
    held=key;onCrank();
  }
  function end(){
    if(held===null)return;
    held=null;onRelease();
  }
  start.addEventListener('pointerdown',ev=>{
    if(ev.button!==0||held!==null)return;
    ev.preventDefault();start.setPointerCapture(ev.pointerId);begin(ev.pointerId);
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture']){
    start.addEventListener(name,ev=>{if(ev.pointerId===held)end()});
  }
  start.addEventListener('contextmenu',ev=>ev.preventDefault());
  start.addEventListener('keydown',ev=>{
    if(ev.key===' '||ev.key==='Enter'){
      ev.preventDefault();
      if(!ev.repeat)begin(ev.key);
    }
  });
  start.addEventListener('keyup',ev=>{if(ev.key===held){ev.preventDefault();end()}});
  start.addEventListener('blur',end);
  window.addEventListener('blur',end);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)end()});

  function closed(){
    if(panel.open)return;
    end();
    pending=false;action='';
    right.hidden=false;
    button.setAttribute('aria-expanded','false');
    vapor?.clear();
    lastVapor=-Infinity;
  }
  function close(){if(panel.open){panel.close();closed()}}
  button.onclick=()=>{
    if(panel.open){close();return}
    onOpen();
    panel.classList.toggle('docked',dock.matches);
    if(dock.matches){right.hidden=true;panel.show()}
    else panel.showModal();
    button.setAttribute('aria-expanded','true');
    panel.scrollTop=0;
    render(performance.now(),true);
  };
  $('thermalClose').onclick=$('thermalDone').onclick=close;
  panel.addEventListener('close',closed);
  dock.addEventListener('change',close);
  return {update,drawVapor,close,get open(){return panel.open}};
}

const api={create,timeline};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBInstruments=api;
})();

;
// Drive controls share the main dashboard clock. The simulator owns the
// pedal positions, so keyboard and touch inputs share exactly one readout.
(function(){
'use strict';
const formatter=new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
const whole=x=>formatter.format(Math.round(x)||0);
const overspeed=s=>s.drive.overSpeed||s.rpm>6600;
const gearName=g=>g<0?'R':g===0?'N':String(g);
const tenth=x=>Math.abs(x)<.05?'0.0':x.toFixed(1);
const percent=x=>Math.round(x*100);
const launch=d=>d.assist ? d.launchThrottle : .22;
const slipText=x=>(x>=.0005?'+':'')+tenth(100*x)+'%';

function guide(s,paused,status){
  const d=s.drive,speed=Math.abs(d.kmh);
  if(overspeed(s))return 'Too fast for this gear. Press the clutch and brake.';
  if(paused)return 'Paused. Resume to continue driving.';
  if(s.st==='crank')return 'Keep holding Start until the engine catches.';
  if(s.st==='off'){
    if(d.stalled)return 'Stalled. Press the clutch and hold Start to restart.';
    if(d.clutchPedal<.95)return 'Press the clutch fully before starting.';
    if(s.rpm>5)return 'Wait for the engine to stop turning.';
    return 'Hold Start with the clutch pressed.';
  }
  if(s.cut||s.rpm>6380&&s.thr>.7)return 'Rev limit. Lift the throttle and shift up if possible.';
  if(d.gear*d.speed<-.35)return 'Rolling against the gear. Press the clutch and brake.';
  if(!d.assist)return d.clutchPedal>=.95&&speed<3?'Manual clutch. Release is immediate.':status;
  const gas=percent(launch(d))+'%';
  if(d.hillHold>0&&d.brakePedal>.05)return 'Hill hold ready. Release the brake, then use '+gas+' throttle.';
  if(d.hillHold>0)return 'Hill hold active. Try '+gas+' throttle and ease off the clutch.';
  if(d.gear===0){
    if(d.clutchPedal<.95)return 'Press the clutch fully before selecting a gear.';
    return speed<2?'Select 1 to pull away or R to reverse.':'Choose a gear to match your road speed.';
  }
  if(s.rpm<1300&&d.brakePedal>.05&&d.clutchPedal<.5)return 'Press the clutch before stopping to avoid a stall.';
  if(d.lug>.24&&d.gear>1)return 'Engine lugging. Ease off the throttle and shift down.';
  if(d.easing&&d.clutch>.01)return 'Easing the clutch out. Drag the slider for manual control.';
  if(d.pending||d.sync>0)return 'Matching gearbox speeds.';
  if(d.clutch>.6){
    if(speed<4){
      if(d.gear>1)return 'Select 1 for a standing start.';
      if(d.brakePedal>.05)return 'Release the brake when ready to pull away.';
      if(s.thr<.01)return 'Tap '+gas+' throttle, then Release on the clutch.';
      if(s.thr<launch(d)-.04)return 'Raise throttle to about '+gas+' before releasing the clutch.';
      if(s.thr>.45)return 'Ease the throttle before engaging the clutch.';
      return 'Tap Release to ease the clutch out gradually.';
    }
    if(d.targetRPM>6500)return 'Select a higher gear to avoid over-revving.';
    if(d.slip<-500)return 'Blip the throttle to match engine and gearbox speed.';
    return 'Ease out the clutch to engage the selected gear.';
  }
  if(!d.locked&&d.clutch>.01)return 'Clutch slipping. Add throttle gently and ease the clutch out.';
  if(d.gear<0)return 'Reversing. Stop before selecting a forward gear.';
  if(s.fcut)return 'Engine braking. Fuel delivery has stopped.';
  return d.gear<5?'Lift, press the clutch and select the next gear.':
    'Top gear. Lift to slow down or downshift for more torque.';
}

// Coordinates run from -1 to 1 on each axis. Only the selected gear
// captures a drag. Other buttons keep native tap and keyboard activation.
function shifter(gate,lever,s,shift,cue){
  let drag=null;
  const bound=a=>Math.max(-1,Math.min(1,a));
  function position(x,y){
    lever.style.left=(50+x*100/3)+'%';
    lever.style.top=(50+y*100/3)+'%';
  }
  const lane=g=>g===0?0:g<0?1:Math.floor((g-1)/2)-1;
  const row=g=>g===0?0:g>0&&g%2?-1:1;
  function reset(){
    drag=null;
    cue('');
    gate.classList.toggle('dragging',false);
    position(lane(s.drive.gear),row(s.drive.gear));
  }
  gate.onpointerdown=ev=>{
    const gear=s.drive.gear;
    if(drag||ev.button!==0||Number(ev.target.dataset.gear)!==gear)return;
    const rect=gate.getBoundingClientRect();
    gate.setPointerCapture(ev.pointerId);
    drag={id:ev.pointerId,gear,rect,x:lane(gear),y:row(gear),startX:ev.clientX,startY:ev.clientY,moved:false};
  };
  gate.onpointermove=ev=>{
    const d=drag;
    if(!d||d.id!==ev.pointerId)return;
    if(!d.moved){
      if(Math.hypot(ev.clientX-d.startX,ev.clientY-d.startY)<6)return;
      d.moved=true;
      gate.classList.add('dragging');
    }
    const x=bound(3*(ev.clientX-d.rect.left)/d.rect.width-1.5);
    const y=bound(3*(ev.clientY-d.rect.top)/d.rect.height-1.5);
    // Leave a slot through the neutral crossbar before moving sideways.
    // A straight 1→2 drag may cross the bar in a single pointer event.
    if(d.y*y>0&&Math.abs(y)>.3)d.y=y;
    else if(Math.abs(y)>.38&&Math.abs(x-Math.round(x))<.4){
      d.x=Math.round(x);d.y=y;
    }else{d.x=x;d.y=0}
    position(d.x,d.y);
    const target=Math.abs(d.y)<.5?0:2*(d.x+1)+(d.y<0?1:2);
    d.target=target===6?-1:target;
    cue('Select '+gearName(d.target));
  };
  gate.onpointerup=ev=>{
    const d=drag;
    if(!d||d.id!==ev.pointerId)return;
    gate.onpointermove(ev);
    const {left,top,width,height}=d.rect;
    const outside=ev.clientX<left-24||ev.clientX>left+width+24||
      ev.clientY<top-24||ev.clientY>top+height+24;
    if(d.moved&&!outside&&s.drive.gear===d.gear)shift(d.target);
    reset();
  };
  gate.onpointercancel=gate.onlostpointercapture=ev=>{if(drag&&ev.pointerId===drag.id)reset()};
  return reset;
}

function create({s,onShift,onClutch,onBrake,onThrottle,onRoad,onOptions,onReset}){
  const $=id=>document.getElementById(id);
  const panel=$('driveTools'),keys=$('driveShortcuts');
  const gears=[...$('driveGears').querySelectorAll('button')];
  const surfaces=[...$('driveSurface').querySelectorAll('button')];
  const left=document.querySelector('.left');
  const hintEl=$('driveHint'),needle=$('driveNeedle');
  let active=false,lastGear=null,lastSurface=null,lastRoad=-Infinity,warningUntil=0;
  const shift=command(onShift);
  let dragCue='',intervention='';
  const syncLever=shifter($('driveGears'),$('gearLever'),s,shift,text=>{
    dragCue=text;
    write('shiftCue',intervention||dragCue||'Drag or tap');
  });
  function write(id,text){
    const el=$(id);
    if(el.textContent!==text)el.textContent=text;
  }
  function range(id,number){
    const el=$(id);
    if(Number(el.value)!==number)el.value=String(number);
  }
  function quick(id,action,description){
    const el=$(id);
    if(el.textContent!==action||el.title!==description){
      el.textContent=action;
      el.title=description;
      el.setAttribute('aria-label',description);
    }
  }
  function toggle(id,output,on,working=false){
    const b=$(id),status=working?'Active':on?'On':'Off';
    if($(output).textContent===status)return;
    b.setAttribute('aria-pressed',on);
    b.classList.toggle('working',working);
    write(output,status);
  }
  function mode(on){
    active=on;
    panel.hidden=keys.hidden=!on;
    lastGear=lastSurface=null;lastRoad=-Infinity;warningUntil=0;
    syncLever();
    if(on)left.scrollTop=0;
  }
  function hint(text){
    if(!active)return;
    warningUntil=performance.now()+2600;
    write('driveHint',text);
    hintEl.classList.add('warn');
  }
  function tach(){
    if(!active)return;
    write('driveSpeed',tenth(s.drive.kmh));
    write('driveRPM',whole(s.rpm));
    needle.style.transform='scaleX('+Math.min(1,s.rpm/7000).toFixed(3)+')';
  }
  function update(now,paused){
    if(!active)return;
    const d=s.drive;
    if(d.gear!==lastGear){
      lastGear=d.gear;
      syncLever();
      write('driveGear',gearName(d.gear));
      for(const b of gears)b.setAttribute('aria-pressed',Number(b.dataset.gear)===d.gear);
    }
    if(d.surface!==lastSurface){
      lastSurface=d.surface;
      for(const b of surfaces)b.setAttribute('aria-pressed',b.dataset.surface===d.surface);
    }
    const abs=d.absEnabled&&d.absActive,tcs=d.tcsEnabled&&d.tcsActive;
    toggle('driveAssist','assistStatus',d.assist);
    toggle('driveABS','absStatus',d.absEnabled,abs);
    toggle('driveTCS','tcsStatus',d.tcsEnabled,tcs);
    intervention=abs?'ABS active':tcs?'TCS active':d.clutchTemp>=240?'Clutch hot':
      Math.max(Math.abs(d.frontSlip),Math.abs(d.rearSlip))>.2?'Wheel slip':'';
    write('shiftCue',intervention||dragCue||'Drag or tap');
    $('shiftCue').classList.toggle('warn',!!intervention);
    tach();
    // While the clutch is open, the white mark on the tach shows the
    // speed of the selected gear. It never commands the throttle.
    const match=d.gear&&d.clutch>.2&&Math.abs(d.kmh)>8&&d.targetRPM>400;
    const marker=$('matchMarker');
    marker.hidden=!match;
    if(match)marker.style.left=Math.min(99,100*d.targetRPM/7000).toFixed(2)+'%';
    const label=paused?'Paused':d.stalled?'Stalled':overspeed(s)?'Overspeed':
      intervention?intervention:d.hillHold>0?'Hill hold':match?'Rev match · '+whole(d.targetRPM)+' rpm':
      !d.gear?'Neutral':d.brake>.05?'Braking':d.clutch>=.64?'Clutch open':
      !d.locked?'Clutch slipping':s.fcut?'Engine braking':d.lug>.24?'Lugging':'Clutch locked';
    write('roadCondition',label);
    if(overspeed(s)||s.st==='crank')warningUntil=0;
    if(now>=warningUntil){
      write('driveHint',guide(s,paused,label));
      hintEl.classList.toggle('warn',overspeed(s)||!!d.stalled||s.cut||(s.rpm>6380&&s.thr>.7)||(d.lug>.24&&d.gear>1));
    }
    range('driveClutch',percent(d.easing?d.clutch:d.clutchPedal));range('driveBrake',percent(d.brakePedal));
    range('driveThrottle',percent(s.thr));
    $('biteZone').classList.toggle('engaging',d.clutch>=.28&&d.clutch<=.64);
    write('clutchPct',percent(d.clutch)+'%');
    write('brakePct',percent(d.brake)+'%');
    write('throttlePct',percent(s.thr)+'%');
    if(d.clutchPedal>=.95)quick('clutchQuick','Release',d.assist===false?'Release clutch immediately':'Release clutch gradually for launch');
    else quick('clutchQuick','Press','Press clutch fully');
    if(d.brakePedal>0)quick('brakeQuick','Release','Release brake');
    else quick('brakeQuick','Press','Press brake fully');
    if(s.thr>0)quick('throttleQuick','Lift','Lift off throttle');
    else{
      const gas=percent(launch(d))+'%';
      quick('throttleQuick',gas,'Hold '+gas+' throttle for launch');
    }
    write('driveState',overspeed(s)?'Overspeed':d.stalled?'Stalled':d.hillHold>0?'Hill hold':!d.gear?'Neutral':
      d.sync>0?'Synchronizing':d.locked?'Locked':d.clutch>=.64?'Clutch open':'Slipping');
    // Keep these speeds in the same frame as the corresponding status.
    write('driveSlip',d.gear?whole(d.locked?0:d.slip):'–');
    write('driveMatch',d.gear?whole(d.targetRPM):'–');
    write('driveFrontSlip',slipText(d.frontSlip));
    write('driveRearSlip',slipText(d.rearSlip));
    if(now-lastRoad<200)return;
    lastRoad=now;
    write('driveTrip',d.distance>=1000?(d.distance/1000).toFixed(2)+' km':Math.floor(d.distance)+' m');
    write('driveAvg',Number.isFinite(d.avg)?d.avg.toFixed(1):'–');
    write('driveTorque',whole(d.torque));
    write('driveTemp',whole(d.clutchTemp));
    write('driveForce',whole(d.force));
    write('driveAccel',tenth(d.accel));
    write('driveMass',whole(d.mass)+' kg');
    range('driveGrade',d.grade);
    range('drivePayload',d.payload);
    write('gradePct',(d.grade>0?'+':'')+d.grade+'%');
    write('payloadKg',d.payload+' kg');
  }
  // A new driver command supersedes the previous transient warning.
  function command(callback){
    return value=>{
      if(!active)return;
      warningUntil=0;lastRoad=-Infinity;
      callback(value);
    };
  }
  for(const b of gears)b.onclick=()=>shift(Number(b.dataset.gear));
  for(const b of surfaces)b.onclick=command(()=>onOptions({surface:b.dataset.surface}));
  $('driveAssist').onclick=command(()=>onOptions({assist:s.drive.assist===false}));
  $('driveABS').onclick=command(()=>onOptions({absEnabled:!s.drive.absEnabled}));
  $('driveTCS').onclick=command(()=>onOptions({tcsEnabled:!s.drive.tcsEnabled}));
  $('driveClutch').oninput=command(()=>onClutch(Number($('driveClutch').value)/100));
  $('driveBrake').oninput=command(()=>onBrake(Number($('driveBrake').value)/100));
  $('driveThrottle').oninput=command(()=>onThrottle(Number($('driveThrottle').value)/100));
  $('clutchQuick').onclick=command(()=>{
    if(s.drive.clutchPedal>=.95)onClutch(0,s.drive.assist!==false);
    else onClutch(1);
  });
  $('brakeQuick').onclick=command(()=>onBrake(s.drive.brakePedal>0?0:1));
  $('throttleQuick').onclick=command(()=>onThrottle(s.thr>0?0:launch(s.drive)));
  $('driveGrade').oninput=$('drivePayload').oninput=command(()=>
    onRoad(Number($('driveGrade').value),Number($('drivePayload').value)));
  $('driveReset').onclick=command(onReset);
  return {mode,hint,update,tach};
}

if(typeof module!=='undefined'&&module.exports)module.exports={create};
else window.FBDriver={create};
})();

;
window.FBStart=()=>{
const $=id=>document.getElementById(id);
const R2D=Math.PI/180,clamp=(v,a,b)=>v<a?a:v>b?b:v,fmt=n=>Math.round(n).toLocaleString('en-US');
const STROKE=['Power','Exhaust','Intake','Compression'];
const BANK={1:'right',3:'right',2:'left',4:'left'};

/* ---------- theme: follows the viewer or device until the toggle is used ---------- */
const root=document.documentElement,mq=matchMedia('(prefers-color-scheme: dark)');
const isDark=()=>root.dataset.theme?root.dataset.theme==='dark':mq.matches;
function syncTheme(){const d=isDark();$('thL').setAttribute('aria-pressed',!d);$('thD').setAttribute('aria-pressed',d);$('dark').checked=d}
function setTheme(d){root.dataset.theme=d?'dark':'light';try{localStorage.setItem('fb20-theme',root.dataset.theme)}catch(e){}syncTheme()}
$('thL').onclick=()=>setTheme(false);$('thD').onclick=()=>setTheme(true);$('dark').onchange=ev=>setTheme(ev.target.checked);
new MutationObserver(syncTheme).observe(root,{attributes:true,attributeFilter:['data-theme']});
mq.addEventListener?.('change',syncTheme);syncTheme();

/* ---------- static drawings: dial, manifold scale, pedal holes ---------- */
const DA=v=>135+270*v/7,PT=(r,a)=>[+(100+r*Math.cos(a*R2D)).toFixed(2),+(100+r*Math.sin(a*R2D)).toFixed(2)];
const ARC=(r,a,b)=>{const p=PT(r,a),q=PT(r,b);return `M${p[0]} ${p[1]}A${r} ${r} 0 ${b-a>180?1:0} 1 ${q[0]} ${q[1]}`};
$('dial').innerHTML=`<path class="d0" d="${ARC(86,DA(0),DA(7))}"/><path class="dr" d="${ARC(86,DA(6.5),DA(7))}"/><path class="dv" id="dV" pathLength="1" d="${ARC(86,DA(0),DA(7))}"/>`+
  Array.from({length:15},(_,i)=>{const a=DA(i/2),m=i%2===0,p=PT(m?72:77,a),q=PT(84,a);return `<line class="tk${m?' mj':''}" x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}"/>`}).join('')+
  Array.from({length:8},(_,v)=>{const p=PT(57,DA(v));return `<text x="${p[0]}" y="${p[1]}">${v}</text>`}).join('')+
  `<g id="dN"><path class="nd" d="M90 100L100 98.2L174 100L100 101.8Z"/></g><circle class="hb" cx="100" cy="100" r="7"/>`;
const MX=v=>12+216*(v+1);
$('man').innerHTML=`<rect class="vf" id="mF" x="${MX(0)}" y="22" width="0" height="6"/><line class="ax" x1="${MX(-1)}" y1="28" x2="${MX(0)}" y2="28"/>`+
  Array.from({length:11},(_,i)=>{const x=MX(-1+i/10),m=i%5===0;return `<line class="tk" x1="${x}" y1="${m?14:21}" x2="${x}" y2="28"/>`}).join('')+
  `<text x="${MX(-1)}" y="45">−1.0</text><text x="${MX(-.5)}" y="45" text-anchor="middle">−0.5</text><text x="${MX(0)}" y="45" text-anchor="end">0</text>`+
  `<g id="mN"><path class="nd" d="M-6 2L6 2L0 12Z"/><line class="nl" x1="0" y1="12" x2="0" y2="30"/></g>`;
$('pH').innerHTML=Array.from({length:12},(_,r)=>{const odd=r%2,n=odd?4:5;return Array.from({length:n},(_,c)=>{const x=(odd?35:30)+c*10,y=20+r*10.6;
  return `<circle cx="${x}" cy="${y}" r="3.3" fill="#1d1f22"/><circle cx="${x+.7}" cy="${y+.9}" r="2.4" fill="#4a4e54"/>`}).join('')}).join('');
$('cyls').innerHTML=[1,3,2,4].map(n=>`<div class="cy" id="cy${n}" title="Cylinder ${n}, ${BANK[n]} bank"><b>${n}</b><span class="st">–</span><div class="br"><i></i></div></div>`).join('');

if(!window.THREE||!window.FBModel||!window.FBLook){$('msg').textContent='The 3D library could not load. Check your connection and reload the page.';}
else boot().catch(err=>{$('msg').hidden=false;$('msg').textContent='The engine could not be built in this browser ('+(err&&err.message||err)+').';console.error(err)});

async function boot(){
const T=THREE,TAU=Math.PI*2,D=Math.PI/180;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas=$('gl'),stage=$('stage'),msg=$('msg');
const desktop=matchMedia('(min-width:901px)');
const small=innerWidth<=900||matchMedia('(pointer:coarse)').matches;
const force=/hq/.test(location.hash);
const perf=FBPerformance.create({small,force});
const graphics=$('graphics'),renderState=$('renderState');
try{perf.select(localStorage.getItem('fb20-graphics'))}catch{}
graphics.value=perf.mode;graphics.disabled=force;
const {ren,scene,cam,key}=FBLook.setup(canvas,small&&!force);
const post=FBLook.post(ren,scene,cam,!small||force);
// Update the light's shadow texture once per changed pose, even with
// multiple render passes. Changing only the camera does not move the light.
ren.shadowMap.autoUpdate=false;
const M=await FBModel.build((s,f)=>{msg.textContent=`Building the engine: ${s}, ${Math.round(f*100)}%`});
const {ENG,parts,P,A,ASM,LAYERS,CY}=M;
FBSound.setHeaders(A.acousticLengths,A.acousticIntake,A.alt.ratio);
if(!document.hidden)FBSound.prepare();
FBLook.bakeContacts(M);
scene.add(ENG);
const section=FBSection.create(M,ren);
let dirty=true,shadowDirty=true,onScreen=true;
const frames=FBPerformance.scheduler(loop,cb=>requestAnimationFrame(cb),id=>cancelAnimationFrame(id));
function invalidate(){
  dirty=true;
  frames.wake();
}
function sceneChange(){
  shadowDirty=true;
  invalidate();
}
const ASMN=Object.fromEntries(ASM);
const NL=LAYERS.length;
const ink=()=>getComputedStyle(document.body).color;
const FL=FBLook.floor(scene,-27.45,new T.Color().setStyle(ink()));
const theme=()=>{FL.ring.color.setStyle(ink());const c=new T.Color().setStyle(ink());FL.glow.visible=c.r+c.g+c.b>1.5;tColor=null;invalidate()};
let tColor=null;
new MutationObserver(theme).observe(root,{attributes:true,attributeFilter:['data-theme','class','style']});
mq.addEventListener?.('change',theme);
theme();

/* per-part boxes in the assembled pose, one per bank holder, for camera fitting; and a count of modelled pieces */
const pieces={};let nPieces=0;
{const tb=new T.Box3(),mx=new T.Matrix4();ENG.updateMatrixWorld(true);
 for(const p of parts){p.box={};let n=0;for(const k of ['1','-1','0']){const b=new T.Box3();
   p.h[k].traverse(o=>{if(!o.isMesh)return;const g=o.geometry;if(!g.boundingBox)g.computeBoundingBox();
     if(o.isInstancedMesh){n+=o.count;for(let i=0;i<o.count;i++){o.getMatrixAt(i,mx);tb.copy(g.boundingBox).applyMatrix4(mx).applyMatrix4(o.matrixWorld);b.union(tb)}}
     else{n++;tb.copy(g.boundingBox).applyMatrix4(o.matrixWorld);b.union(tb)}});
   if(!b.isEmpty())p.box[k]=b}
  pieces[p.asm]=(pieces[p.asm]||0)+n;nPieces+=n}}
const pick=parts.flatMap(p=>p.meshes);
// The exhaust has a long overhang on one side. A sphere fit clips one flange
// or wastes space depending on the view. Keep samples in assembly coordinates.
const outline=[],outerPoints=[];
for(const part of parts)for(const mesh of part.meshes){
  const pos=mesh.geometry.attributes.position,exh=part.asm==='exh';
  if(mesh.isInstancedMesh)continue;
  for(let i=0;i<pos.count;i+=exh?19:119){
    const point=new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);
    if(exh)outline.push(point);
    if(point.x**2+point.z**2>22**2)outerPoints.push(point);
  }
}
// Preserve the original triangle sampling for contact shading and fitting.
const memory=FBGeometry.compact(M);
const detail=FBDetail.create(M);
// WebKit can defer building blend pipelines until the first translucent
// draw. Exercise them in one pixel before the first visible frame, while
// all internal meshes are already resident. Never warm in the input path.
function primeFades(){
  const state=[];
  for(const p of parts)for(const mat of Object.values(p.mats)){
    state.push([mat,mat.transparent,mat.forceSinglePass,mat.blending,mat.depthWrite]);
    mat.transparent=mat.forceSinglePass=true;
    mat.blending=T.NormalBlending;mat.depthWrite=false;
  }
  ren.setScissor(0,0,1,1);ren.setScissorTest(true);
  try{ren.render(scene,cam)}
  finally{
    ren.setScissorTest(false);ren.setScissor(0,0,W,H);
    for(const [m,tr,single,blend,write] of state){
      m.transparent=tr;m.forceSinglePass=single;m.blending=blend;m.depthWrite=write;
    }
  }
}
// Oblique views put the harness plug and hose ends on opposite edges.
// Fit both in perspective, retaining the user's pan and zoom offsets.
function fitSides(ar){
  const {sin,cos,tan}=Math,{y,p}=cv,vf=cam.fov*D/2,kw=tan(vf)*ar*.90;
  const toward=new T.Vector3(sin(y)*cos(p),sin(p),cos(y)*cos(p));
  const right=new T.Vector3(cos(y),0,-sin(y));
  let lo=Infinity,hi=-Infinity;
  for(const point of outerPoints){
    const x=point.dot(right),z=point.dot(toward);
    lo=Math.min(lo,x-z*kw);hi=Math.max(hi,x+z*kw);
  }
  const d=(hi-lo)/(2*kw)-fitT.c.dot(toward);
  const minimum=d*sin(Math.min(vf,Math.atan(ar*tan(vf))))/.86;
  const weight=clamp((minimum/fitT.r-.82)/.18,0,1);
  fitT.c.addScaledVector(right,((hi+lo)/2-fitT.c.dot(right))*weight);
  fitT.r=Math.max(fitT.r,minimum);
}
function fitExhaust(){
  const {sin,cos,tan}=Math, {y,p}=cv;
  const toward=new T.Vector3(sin(y)*cos(p),sin(p),cos(y)*cos(p));
  const right=new T.Vector3(cos(y),0,-sin(y)),up=toward.clone().cross(right);
  const vf=cam.fov*D/2,hf=Math.atan(tan(vf)*W/H);
  const kw=tan(hf)*.91,kh=tan(vf)*Math.max(.53,1-131/H);
  // For an eye at distance d the admissible horizontal extent at z is
  // (d-z)*kw. Intersect those constraints to fit both flanges in perspective.
  let l=Infinity,r=-Infinity,t=-Infinity,b=Infinity;
  for(const point of outline){
    const x=point.dot(right),h=point.dot(up),z=point.dot(toward);
    l=Math.min(l,x-z*kw);r=Math.max(r,x+z*kw);
    b=Math.min(b,h-z*kh);t=Math.max(t,h+z*kh);
  }
  const centre=fitT.c.dot(toward);
  const d=Math.max((r-l)/(2*kw),(t-b)/(2*kh))-centre;
  fitT.c.copy(toward).multiplyScalar(centre).addScaledVector(right,(l+r)/2).addScaledVector(up,(b+t)/2);
  fitT.r=d*sin(Math.min(vf,hf))/.86;
}

/* ---------- codes, assemblies (A), subsystems (C), callouts ---------- */
const CODE={blk:'BLK',rot:'ROT',hd:'HED',tim:'TIM',acc:'ACC',ind:'IND',ign:'IGN',exh:'EXH',oil:'OIL'};
const pcode={};ASM.forEach(([k])=>parts.filter(p=>p.asm===k).forEach((p,i)=>{pcode[p.id]=CODE[k]+'-'+String(i+1).padStart(2,'0')}));
$('asms').innerHTML=ASM.map(([k,n])=>`<button class="as" data-a="${k}" aria-pressed="false" title="${parts.filter(p=>p.asm===k).length} parts, ${pieces[k]||0} modelled pieces"><span class="c">${CODE[k]}</span><span class="nm">${n}</span><span class="ct">${fmt(pieces[k]||0)}</span></button>`).join('');
$('tot').textContent=`${parts.length} · ${fmt(nPieces)} pieces`;
const asBtn=Object.fromEntries([...document.querySelectorAll('.as')].map(b=>[b.dataset.a,b]));
$('list').innerHTML=ASM.map(([k,n])=>`<div class="grp"><h3>${CODE[k]} / ${n}</h3>${parts.filter(p=>p.asm===k).map(p=>`<button class="pt" data-id="${p.id}" aria-pressed="false"><span class="c">${pcode[p.id]}</span><span class="nm">${p.name}</span><span class="sv" id="sv-${p.id}">–</span></button>`).join('')}</div>`).join('');
const ptBtn=Object.fromEntries([...document.querySelectorAll('.pt')].map(b=>[b.dataset.id,b]));
const svEl=Object.fromEntries(parts.map(p=>[p.id,$('sv-'+p.id)]));
const ANCH={blk:'caseL',rot:'crank',hd:'headR',tim:'cover',acc:'alt',ind:'plenum',ign:'coils',exh:'coll',oil:'filter'};
const labsEl=$('labels'),leads=$('leads');
labsEl.innerHTML=ASM.map(([k,n])=>`<div class="lab" data-a="${k}"><b>${CODE[k]}</b>${n}</div>`).join('')+'<div class="lab on" id="selLab" hidden></div>';
leads.innerHTML=ASM.map(([k])=>`<g data-a="${k}"><line/><circle r="3"/></g>`).join('')+'<g class="on" id="selLead"><line/><circle r="3.5"/></g>';
const LB=ASM.map(([k],i)=>({k,el:labsEl.children[i],g:leads.children[i],w:0,h:22}));
const selLab=$('selLab'),selLead=$('selLead');
document.fonts?.ready?.then(()=>{LB.forEach(L=>{L.w=0});invalidate()});

/* ---------- state ---------- */
const S=FBSim.create(FBCycle.create(),{start:'cold',ambient:10});
const idleReadout=document.querySelector('#pre [data-r="740"] span');
// An invisible or paused stand freezes. A visible, sleeping stand still
// exchanges heat without scheduling frames, crank ticks or audio packets.
let sleepAt=0;
function finishSoak(now=performance.now()){
  if(sleepAt&&now>sleepAt&&!paused&&!service)S.cool((now-sleepAt)/1000);
  sleepAt=0;
}
let th=0,key2=false,e=0,eT=0,keep=false,iso=null,slow=false,xray=false,showLab=false,airOn=false,turn=false,sndOn=true,rumble=false;
let sel=null,hov=null,hovA=null,low=small&&!force,lastIn=-1e9,paused=false,hold=0,pedV=0,pv=0,carRes=0;
let ang={1:0,2:0,3:0,4:0};
let hoses=true,shield=true,expanded=false,cutOptions=null,exReturn=null;
const V=[{y:3.88,p:.194},{y:Math.PI,p:.153},{y:0,p:1.54},{y:Math.PI/2,p:.06},{y:2.86,p:-.93}];
const cv={y:V[0].y,p:V[0].p,z:1,t:new T.Vector3()},ct={y:V[0].y,p:V[0].p,z:1,pan:new T.Vector3()};
const fit={c:new T.Vector3(0,-1,4),r:44,y:-17.8},fitT={c:new T.Vector3(0,-1,4),r:44,y:-17.8};
const ease=u=>u*u*(3-2*u);

const air=FBFx.airflow(ENG,A.paths,CY,small?250:600,A.ports,A.valves);
const flame=FBFx.flame(ENG,CY,M.DECK,A.pistons);

function paint(hoverOnly=false){
  if(hoverOnly)frames.wake();else invalidate();
  for(const p of parts){const k=p.id===sel?.3:(p.id===hov||p.asm===hovA)?.16:0;
    for(const n in p.mats){const m=p.mats[n];m.emissive.setHex(k?0xff4f1f:0);m.emissiveIntensity=k}}
  for(const id in ptBtn)ptBtn[id].setAttribute('aria-pressed',id===sel);
}
function select(id){
  sel=id||null;paint();const p=P[sel];
  if(!p){$('card').hidden=true;selLab.hidden=true;selLead.style.display='none';return}
  $('cAsm').innerHTML=`<b>${pcode[p.id]}</b>${ASMN[p.asm]}`;$('cName').textContent=p.name;$('cDesc').textContent=p.desc;$('cSpec').textContent=p.spec;
  $('cIso').setAttribute('aria-pressed',iso===p.asm);$('cIso').textContent=iso===p.asm?'Show the whole engine':'Isolate '+ASMN[p.asm].toLowerCase();
  $('card').hidden=false;selLab.textContent=pcode[p.id]+' '+p.name;
}
let catalystView=false,catReturn=null;
function inspectCatalyst(on){
  if(catalystView===on)return;
  catalystView=on;
  ren.localClippingEnabled=on;
  for(const [k,m] of Object.entries(P.coll.mats)){
    if(!A.catalyst.shell(k))continue;
    m.clippingPlanes=on?A.catalyst.cut:null;
    m.clipIntersection=on;
    m.clipShadows=on;
    m.needsUpdate=true;
  }
  if(on){
    catReturn={y:ct.y,p:ct.p,z:ct.z,pan:ct.pan.clone()};
    view(0);
    ct.y=3.87;ct.p=.19;
  }else{
    Object.assign(ct,catReturn);catReturn=null;
  }
  $('catView').setAttribute('aria-pressed',on);
  $('catView').title=on?'Restore the exhaust assembly':'Inspect the catalytic converter in section';
  select(null);fitBox();
}
$('catView').onclick=()=>inspectCatalyst(!catalystView);
function setIso(a){
  orbit.cancel();
  if(catalystView)inspectCatalyst(false);
  if(a&&section.active)cutaway(0);
  if(iso==='exh'&&a!=='exh'&&exReturn){
    Object.assign(ct,exReturn);exReturn=null;
  }
  if(a&&eT&&!parts.some(p=>p.asm===a&&p.g.visible)){
    setTear(0);e=0;
  }
  if(a==='exh'&&iso!=='exh'){
    if(eT)setTear(0);
    e=0;
    exReturn={y:ct.y,p:ct.p,z:ct.z,pan:ct.pan.clone()};
    view(4);
  }
  iso=a||null;air.clear();hov=null;
  if(sel&&iso&&P[sel].asm!==iso)select(null);else select(sel);
  stage.classList.toggle('exhaust',iso==='exh');
  $('catView').hidden=$('shields').hidden=iso!=='exh';$('showHoses').hidden=!!iso&&iso!=='oil';
  $('exView').setAttribute('aria-pressed',iso==='exh');
  $('exView').textContent=iso==='exh'?'Whole engine':'Exhaust';
  $('exView').title=iso==='exh'?'Return to the assembled engine':'Inspect the front exhaust from underneath';
  for(const p of parts)ptBtn[p.id].classList.toggle('off',!!iso&&p.asm!==iso);
  for(const k in asBtn)asBtn[k].setAttribute('aria-pressed',k===iso);
  lastIn=performance.now();
  layout();fitBox();
}
function accessories(id,on){
  if(id==='radiator'){hoses=on;$('showHoses').setAttribute('aria-pressed',on)}
  if(id==='heatShields'){shield=on;$('shields').setAttribute('aria-pressed',on)}
  if(!on&&sel===id)select(null);
}
$('showHoses').onclick=()=>accessories('radiator',!hoses);
$('shields').onclick=()=>accessories('heatShields',!shield);
$('exView').onclick=()=>{select(null);setIso(iso==='exh'?null:'exh')};
function enlarge(on){
  instruments.close();
  if(mixer.open)closeMixer();
  expanded=on;stage.classList.toggle('expanded',on);
  $('expand').setAttribute('aria-expanded',on);
  $('expand').title=on?'Return to controls':'Enlarge the model';
  $('expand').querySelector('span').textContent=on?'Close':'Enlarge';
  size();fitBox();
}
$('expand').onclick=()=>enlarge(!expanded);
$('list').addEventListener('click',ev=>{const b=ev.target.closest('.pt');if(!b)return;const id=b.dataset.id;
  if(!section.includes(P[id]))cutaway(0);
  if(iso&&P[id].asm!==iso)setIso(null);accessories(id,true);select(sel===id?null:id)});
$('asms').addEventListener('click',ev=>{const b=ev.target.closest('.as');if(b)setIso(iso===b.dataset.a?null:b.dataset.a)});
$('asms').addEventListener('pointerover',ev=>{const b=ev.target.closest('.as');const a=b?b.dataset.a:null;if(a!==hovA){hovA=a;paint()}});
$('asms').addEventListener('pointerleave',()=>{if(hovA){hovA=null;paint()}});
$('cX').onclick=()=>select(null);
$('cIso').onclick=()=>{const p=P[sel];if(p)setIso(iso===p.asm?null:p.asm)};

/* ---------- opacity: teardown fade, see-through casings, airflow veils, isolate ---------- */
const rotating=new Set(['crank','rods','pistons','fly']);
const chamber=new Set(['valR','valL','plugs']);
function layout(){
  for(const p of parts){
    // In a live cutaway the journals, pins and flywheel stay connected.
    // Service still separates the individual pieces for hand inspection.
    const u=!service&&rotating.has(p.id)?0:ease(clamp(e-(p.layer-1),0,1)),d=p.dir;
    p.g.position.set((d[3]||0)*u,d[1]*u,d[2]*u);
    p.h['1'].position.x=d[0]*u;p.h['-1'].position.x=-d[0]*u;
    let o=keep||(!service&&chamber.has(p.id))?1:1-clamp((e-p.layer)/.6,0,1);
    if(iso&&p.asm!==iso)o=xray?Math.min(o,.06):0;
    if(!section.includes(p)||(!hoses&&p.id==='radiator')||(!shield&&p.id==='heatShields'))o=0;
    if(xray&&!section.active&&p.casing)o*=p.id===sel?.42:.13;
    if(airOn&&!catalystView&&S.rpm>30&&!service&&p.veil&&e<.05)o*=.5;
    const tr=o<.995,single=tr&&!xray&&e>p.layer;
    if(o===p.op&&single===p.single)continue;
    for(const n in p.mats){
      const m=p.mats[n];
      // Both faces can fade together. Avoid two draws and two new shader
      // variants per material while keeping the separate X-ray passes.
      m.forceSinglePass=single;
      m.transparent=tr;m.blending=tr?T.NormalBlending:T.NoBlending;
      m.opacity=o;m.depthWrite=o>.55;
    }
    p.g.visible=o>.01;
    if(((p.op??1)>.5)!==(o>.5))for(const m of p.meshes)m.castShadow=o>.5;
    p.op=o;p.single=single;
  }
}
function fitBox(){
  if(section.active){section.fit(fitT,W,H);return}
  const b=new T.Box3(),tb=new T.Box3(),off=new T.Vector3();
  const fade=keep?0:ease(clamp((e-Math.floor(e))/.6,0,1));
  const retained=fade>0&&fade<1&&e>1?new T.Box3():null;
  for(const p of parts){if(!p.g.visible)continue;
    for(const k in p.box){
      off.copy(p.g.position);off.x+=p.h[k].position.x;
      tb.copy(p.box[k]).translate(off);b.union(tb);
      if(retained&&(p.layer>e||(!service&&chamber.has(p.id))))retained.union(tb);
    }
  }
  if(b.isEmpty())return;
  // Give the outgoing layer progressively less influence on framing.
  // Travelling backwards along the range produces the same camera path.
  if(retained&&!retained.isEmpty()){
    b.min.lerp(retained.min,fade);b.max.lerp(retained.max,fade);
  }
  b.getCenter(fitT.c);fitT.r=Math.max(10,b.getSize(off).length()/2);fitT.y=Math.min(-17.8,b.min.y-.8);
  // A near-side spring projects beyond the static bounds on narrow phones.
  if(!service&&!iso&&!keep&&W<H)fitT.r*=1+.1*ease(clamp(e-6.6,0,1))*clamp((1-W/H)*6,0,1);
  // Reserve room for the controls while keeping shallow assemblies large in frame.
  if(catalystView){
    fitT.c.copy(A.catalyst.center).add(new T.Vector3(0,1.3,0));
    fitT.r=Math.max(17.6*H/W,14.8)*Math.min(W/H,1);
    return;
  }
  if(iso==='exh'&&!xray){fitExhaust();return}
  if(!showLab&&e<.6&&!iso){
    const center=off.copy(fitT.c),radius=fitT.r;
    const ar=W/H,u=Math.abs(Math.sin(cv.y)),v=Math.abs(Math.sin(cv.p));
    const width=46-5*u,height=35+7*v+4*u*v;
    fitT.r=Math.max(width/ar,height*(expanded?1.03:1.12))*Math.min(ar,1)/.9;
    fitT.c.set(0,-2.1,-2);
    if(ar<1.5)fitSides(ar);
    // Leave room above the lower inspection toolbar on a short Drive stage.
    if(S.mode==='drive'&&!expanded&&H<400){
      const short=clamp((400-H)/98,0,1);
      fitT.r*=1+.105*short;
      fitT.c.y-=3.2*short;
    }
    const weight=ease(e/.6);
    fitT.c.lerp(center,weight);fitT.r+=(radius-fitT.r)*weight;
  }
}

/* ---------- engine mode and the bench ---------- */
let service=false,handPlay=false,handBase=0,engineRevs=0,visualTime=0;
let currentSpark=0, lastCycleBurn=false, lastCycleStop=false;
const sparkUntil=[0,0,0,0,0], sparkAt=[0,-Infinity,-Infinity,-Infinity,-Infinity];
const motionAngle=()=>th/D;
const cycleAngle=a=>((a%720)+720)%720;
function targetRPM(r){
  S.targetRPM=clamp(Math.round(r/50)*50,1200,6400);
  $('target').value=S.targetRPM;
  $('targetValue').textContent=fmt(S.targetRPM)+' rpm';
  $('ratedT').setAttribute('aria-pressed',S.targetRPM===4200);
  $('ratedP').setAttribute('aria-pressed',S.targetRPM===6200);
}
function rotateHand(v){
  handPlay=!!v;
  $('handPlay').textContent=handPlay?'Stop':'Rotate';
  $('handPlay').setAttribute('aria-pressed',handPlay);
}
function handTurn(deg){
  if(!service)return;
  th=(handBase+deg)*D;
  S.angle=handBase+deg;
  $('hand').value=Math.round(deg);
  $('handValue').textContent=Math.round(deg)+'° / 720°';
}
function stepHand(delta){
  // Keep absolute angle continuous across 720° for pulleys and chain links.
  const deg=motionAngle()-handBase+delta;
  handBase+=Math.floor(deg/720)*720;
  handTurn(cycleAngle(deg));
}
// Changing the cylinder changes the zero of the hand dial, never the shaft position.
function rebaseHand(){
  const fire=section.c?.fire||0,phase=motionAngle()-fire;
  handBase=fire+Math.floor(phase/720)*720;
  handTurn(cycleAngle(phase));
}
function changeMode(mode){
  finishSoak();
  const wasService=service,enter=mode==='service';
  if(paused)setPause(false);
  service=enter;
  driveClutchKey=driveBrakeKey=false;
  document.body.dataset.mode=mode;
  releaseRev();
  driver.mode(mode==='drive');
  rotateHand(false);
  if(enter){
    pendingTurn=0;S.halt();quiet=true;
    S.angle=motionAngle();
    rebaseHand();
    FBSound.reset();air.clear();
    currentSpark=0;sparkUntil.fill(0);sparkAt.fill(-Infinity);
    key2=pedKey=sKey=false;pedPid=stPid=null;pedV=0;pv=0;
    $('slow').checked=slow=false;$('slowB').setAttribute('aria-pressed',false);
  }else{
    S.selectMode(mode);
    if(wasService){S.halt();S.angle=motionAngle();air.clear()}
    // Changing benches releases the pedal so removing the brake cannot cause a sudden flare.
    pedV=0;key2=pedKey=false;pedPid=null;
  }
  flashT=0;stShown='';last=0;lastPC=-Infinity;lastSV=-Infinity;lastUI=-Infinity;
  const dyno=mode==='dyno';
  for(const m of ['free','dyno','drive','service'])$(m).setAttribute('aria-pressed',mode===m);
  $('serviceTools').hidden=!service;
  $('dynoTools').hidden=!dyno;
  $('loadMode').textContent=service?'Stopped':dyno?'Dyno':mode==='drive'?'Drive':'Free rev';
  $('presetLabel').textContent=dyno?'Dyno pulls':'RPM presets';
  $('presetHelp').textContent=dyno?'Full pedal':'Warm RPM';
  $('pedal').setAttribute('aria-disabled',service);
  $('pedal').tabIndex=service?-1:0;
  for(const id of ['hold','slow','slowB','pause'])$(id).disabled=service;
  PRE.forEach((b,i)=>{
    b.disabled=service;
    if(i===3){b.dataset.r=dyno?'6200':'6500';b.querySelector('b').textContent=dyno?'Peak':'Limit';b.querySelector('span').textContent=b.dataset.r}
  });
  syncLiveView();setHold(0);targetRPM(S.targetRPM);sndPause();
}
for(const m of ['free','dyno','drive','service'])$(m).onclick=()=>{
  if(service?m==='service':S.mode===m)return;
  cutReturn=null;changeMode(m);
};
$('target').oninput=ev=>{targetRPM(+ev.target.value);setHold(hold)};
$('fullPull').onclick=()=>{
  setHold(hold===1?0:1);
  if(hold&&S.st==='off')flash('Hold Start to crank');
};
$('ratedT').onclick=()=>{targetRPM(4200);setHold(hold)};
$('ratedP').onclick=()=>{targetRPM(6200);setHold(hold)};
$('hand').oninput=ev=>{rotateHand(false);handTurn(+ev.target.value)};
$('handBack').onclick=()=>{rotateHand(false);stepHand(-15)};
$('handNext').onclick=()=>{rotateHand(false);stepHand(15)};
$('handPlay').onclick=()=>rotateHand(!handPlay);

/* ---------- sound ---------- */
const gesture=()=>{if(sndOn&&!paused&&!service&&(S.st!=='off'||!S.parked())){FBSound.init();$('sndHint').hidden=true}};
addEventListener('pointerdown',gesture,true);addEventListener('keydown',gesture,true);
$('sndHint').onclick=gesture;
let quiet=true;
const clock=FBPerformance.engineClock(advance);
let pendingTurn=0;
function sndPause(){
  const asleep=document.hidden||paused||service||quiet;
  clock.active(!asleep);
  FBSound.pause(asleep);
}
function postEngine(initial=false){
  const packet=FBAudioPacket(S,mix);
  packet.rumble=+rumble;
  packet.live=true;
  if(initial)packet.events=[];
  FBSound.set(packet);
}
function advance(elapsed,now){
  const before=S.angle,wasRunning=S.st==='run';
  S.step(elapsed);
  if(elapsed>=1/FBSim.HZ||S.mode!=='drive')roadChanged=false;
  const moving=!S.parked();
  if(moving&&quiet){quiet=false;sndPause();gesture()}
  const delta=S.angle-before;
  engineRevs+=delta/360;
  pendingTurn+=delta;
  // Capture every crossing while multiple sound packets may precede a draw.
  if(!slow)for(const event of S.events){
    if(event.type!=='spark'||!event.burn)continue;
    currentSpark=event.cyl;
    sparkAt[event.cyl]=event.angle;
    sparkUntil[event.cyl]=event.time+.009;
  }
  if(S.st!=='off'||S.rpm>0||moving)lastSpin=now;
  // Drain the exhaust and starter before suspending both clocks.
  if(!quiet&&S.st==='off'&&!S.rpm&&now-lastSpin>850){quiet=true;sndPause()}
  if(!quiet)postEngine();
  if(wasRunning&&S.drive.stalled){key2=false;setHold(0)}
}
document.addEventListener('visibilitychange',()=>{
  finishSoak();
  if(document.hidden){releaseKeys();orbit.cancel()}
  last=0;
  frames.hide(document.hidden);
  if(!document.hidden)sceneChange();
  sndPause();
});

/* The dock leaves throttle, starter and brake controls live while auditioning.
   Narrow screens and the enlarged 3D view use a native modal dialog. */
const mixer=$('soundMixer'),dockMix=matchMedia('(min-width:1101px)');
const rightPanel=document.querySelector('.right'),mixButtons=[$('mixOpen'),$('stageMixer')];
const mix={view:0,vol:.8,mechMix:1,intakeMix:1,exhaustMix:1};
const places=[
  ['mixBay','Bay',64,106,'Listen up close to the valve gear, starter and intake.'],
  ['mixCabin','Cabin',240,46,'Hear the engine through the firewall and cabin.'],
  ['mixPipe','Tailpipe',463,140,'Listen behind the car to the pulses leaving the muffler.']
];
let solo=null;
const mixSources=[['mechMix','Engine'],['intakeMix','Intake'],['exhaustMix','Exhaust']].map(([key,name])=>{
  const band=document.createElement('div');band.className='mixBand';
  band.innerHTML=`<label for="${key}">${name}</label><output for="${key}">100%</output>
    <button class="btn solo" aria-label="Solo ${name.toLowerCase()}" aria-pressed="false">Solo</button>
    <button class="btn mute" aria-label="Mute ${name.toLowerCase()}" aria-pressed="false">Mute</button>
    <input type="range" id="${key}" min="0" max="100" value="100">`;
  $('mixSources').append(band);
  const channel={key,band,input:$(key),muted:false,solo:band.querySelector('.solo'),mute:band.querySelector('.mute')};
  channel.input.oninput=syncMix;
  channel.solo.onclick=()=>{
    solo=solo===channel?null:channel;
    if(solo)channel.muted=false;
    syncMix();
  };
  channel.mute.onclick=()=>{
    if(solo===channel)solo=null;
    channel.muted=!channel.muted;
    syncMix();
  };
  return channel;
});
function sliderLevel(input){
  const label=input.value+'%';
  input.parentElement.querySelector('output').value=label;
  input.setAttribute('aria-valuetext',label);
  return input.valueAsNumber/100;
}
function syncMix(){
  mix.vol=sliderLevel($('mixVol'));
  for(const channel of mixSources){
    const level=sliderLevel(channel.input);
    const silent=channel.muted||(solo!==null&&solo!==channel);
    mix[channel.key]=silent?0:level;
    channel.solo.setAttribute('aria-pressed',solo===channel);
    channel.mute.setAttribute('aria-pressed',channel.muted);
    channel.band.classList.toggle('quiet',silent);
  }
  $('mixMute').setAttribute('aria-pressed',!sndOn);
  $('mixRumble').checked=$('rumble').checked=rumble;
  mixStatus();
}
function mixPosition(i){
  mix.view=i;
  places.forEach(([id],n)=>$(id).setAttribute('aria-pressed',i===n));
  const [,,x,y,description]=places[i];
  $('mixMarker').setAttribute('transform',`translate(${x} ${y})`);
  $('mixDetail').textContent=description;
  mixStatus();
}
function audible(){return sndOn&&mix.vol>0&&(mix.mechMix>0||mix.intakeMix>0||mix.exhaustMix>0)}
function mixStatus(){
  const muted=!audible(),short=service?'Service':paused?'Paused':muted?'Muted':solo?'Solo':places[mix.view][1];
  if($('sndSt').textContent!==short)$('sndSt').textContent=short;
  if(!mixer.open)return;
  const state=service?'Service':paused?'Paused':muted?'Muted':S.st==='crank'?'Cranking':
    S.rpm>5?fmt(S.rpm)+' rpm':!S.parked()?'Coasting':'Stopped';
  if($('mixState').textContent!==state)$('mixState').textContent=state;
}
function setSound(on){
  sndOn=$('snd').checked=on;
  if(on)gesture();
  FBSound.mute(on);syncMix();
}
function mixVisibility(){
  rightPanel.inert=mixer.open&&mixer.classList.contains('docked');
  for(const b of mixButtons)b.setAttribute('aria-expanded',mixer.open);
}
function closeMixer(){mixer.close();mixVisibility()}
function openMixer(){
  instruments.close();
  if(mixer.open){closeMixer();return}
  const dock=dockMix.matches&&!expanded;
  mixer.classList.toggle('docked',dock);
  if(dock)mixer.show();else mixer.showModal();
  mixVisibility();mixStatus();
}
for(const b of mixButtons)b.onclick=openMixer;
$('mixClose').onclick=$('mixDone').onclick=closeMixer;
mixer.addEventListener('close',mixVisibility);
dockMix.addEventListener('change',()=>{if(mixer.open)closeMixer()});
places.forEach(([id],i)=>$(id).onclick=()=>mixPosition(i));
$('mixVol').oninput=syncMix;
$('mixMute').onclick=()=>setSound(!sndOn);
$('snd').onchange=ev=>setSound(ev.target.checked);
$('mixRumble').onchange=$('rumble').onchange=ev=>{rumble=ev.target.checked;syncMix()};
function resetMix(){
  // Preserve master mute, including when restoring the default levels.
  solo=null;rumble=false;$('mixVol').value=80;
  for(const c of mixSources){c.muted=false;c.input.value=100}
  mixPosition(0);syncMix();
}
$('mixReset').onclick=resetMix;
$('snd').checked=sndOn;
resetMix();

/* ---------- throttle: hold slider, pedal and keys combine; the highest wins ---------- */
const liveRev=$('liveRev'),liveStart=$('liveStart'),liveSlow=$('liveSlow');
let revPointer=null,revY=0,revValue=0;
function throttleInput(){return service?0:Math.max(hold,pedV,revValue,key2?1:0)}
function releaseRev(){
  if(revPointer===null)return;
  revPointer=null;revValue=0;liveRev.setAttribute('aria-pressed',false);applyThr();
}
function pressRev(id,y){
  if(service||paused||!eT||revPointer!==null||S.st!=='run')return;
  revPointer=id;revY=y;revValue=1;liveRev.setAttribute('aria-pressed',true);applyThr();
}
liveRev.addEventListener('pointerdown',ev=>{
  if(ev.button)return;
  ev.preventDefault();pressRev(ev.pointerId,ev.clientY);
  if(revPointer===ev.pointerId)liveRev.setPointerCapture(ev.pointerId);
});
liveRev.addEventListener('pointermove',ev=>{
  if(ev.pointerId!==revPointer)return;
  revValue=clamp(1-(revY-ev.clientY)/110,0,1);applyThr();
});
for(const name of ['pointerup','pointercancel','lostpointercapture']){
  liveRev.addEventListener(name,ev=>{if(ev.pointerId===revPointer)releaseRev()});
}
liveRev.addEventListener('contextmenu',ev=>ev.preventDefault());
for(const name of ['keydown','keyup'])liveRev.addEventListener(name,ev=>{
  if(ev.key!=='Enter'&&ev.key!==' ')return;
  ev.preventDefault();ev.stopPropagation();
  if(ev.type==='keydown'){if(!ev.repeat)pressRev(ev.key,0)}
  else if(revPointer===ev.key)releaseRev();
});
liveRev.addEventListener('blur',releaseRev);
function applyThr(){
  const v=throttleInput();
  if(S.thr!==v){clock.flush();S.thr=v;frames.wake()}
  $('oThr').textContent=Math.round(v*100);$('thrBar').style.width=(v*100).toFixed(1)+'%';$('pedal').setAttribute('aria-valuenow',Math.round(v*100));
}
const PRE=[...document.querySelectorAll('#pre button')];
function setHold(v,sliding=false){
  if(sliding)frames.wake();else invalidate();
  hold=service?0:clamp(v,0,1);
  const full=$('fullPull'),fullText=hold===1?'Release':'Full pull';
  if(full.textContent!==fullText){full.setAttribute('aria-pressed',hold===1);full.textContent=fullText}
  if(!sliding)$('hold').value=Math.round(hold*100);
  $('oHold').textContent=Math.round(hold*100)+' %';
  for(const b of PRE){
    const r=+b.dataset.r;
    const match=r===740?hold===0:S.mode==='dyno'?S.targetRPM===r&&hold===1:Math.abs(FBSim.throttleForRPM(r)-hold)<.005;
    if(b.getAttribute('aria-pressed')!==String(!service&&match))b.setAttribute('aria-pressed',!service&&match);
  }
  applyThr();
}
$('hold').addEventListener('input',()=>setHold($('hold').value/100,true));
$('pre').onclick=ev=>{
  const b=ev.target.closest('button');if(!b||service)return;
  const r=+b.dataset.r;
  if(S.mode==='dyno'&&r>740){targetRPM(r);setHold(1)}
  else setHold(FBSim.throttleForRPM(r));
  if(S.st==='off')flash('Hold Start to crank');
};
const ped=$('pedal');let pedPid=null,pedY=0,pedKey=false;
ped.addEventListener('pointerdown',ev=>{if(service||ev.button)return;ev.preventDefault();ped.setPointerCapture(ev.pointerId);pedPid=ev.pointerId;pedY=ev.clientY;pedV=1;applyThr()});
ped.addEventListener('pointermove',ev=>{if(ev.pointerId!==pedPid)return;pedV=clamp(1-(pedY-ev.clientY)/110,0,1);applyThr()});
const pedUp=ev=>{if(ev.pointerId!==pedPid)return;pedPid=null;pedV=0;applyThr()};
['pointerup','pointercancel','lostpointercapture'].forEach(n=>ped.addEventListener(n,pedUp));
ped.addEventListener('keydown',ev=>{
  if(ev.key==='Enter'){ev.preventDefault();if(!pedKey){pedKey=true;pedV=1;applyThr()}}
  else if(ev.key==='ArrowUp'||ev.key==='ArrowRight'){ev.preventDefault();setHold(hold+.05)}
  else if(ev.key==='ArrowDown'||ev.key==='ArrowLeft'){ev.preventDefault();setHold(hold-.05)}});
ped.addEventListener('keyup',ev=>{if(ev.key==='Enter'&&pedKey){pedKey=false;pedV=0;applyThr()}});

/* ---------- start: press and hold to crank; let go before it catches and it stays off ---------- */
const stB=$('start');let stPid=null,stKey=false,flashT=0;
function flash(t){setTimeout(invalidate,2850);const h=$('stHint');h.textContent=t;h.classList.add('warn');flashT=performance.now()+2800}
function crankBegin(){
  if(service||S.rpm>5)return false;
  if(paused)setPause(false);
  if(S.st!=='off')return false;
  finishSoak();flashT=0;
  last=performance.now()/1000;
  if(!S.start()){driver.hint('Press the clutch fully before starting.');return false}
  quiet=false;lastSpin=performance.now();sndPause();
  // Give the panel and sound path the starter edge before the next GPU draw.
  updateStarter(lastSpin);postEngine(true);gesture();sceneChange();return true;
}
function crankEnd(){if(S.st==='crank'){S.stop();flash('Hold until the engine starts');driver.hint('Hold Start until the engine catches.')}}
function stopEngine(){releaseRev();if(paused)setPause(false);S.stop();setHold(0);flashT=0}
ped.addEventListener('contextmenu',ev=>ev.preventDefault());
for(const button of [stB,liveStart]){
  button.addEventListener('pointerdown',ev=>{if(ev.button)return;ev.preventDefault();
    if(S.st==='off'){button.setPointerCapture(ev.pointerId);stPid=ev.pointerId;crankBegin()}else stopEngine()});
  const stUp=ev=>{if(ev.pointerId!==stPid)return;stPid=null;crankEnd()};
  ['pointerup','pointercancel','lostpointercapture'].forEach(n=>button.addEventListener(n,stUp));
  button.addEventListener('contextmenu',ev=>ev.preventDefault());
  button.addEventListener('keydown',ev=>{if(ev.key!=='Enter'&&ev.key!==' ')return;ev.preventDefault();ev.stopPropagation();if(ev.repeat)return;
    if(S.st==='off'){stKey=true;crankBegin()}else stopEngine()});
  button.addEventListener('keyup',ev=>{if(ev.key!=='Enter'&&ev.key!==' ')return;ev.preventDefault();ev.stopPropagation();if(stKey){stKey=false;crankEnd()}});
}

let driveClutchKey=false,driveBrakeKey=false,savedBrake=0,roadChanged=false;
function selectGear(gear){
  if(!S.shift(gear))driver.hint(S.drive.reason);
  invalidate();
}
const driver=FBDriver.create({
  s:S,onShift:selectGear,
  onClutch(value,ease){driveClutchKey=false;S.clutch(value,ease);invalidate()},
  onBrake(value){driveBrakeKey=false;S.drive.brakePedal=value;invalidate()},
  onThrottle:setHold,
  onOptions(options){
    finishSoak();
    S.configureDrive(options);
    roadChanged=true;invalidate();
  },
  onRoad(grade,payload){
    finishSoak();
    roadChanged=true;
    S.configureDrive({grade,payload});
    invalidate();
  },
  onReset(){
    finishSoak();
    driveClutchKey=driveBrakeKey=key2=false;
    S.resetDrive();setHold(0);driver.mode(true);
    sceneChange();
  }
});

const instruments=FBInstruments.create({
  s:S,
  onReset(kind,ambient){
    finishSoak();
    if(!S.resetThermal(kind,ambient))return;
    FBSound.reset();quiet=true;sndPause();air.clear();
    driveClutchKey=driveBrakeKey=key2=pedKey=false;pedPid=null;pedV=0;flashT=0;
    setHold(0);invalidate();
  },
  onCool(){finishSoak();S.cool(600);invalidate()},
  onLoad(value){S.thermal.accessory=value;invalidate()},
  onOpen(){if(mixer.open)closeMixer()},
  onCrank(){if(S.st==='off')crankBegin();else if(S.st==='run')stopEngine()},
  onRelease:crankEnd
});

/* ---------- teardown, views, toggles ---------- */
const tearEl=$('tear'),tearPercent=$('oTear').firstElementChild,tearCaption=$('oTear').lastElementChild;
let scrubFrame=false,stepShown=-1,tearPointer=null;
tearEl.addEventListener('pointerdown',ev=>{tearPointer=ev.pointerId});
for(const name of ['pointerup','pointercancel','blur']){
  addEventListener(name,ev=>{
    if(ev.pointerId===tearPointer||ev.target===window)tearPointer=null;
  },true);
}
const liveLayers={5:'Camshafts and valve lift',6:'Heads and rockers off',8:'Crank, pistons and valves'};
const fireCells=[...$('liveOrder').children];
function syncLiveView(){
  const k=Math.ceil(eT),live=k>0&&!service;
  stage.classList.toggle('live',live);
  $('liveBar').hidden=!live;
  if(!live)releaseRev();
  liveSlow.setAttribute('aria-pressed',slow);
  const title=live&&liveLayers[k]||LAYERS[k-1];
  $('step').innerHTML=k?`<span>Step ${k} of ${NL}</span> · ${title}`:'Assembled · <span>press Explode or Next</span>';
}
function setTear(v,fromSlider=false){
  // Touch samples change the pose, not every panel and graph. Layout is
  // updated once per displayed sample and the change event commits the UI.
  if(fromSlider)frames.wake();else sceneChange();
  const target=clamp(v,0,NL);
  // Separation is purely visual. Only closing a section changes the phone layout.
  const top=fromSlider&&target&&section.active?tearEl.getBoundingClientRect().top:null;
  if(target&&section.active)cutaway(0);
  if(target&&iso)setIso(null);
  if(target&&!eT)air.clear();
  eT=target;
  if(!fromSlider)tearEl.value=eT.toFixed(2);
  // Direct manipulation takes over even halfway through a button animation.
  // The frame scheduler draws only the latest input in a burst.
  scrubFrame=fromSlider;
  if(fromSlider||reduce)e=eT;
  const k=Math.ceil(eT),percent=Math.round(eT/NL*100)+' %';
  if(tearPercent.textContent!==percent)tearPercent.textContent=percent;
  if(k!==stepShown){
    stepShown=k;
    tearCaption.textContent=k?`Step ${k} / ${NL}`:'Assembled';
    syncLiveView();
    $('explode').setAttribute('aria-pressed',!!k);$('exT').textContent=k?'Assemble':'Explode';
  }
  if($('prev').disabled!==(eT===0))$('prev').disabled=eT===0;
  if($('next').disabled!==(eT===NL))$('next').disabled=eT===NL;
  if(top!==null){
    if(top>=0&&top<innerHeight){
      const dy=tearEl.getBoundingClientRect().top-top;
      if(dy)window.scrollBy({top:dy,behavior:'instant'});
    }
    if(W!==stage.clientWidth||H!==stage.clientHeight)size();
  }
  lastIn=performance.now();
}
tearEl.addEventListener('input',()=>setTear(+tearEl.value,true));
const nextStep=()=>setTear(Math.floor(eT)+1),prevStep=()=>setTear(Math.ceil(eT)-1);
$('next').onclick=nextStep;$('prev').onclick=prevStep;$('explode').onclick=()=>setTear(eT?0:NL);
$('keep').onchange=ev=>{keep=ev.target.checked};
function view(i){orbit.cancel();invalidate();const v=V[i];ct.y=v.y;ct.p=v.p;ct.z=1;ct.pan.set(0,0,0);let d=ct.y-cv.y;d=((d+Math.PI)%TAU+TAU)%TAU-Math.PI;cv.y=ct.y-d;lastIn=performance.now()}
$('inspectViews').onclick=$('views').onclick=ev=>{const b=ev.target.closest('button');if(b)view(+b.dataset.v)};
$('xray').onchange=ev=>{if(section.active)cutaway(0);xray=ev.target.checked};
$('air').onchange=ev=>{airOn=ev.target.checked;if(!airOn)air.clear()};
$('turn').onchange=ev=>{turn=ev.target.checked};
$('labs').onchange=ev=>{showLab=ev.target.checked};
$('slow').onchange=ev=>{slow=ev.target.checked;sparkUntil.fill(0);sparkAt.fill(-Infinity);if(!slow)th=S.angle*D;$('slowB').setAttribute('aria-pressed',slow);liveSlow.setAttribute('aria-pressed',slow)};
liveSlow.onclick=$('slowB').onclick=()=>$('slow').click();
function setPause(v){if(service)return;finishSoak();sceneChange();last=0;paused=v;if(v)releaseRev();liveRev.disabled=v||S.st!=='run';$('pause').setAttribute('aria-pressed',v);$('paT').textContent=v?'Resume':'Pause';$('pause').setAttribute('aria-label',(v?'Resume':'Pause')+' (P)');sndPause()}
$('pause').onclick=()=>setPause(!paused);
let sKey=false;
let cutReturn=null,savedView=null;
function cutaway(n,detail='cycle'){
  orbit.cancel();
  const entering=n&&!section.active;
  if(!n&&!section.active)return;
  if(entering){
    if(eT)setTear(0);
    e=0;
    if(iso)setIso(null);
    cutOptions={showLab,airOn};
    showLab=$('labs').checked=!small;airOn=$('air').checked=!reduce;
    savedView={y:ct.y,p:ct.p,z:ct.z,pan:ct.pan.clone()};
    if(!service&&S.st==='off'&&S.rpm<1){
      cutReturn=S.mode;changeMode('service');
    }
  }
  air.clear();hov=null;select(null);
  section.set(n,detail);
  if(service)rebaseHand();
  stage.classList.toggle('section',!!n);
  $('cut').setAttribute('aria-pressed',!!n);
  $('cutText').textContent=n?'Exit cutaway':'Cutaway';
  $('cutTools').hidden=$('cutInfo').hidden=!n;
  for(const el of $('cutTools').querySelectorAll('button')){
    el.setAttribute('aria-pressed',el.dataset.cyl?+el.dataset.cyl===n:el.dataset.focus===detail);
  }
  for(const p of parts)ptBtn[p.id].classList.toggle('off',!section.includes(p));
  $('pressureTitle').textContent='Cyl '+section.n+' · bar';
  $('strokeTitle').textContent='Cylinder '+section.n+' stroke';
  $('pc').setAttribute('aria-label','Cylinder '+section.n+' pressure over one 720 degree cycle');
  if(n){
    ct.y=Math.PI-section.c.b*(detail==='cycle'?.13:.09);
    ct.p=detail==='cycle'?.105:.065;ct.z=1;ct.pan.set(0,0,0);
  }else{
    Object.assign(ct,savedView);
    showLab=$('labs').checked=cutOptions.showLab;airOn=$('air').checked=cutOptions.airOn;
    if(service&&cutReturn)changeMode(cutReturn);
    cutReturn=null;
  }
  lastIn=performance.now();lastUI=lastPD=-Infinity;
  // Snap across the bank stagger. Easing the camera across the crank can show an empty frame.
  size();layout();fitBox();fit.c.copy(fitT.c);fit.r=fitT.r;cv.t.copy(fit.c).add(ct.pan);
  cv.y=ct.y;cv.p=ct.p;cv.z=ct.z;
}
$('cut').onclick=()=>cutaway(section.active?0:1);
$('cutTools').onclick=ev=>{
  const b=ev.target.closest('button');if(!b)return;
  cutaway(+b.dataset.cyl||section.n,b.dataset.focus||section.focus);
};
addEventListener('keydown',ev=>{
  if(ev.defaultPrevented||ev.metaKey||ev.ctrlKey||ev.altKey||ev.target.matches('select'))return;
  if(instruments.open){
    if(ev.key==='Escape'){ev.preventDefault();instruments.close();return}
    const panel=$('thermalPanel');
    if(panel.contains(ev.target)||!panel.classList.contains('docked'))return;
  }
  if(mixer.open){
    if(ev.key==='Escape'){ev.preventDefault();closeMixer();return}
    if(mixer.contains(ev.target)||!mixer.classList.contains('docked'))return;
  }
  if(ev.key===' '&&ev.target.matches('button, input'))return;
  if(!service&&S.mode==='drive'){
    const key=ev.key.toLowerCase();
    // Physical digit codes also work with Shift held.
    const digit=/^(Digit|Numpad)[1-5]$/.test(ev.code)?Number(ev.code.slice(-1)):0;
    if(key==='shift'||key==='b'||key==='n'||key==='r'||digit){
      ev.preventDefault();
      if(!ev.repeat){
        if(key==='shift'){driveClutchKey=true;S.clutch(1)}
        else if(key==='b'){
          savedBrake=S.drive.brakePedal;driveBrakeKey=true;S.drive.brakePedal=1;
        }else selectGear(key==='r'?-1:digit);
      }
      return;
    }
  }
  if(service&&['w','s','p',' '].includes(ev.key.toLowerCase()))return;
  if(ev.key===' '||ev.key==='w'||ev.key==='W'){ev.preventDefault();if(!key2){key2=true;applyThr()}return}
  if(ev.repeat)return;
  if(ev.key==='e'||ev.key==='E')ev.shiftKey?prevStep():nextStep();
  else if(ev.key==='s'||ev.key==='S'){if(S.st==='off'){sKey=true;crankBegin()}else stopEngine()}
  else if(ev.key==='p'||ev.key==='P')setPause(!paused);
  else if(ev.key.toLowerCase()==='c')cutaway(section.active?0:1);
  else if(ev.key==='Escape'){if(sel)select(null);else if(section.active)cutaway(0);else if(catalystView)inspectCatalyst(false);else if(expanded)enlarge(false);else if(iso)setIso(null)}
  else if(ev.key>='1'&&ev.key<='5')view(+ev.key-1);
});
addEventListener('keyup',ev=>{
  if(ev.key==='Shift'&&driveClutchKey){driveClutchKey=false;S.clutch(0,true)}
  if(ev.key.toLowerCase()==='b'&&driveBrakeKey){driveBrakeKey=false;S.drive.brakePedal=savedBrake}
  if(key2&&(ev.key===' '||ev.key==='w'||ev.key==='W')){ev.preventDefault();key2=false;applyThr()}
  else if((ev.key==='s'||ev.key==='S')&&sKey){sKey=false;crankEnd()}});
function releaseKeys(){
  releaseRev();
  if(driveClutchKey){driveClutchKey=false;S.clutch(1)}
  if(driveBrakeKey){driveBrakeKey=false;S.drive.brakePedal=savedBrake}
  if(key2||pedKey||pedPid!==null){key2=pedKey=false;pedPid=null;pedV=0;applyThr()}
  if(sKey||stKey||stPid!==null){sKey=stKey=false;stPid=null;crankEnd()}
}
addEventListener('blur',releaseKeys);

/* ---------- camera input ---------- */
let lastHov=0;
const ray=new T.Raycaster(),mv=new T.Vector2();
function hit(ev){
  const r=canvas.getBoundingClientRect();mv.set((ev.clientX-r.left)/r.width*2-1,-(ev.clientY-r.top)/r.height*2+1);
  ray.setFromCamera(mv,cam);
  const hs=ray.intersectObjects(pick.filter(m=>m.visible&&m.userData.p.op>.08),false).filter(section.accepts)
    .filter(h=>!catalystView||!h.object.material.clipIntersection||A.catalyst.cut.some(plane=>plane.distanceToPoint(h.point)>=0));
  if(!hs.length)return null;
  const s=hs.find(h=>h.object.userData.p.op>.5)||hs[0];return s.object.userData.p.id;
}
function hoverPart(id){
  if(id===hov)return;
  hov=id;
  canvas.classList.toggle('hov',!!id);
  paint(true);
}
const orbit=FBOrbit.create({
  canvas,cam,cv,ct,fit,reduce,
  wake(now){
    lastIn=now;
    // The hovered mesh may have moved away from the pointer. Leave an
    // explicit selection alone and resume picking on the next mouse move.
    hoverPart(null);
    frames.wake();
  },
  tap(ev){
    const h=hit(ev);
    if(h&&iso&&P[h].asm!==iso)return;
    select(h&&h===sel?null:h);
  },
  hover(ev){
    if(ev.timeStamp-lastHov<90)return;
    lastHov=ev.timeStamp;
    hoverPart(hit(ev));
  }
});
canvas.addEventListener('pointerleave',()=>{
  if(!orbit.held)hoverPart(null);
});
addEventListener('blur',orbit.cancel);

/* ---------- sizing and quality ---------- */
let W=1,H=1,screenDpr=devicePixelRatio;
const carEl=$('car'),lamp=$('tailLamp'),rail=carEl.parentElement;
const vehicle=FBVehicle.create($('carBody'),$('carPlume'),reduce);
let locatorVisible=true,graphVisible=true,listVisible=true,lastLocator=-Infinity;
const frontWheel=$('wF'),rearWheel=$('wR');
// The photographed rims show at rest. In motion the disc and caliper remain
// behind the ten spinning spokes. Front and rear follow their own axle angles.
$('spokeSet').innerHTML=Array.from({length:10},(_,i)=>
  `<g transform="rotate(${i*36})"><path d="M-11-100L-8-32L-14-9H14L8-32L11-100Z"/>`+
  (i%2?'':'<circle cy="-23" r="4.1" fill="#a5a5a7"/>')+'</g>').join('');
function rollRim(axle,angle,rate){
  const turning=Math.abs(rate)>.1;
  axle.classList.toggle('turning',turning);
  if(!turning)return;
  const rim=axle.querySelector('.wheelRim');
  // With the nose right, positive travel is clockwise. Soften the
  // spokes near the temporal resolution limit to reduce strobing.
  rim.setAttribute('transform','rotate('+(angle/D%360).toFixed(2)+')');
  rim.style.opacity=clamp(1.15-Math.abs(rate)*.036,.23,1).toFixed(2);
}
function vehicleLocator(){
  const d=S.drive;
  vehicle.draw(S,paused,service,isDark());
  lamp.classList.toggle('lit',d.brake>.05||d.hillHold>0);
  if(reduce)return;
  rollRim(frontWheel,d.frontAngle,d.front);
  rollRim(rearWheel,d.rearAngle,d.rear);
}
function applyQuality(){
  const {ratio,shadows,post:effects}=perf.settings(W,H,devicePixelRatio);
  if(ren.shadowMap.enabled!==shadows){
    ren.shadowMap.enabled=key.castShadow=shadows;
    for(const p of parts)for(const mat of Object.values(p.mats))mat.needsUpdate=true;
  }
  low=!shadows;
  if(ren.getPixelRatio()!==ratio)ren.setPixelRatio(ratio);
  ren.setSize(W,H,false);
  if(effects&&post.ao){post.on=true;post.setSize(W,H,ratio)}
  else post.off();
  sceneChange();
}
function size(){
  if(W>480&&stage.clientWidth<=480){showLab=false;$('labs').checked=false}
  if(W!==stage.clientWidth)LB.forEach(l=>l.w=0);
  const resized=W!==stage.clientWidth||H!==stage.clientHeight||screenDpr!==devicePixelRatio;
  screenDpr=devicePixelRatio;
  W=Math.max(1,stage.clientWidth);H=Math.max(1,stage.clientHeight);
  cam.aspect=W/H;cam.updateProjectionMatrix();air.setScale(H*.9);leads.setAttribute('viewBox',`0 0 ${W} ${H}`);
  const cr=carEl.getBoundingClientRect(),sr=stage.getBoundingClientRect();carRes=cr.height&&cr.top>sr.top&&cr.bottom<=sr.bottom+1?sr.bottom-cr.top+8:0;
  if(resized)applyQuality();else invalidate();
  sizeP();fitBox();
}
desktop.addEventListener?.('change',invalidate);
const ro=new ResizeObserver(size);ro.observe(stage);ro.observe(carEl);
graphics.onchange=()=>{
  perf.select(graphics.value);
  try{localStorage.setItem('fb20-graphics',perf.mode)}catch{}
  applyQuality();
};
if('IntersectionObserver' in window){
  new IntersectionObserver(entries=>{
    onScreen=entries[entries.length-1].isIntersecting;
    if(onScreen)sceneChange();
    else renderState.textContent='Offscreen';
  }).observe(stage);
  // Phones place the locator below the pedals. It can be visible while
  // the main WebGL stage is off screen and no longer being rendered.
  new IntersectionObserver(entries=>{
    locatorVisible=entries[entries.length-1].isIntersecting;
    if(locatorVisible)invalidate();
  }).observe(carEl);
  // Phones often show the engine while the trace and parts list are several
  // screens away. Refresh their current state just before they scroll in.
  const panels=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(entry.target.id==='pc')graphVisible=entry.isIntersecting;
      else listVisible=entry.isIntersecting;
      if(entry.isIntersecting)invalidate();
    }
  },{rootMargin:'96px'});
  panels.observe($('pc'));panels.observe($('list'));
}

/* ---------- selected cylinder pressure, synchronized to its own firing TDC ---------- */
const pcv=$('pc'),pcx=pcv.getContext('2d');let pW=1,pH=1;
function sizeP(){const r=devicePixelRatio||1;pW=pcv.clientWidth;pH=pcv.clientHeight;pcv.width=Math.max(1,Math.round(pW*r));pcv.height=Math.max(1,Math.round(pH*r));pcx.setTransform(r,0,0,r,0,0)}
const trace=FBCycle.create(),PC=trace.p;
let pk=0,pkAt=0,imep=0,pMax=20,pBurn=false;
function pCompute(){
  const curve=trace.compute(S);
  pk=curve.peak;pkAt=curve.peakAt;imep=curve.imep;pBurn=curve.burn;
  lastCycleBurn=S.burn;lastCycleStop=curve.stopped;
  pMax=pk<=20?20:Math.ceil(pk/20)*20;
  const el=$('pPk');
  el.textContent=curve.stopped?(service?'Service':'Off'):pBurn?'Peak '+pk.toFixed(0):'No burn · '+pk.toFixed(0);
  el.title=curve.stopped?'No live pressure':('Peak '+pk.toFixed(1)+' bar at '+Math.abs(pkAt)+'° '+(pkAt>=0?'after':'before')+' TDC · IMEP '+imep.toFixed(1)+' bar');
}
function pDraw(a1){
  if(!tColor)tColor={ink:getComputedStyle(pcv).color,mute:getComputedStyle($('pPk')).color};
  const c=pcx,L=34,Rr=8,Tp=16,B=16,w=pW-L-Rr,h=pH-Tp-B,X=t=>L+(t+360)/720*w,Y=p=>Tp+(1-p/pMax)*h;
  c.clearRect(0,0,pW,pH);c.font='13px "IBM Plex Mono", ui-monospace, monospace';c.textBaseline='middle';
  c.strokeStyle=tColor.mute;c.globalAlpha=.35;c.lineWidth=1;c.setLineDash([2,3]);c.beginPath();
  for(const t of[-360,-180,0,180,360]){c.moveTo(Math.round(X(t))+.5,Tp);c.lineTo(Math.round(X(t))+.5,Tp+h)}
  c.moveTo(L,Math.round(Y(pMax/2))+.5);c.lineTo(L+w,Math.round(Y(pMax/2))+.5);c.stroke();c.setLineDash([]);c.globalAlpha=1;
  c.beginPath();c.moveTo(L,Tp+h+.5);c.lineTo(L+w,Tp+h+.5);c.stroke();
  c.fillStyle=tColor.mute;c.textAlign='right';c.fillText(pMax,L-6,Tp+4);c.fillText(pMax/2,L-6,Y(pMax/2));c.fillText('0',L-6,Tp+h);
  c.textAlign='center';const nm=['Intake','Compression','Power','Exhaust'];
  if(w>360)for(let q=0;q<4;q++)c.fillText(nm[q],X(-270+q*180),Tp-8);
  for(const [t,s] of [[-360,'TDC'],[-180,'BDC'],[0,'TDC'],[180,'BDC'],[360,'TDC']]){c.textAlign=t===-360?'left':t===360?'right':'center';c.fillText(s,X(t),pH-7)}
  if(lastCycleStop){
    c.fillStyle=tColor.mute;c.textAlign='center';
    c.fillText(service?'Ignition off':'Engine stopped',X(0),Tp+h*.42);
    return;
  }
  c.beginPath();for(let i=0;i<=720;i+=2){const x=X(i-360),y=Y(Math.min(PC[i],pMax));i?c.lineTo(x,y):c.moveTo(x,y)}
  if(pBurn){c.save();c.lineTo(X(360),Tp+h);c.lineTo(X(-360),Tp+h);c.closePath();c.fillStyle='rgba(255,79,31,.10)';c.fill();c.restore();
    c.beginPath();for(let i=0;i<=720;i+=2){const x=X(i-360),y=Y(Math.min(PC[i],pMax));i?c.lineTo(x,y):c.moveTo(x,y)}}
  c.strokeStyle=pBurn?'#ff4f1f':tColor.ink;c.lineWidth=1.6;if(!pBurn)c.setLineDash([5,4]);c.stroke();c.setLineDash([]);
  const t1=a1<360?a1:a1-720,i1=clamp(Math.round(t1+360),0,720),cx=X(t1),cy=Y(Math.min(PC[i1],pMax));
  c.strokeStyle=tColor.ink;c.globalAlpha=.55;c.lineWidth=1;c.beginPath();c.moveTo(cx,Tp);c.lineTo(cx,Tp+h);c.stroke();c.globalAlpha=1;
  c.fillStyle='#ff4f1f';c.beginPath();c.arc(cx,cy,4,0,TAU);c.fill();
}

/* ---------- labels with leader lines ---------- */
const v3=new T.Vector3(),cs=new T.Vector3();
function scr(v){v3.copy(v).project(cam);return v3.z<1&&v3.z>-1?[(v3.x+1)/2*W,(1-v3.y)/2*H]:null}
function anchorOf(p){return v3.copy(p.anchor).add(p.g.position).setX(p.anchor.x+p.g.position.x+p.h[p.anchorKey].position.x).applyMatrix4(ENG.matrix)}
function setLead(g,a,b){const l=g.firstChild,c=g.lastChild;l.setAttribute('x1',a[0]);l.setAttribute('y1',a[1]);l.setAttribute('x2',b[0]);l.setAttribute('y2',b[1]);c.setAttribute('cx',a[0]);c.setAttribute('cy',a[1])}
let hadLabels=true;
function labels(){
  const visible=!!(showLab||sel||section.active);
  if(!visible&&!hadLabels)return;
  hadLabels=visible;
  section.leaders($('cutLabels'),cam,W,H,showLab&&!sel&&cv.z>.8);
  if(section.active)return;
  /* callouts in two columns either side of the engine, each column sorted by height so leaders never cross */
  const c=scr(cs.copy(fit.c))||[W/2,H/2],rpx=fit.r/(camDist*Math.tan(cam.fov*D/2))*H/2*.98,cols=[[],[]];
  for(const L of LB){
    let p=null;
    if(showLab&&(!iso||iso===L.k)){const pref=P[ANCH[L.k]];p=pref&&pref.op>.3?pref:parts.find(q=>q.asm===L.k&&q.op>.3)}
    const a=p&&scr(anchorOf(p));
    if(!a){L.el.hidden=true;L.g.style.display='none';continue}
    L.el.hidden=false;L.g.style.display='';
    if(!L.w){L.w=L.el.offsetWidth;L.h=L.el.offsetHeight}
    cols[a[0]<c[0]?0:1].push({L,a,y:a[1]});
  }
  cols.forEach((col,side)=>{
    if(!col.length)return;
    col.sort((p,q)=>p.y-q.y);
    const gap=8,top=H>420?96:70,bot=H-12-(side?28:carRes);
    for(let i=1;i<col.length;i++)col[i].y=Math.max(col[i].y,col[i-1].y+(col[i-1].L.h+col[i].L.h)/2+gap);
    const over=col[col.length-1].y+col[col.length-1].L.h/2-bot;if(over>0)col.forEach(o=>o.y-=over);
    for(let i=0;i<col.length;i++)col[i].y=Math.max(col[i].y,i?col[i-1].y+(col[i-1].L.h+col[i].L.h)/2+gap:top+col[i].L.h/2);
    for(const o of col){
      const w=o.L.w,edge=side?Math.min(c[0]+rpx,W-w-14):Math.max(c[0]-rpx,w+14),x=side?edge+w/2:edge-w/2;
      o.L.el.style.transform=`translate(${Math.round(x)}px,${Math.round(o.y)}px) translate(-50%,-50%)`;
      setLead(o.L.g,o.a,[edge,o.y+o.L.h/2-.5]);
    }
  });
  const p=P[sel];
  if(p&&p.op>.04){const a=scr(anchorOf(p));
    if(a){selLab.hidden=false;selLead.style.display='';
      const w=selLab.offsetWidth,y=clamp(a[1]-56,40,H-20),x=clamp(a[0]+30,w/2+6,W-w/2-6);
      selLab.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-50%)`;setLead(selLead,a,[clamp(a[0],x-w/2,x+w/2),y+11]);return}}
  selLab.hidden=true;selLead.style.display='none';
}

/* ---------- live subsystem readouts (model-derived, approximate) ---------- */
const airGs=()=>S.thermal.air;
const oilBar=()=>S.thermal.oilBar;
const firing=()=>currentSpark||'–';
function sv(id){
  const r=S.rpm,on=r>30,lit=S.burn&&on;
  if((id==='rockR'||id==='rockL')&&(!service||eT<=4)){
    const items=A.valves[id==='rockR'?1:-1].items;
    const swing=Math.max(...items.map(i=>i.rockAngle))/D;
    return [swing.toFixed(1)+'° swing',swing>.01];
  }
  if(service){
    if(id!=='crank'&&eT>0&&eT>P[id].layer-1)return ['removed',0];
    if(id==='crank'||id==='fly')return [Math.round(ang[1])+'° crank',1];
    if(id==='valL'||id==='valR'){
      const b=id==='valR'?1:-1;
      return [(Math.max(...A.valves[b].items.map(it=>it.lift))*10).toFixed(1)+' mm lift',1]
    }
    return ['stopped',0];
  }
  switch(id){
    case 'crank':case 'fly':case 'damper':case 'csprk':return on?[fmt(r)+' rpm',1]:['stopped',0];
    case 'rods':return on?[Math.round(ang[1])+'° crank',1]:['stopped',0];
    case 'pistons':return on?[(r*.003).toFixed(1)+' m/s mean',1]:['stopped',0];
    case 'camL':case 'camR':return on?[fmt(r/2)+' rpm',1]:['stopped',0];
    case 'valL':case 'valR':{const n=id==='valR'?[1,3]:[2,4],l=Math.max(...n.map(k=>Math.max(lifts[k].in,lifts[k].ex)))*9;return on?['lift '+l.toFixed(1)+' mm',1]:['at rest',0]}
    case 'chains':return on?[(M.chainSpeed(r)).toFixed(1)+' m/s',1]:['stopped',0];
    case 'guides':return on?['≈ '+oilBar(r).toFixed(1)+' bar oil',1]:['no oil feed',0];
    case 'belt':return on?[(M.beltSpeed(r)).toFixed(1)+' m/s',1]:['stopped',0];
    case 'alt':return on?[fmt(r*A.alt.ratio)+' rpm',1]:['stopped',0];
    case 'pump':return on?[fmt(r*A.pump.ratio)+' rpm',1]:['stopped',0];
    case 'ac':return ['clutch open',0];
    case 'starter':return S.st==='crank'?['engaged',1]:['disengaged',0];
    case 'plenum':return [Math.round(S.map)+' kPa',S.st!=='off'?1:0];
    case 'throttle':return [Math.round(S.plate*100)+'% open',S.plate>.01?1:0];
    case 'runners':return on?['≈ '+airGs().toFixed(1)+' g/s air',1]:['no flow',0];
    case 'inj':return S.thermal.feed>0&&r>0?['≈ '+(S.thermal.feed/(r/30)/3.2*1000+.6).toFixed(1)+' ms pulse',1]:[S.st==='run'?'fuel cut':'off',0];
    case 'loom':return [S.st==='run'?'≈ 14.1 V':S.st==='crank'?'≈ 10.5 V':'≈ 12.5 V',S.st!=='off'?1:0];
    case 'plugs':return lit?['last cyl '+firing(),1]:['–',0];
    case 'coils':return lit?['last coil '+firing(),1]:['–',0];
    case 'headers':case 'coll':return on?['≈ '+(airGs()+S.thermal.feed).toFixed(1)+' g/s gas',1]:['no flow',0];
    case 'filter':return on?['≈ '+oilBar(r).toFixed(1)+' bar',1]:['0 bar',0];
    case 'pan':return [S.thermal.oil.toFixed(1)+' °C oil',on];
    case 'dip':return ['level ok',0];
    case 'hoses':return [S.thermal.coolant.toFixed(1)+' °C coolant',on];
    case 'radiator':return [hoses?'fitted':'hidden',0];
    case 'heatShields':return [shield?'fitted':'hidden',0];
    case 'oilSwitch':return [on&&oilBar(r)>.35?'open':'closed',0];
    case 'fillCap':return ['sealed',0];
    case 'ocv':return [on?'AVCS':'at rest',on];
    default:return ['fixed',0];
  }
}

/* ---------- frame ---------- */
const lifts={};CY.forEach(c=>{lifts[c.n]={in:0,ex:0}});
const dN=$('dN'),dV=$('dV'),dT=$('dT'),mN=$('mN'),mF=$('mF'),pP=$('pP'),pS=$('pS'),ring=$('ring');
let camDist=100,last=0,lastUI=0,lastSV=0,lastPC=0,lastPD=0,first=true,stShown='';
let lastGauges=-Infinity,lastSpin=0,framesDrawn=0,frameStart=0,frameCount=0;
let prevPose=NaN,prevTear=NaN,prevRoll=0,prevPitch=0,prevAngle=NaN,prevVeil=false;
// Schedule new frames for input only. Hover and drag invalidate the scene
// themselves so casual pointer movement over the dashboard costs no 3D work.
for(const name of ['pointerdown','pointerup','pointercancel','lostpointercapture','click','input','change','keydown','keyup','blur']){
  addEventListener(name,ev=>{
    if(ev.target===canvas||name==='input'&&(ev.target===tearEl||ev.target.id==='hold'))return;
    clock.flush();
    sceneChange();
  },{capture:true,passive:true});
}
// The stage observer handles actual layout changes. A viewport-height
// change alone (mobile browser chrome) needn't reallocate every target.
addEventListener('resize',()=>{if(screenDpr!==devicePixelRatio)size()});
addEventListener('pageshow',sceneChange);
canvas.addEventListener('webglcontextrestored',sceneChange);
function loop(now,waking){
  if(document.hidden){last=0;return false}
  if(waking)finishSoak(now);
  const t=now/1000,raw=last?Math.max(0,t-last):0,dt=Math.min(.05,raw);last=t;
  if(waking||!onScreen){frameStart=now;frameCount=0}
  const follow=orbit.step(now,raw);
  const scrub=scrubFrame;scrubFrame=false;
  const previous=motionAngle();
  if(!paused){
    visualTime+=raw;
    if(service){
      if(handPlay)stepHand(raw*90);
    }else{
      // Slow draws no longer gate the sound queue. Fill a missed timer
      // beat on busy browsers, using the same clock as the timer.
      if(clock.running)clock.flush(10);
      else advance(raw,now);
      th=(slow?previous+pendingTurn/40:S.angle)*D;
      pendingTurn=0;
    }
  }
  const stationary=paused||(service?!handPlay:S.st==='off'&&S.rpm===0&&quiet&&!roadChanged&&!S.rolling()&&Math.abs(S.thS-S.thr)<.0001&&Math.abs(S.roll)<1e-7&&Math.abs(S.pitch)<1e-7);
  // A short inspection gesture shouldn't switch shader sets or resize
  // the framebuffer mid-drag. Keep adapting during live engine motion.
  const cameraOnly=follow&&stationary&&!dirty&&!scrub&&e===eT;
  if(onScreen&&!waking&&!cameraOnly&&perf.observe(raw))applyQuality();
  const changed=dirty;dirty=false;
  if(!cameraOnly&&(changed||waking||now-lastGauges>=16||stShown==='crank'&&S.st!=='crank')){
    lastGauges=now;fastGauges(now);
  }
  const moving=e!==eT;
  if(moving){
    e+=(eT-e)*(1-Math.exp(-dt*3.2));if(Math.abs(eT-e)<.001)e=eT;
  }
  // Fix the engine in its rest frame for inspection. On the road it
  // responds to both crank reaction and longitudinal chassis acceleration.
  const fixed=reduce||section.active||iso||service||slow||xray;
  const response=fixed?0:1-.55*clamp(e,0,1);
  const roll=response*FBPerformance.mountRoll(S),pitch=response*S.pitch*1.5;
  if(roll!==prevRoll||pitch!==prevPitch){
    ENG.rotation.set(pitch,0,roll);
    ENG.updateMatrix();
    FBLook.fieldLevel.value.setFromMatrix4(ENG.matrix).transpose();
  }
  // Keep the real crank and ECU clock running even when no image is due.
  const veil=airOn&&S.rpm>30;
  const layoutChanged=changed||prevTear!==e||prevVeil!==veil;
  const poseChanged=layoutChanged||prevAngle!==th||roll!==prevRoll||pitch!==prevPitch||
    prevPose!==S.plate||A.starter.engagement>0||S.st==='crank';
  if(poseChanged){
    prevTear=e;prevAngle=th;prevRoll=roll;prevPitch=pitch;prevPose=S.plate;
    shadowDirty=true;
    if(layoutChanged){layout();prevVeil=veil}
    ang=M.update(th,{avcs:S.avcs,exAvcs:S.exAvcs,thr:S.plate,st:S.st,rpm:S.rpm,time:visualTime,
    service,tear:eT,camGap:Math.abs(P.camR.h['1'].position.x-P.valR.h['1'].position.x),crank:S.st==='crank'});
  }
  const ev=FBSim.valveEvents(S),visual=motionAngle();
  for(const c of CY){
    lifts[c.n].in=M.lift(ang[c.n],ev.inO,ev.inD)/.9;
    lifts[c.n].ex=M.lift(ang[c.n],ev.exO,ev.exD)/.9;
  }
  const flow=airOn&&!catalystView&&(section.active||!service)&&e<.05&&(!iso||iso==='ind'||iso==='exh');
  air.points.visible=flow;
  if(flow&&!section.active&&S.st==='off'&&S.rpm===0&&quiet){
    air.clear();
  }else if(flow&&section.active){
    air.sectionFlow(section.n,ang[section.n],lifts);
  }else if(flow&&!paused){
    // The valves can complete several strokes between renders. Integrate
    // their opening across the swept angle so no cylinder is starved by aliasing.
    const sweep=Math.max(0,visual-previous);
    const samples=clamp(Math.ceil(sweep/25),1,144);
    for(const c of CY){
      const v=lifts[c.n];
      let intake=0,exhaust=0;
      for(let i=0;i<samples;i++){
        const a=ang[c.n]-sweep*(i+.5)/samples;
        intake+=M.lift(a,ev.inO,ev.inD);exhaust+=M.lift(a,ev.exO,ev.exD);
      }
      v.meanIn=intake/(samples*.9);v.meanEx=exhaust/(samples*.9);
    }
    air.step(Math.min(raw,.25),{rpm:S.rpm,load:S.load,slow,iso,small:low,running:S.rpm>30,burn:S.burn},lifts);
  }
  if(!S.burn){
    currentSpark=0;sparkAt.fill(-Infinity);sparkUntil.fill(0);
  }else if(!paused&&slow){
    currentSpark=FBCycle.inspectionSpark(visual,S.adv,sparkAt);
  }
  for(const c of CY){
    const m=A.tips[c.n],age=visual-sparkAt[c.n];
    const on=S.burn&&(slow?age>=0&&age<8:S.time<sparkUntil[c.n]);
    if(on){m.emissive.setHex(0xffb030);m.emissiveIntensity=1.6;m.userData.f=1}
    else if(m.userData.f){m.userData.f=0;const k=sel==='plugs'?.3:hov==='plugs'?.16:0;m.emissive.setHex(k?0xff4f1f:0);m.emissiveIntensity=k}
  }
  const exposed=reduce?0:ease(clamp((e-6.8)/.8,0,1));
  flame.step(visual,sparkAt,S,(section.active||xray||exposed>0)&&!service&&!iso,section.c,exposed);
  if(eT&&!service)for(const cell of fireCells){
    const lit=!reduce&&currentSpark===+cell.textContent;
    if(cell.classList.contains('firing')!==lit)cell.classList.toggle('firing',lit);
  }
  const oldYaw=cv.y,oldPitch=cv.p;
  if(turn&&!section.active&&iso!=='exh'&&!reduce&&now-lastIn>3000&&!orbit.held){ct.y+=dt*.14;cv.y+=dt*.14}
  const rotate=follow||1-Math.exp(-dt*8),zoom=follow||1-Math.exp(-dt*10);
  cv.y+=(ct.y-cv.y)*rotate;cv.p+=(ct.p-cv.p)*rotate;cv.z+=(ct.z-cv.z)*zoom;
  const mini=!desktop.matches&&(!showLab||expanded),host=mini?stage:rail;
  if(carEl.parentElement!==host)host.append(carEl);
  const hideCar=!desktop.matches&&!!(section.active||iso||sel||service||cv.z<.91||xray||(mini&&S.st==='off'));
  if(carEl.hidden!==hideCar)carEl.hidden=hideCar;
  if(layoutChanged||moving||oldYaw!==cv.y||oldPitch!==cv.p)fitBox();
  // Fit the displayed orientation. A second eased centre/radius would
  // keep the camera drifting long after a finger has stopped moving.
  const kf=scrub||reduce||follow?1:1-Math.exp(-dt*3);
  if(follow)cv.t.sub(fit.c).add(fitT.c);
  fit.c.lerp(fitT.c,kf);fit.r+=(fitT.r-fit.r)*kf;fit.y+=(fitT.y-fit.y)*kf;
  FL.group.position.y=fit.y;
  cv.t.lerp(v3.copy(fit.c).add(ct.pan),scrub||reduce?1:zoom);
  const vf=cam.fov*D/2,hf=Math.atan(Math.tan(vf)*cam.aspect),dist=fit.r/Math.sin(Math.min(vf,hf))*.86*cv.z;camDist=dist;
  cam.position.set(cv.t.x+dist*Math.cos(cv.p)*Math.sin(cv.y),cv.t.y+dist*Math.sin(cv.p),cv.t.z+dist*Math.cos(cv.p)*Math.cos(cv.y));
  FL.group.visible=!section.active&&iso!=='exh'&&cam.position.y>FL.group.position.y+.3;
  cam.up.set(0,1,0);cam.lookAt(cv.t);cam.updateMatrixWorld();
  // Sleep between pointer moves to avoid alternating shading on slow drags.
  // Release wakes a full-quality draw. Keyboard input gets one automatically.
  const dragging=tearPointer!==null;
  const preview=(dragging||scrub)&&onScreen&&post.on&&perf.mode==='auto';
  const wouldRest=stationary&&(follow===0||follow===1)&&(dragging||!preview)&&!(turn&&!reduce&&!section.active&&iso!=='exh')&&
    e===eT&&Math.abs(cv.y-ct.y)<.0001&&Math.abs(cv.p-ct.p)<.0001&&Math.abs(cv.z-ct.z)<.0001&&
    Math.abs(fit.r-fitT.r)<.002&&fit.c.distanceToSquared(fitT.c)<.000004&&Math.abs(fit.y-fitT.y)<.002&&
    cv.t.distanceToSquared(v3.copy(fit.c).add(ct.pan))<.000004&&
    Math.abs(pv-throttleInput())<.001;
  if(!cameraOnly&&!hideCar&&locatorVisible&&(waking||changed||wouldRest||now-lastLocator>=32)){
    vehicleLocator();
    lastLocator=now;
  }
  if(onScreen&&perf.due(now,waking||changed||wouldRest)){
    // Upload internal meshes with the initial draw. Otherwise the first
    // slider event has to allocate hundreds of buffers and link shaders.
    if(detail.update({inspect:!!(first||section.active||catalystView||iso||xray||airOn||sel||e>0||eT>0||service||force),
       zoom:cv.z,eyeDistance:small?cam.position.length():undefined,pixelsPerUnit:H/(2*Math.tan(vf)*Math.max(1,dist-54))}))shadowDirty=true;
    if(first&&small&&!force)primeFades();
    ren.info.reset();
    if(shadowDirty&&ren.shadowMap.enabled)ren.shadowMap.needsUpdate=true;
    shadowDirty=false;
    // Post processing uses a normal override that ignores per-part cut planes.
    FBLook.fieldWeight.value=iso||section.active||xray?0:Math.max(0,1-4*e)*(post.on?.79:1);
    if(section.active||catalystView)ren.render(scene,cam);else post.render(preview);
    if(first){first=false;msg.hidden=true}
    framesDrawn++;frameCount++;
    if(now-frameStart>=1000){
      renderState.textContent=Math.round(1000*frameCount/(now-frameStart))+' fps';
      frameStart=now;frameCount=0;
    }
    labels();
  }

  /* pedal follows the throttle with a little spring */
  const pt=throttleInput();pv+=(pt-pv)*(reduce?1:1-Math.exp(-dt*32));
  if(Math.abs(pv-(pP.v??-1))>.002){pP.v=pv;const k=1-.16*pv;pP.setAttribute('transform',`matrix(1 0 0 ${k.toFixed(4)} 0 ${(160*(1-k)).toFixed(2)})`);pS.setAttribute('opacity',(pv*.9).toFixed(3))}

  if(!cameraOnly||wouldRest){
    const refresh=changed||(wouldRest&&!scrub&&!dragging);
    if(refresh||now-lastUI>80||service&&handPlay||stShown==='crank'&&S.st!=='crank'){lastUI=now;ui(now)}
    if(instruments.open&&!paused&&!service)instruments.drawVapor(now);
    if(listVisible&&(refresh||now-lastSV>250)){lastSV=now;for(const p of parts){const [txt,on]=sv(p.id),el=svEl[p.id];if(el.textContent!==txt)el.textContent=txt;el.classList.toggle('on',!!on)}}
    if(graphVisible){
      if(refresh||now-lastPC>75||S.burn!==lastCycleBurn||(S.st==='off'&&S.rpm<1)!==lastCycleStop){lastPC=now;pCompute();lastPD=-Infinity}
      if(refresh||now-lastPD>40){lastPD=now;pDraw(ang[section.n])}
    }
  }
  if(wouldRest){
    if(lastGauges!==now)fastGauges(now);
    if(!paused&&!service)sleepAt=now;
    last=0;
    if(onScreen)renderState.textContent='Still';
  }
  return !wouldRest;
}
function updateStarter(now){
  const r=S.rpm;
  const st=service?'service':S.st==='off'&&r>5?'stopping':S.st;
  if(st!==stShown){
    stShown=st;stB.classList.toggle('run',st==='run');stB.classList.toggle('crank',st==='crank');
    if(st!=='run')releaseRev();
    // The mobile locator hides immediately on stop, before its next visible draw.
    if(service||S.st==='off')vehicle.draw(S,paused,service,isDark());
    liveRev.disabled=paused||st!=='run';
    liveStart.disabled=stB.disabled=service||st==='stopping';
    liveStart.textContent=st==='run'?'Stop':st==='crank'?'Cranking…':st==='stopping'?'Stopping…':'Hold start';
    stB.setAttribute('aria-label',service?'Engine locked in service mode':st==='stopping'?'Engine stopping':st==='run'?'Stop engine':st==='crank'?'Cranking':'Start engine: press and hold to crank');
    $('stT').textContent=service?'Locked':st==='stopping'?'Stopping…':st==='run'?'Stop engine':st==='crank'?'Cranking…':'Start engine';
  }
  ring.style.transform='scaleX('+(st==='crank'?S.thermal.startProgress:0).toFixed(3)+')';
}
function starterHint(now,r){
  const st=stShown;
  if(now>flashT){const h=$('stHint');h.classList.remove('warn');
    if(service)h.textContent='Select Free rev or Dyno';
    else if(st==='run'){
      h.textContent=S.cut?'On the limiter':S.mode==='dyno'&&!S.thr?'Apply throttle':(S.stT<6?'Started in '+S.thermal.lastStart.toFixed(2)+' s':'Running · tap to stop');
    }else h.textContent=st==='crank'?'Cranking… keep holding':r>5?'Stopping…':'Press and hold to crank';
  }
}
function fastGauges(now){
  const r=S.rpm,v=r/1000;
  const rpm=fmt(Math.round(r/10)*10);
  if(dT.textContent!==rpm)$('liveRPM').textContent=$('vRpm').textContent=dT.textContent=rpm;
  dN.setAttribute('transform',`rotate(${DA(clamp(v,0,7)).toFixed(2)} 100 100)`);dV.style.strokeDasharray=`${clamp(v/7,0,1).toFixed(4)} 1`;
  driver.tach();
  updateStarter(now);
}
function ui(now){
  instruments.update(now,paused,service);
  driver.update(now,paused);
  starterHint(now,S.rpm);
  const target=String(Math.round(S.thermal.idleTarget/10)*10);
  if(idleReadout.textContent!==target)idleReadout.textContent=target;
  const r=S.rpm;
  const g=(S.map-101.3)/100,gs=(g<-.005?'−':'')+Math.abs(g).toFixed(2);
  $('vMap').textContent=gs;$('vMg').textContent=gs;$('vPlate').textContent=Math.round(S.plate*100)+'%';
  const mx=MX(clamp(g,-1,0));mN.setAttribute('transform',`translate(${mx.toFixed(1)} 0)`);mF.setAttribute('x',mx.toFixed(1));mF.setAttribute('width',(MX(0)-mx).toFixed(1));
  $('vPs').textContent=Math.round(S.ps);$('vKw').textContent=Math.round(S.kw);
  $('topNm').textContent=$('vNm').textContent=Math.round(S.nm);
  $('brakeValue').textContent=Math.round(S.brakeNm*r*Math.PI/30000)+' kW';
  $('vLoad').textContent=Math.round(S.st==='run'?S.load*100:0);$('vKpa').textContent=Math.round(S.map);
  $('vAdv').textContent=S.burn?Math.round(S.adv)+'°':'off';
  const intake=Math.round(S.avcs*2),exhaust=Math.round(S.exAvcs*2);
  $('vAv').textContent=(intake?'+':'')+intake+'°';$('vEx').textContent=(exhaust?'−':'')+exhaust+'°';
  const s=service?(handPlay?'Turning':'Service'):paused?'Paused':S.st==='off'?(S.drive.stalled?'Stalled':!S.parked()?'Coasting':r>5?'Stopping':'Off'):S.st==='crank'?'Cranking':S.cut?'Limiter':S.fcut?'Fuel cut':r<S.thermal.idleTarget+250&&S.thS<.02?(S.thermal.idleTarget>850?'Fast idle':'Idle'):S.mode==='dyno'&&S.brakeNm>.1?'On brake':'Running';
  $('vSt').textContent=s;$('vSt').classList.toggle('lim',S.cut||S.drive.stalled);
  $('vRev').textContent=fmt(Math.floor(engineRevs));
  for(const c of CY){
    const e2=$('cy'+c.n),i=Math.floor(ang[c.n]/180);
    e2.classList.toggle('pw',i===0&&S.burn);
    e2.querySelector('.st').textContent=service&&eT>4?'–':[S.burn?'PWR':'EXP','EXH','INT','CMP'][i];
    e2.querySelector('.br i').style.width=(service&&eT>4?0:(ang[c.n]%180)/180*100).toFixed(1)+'%';
  }
  const a1=ang[section.n],i1=Math.floor(a1/180),t1=a1<360?a1:a1-720;
  $('sk1').textContent=service&&eT>4?'Detached':i1===0&&!S.burn?'Expansion':STROKE[i1];
  $('sk2').textContent=String(Math.round(a1)%720).padStart(3,'0')+'° / 720°';
  if(section.active){
    const valves=A.valves[section.c.b].items;
    const intakeValve=valves.find(v=>v.c===section.c&&v.s>0);
    const exhaustValve=valves.find(v=>v.c===section.c&&v.s<0);
    $('cutStroke').textContent=$('sk1').textContent+' · '+(Math.round(a1)%720)+'°';
    $('cutMotion').textContent=section.focus==='rocker'?(intakeValve.rockAngle/D).toFixed(1)+'° swing':
      service?'Hand crank':paused?'Paused':slow?'1/40 speed':'';
    $('cutIn').textContent=(intakeValve.lift*10).toFixed(2);
    $('cutEx').textContent=(exhaustValve.lift*10).toFixed(2);
  }
  $('sk3').textContent=service?'Manual · ignition off':r>5||S.st!=='off'?Math.abs(Math.round(t1))+'° '+(t1>=0?'after':'before')+' firing TDC':'Engine stopped';
  $('sndHint').hidden=FBSound.started||S.st==='off'||!sndOn;
  mixStatus();
  const cy=$('cyc');cy.hidden=!slow&&!service;
  if(service)cy.textContent='Service · '+(handPlay?'Rotating':'Hand crank')+' · '+Math.round(a1)+'° of 720°';
  else if(slow)cy.textContent='1/40 view · '+(audible()?'live audio':'muted')+' · '+Math.round(a1)+'° of 720°';
}

/* ---------- boot ---------- */

$('labs').checked=showLab;$('air').checked=airOn;$('turn').checked=turn;
setTear(0);setHold(0);targetRPM(4200);
size();layout();fitBox();fit.c.copy(fitT.c);fit.r=fitT.r;fit.y=fitT.y;cv.t.copy(fit.c);
function wallClock(){
  if(document.hidden)return;
  const now=performance.now();
  if(sleepAt){
    finishSoak(now);sleepAt=now;
    instruments.update(now,paused,service);driver.update(now,paused);
  }
  const sec=Math.floor(now/1000);
  $('vTime').textContent=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');
}
wallClock();setInterval(wallClock,1000);
paint();pCompute();fastGauges(performance.now());ui(performance.now());frames.hide(document.hidden);
window.__fb={S,M,ren,post,parts,P,air,memory,perf,redraw:sceneChange,get framesDrawn(){return framesDrawn},get resting(){return frames.resting},get e(){return e},setTear,select,setIso,view,cam,info:()=>ren.info.render,low:()=>low,setHold,setPause,pk:()=>({pk,pkAt,imep,pMax}),
  snap:()=>{sceneChange();e=eT;layout();fitBox();fit.c.copy(fitT.c);fit.r=fitT.r;fit.y=fitT.y;cv.t.copy(fit.c).add(ct.pan)},
  setCam:(y,p,z,px,py,pz)=>{orbit.cancel();invalidate();ct.y=cv.y=y;ct.p=cv.p=p;ct.z=cv.z=z||1;ct.pan.set(px||0,py||0,pz||0);lastIn=performance.now()+1e9}};
}
};

;window.FBStart();
