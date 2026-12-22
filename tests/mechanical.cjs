'use strict';
global.window = global;
require('../vendor/three-r186.min.js');
const T = global.THREE;
const assert = require('node:assert/strict');
global.FBLook = {material: key => new T.MeshPhysicalMaterial({name:key,side:T.DoubleSide}), castMark: () => new T.MeshBasicMaterial()};
global.FBK_DETAIL = Number(process.argv[2] || 1);
for (const file of ['kit', 'sim', 'heads', 'exhaust','model']) require('../js/' + file + '.js');

const D = Math.PI/180;
const near = (a,b,e=1e-5) => assert.ok(Math.abs(a-b)<e,a+' != '+b);
const matrix = (mesh,i) => new T.Matrix4().fromArray(mesh.instanceMatrix.array,16*i);
const position = (mesh,i) => new T.Vector3().setFromMatrixPosition(matrix(mesh,i));

// Use the actual extruded lobe's running surface, excluding its end chamfers.
function outline(cam, z) {
  const unique = new Map();
  for (const mesh of cam.g.children) {
    const g=mesh.geometry.attributes.position;
    for (let i=0; i<g.count; i++) {
      const x=g.getX(i), y=g.getY(i), dz=g.getZ(i)-z;
      if (Math.abs(dz)<.59 && Math.hypot(x,y)>1.7) unique.set(x+','+y,{x,y});
    }
  }
  const points=[...unique.values()].sort((a,b)=>Math.atan2(a.y,a.x)-Math.atan2(b.y,b.x));
  assert.ok(points.length>90,'cam flank missing');
  return points.map((p,i)=>{
    const q=points[(i+1)%points.length], dx=q.x-p.x, dy=q.y-p.y;
    return {x:p.x,y:p.y,dx,dy,inv:1/(dx*dx+dy*dy)};
  });
}

function distanceToCam(edges, point) {
  let min=Infinity;
  for (const e of edges) {
    const x=point.x-e.x, y=point.y-e.y;
    const q=Math.min(1,Math.max(0,(x*e.dx+y*e.dy)*e.inv));
    min=Math.min(min,(x-q*e.dx)**2+(y-q*e.dy)**2);
  }
  return Math.sqrt(min);
}

// Minimum radius of the actual polygon, measured at each chord midpoint.
// Measuring only vertices would miss clipping on reduced-detail devices.
function boreFloor(mesh,radius,project) {
  const g=mesh.geometry.attributes.position, v=new T.Vector3();
  let min=Infinity;
  for (let i=0;i<g.count;i+=3) {
    const pts=[0,1,2].map(j=>project(v.fromBufferAttribute(g,i+j)));
    for (let j=0;j<3;j++) {
      const [x,y]=pts[j], [u,w]=pts[(j+1)%3];
      if (Math.abs(Math.hypot(x,y)-radius)<1e-5 && Math.abs(Math.hypot(u,w)-radius)<1e-5)
        min=Math.min(min,Math.hypot(x+u,y+w)/2);
    }
  }
  assert.ok(Number.isFinite(min),'missing bore of radius '+radius);
  return min;
}

