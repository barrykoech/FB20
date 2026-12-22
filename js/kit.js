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
