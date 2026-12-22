'use strict';
// Probe the same meshes used by the viewer, including annular guides, the
// outside head walls and both legs of each split intake and exhaust port.
const assert = require('node:assert/strict');
global.window = global;
require('../vendor/three-r186.min.js');
const T = THREE;
global.FBK_DETAIL = Number(process.argv[2] || 1);
for (const name of ['kit','heads']) require('../js/'+name+'.js');
const DECK=20.85, BL=28.8, {VA,VHX,VY,VZ,HX,CAMY}=FBHeads.layout;
const cos=Math.cos(VA), sin=Math.sin(VA);
assert.ok(Math.abs(2*VA*180/Math.PI-27)<1e-8);
assert.equal(20*CAMY,104);
const A={}, seen=new Set();
let branches=0, coolant=0, guides=0;
for (const b of [1,-1]) {
  const cs = b>0 ? [{n:1,z:-8.475},{n:3,z:2.825}] : [{n:2,z:-2.825},{n:4,z:8.475}];
  const meshes=[];
  function a(g,key) {
    for (const k of ['position','normal']) assert.ok(g.attributes[k].array.every(Number.isFinite),key+' '+k);
    meshes.push(new T.Mesh(g,new T.MeshBasicMaterial({name:key,side:T.DoubleSide})));
    seen.add(key);
  }
  FBHeads.build({a,b,cs,A,DECK,BL,VA,VHX,VY,VZ});
  for(const z of b>0 ? [-12.4,-2.825,7.175,12.8] : [-12.4,-7.175,2.825,12.8]) {
    FBHeads.bearing(a,b,HX,CAMY,z,DECK);
  }
  const ray = (p,q) => {
    const u = new T.Vector3(...p), v = new T.Vector3(...q);
    const rc = new T.Raycaster(u,v.clone().sub(u).normalize(),1e-5,u.distanceTo(v)-1e-5);
    return rc.intersectObjects(meshes,false).map(h=>h.object.material.name);
  };
  const clear = (p,q,msg) => assert.deepEqual(ray(p,q),[],msg+' '+p+' to '+q);
  for(const sy of [1,-1]) {
    for(const offset of [0,-1.09,1.09]) {
      const y=sy*CAMY+offset;
      clear([b*HX,y,-14.6],[b*HX,y,13.4],'camshaft tunnel');
    }
  }
  for(const c of cs) {
    clear([b*(DECK+1.2),0,c.z],[b*(DECK+9.62),0,c.z],'plug bore');
    for(const deg of [35,90,145,215,270,325]) {
      const r=deg*Math.PI/180, y=5.2*Math.sin(r), z=c.z-5.2*Math.cos(r);
      clear([b*DECK,y,z],[b*(DECK+.32),y,z],'coolant hole');
      coolant++;
    }
    for(const s of [1,-1]) {
      const paths=A.ports[c.n][s>0?'in':'ex'];
      assert.equal(paths.length,2);
      assert.deepEqual(paths[0][0],[b*(DECK+4.6),s*7.85,c.z]);
      for (const [index,path] of paths.entries()) {
        const z=c.z+(index===0?-VZ:VZ);
        const frame=(u,v)=>[b*(VHX+u*cos-v*sin),s*(VY+u*sin+v*cos),z];
        const gas=FBK.curve(path).getSpacedPoints(32).map(p=>p.toArray());
        for (let i=1;i<gas.length;i++) clear(gas[i-1],gas[i],'port '+c.n);
        assert.equal(path.at(-1)[2],z);
        branches++;
        // A 5.6 mm valve stem fits through the guide and seat. The adjacent
        // annulus catches a ray, ruling out a completely missing seat or guide.
        for (const v of [-.28,0,.28]) clear(frame(-.7,v),frame(4.7,v),'stem bore');
        assert.ok(ray(frame(2,.35),frame(2,.6)).includes('bronze'));
        assert.ok(ray(frame(4.2,.31),frame(4.2,.61)).includes('seal'));
        const radius=s>0?1.50:1.25;
        assert.ok(ray(frame(-.4,radius-.08),frame(.55,radius-.08)).includes('oilSteel'));
        clear(frame(-.4,.78),frame(.55,.78),'valve throat');
        clear(frame(3.4,.99),frame(6.6,.99),'return spring');
        guides++;
      }
    }
  }
}
for (const key of ['portIn','portEx','oilSteel','bronze','seal','gasket','carbon']) assert.ok(seen.has(key),key);
assert.equal(branches,16); assert.equal(guides,16); assert.equal(coolant,24);
console.log('Cylinder heads passed at detail',FBK_DETAIL,'with 16 open gas paths, 16 guides, 24 coolant openings and four camshaft tunnels.');