function checkCase(M) {
  const {A,P,CY}=M, halves=[...P.caseR.meshes,...P.caseL.meshes];
  M.ENG.updateMatrixWorld(true);
  const cast=(p,d,far)=>new T.Raycaster(new T.Vector3(...p),new T.Vector3(...d),0,far).intersectObjects(halves,false);
  // Probe both half seals and the larger journal shoulders behind them.
  // The outer control rays must still reach a solid end wall.
  for (const end of [-1,1]) {
    const front=end<0;
    for (let i=0;i<12;i++) {
      const a=(i+.5)*30*D;
      const axial=(r,to)=>cast([r*Math.cos(a),r*Math.sin(a),end*13.15],[0,0,end],to-13.15);
      assert.equal(axial(front?1.64:2.31,14.55).length,0,'crank seal blocks shaft');
      assert.equal(axial(front?2.22:3.42,front?13.9:13.6).length,0,'shaft shoulder hits end wall');
      if (!front) assert.equal(cast([3.01*Math.cos(a),3.01*Math.sin(a),14.35],[0,0,1],.4).length,0,'flywheel collar');
      assert.ok(axial(4.2,14.55).length>0,'missing end wall');
    }
  }
  let wall=Infinity, web=0, rods=0, liner=Infinity;
  for (const c of CY) {
    const honed=P.liners.h[c.b].children.find(m=>m.material.name==='honed');
    liner=Math.min(liner,boreFloor(honed,4.2,v=>[v.y,v.z-c.z]));
    for (const sy of [-1,1]) for (const x of [.3,.8,3]) {
      const [hit]=cast([c.b*x,0,c.z],[0,sy,0],10);
      assert.ok(hit,'missing case rail');
      wall=Math.min(wall,hit.distance);
    }
  }
  for (const mesh of A.crank.children) {
    const g=mesh.geometry.attributes.position;
    for (let i=0;i<g.count;i++) web=Math.max(web,Math.hypot(g.getX(i),g.getY(i)));
  }
  const [body,,small,big]=A.rods[1], [piston,rings]=A.pistons[1];
  let ring=0;
  const g=rings.geometry.attributes.position;
  for (let i=0;i<g.count;i++) ring=Math.max(ring,Math.hypot(g.getY(i),g.getZ(i)));
  assert.ok(liner>ring,'ring crosses a bore facet');
  assert.ok(boreFloor(body,2.5,v=>[v.x,v.y])>2.402,'rod cap cuts through bearing shell');
  assert.ok(boreFloor(big,2.402,v=>[v.x,v.y])>2.4,'crankpin crosses bearing');
  assert.ok(boreFloor(small,1.003,v=>[v.x-13.05,v.y])>1,'wrist pin crosses rod bush');
  assert.ok(boreFloor(piston,1.005,v=>[v.x,v.y])>1,'wrist pin crosses boss');
  // The four rods share a section. Test every body and cap screw at 1/4°
  // intervals, using their real transforms and both halves of the split.
  for (let i=0;i<1440;i++) {
    M.update(i*D/4,{});
    for (const b of [-1,1]) for (const m of A.rods[b].slice(0,2)) {
      const v=m.geometry.attributes.position;
      for (let j=0;j<m.count;j++) {
        const e=matrix(m,j).elements;
        for (let k=0;k<v.count;k++)
          rods=Math.max(rods,Math.abs(e[1]*v.getX(k)+e[5]*v.getY(k)+e[13]));
      }
    }
  }
  assert.ok(wall-Math.max(web,rods)>.15,'insufficient crankcase clearance');
  const mm=x=>(x*10).toFixed(4);
  console.log('Crankcase sweep (mm):',{inside:mm(wall),web:mm(web),rods:mm(rods),
    minRailGap:mm(wall-Math.max(web,rods)),minRingGap:mm(liner-ring)});
}

// Interpolate the same radial profile the lathe uses. A circular envelope
// conservatively covers the flats on the lower-detail piston and valve heads.
function crownHeight(profile,r) {
  if (r>profile[0][0]) return -Infinity;
  for (let i=1;i<profile.length;i++) {
    const p=profile[i-1], q=profile[i];
    if (r>=q[0]) return q[1]+(p[1]-q[1])*(r-q[0])/(p[0]-q[0]);
  }
  return profile.at(-1)[1];
}

// Sample the centre, interior rings and full rim of each tilted valve disk.
function valveFace(radius,v) {
  const pts=[new T.Vector3()];
  for (const fraction of [.25,.5,.75,.9,1]) {
    const r=radius*fraction;
    for (let a=0;a<360;a+=fraction===1?1:5) {
      const p=v.clone().multiplyScalar(r*Math.cos(a*D));
      p.z=r*Math.sin(a*D); pts.push(p);
    }
  }
  return pts;
}
function valveGap(profile,f) {
  const origin=position(f.stem,f.idx), pin=position(f.piston,f.pistonIdx);
  const x=f.b*(origin.x-pin.x), y=origin.y-pin.y, z=origin.z-pin.z;
  let min=Infinity;
  for (const p of f.face) {
    const r=Math.sqrt((y+p.y)**2+(z+p.z)**2);
    min=Math.min(min,x+f.b*p.x-crownHeight(profile,r));
  }
  return min;
}

