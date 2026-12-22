'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.FBK_DETAIL=Number(process.argv[2]||1);
require('../vendor/three-r186.min.js');
const T=THREE;
for(const name of ['kit','look','sim','heads','exhaust','model'])require('../js/'+name+'.js');
FBLook.castMark=()=>FBLook.material('cast');

// Use the assembled meshes, including the instanced bearing and cover bolts.
function surfaces(part){
  const out=[],matrix=new T.Matrix4();
  for(const m of part.meshes){
    const geo=m.geometry.index?m.geometry.toNonIndexed():m.geometry;
    for(let i=0;i<(m.isInstancedMesh?m.count:1);i++){
      if(m.isInstancedMesh)m.getMatrixAt(i,matrix);else matrix.identity();
      out.push(geo.attributes.position.clone().applyMatrix4(matrix.premultiply(m.matrixWorld)));
    }
  }
  return out;
}

// Clip each triangle to the axial extent of the lobe before projecting
// onto XY. A long flat wall may have all its vertices outside that span.
function clip(points,z,side){
  const out=[];
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    const inside=side*(a.z-z)>=0;
    if(inside)out.push(a);
    if(inside!==(side*(b.z-z)>=0))out.push(a.clone().lerp(b,(z-a.z)/(b.z-a.z)));
  }
  return out;
}
function gap(surfaces,axis,lo,hi,radius){
  const edge=new T.Line3(),point=new T.Vector3(),triangle=new T.Triangle();
  let min=Infinity;
  for(const pos of surfaces)for(let i=0;i<pos.count;i+=3){
    const a=pos.getZ(i),b=pos.getZ(i+1),c=pos.getZ(i+2);
    if(Math.max(a,b,c)<lo||Math.min(a,b,c)>hi)continue;
    const face=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(pos,i+j));
    const poly=clip(clip(face,lo,1),hi,-1);
    for(const p of poly)p.z=0;
    for(let j=0;j<poly.length;j++){
      edge.set(poly[j],poly[(j+1)%poly.length]);
      if(edge.distanceSq()>0){
        min=Math.min(min,edge.closestPointToPoint(axis,true,point).distanceTo(axis));
      }
      // Faces parallel to the shaft project to lines, handled above.
      if(j>1&&triangle.set(poly[0],poly[j-1],poly[j]).getArea()>1e-8&&triangle.containsPoint(axis))return -radius;
    }
  }
  assert.ok(Number.isFinite(min),'missing static surfaces');
  return min-radius;
}

(async()=>{
  const {A,ENG,P}=await FBModel.build();
  ENG.updateMatrixWorld(true);
  const cap=P.ocv.meshes.find(m=>m.material===P.ocv.mats.passivated);
  const caps=cap.geometry.attributes.position.clone().applyMatrix4(cap.matrixWorld);
  let checked=0,minimum=Infinity;
  for(const b of [1,-1]){
    const cams=A.cams.filter(cam=>cam.b===b);
    const fixed=[b>0?P.headR:P.headL,b>0?P.covR:P.covL].map(part=>[part.id,surfaces(part)]);
    const axes=cams.map(cam=>cam.g.getWorldPosition(new T.Vector3()).setZ(0));
    assert.ok(Math.abs(10*axes[0].distanceTo(axes[1])-104)<1e-4,'cam spacing');
    for(const [i,{g,s}] of cams.entries()){
      const axis=axes[i],front=[];
      for(let j=0;j<caps.count;j++){
        if(b*caps.getX(j)>0&&s*caps.getY(j)>0&&Math.abs(caps.getZ(j)+21.65)<1e-4)
          front.push(Math.hypot(caps.getX(j)-axis.x,caps.getY(j)-axis.y));
      }
      const hub=r=>r<1e-4,lip=r=>Math.abs(r-1.77)<1e-4;
      assert.ok(front.some(hub)&&front.some(lip)&&front.every(r=>hub(r)||lip(r)),
        'AVCS face off shaft axis');

      // The full revolution is bounded by each lobe's greatest measured
      // radius over its entire width, including both end chamfers.
      const lobe=g.children.find(m=>m.material.name==='oilSteel');
      const p=lobe.geometry.attributes.position.clone().applyMatrix4(lobe.matrixWorld);
      for(const valve of A.valves[b].items.filter(v=>v.s===s)){
        let lo=Infinity,hi=-Infinity,r=0;
        for(let j=0;j<p.count;j++){
          const z=p.getZ(j);
          if(Math.abs(z-valve.p0.z)>1.5)continue;
          lo=Math.min(lo,z);hi=Math.max(hi,z);
          r=Math.max(r,Math.hypot(p.getX(j)-axis.x,p.getY(j)-axis.y));
        }
        assert.ok(hi-lo>1.19&&r>2,'missing lobe');
        for(const [name,surface] of fixed){
          const mm=10*gap(surface,axis,lo,hi,r);
          assert.ok(mm>.5,name+' clearance '+mm.toFixed(2)+' mm at z='+valve.p0.z);
          minimum=Math.min(minimum,mm);
        }
        checked++;
      }
    }
  }
  assert.equal(checked,16);
  console.log('AVCS axes and cam sweep passed at detail',FBK_DETAIL,'minimum clearance (mm)',minimum.toFixed(2));
})().catch(error=>{console.error(error);process.exitCode=1});
