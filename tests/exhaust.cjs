'use strict';
const assert=require('node:assert/strict');
global.window=global;
require('../vendor/three-r186.min.js');
const T=THREE, V=(...p)=>new T.Vector3(...p);
global.FBK_DETAIL=Number(process.argv[2]||1);
global.FBLook={material:name=>new T.MeshBasicMaterial({name,side:T.DoubleSide}),castMark:()=>new T.MeshBasicMaterial()};
for (const name of ['kit','sim','heads','exhaust','model']) require('../js/'+name+'.js');
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' != '+b);
const shoot=(objects,from,to)=>{
  const d=to.clone().sub(from), length=d.length();
  return new T.Raycaster(from,d.normalize(),1e-5,length-1e-5).intersectObjects(objects,false);
};
const clear=(parts,a,b,label)=>{
  const hit=shoot(parts,a,b)[0];
  if (hit) assert.fail(label+' through '+hit.object.userData.p.id+'/'+hit.object.material.name+' at '+hit.point.toArray());
};

function sensors(parts,y,z) {
  // The probe cover has two staggered rows of actual holes. A radial ray
  // reaches ceramic through a slot and hits stainless between the slots.
  for (const [x,n] of [[8.50,24],[21.775,32]]) {
    for (const [depth,start] of [[1.35,0],[1.69,2]]) {
      const centre=V(x,y,z).addScaledVector(V(0,1,-1).normalize(),depth);
      for(let j=start;j<n;j+=4) for(const offset of [.5,1.5]){
        const phi=2*Math.PI*(j+offset)/n;
        const radial=V(Math.cos(phi),Math.sin(phi)/Math.SQRT2,Math.sin(phi)/Math.SQRT2);
        const [first]=shoot(parts,centre.clone().addScaledVector(radial,.54),centre);
        assert.equal(first?.object.material.name,offset===.5?'ceramic':'stain','probe ventilation slot');
      }
    }
  }
}

function shell(A,P) {
  const cat=A.catalyst, {x,y,z}=cat.center;
  const shellMaterials=new Set(Object.entries(P.coll.mats).filter(([key])=>cat.shell(key)).map(([,m])=>m));
  const cut=h=>shellMaterials.has(h.object.material)&&cat.cut.every(plane=>plane.distanceToPoint(h.point)<0);
  const trace=offset=>shoot(P.coll.meshes,V(x+offset,y,z-6),V(x+offset,y,z-1));
  const through=trace(0);
  assert.ok(through.some(h=>h.object.material.name==='carbon'&&cut(h)),'mat left over core');
  assert.equal(through.find(h=>!cut(h))?.object.material.name,'substrate','hidden monolith');
  for(const s of [-1,1]) for(const [r,material] of [[4.03,'carbon'],[4.25,'stain']]){
    const face=shoot(P.coll.meshes,V(x,y+s*r,z-1),V(x,y+s*r,z+.09)).find(h=>!cut(h));
    assert.equal(face?.object.material.name,material,'missing sectional edge');
  }
  // The perimeter of the can must remain closed where the cones and wall meet.
  for(const end of [-1,1]) for(const delta of [-.18,-.07,.07,.18]){
    const crossing=trace(end*3.30+delta);
    assert.ok(crossing.some(h=>['stain','heat','weld','weldTint'].includes(h.object.material.name)));
    assert.ok(crossing.some(h=>h.object.material.name==='exhaustDark'));
  }
  // A stamped rib rises above the adjacent field. Both preserve sheet gauge.
  const stamp=u=>shoot(P.heatShields.meshes,V(u,y,z-6),V(u,y,z-3));
  const rib=stamp(-9), base=stamp(-6.86);
  assert.ok(base[0].distance-rib[0].distance>.30,'missing stamped ribs');
  for (const hits of [rib,base]) near(hits[1].distance-hits[0].distance,.082,.005);
}

function pumpClearance(A,P) {
  const pump=A.belt.wheels.find(w=>w.x<0&&w.y<0);
  let gap=Infinity;
  for (const m of [...P.headers.meshes,...P.heatShields.meshes]) {
    const pos=m.geometry.attributes.position;
    for (let i=0;i<pos.count;i++) {
      if (pos.getZ(i)>-19.4) continue;
      const d=Math.hypot(pos.getX(i)-pump.x,pos.getY(i)-pump.y);
      gap=Math.min(gap,d-pump.r-.17);
    }
  }
  assert.ok(Number.isFinite(gap)&&gap>.15,'front crossover interferes with pump belt');
  return gap;
}

