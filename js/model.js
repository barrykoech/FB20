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
