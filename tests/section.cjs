'use strict';
const assert = require('node:assert/strict');
global.window = global;
global.FBK_DETAIL = Number(process.argv[2] || 1);
require('../vendor/three-r186.min.js');
const T = THREE;
for(const f of ['kit','look','sim','heads','exhaust','model','section','fx'])require('../js/'+f+'.js');
// Cast lettering needs a DOM canvas. All structural surfaces use the production materials.
FBLook.castMark = () => FBLook.material('cast');
const vector=(...a)=>new T.Vector3(...a);
const radians=deg=>deg*Math.PI/180;
const close=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' ≠ '+b);
(async()=>{
  const M=await FBModel.build(),{A,CY,P}=M;
  const scene=new T.Group(), renderer={};
  const section=FBSection.create(M,renderer);
  const flow=FBFx.airflow(scene,A.paths,CY,250,A.ports,A.valves);
  const {aAlpha,position,aCol}=flow.points.geometry.attributes;
  const colors=M.parts.flatMap(p=>Object.values(p.mats).map(m=>[m,m.color.getHex()]));
  const clearance=(meshes,pt,end,label)=>{
    const ray=new T.Raycaster(pt,end.clone().sub(pt).normalize(),1e-5,pt.distanceTo(end)-1e-5);
    const hits=ray.intersectObjects(meshes,false);
    assert.equal(hits.length,0,label+' blocked at '+hits[0]?.point.toArray());
  };
  M.ENG.updateMatrixWorld(true);
  assert.ok(P.headR.mats.bronze.color.getHex()!==P.headR.mats.cast.color.getHex());
  assert.ok(P.headR.mats.oilSteel.clearcoat>.5);
  clearance(P.plenum.meshes,vector(0,21.45,8.3),vector(0,21.45,-5.75),'throttle neck');
  for(const c of CY){
    const {n,b,z,fire}=c;
    const suffix=b===1?'R':'L';
    const v=A.valves[b].items.filter(it=>it.c===c);
    const inlet=v.find(it=>it.s>0),outlet=v.find(it=>it.s<0);
    const flangeX=b*(M.DECK+4.6);
    // Rays through the actual runner and header interfaces catch a solid flange rail
    // or a misplaced fastener. Test both the centre and the outer regions of the passage.
    for(const off of [-.62,0,.62]){
      const portZ=(n<3?-2.825:2.825)+off;
      clearance(P.plenum.meshes.concat(P.runners.meshes),vector(0,21.45,portZ),vector(6*b,21.45,portZ),'plenum port '+n);
      clearance(P.runners.meshes,vector(flangeX,7.84,z+off),vector(flangeX,9.86,z+off),'runner '+n);
      clearance(P.headers.meshes,vector(flangeX,-7.84,z+off),vector(flangeX,-9.86,z+off),'header '+n);
    }
    for(const mode of ['cycle','head','rocker']){
      section.set(n,mode);
      assert.equal(section.n,n);
      assert.equal(renderer.localClippingEnabled,true);
      assert.ok(section.includes(P['rock'+suffix]));
      assert.ok(!section.includes(P['rock'+(b===1?'L':'R')]));
      assert.equal(section.includes(P.pistons),mode==='cycle');
      const mesh=A.rockers[b].roller;
      assert.ok(section.accepts({object:mesh,point:inlet.roller}));
      for(const other of A.valves[b].items.filter(it=>it.c!==c)){
        assert.ok(!section.accepts({object:mesh,point:other.roller}));
      }
      for(const [w,h] of [[708,405],[390,430],[1320,820]]){
        const target={c:vector()};
        section.fit(target,w,h);
        assert.ok(target.c.x*b>0&&target.r>0&&Number.isFinite(target.r));
        assert.ok(Math.abs(target.c.z-z)<=1.601);
      }
    }
    section.set(n,'cycle');
    for(const angle of [0,130,200,255,360,400,465,530,640,720]){
      const theta=radians(fire+angle);
      M.update(theta,{service:true,tear:0});
      const lifts={[n]:{in:inlet.lift/.9,ex:outlet.lift/.9}};
      flow.sectionFlow(n,angle,lifts);
      const snapshot=position.array.slice();
      const visible={in:new Set(),ex:new Set()};
      for(let j=0;j<aAlpha.count;j++){
        if(aAlpha.getX(j)<=0)continue;
        const x=position.getX(j),y=position.getY(j),dz=position.getZ(j)-z;
        assert.ok(b*x>19&&b*x<27&&Math.abs(y)<=7.86&&Math.abs(dz)<1.7,'particle escaped selected head');
        const kind=aCol.getX(j)>.5?'ex':'in';
        assert.ok(kind==='in'?y>0:y<0);
        visible[kind].add(Math.sign(dz));
      }
      for(const kind of ['in','ex']){
        assert.equal(visible[kind].size,lifts[n][kind]>.005?2:0,'flow follows both open valves');
      }
      // Reversing through the same angle reproduces the same visible markers.
      M.update(theta+.07,{service:true,tear:0});
      M.update(theta,{service:true,tear:0});flow.sectionFlow(n,angle,lifts);
      assert.deepEqual(position.array,snapshot);
      if(angle===465)close(inlet.lift,.9);
      if(angle===255)close(outlet.lift,.9);
    }
  }
  section.set(0);
  // In the live exploded view the apparent gap is purely visual. Confirm
  // both opening events with the same gap that seats the valves in Service.
  for(const {b,fire,n} of CY){
    for(const [angle,side] of [[255,-1],[465,1]]){
      M.update(radians(fire+angle),{st:'run',service:false,tear:8,camGap:9});
      for(const v of A.valves[b].items.filter(v=>v.c.n===n)){
        close(v.lift,v.s===side?.9:0);
        assert.equal(Math.abs(v.rockAngle)>1e-5,v.s===side);
      }
    }
  }
  M.update(radians(465),{service:true,tear:4});
  const first=A.valves[1].items[0],rollerAngle=first.rollerAngle;
  close(first.lift,.9);
  M.update(radians(475),{service:true,tear:5,camGap:.2});
  assert.ok(first.lift>0&&first.lift<.9);
  M.update(radians(515),{service:true,tear:5,camGap:9});
  for(const b of [1,-1])for(const v of A.valves[b].items){
    close(v.rockAngle,0);close(v.lift,0);
  }
  close(first.rollerAngle,rollerAngle);
  M.update(radians(465),{service:true,tear:4});
  close(first.lift,.9);
  assert.equal(renderer.localClippingEnabled,false);
  for(const [m,color] of colors){
    assert.equal(m.clippingPlanes,null);
    assert.equal(m.color.getHex(),color,'finish changed after leaving section');
  }
  flow.clear();
  assert.ok(aAlpha.array.every(x=>x===0));
  console.log('Sections passed at detail',FBK_DETAIL,'for four cylinders, three views, valve-gated paths and reversible finish changes.');
})().catch(error=>{console.error(error);process.exitCode=1});
