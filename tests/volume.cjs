'use strict';
// Estimate the designed clearance from the continuous surfaces, independent
// of display tessellation. One model unit is 1 cm, so volumes here are cc.
// This is a check on the educational geometry, not a factory measurement.
const assert = require('node:assert/strict');
global.window = global;
require('../vendor/three-r186.min.js');
global.FBK_DETAIL = Number(process.argv[2] || 1);
global.FBLook = {material: () => new THREE.MeshBasicMaterial(), castMark: () => new THREE.MeshBasicMaterial()};
for (const file of ['kit','sim','heads','exhaust','model']) require('../js/'+file+'.js');

const pi = Math.PI;
// Integral of 2π r h(r) dr over an annulus with linearly varying height.
function annulus(a, b, ha, hb) {
  return pi * (b - a) * ((2*a + b) * ha + (a + 2*b) * hb) / 3;
}
function valveRadius(valve) {
  const v = valve.geometry.attributes.position;
  let r = 0;
  for (let i = 0; i < v.count; i++) r = Math.max(r, Math.hypot(v.getX(i), v.getZ(i)));
  return r;
}

(async () => {
  const m = await FBModel.build();
  const {crown, pistons, valves} = m.A;
  const pinAt = radians => {
    m.update(radians, {});
    const t = new THREE.Matrix4();
    pistons[1][0].getMatrixAt(0, t);
    return t.elements[12];
  };
  const pin = pinAt(0), stroke = pin - pinAt(pi);
  const boreR = 4.20, swept = pi * boreR ** 2 * stroke;
  const deck = m.DECK - pin;
  // Signed displacement below the deck. The dome projects above it. Count
  // the narrow outer crevice down to the top ring at pin height 2.89 cm.
  const edge = crown[0][0];
  let piston = annulus(edge, boreR, deck - 2.89, deck - 2.89);
  for (let i = 1; i < crown.length; i++) {
    const [outer, h0] = crown[i-1], [inner, h1] = crown[i];
    assert.ok(inner < outer);
    piston += annulus(inner, outer, deck - h1, deck - h0);
  }
  assert.equal(crown.at(-1)[0], 0);

  // heads.js uses a planar roof for each bank of valves. On a circle of
  // radius r the average |y| is 2r/π. Include the two perimeter chamfers.
  const {p0, u} = valves[1].items[0];
  const slope = Math.abs(u.y / u.x);
  const seatOffset = .04;
  const apex = p0.x - m.DECK + seatOffset / Math.abs(u.x) + Math.abs(p0.y) * slope;
  const shoulder = apex - slope * 2 * 4.055 / pi;
  const roof = annulus(0,4.055,apex,shoulder)
    + annulus(4.055,4.16,shoulder,.48) + annulus(4.16,boreR,.48,.29);
  // Closed valve faces sit 0.4 mm proud of the roof. Approximate the plug
  // body by its 12 mm cylinder, plus 0.04 cc for its nose and electrodes.
  const valveFaces = 2 * pi * seatOffset * (valveRadius(valves[1].vin) ** 2 + valveRadius(valves[1].vex) ** 2);
  const plug = annulus(0,.60,apex-1.45,apex-1.45-slope*2*.60/pi) + .04;
  const clearance = roof - valveFaces - plug + piston;
  const ratio = 1 + swept / clearance;
  console.log('Estimated volumes per cylinder', {sweptCC: +swept.toFixed(2),
    clearanceCC: +clearance.toFixed(2), compression: ratio.toFixed(2) + ':1'});
  assert.ok(Math.abs(swept - 498.76) < .02, 'bore or stroke changed');
  assert.ok(Math.abs(clearance - swept / 9.5) < .15, 'clearance departed from the nominal 10.5:1 geometry');
})().catch(error => { console.error(error); process.exitCode = 1; });