// Fixed head and plug geometry are closest at TDC. For each mesh triangle
// use its nearest possible radius and X as a lower bound on axial clearance.
// Subdivide potential minima so a flat underside or strap can't be missed
// just because its vertices lie beyond the crown.
function fixedGap(meshes,pin,b,profile) {
  let best=Infinity;
  const mid=(p,q)=>p.clone().lerp(q,.5);
  const closest=(p,q,r)=>Math.max(0,Math.min(p,q,r),-Math.max(p,q,r));
  function tri(p,q,r,depth) {
    const x=Math.min(p.x,q.x,r.x);
    if (x-profile.at(-1)[1]>=best) return;
    const nearR=Math.hypot(closest(p.y,q.y,r.y),closest(p.z,q.z,r.z));
    const lower=x-crownHeight(profile,nearR);
    if (lower>=best-.0005) return;
    for (const v of [p,q,r]) best=Math.min(best,v.x-crownHeight(profile,Math.hypot(v.y,v.z)));
    if (lower>=best-.0005 || depth===0) return;
    const a=mid(p,q), d=mid(q,r), e=mid(r,p);
    tri(p,a,e,depth-1); tri(a,q,d,depth-1); tri(d,r,e,depth-1); tri(a,d,e,depth-1);
  }
  for (const m of meshes) {
    if (m.isInstancedMesh) continue;
    const g=m.geometry, pos=g.attributes.position;
    const point=(i,v)=>{
      v.fromBufferAttribute(pos,g.index?g.index.getX(i):i).applyMatrix4(m.matrixWorld).sub(pin);
      v.x*=b; return v;
    };
    const p=new T.Vector3(), q=p.clone(), r=p.clone();
    for (let i=0;i<(g.index?.count??pos.count);i+=3) tri(point(i,p),point(i+1,q),point(i+2,r),14);
  }
  return best;
}

function checkChamber(M) {
  const {A,P,CY}=M, profile=A.crown;
  let plug=Infinity, roof=Infinity;
  for (const c of CY) {
    M.update(c.fire*D,{});
    const pin=position(A.pistons[c.b][0],CY.filter(k=>k.b===c.b).indexOf(c));
    const head=P[c.b>0?'headR':'headL'];
    const pg=fixedGap(P.plugs.h[c.b].children,pin,c.b,profile);
    const hg=fixedGap(head.meshes,pin,c.b,profile);
    assert.ok(Number.isFinite(pg)&&pg>.05,'plug clearance on cylinder '+c.n);
    assert.ok(Number.isFinite(hg)&&hg>.05,'head clearance on cylinder '+c.n);
    plug=Math.min(plug,pg); roof=Math.min(roof,hg);
  }
  console.log('TDC axial gap (mm):',{plug:(10*plug).toFixed(3),head:(10*roof).toFixed(3)});
}