(async()=>{
  const M=await FBModel.build(), {A,P,CY}=M;
  M.ENG.updateMatrixWorld(true);
  const group=[P.headers,P.coll,P.heatShields];
  const parts=group.flatMap(p=>p.meshes);
  for (const p of group) {
    assert.equal(p.asm,'exh');
    assert.equal(p.layer,2);
    assert.deepEqual(p.dir,P.headers.dir,'unit must detach together');
    for (const m of p.meshes) {
      const g=m.geometry.attributes;
      assert.ok(g.normal.array.every(Number.isFinite)&&g.position.array.every(Number.isFinite));
    }
  }
  const runs=CY.map(c=>A.paths.ex[c.n]);
  const suffix=runs[0].findIndex((p,i)=>runs.every(path=>path.some(q=>q.every((a,j)=>a===p[j]))));
  assert.ok(suffix>0,'missing common collector');
  const merge=runs[0][suffix], tip=runs[0].at(-1);
  const housing=[P.pan,P.pump,P.hoses].flatMap(p=>p.meshes);
  let samples=0;
  for (const c of CY) {
    const pts=A.paths.ex[c.n], index=pts.findIndex(q=>q.every((a,j)=>a===merge[j]));
    assert.deepEqual(pts.slice(index),runs[0].slice(suffix),'disconnected collector');
    for (const port of A.ports[c.n].ex) assert.deepEqual(pts[0],port[0]);
    const cv=FBK.curve(pts.slice(0,index+1));
    near(A.headerLengths[c.n],cv.getLength()/100);
    const flange=V(...pts[0]);
    clear(parts,flange.clone().add(V(0,.20,0)),flange.clone().add(V(0,-1.8,0)),'port '+c.n);
    // Validate the same interpolated path used by the airflow particles.
    const flow=FBK.curve(pts).getSpacedPoints(92);
    for (let i=1;i<flow.length;i++) clear(parts,flow[i-1],flow[i],'cylinder '+c.n);
    // Both the bore and outside wall must be present all around the bends.
    const outer=P.headers.h[c.b].children.filter(m=>m.material.name==='heat');
    const inner=P.headers.h[c.b].children.filter(m=>m.material.name==='exhaustDark');
    const axis=V(0,1,0);
    for (const t of [.2,.35,.51,.66,.76]) {
      const centre=cv.getPointAt(t), tangent=cv.getTangentAt(t);
      const side=axis.clone().cross(tangent).normalize();
      for (let i=0;i<4;i++) {
        const end=centre.clone().addScaledVector(side.clone().applyAxisAngle(tangent,Math.PI*i/2),1.72);
        const bore=shoot(inner,centre,end)[0], surface=shoot(outer,centre,end)[0];
        assert.ok(bore&&surface,'missing primary wall');
        near(surface.distance-bore.distance,.16,.017);
        clear(housing,centre,end,'primary radius '+c.n);
        samples++;
      }
    }
  }
  const [x,y,z]=merge;
  // Test across the lumen before and after each separator, independent of
  // centreline sampling. A pair of intersecting pipe meshes would fail here.
  for (const s of [-1,1]) {
    const h=y+s*1.78;
    assert.ok(shoot(parts,V(-2,h,z-1.7),V(-2,h,z+1.7)).length>=2);
    clear(parts,V(1.7,h,z-1.15),V(1.7,h,z+1.15),'paired outlet');
  }
  assert.ok(shoot(parts,V(2.5,y-1.6,z),V(2.5,y+1.6,z)).length>=2);
  clear(parts,V(x,y-1.5,z),V(x,y+1.5,z),'final outlet');
  clear(parts,V(x,y,z),V(x+14,y,z),'catalyst centre cell');
  const walls=shoot(parts,V(x+8,y-3.76,z),V(x+8,y+3.76,z));
  assert.ok(walls.length>=36,'missing honeycomb');
  clear(parts,V(...tip).sub(V(0,0,1.45)),V(...tip).add(V(0,0,1.45)),'outlet bore');
  assert.ok(P.heatShields.meshes.some(m=>m.material.name==='shield'));
  sensors(P.coll.meshes,y,z);
  shell(A,P);
  const clearance=pumpClearance(A,P);
  console.log('Exhaust passed at detail',FBK_DETAIL,'with',samples,'wall probes, three open junctions,',
    (clearance*10).toFixed(1),'mm sampled pump clearance and runner lengths (mm)',
    CY.map(c=>Math.round(A.headerLengths[c.n]*1000)));
})().catch(e=>{console.error(e);process.exitCode=1;});
