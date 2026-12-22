'use strict';
const assert = require('node:assert/strict');
global.window = global;
require('../vendor/three-r186.min.js');
global.FBLook = {
  material: key => new THREE.MeshBasicMaterial({name:key}),
  castMark: () => new THREE.MeshBasicMaterial()
};
global.FBK_DETAIL = Number(process.argv[2] || 1);
for (const file of ['kit', 'sim', 'heads', 'exhaust', 'model']) require('../js/'+file+'.js');

const near = (x,y,e=1e-5) => assert.ok(Math.abs(x-y) < e, x+' ≠ '+y);
const distance = ([a,b],[c,d]) => Math.hypot(a-c,b-d);
const side = ([x,y],[u,v],[a,b]) => (u-x)*(b-y)-(v-y)*(a-x);
const axes = ['damper','tens','alt','ac','pump','idl'];

function sampleRadii(group,condition) {
  let min=Infinity, max=-Infinity;
  for(const m of group.children) {
    if(!m.isMesh) continue;
    const p=m.geometry.attributes.position;
    for(let i=0;i<p.count;i++) {
      if(!condition(p.getZ(i),m.material.name)) continue;
      const r=Math.hypot(p.getX(i),p.getY(i));
      min=Math.min(min,r); max=Math.max(max,r);
    }
  }
  assert.ok(Number.isFinite(max),'no matching part of the running surface');
  return {min,max};
}

function checkUpperHose({A,P,ENG}) {
  ENG.updateMatrixWorld(true);
  const curve=FBK.curve(A.upperHose), path=curve.getSpacedPoints(480);
  const tip=path.at(-1),axis=curve.getTangent(1);
  assert.ok(axis.z<-.25,'upper neck must face the radiator');
  // The cut end must have an annular lip in the plane of the final tangent.
  const lip=P.radiator.meshes.find(m=>m.material.name==='seal');
  const pos=lip.geometry.attributes.position,v=new THREE.Vector3();
  let bore=Infinity,rim=0,bend=Infinity;
  for(let i=0;i<pos.count;i++){
    v.fromBufferAttribute(pos,i).applyMatrix4(lip.matrixWorld).sub(tip);
    if(v.length()>2.1||Math.abs(v.dot(axis))>.001)continue;
    bore=Math.min(bore,v.length());rim=Math.max(rim,v.length());
  }
  near(bore,1.65,.01);near(rim,1.96,.01);
  // Sample each spline span densely to catch tight kinks between tube rings.
  const fine=curve.getPoints(1000*(A.upperHose.length-1));
  for(let i=1;i<fine.length-1;i++){
    const a=fine[i].clone().sub(fine[i-1]),b=fine[i+1].clone().sub(fine[i]);
    bend=Math.min(bend,(a.length()+b.length())/(2*a.angleTo(b)));
  }
  assert.ok(bend>1.985,'upper hose folds into its bore');

  // Test the actual belt, rollers, clutch and pulley triangles. Allow for
  // raised bands and half the distance between adjacent centreline samples.
  const tri=new THREE.Triangle(),box=new THREE.Box3();
  const gaps={};
  for(const id of ['belt','ac']){
    let closest=3;
    for(const m of P[id].meshes){
      if(m.isInstancedMesh)continue; // moving belt print
      const {index,attributes:{position}}=m.geometry;
      const vertex=i=>index?index.getX(i):i;
      for(let i=0;i<(index||position).count;i+=3){
        tri.setFromAttributeAndIndices(position,vertex(i),vertex(i+1),vertex(i+2));
        tri.a.applyMatrix4(m.matrixWorld);tri.b.applyMatrix4(m.matrixWorld);tri.c.applyMatrix4(m.matrixWorld);
        box.setFromPoints([tri.a,tri.b,tri.c]).expandByScalar(3);
        for(const p of path)if(box.containsPoint(p))
          closest=Math.min(closest,tri.closestPointToPoint(p,v).distanceTo(p));
      }
    }
    const gap=closest-2.03-curve.getLength()/(2*(path.length-1));
    assert.ok(gap>.2,'insufficient upper hose clearance to '+id);
    gaps[id]=+(gap*10).toFixed(2);
  }
  console.log('Upper hose bend radius and estimated clearances (mm)',{bend:+(bend*10).toFixed(2),...gaps});
}