function sweep(M) {
  const {A}=M, followers=[];
  for (const b of [-1,1]) {
    const rock=A.rockers[b], v=A.valves[b];
    assert.equal(rock.items.length,8);
    assert.equal(rock.roller.count,8);
    assert.ok(M.P[b>0?'rockR':'rockL'].meshes.includes(rock.roller));
    v.ret.geometry.computeBoundingBox();
    // Three.js expands a morph target's bounding box conservatively. Extract
    // the end-coil vertices directly for the actual seat-to-retainer span.
    const spring=v.spr.geometry.attributes.position;
    let base=0, end=0;
    for (let j=1;j<spring.count;j++) {
      if (spring.getY(j)<spring.getY(base)) base=j;
      if (spring.getY(j)>spring.getY(end)) end=j;
    }
    rock.pad.geometry.computeBoundingBox();
    const padCentre=rock.pad.geometry.boundingBox.getCenter(new T.Vector3());
    const piston=A.pistons[b][0]; piston.geometry.computeBoundingBox();
    const pistons=M.CY.filter(c=>c.b===b);
    let vi=0, ve=0;
    rock.items.forEach((it,i)=>{
      const cam=A.cams.find(c=>c.b===b && c.s===it.s);
      const stem=it.s>0?v.vin:v.vex, idx=it.s>0?vi++:ve++;
      stem.geometry.computeBoundingBox();
      const profile=outline(cam,it.p0.z);
      const pistonIdx=pistons.findIndex(c=>c.n===it.c.n);
      const face=valveFace(stem.geometry.boundingBox.max.z,it.v);
      followers.push({b,rock,v,padCentre,it,i,cam,stem,idx,profile,piston,pistonIdx,face,base,end});
    });
  }
  let contactError=0, minPad=Infinity, minPivot=Infinity, slip=0;
  const closest={1:{gap:Infinity},'-1':{gap:Infinity}};
  let springError=0, wipe=0, rollerToPad=Infinity;
  const weight={morphTargetInfluences:[0]};
  // Both neutral phasing and the extremes of the simulated cam range.
  for (const st of [{avcs:0,exAvcs:0},{avcs:18,exAvcs:4}]) {
    const ev=FBSim.valveEvents(st);
    for (let deg=0; deg<=720; deg++) {
      M.update(deg*D, st);
      for (const f of followers) {
        const {rock,v,padCentre,it,i,cam,stem,idx,profile}=f;
        const lobeFrame=p=>{
          const dx=p.x-cam.g.position.x, dy=p.y-cam.g.position.y;
          const c=Math.cos(cam.g.rotation.z), s=Math.sin(cam.g.rotation.z);
          return {x:dx*c+dy*s, y:dy*c-dx*s};
        };
        const roller=position(rock.roller,i), pivot=position(rock.arm,i);
        const pad=padCentre.clone().applyMatrix4(matrix(rock.pad,i));
        near(roller.distanceTo(it.roller),0); near(pivot.distanceTo(it.pivot),0);
        near(pad.distanceTo(it.pad),0); near(pad.distanceTo(pivot),2.3);
        const rc=lobeFrame(roller), gap=distanceToCam(profile,rc)-it.rollerRadius;
        contactError=Math.max(contactError,Math.abs(gap));
        minPad=Math.min(minPad,distanceToCam(profile,lobeFrame(pad))-it.padRadius);
        minPivot=Math.min(minPivot,distanceToCam(profile,lobeFrame(pivot))-.40);
        rollerToPad=Math.min(rollerToPad,roller.distanceTo(pad)-it.padRadius-it.rollerRadius);
        if (deg>0) {
          const path=Math.hypot(rc.x-f.last.x,rc.y-f.last.y);
          const rolled=(D/2-(it.rollerAngle-f.angle))*it.rollerRadius;
          slip=Math.max(slip,Math.abs(path-rolled));
        }
        f.last=rc; f.angle=it.rollerAngle;

        const origin=position(stem,idx), height=stem.geometry.boundingBox.max.y;
        const stemTip=origin.clone().addScaledVector(it.u,height);
        const offset=pad.sub(stemTip);
        near(offset.dot(it.u),it.padRadius);
        wipe=Math.max(wipe,Math.abs(offset.dot(it.v)));
        near(it.p0.distanceTo(origin),it.lift);
        const opening=it.s>0?ev.inO:ev.exO, duration=it.s>0?ev.inD:ev.exD;
        const phase=(deg-it.c.fire-opening+1440)%720;
        if (phase===0||phase>=duration) near(it.lift,0);
        if (phase===duration/2) near(it.lift,.9);

        const clearance=valveGap(A.crown,f);
        if (clearance<closest[it.s].gap) closest[it.s]={gap:clearance,deg,f,st};
        v.spr.getMorphAt(i,weight);
        const g=v.spr.geometry, wire=g.attributes.position, dy=g.morphAttributes.position[0];
        const seat=position(v.spr,i), ret=position(v.ret,i);
        const heightNow=ret.sub(seat).dot(it.u)+v.ret.geometry.boundingBox.min.y;
        near(seat.distanceTo(it.springSeat),0); near(wire.getY(f.base),0); near(dy.getY(f.base),0);
        const span=wire.getY(f.end)+dy.getY(f.end)*weight.morphTargetInfluences[0];
        springError=Math.max(springError,Math.abs(span-heightNow));
      }
    }
  }
  // Refine the closest crank angle from each one-degree sweep.
  for (const limit of Object.values(closest)) {
    const {deg,st,f}=limit;
    for (let j=-50;j<=50;j++) {
      const angle=deg+j*.02;
      M.update(angle*D,st);
      const gap=valveGap(A.crown,f);
      if (gap<limit.gap) { limit.gap=gap; limit.deg=angle; }
    }
    assert.ok(limit.gap>.05,'valve approaches the piston crown');
  }
  const mm=x=>(x*10).toFixed(4);
  console.log('Roller sweep (mm):', {maxGap:mm(contactError), maxSlipPerDegree:mm(slip),
    minCamToPad:mm(minPad), minCamToPivot:mm(minPivot), minRollerToPad:mm(rollerToPad),
    minPistonToIntake:mm(closest[1].gap), minPistonToExhaust:mm(closest[-1].gap),
    maxPadWipe:mm(wipe), maxSpringGap:mm(springError)});
  assert.ok(contactError<.003,'cam and roller lost contact');
  assert.ok(slip<.0005,'roller speed inconsistent with cam flank travel');
  assert.ok(minPad>.03 && minPivot>.05 && rollerToPad>.01,'finger interference');
  assert.ok(wipe<.25,'pad travels beyond the valve stem face');
  assert.ok(springError<1e-5,'spring and retainer disconnected');
}

