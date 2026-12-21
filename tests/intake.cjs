'use strict';
const assert = require('node:assert/strict');
global.window = global;
global.FBK_DETAIL = Number(process.argv[2] || 1);
require('../vendor/three-r186.min.js');
for (const name of ['kit','look','sim','heads','exhaust','model']) require('../js/'+name+'.js');
FBLook.castMark = () => FBLook.material('cast');
const vec = (...xyz) => new THREE.Vector3(...xyz);
const hits = (start,end,parts) => new THREE.Raycaster(start,
  end.clone().sub(start).normalize(),1e-5,start.distanceTo(end)-1e-5).intersectObjects(parts,false);
(async()=>{
  const M = await FBModel.build(), {P,A,CY} = M;
  for (const p of [P.runners,P.plenum]) assert.equal(p.mats.resin.metalness,0);

  // Probe above and below the rotating shaft. A closed butterfly should
  // intercept both rays. Only the fixed throat surrounds them at full pedal.
  for (const thr of [0,1]) {
    M.update(0,{thr}); M.ENG.updateMatrixWorld(true);
    for (const dy of [-1.25,1.25]) {
      const origin = A.plate.position.clone().add(vec(.75,dy,3));
      const end = origin.clone().add(vec(0,0,-6));
      const found = hits(origin,end,P.throttle.meshes.concat(P.plenum.meshes));
      if (thr===0) assert.equal(found[0]?.object.parent,A.plate);
      else assert.equal(found.length,0,'open throttle blocked');
    }
  }
  // The moving shaft occupies the exact centre of the bore. Exclude it
  // and the blade when testing the particle spline inside the fixed walls.
  const fixed = [P.plenum,P.throttle,P.runners,P.inj,P.loom].flatMap(p=>p.meshes)
    .filter(mesh=>mesh.parent!==A.plate);
  for (const {n} of CY) {
    const path = A.paths.in[n].concat([A.ports[n].in[0][0]]);
    for (const offset of [-.30,0,.30]) {
      const points = FBK.curve(path).getSpacedPoints(40);
      for (const p of points) p.add(vec(offset,offset,offset*.65));
      for (let i=1;i<points.length;i++) {
        const found = hits(points[i-1],points[i],fixed);
        assert.equal(found.length,0,'inlet '+n+' obstructed at '+found[0]?.point.toArray());
      }
    }
  }
  // A side view must reveal the recessed potting face and give direct tool
  // access to the bolt in the adjacent ear. Check both mirrored banks.
  for (const {b,z,n} of CY) {
    const pole = (y,dz) => hits(vec(42*b,y,z+dz),vec(35*b,y,z+dz),P.coils.meshes);
    const atFace = pole(0,0), atBolt = pole(-.13,-2.75);
    assert.ok(atFace.length && atFace[0].object.material===P.coils.mats.carbon,'coil face '+n);
    assert.ok(atBolt.length && atBolt[0].object.material===P.coils.mats.zinc,'bolt access '+n);
    assert.ok(atBolt.some(hit=>hit.object.material===P.coils.mats.mach),'crush sleeve '+n);
    const plug = hits(vec(37.55*b,5.7,z),vec(37.55*b,1.5,z),P.coils.meshes);
    assert.ok(plug.some(hit=>hit.object.material===P.coils.mats.wire),'loom at coil '+n);
    assert.ok(plug.some(hit=>hit.object.material===P.coils.mats.plugGrey),'connector at coil '+n);
  }
  console.log('Throttle, runner clearances, coil mounts and connectors passed at detail',FBK_DETAIL);
})().catch(error=>{ console.error(error); process.exitCode=1; });