(async () => {
  const M = await FBModel.build(), {A,P} = M;
  checkUpperHose(M);
  const {wheels,wrap,pts,len,marks,offsets} = A.belt;
  const crank = wheels[0], n = pts.length;
  assert.deepEqual(wheels.map(q=>q.s), [1,-1,1,1,1,-1]);
  assert.ok(wrap.every(x=>x>90 && x<270));
  near(wheels.reduce((sum,q,i)=>sum+q.s*wrap[i],0),360);
  // Check the arc lengths plus the exact common tangents, independent of the
  // resampled path. Two back-side rollers use internal common tangents.
  let expected = 0;
  for (let i=0;i<wheels.length;i++) {
    const q = wheels[i], r = wheels[(i+1)%wheels.length];
    expected += q.r * wrap[i] * Math.PI/180 +
      Math.sqrt((q.x-r.x)**2+(q.y-r.y)**2-(q.s*q.r-r.s*r.r)**2);
    for (const w of wheels) if (q!==w)
      assert.ok(Math.hypot(q.x-w.x,q.y-w.y)>q.r+w.r+.5,'pulley interference');
    const radial = pts.map(p=>distance(p,[q.x,q.y])-q.r);
    assert.ok(Math.min(...radial)>-.006,'belt cuts through '+axes[i]);
    const contact = radial.filter(x=>x<.006).length*len/n;
    near(contact, q.r*wrap[i]*Math.PI/180,.85);
  }
  near(len,expected,.01);
  for (let i=0;i<n;i++) {
    const a = pts[i], b = pts[(i+1)%n];
    for (let j=i+2;j<n;j++) {
      const c=pts[j], d=pts[(j+1)%n];
      assert.ok(side(a,b,c)*side(a,b,d)>=0 || side(c,d,a)*side(c,d,b)>=0,'belt crosses itself');
    }
  }
  const rubber = P.belt.meshes.find(m=>m.material.name==='beltRubber').geometry;
  const z = new Set(Array.from(rubber.attributes.position.array).filter((_,i)=>i%3===2));
  assert.equal(z.size,13,'six ribs, each with two flanks');
  near(Math.max(...z)-Math.min(...z),2.1);
  const z0 = (Math.max(...z)+Math.min(...z))/2;
  // Inspect the actual profiles. All four sheaves must seat the six ribs
  // without bottoming out. The two reverse rollers carry the smooth back.
  const sections=[...z].sort((a,b)=>a-b);
  wheels.forEach((q,i)=>{
    const group=i===0 ? A.damper : A[axes[i]].g;
    if(q.s<0) {
      near(sampleRadii(group,()=>true).max,q.r-.17,.02);
      return;
    }
    const depths=sections.map(u=>q.r-sampleRadii(group,v=>Math.abs(v-u)<1e-4).max);
    depths.forEach((d,k)=>{
      if(k%2) assert.ok(d>.30 && d<.4,axes[i]+' groove depth');
      else assert.ok(d>.085 && d<.12,axes[i]+' rib clearance');
    });
  });
  const poles=sampleRadii(A.alt.g,(_,key)=>key==='forged').max;
  const core=P.alt.meshes.find(m=>m.material.name==='iron');
  const cp=core.geometry.attributes.position;
  let bore=Infinity;
  for(let i=0;i<cp.count;i++) bore=Math.min(bore,Math.hypot(cp.getX(i)-A.alt.g.position.x,cp.getY(i)-A.alt.g.position.y));
  assert.ok(bore-poles>.04 && bore-poles<.22,'alternator rotor/stator clearance');
  // The armature stays behind its own mounting transform while the sheave turns.
  const clutch=P.ac.meshes.find(m=>m.material.name==='enamel');
  assert.equal(clutch.parent,P.ac.h[0]);
  const frictionZ=sampleRadii(A.ac.g,(v,key)=>key==='pulleyBlack' && Math.abs(v+22.91)<1e-4);
  assert.ok(frictionZ.min<2 && frictionZ.max>4.5);
  near(clutch.geometry.boundingBox.max.z,-23.02,.05);
  const marker = i => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(marks.instanceMatrix.array,i*16));
  near(M.beltSpeed(1500),Math.PI*2*crank.r*1500/6000);
  // Verify actual instance transforms through one full lap, reverse motion
  // and the 720° engine-cycle boundary. Check intermediate speed ratios too.
  for (const j of [-n,-7,0,1,17,73,n-1,n,n+1,3*n+41]) {
    const travel = j*len/n, th = travel/crank.r;
    M.update(th,{service:true,tear:1});
    near(A.damper.rotation.z,th);
    wheels.slice(1).forEach((q,i)=>{
      const g = A[axes[i+1]].g;
      near(g.position.x,q.x); near(g.position.y,q.y);
      near(g.rotation.z*q.r*q.s,travel);
    });
    const [x,y] = pts[(j%n+n)%n];
    near(marker(0).x,x); near(marker(0).y,y); near(marker(0).z,z0);
    assert.equal(offsets.length,marks.count);
  }
  const snapshot = () => [A.damper.rotation.z,...axes.slice(1).map(k=>A[k].g.rotation.z),...marks.instanceMatrix.array];
  const before = snapshot();
  M.update(1.23,{service:true,tear:2});
  assert.deepEqual(snapshot(),before,'removed drive must freeze');
  console.log('Accessory drive passed', {lengthMm:Math.round(10*len), wraps:wrap.map(x=>+x.toFixed(1))});
})().catch(e=>{console.error(e);process.exitCode=1;});