// Separating assemblies for a running view must leave both ends of every
// connecting rod on their journals and all drives in their usual phases.
function checkLiveExplode(M){
  const {A,CY}=M;
  for(const tear of [5,7,8])for(const deg of [0,90,255,465,630,720]){
    const th=deg*D,thr=deg/720;
    M.update(th,{st:'run',service:false,tear,camGap:9,rpm:3500,thr,avcs:11,exAvcs:3.5});
    for(const part of [A.crank,A.fly,A.damper,A.csprk])near(part.rotation.z,th);
    for(const part of [A.alt,A.pump,A.ac,A.tens,A.idl])near(part.g.rotation.z,th*part.ratio);
    for(const sprocket of A.sprk)near(sprocket.rotation.z,th/2);
    for(const cam of A.cams)near(cam.g.rotation.z,th/2+(cam.s>0?11:-3.5)*D);
    near(A.plate.rotation.x,thr*82*D);
    for(const {b,n,fire,z} of CY){
      const i=n>2?1:0,phase=th-fire*D;
      const journal=new T.Vector3(b*4.5*Math.cos(phase),b*4.5*Math.sin(phase),z);
      const rod=matrix(A.rods[b][0],i),pin=position(A.pistons[b][2],i);
      near(journal.distanceTo(new T.Vector3().setFromMatrixPosition(rod)),0);
      near(pin.distanceTo(new T.Vector3(13.05,0,0).applyMatrix4(rod)),0);
      near(pin.y,0);near(pin.z,z);
      near(pin.distanceTo(position(A.pistons[b][0],i)),0);
    }
  }
}

(async ()=>{
  const M=await FBModel.build(), {CY, A, P}=M;
  let count=0;
  M.ENG.traverse(node=>{
    if (!node.isMesh) return;
    count+=node.isInstancedMesh?node.count:1;
    for (const key of ['position','normal']) assert.ok(node.geometry.attributes[key].array.every(Number.isFinite),key);
  });
  console.log('parts:',M.parts.length,'pieces:',count,'pitch (mm):', M.chainPitchMm,'speed (4200 rpm):',M.chainSpeed(4200),P.chains.spec);
  assert.equal(new Set(M.parts.map(p=>p.id)).size,M.parts.length);
  for (const p of M.parts) assert.ok(p.meshes.length>0,p.name+' has no geometry');
  // A complete crank turn advances 17 pitches. Each loop must close on a
  // whole number of inner/outer pairs at the revised cam spacing.
  near(M.chainSpeed(4200),M.chainPitchMm*17*4200/60000);
  for(const chain of A.chains){
    assert.equal(chain.n%2,0);
    near(chain.len*10,chain.n*M.chainPitchMm);
    assert.equal(chain.m[0].count+chain.m[1].count,chain.n);
  }
  // Check the shared roller sampling through a loop seam and in reverse.
  for(const angle of [-.17,0,.35,4*Math.PI,127]){
    M.update(angle,{});
    for(const {m,pts,n,z} of A.chains){
      const roller=i=>{
        const phase=(i-.5+angle*17/(2*Math.PI))/n;
        const u=(phase-Math.floor(phase))*pts.length,j=Math.floor(u);
        const p=pts[j],q=pts[(j+1)%pts.length];
        return new T.Vector3(p[0],p[1],z).lerp(new T.Vector3(q[0],q[1],z),u-j);
      };
      for(let i=0;i<n;i++){
        const link=matrix(m[i&1],i>>1),p=roller(i),q=roller(i+1);
        near(new T.Vector3().setFromMatrixPosition(link).distanceTo(p.clone().lerp(q,.5)),0);
        near(new T.Vector3().setFromMatrixColumn(link,0).distanceTo(q.sub(p).normalize()),0);
      }
    }
  }
  for (const c of CY) {
    const a=M.update(c.fire*D, {});
    near(a[c.n],0); near(Math.abs(position(A.pistons[c.b][0], c.n>2?1:0).x),17.55);
  }
  sweep(M);
  checkCase(M);
  checkChamber(M);
  checkLiveExplode(M);
  M.update(1,{crank:true,time:20});
  near(A.starter.g.position.z,0);
  const starter=A.starter.g.rotation.z;
  M.update(2,{crank:true,time:21}); near(A.starter.g.rotation.z-starter,-13.2);
  M.update(3,{crank:false,time:22}); near(A.starter.g.position.z,.88);
  const service=tear=>({service:true,tear,time:22});
  M.update(4,service(2)); near(A.damper.rotation.z,3);
  const angle=A.rockers[1].items[0].rollerAngle;
  M.update(5,service(5)); near(A.csprk.rotation.z,4); near(A.rockers[1].items[0].rollerAngle,angle);
  const x=position(A.pistons[1][0],0).x;
  M.update(6,service(7));near(position(A.pistons[1][0],0).x,x);near(A.fly.rotation.z,6);near(A.crank.rotation.z,6);
  M.update(7,service(8));near(A.fly.rotation.z,6);near(A.crank.rotation.z,7);
  M.update(6,service(0));near(A.csprk.rotation.z,6);near(A.damper.rotation.z,6);
  console.log('Mechanical tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
