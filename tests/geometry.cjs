'use strict';
// Compare index expansion word for word, including normal seams and signed zero.
// Test both desktop and reduced-detail builds with the actual moving engine.
const assert=require('node:assert/strict');
global.window=global;
global.FBK_DETAIL=Number(process.argv[2]||1);
require('../vendor/three-r186.min.js');
for(const name of ['kit','look','sim','heads','exhaust','model','geometry'])require('../js/'+name+'.js');
FBLook.castMark=()=>FBLook.material('cast');
const T=THREE;
function words(a){return new Uint32Array(a.array.buffer,a.array.byteOffset,a.array.length)}

function fixtures(){
  // Closing a turned part needs one triangle per sector at each pole.
  // The centre of each cap must be present and the triangles nondegenerate.
  const cap=FBK.lathe([[0,-2],[1,-2],[1,2],[0,2]],24);
  const pos=cap.attributes.position,tri=new T.Triangle();
  const sectors=Math.max(8,Math.round(24*FBK_DETAIL));
  assert.equal(pos.count,4*sectors*3);
  let poles=0;
  for(let i=0;i<pos.count;i+=3){
    tri.setFromAttributeAndIndices(pos,i,i+1,i+2);
    assert.ok(tri.getArea()>0);
    for(const p of [tri.a,tri.b,tri.c])if(!p.x&&!p.z)poles++;
  }
  assert.equal(poles,2*sectors);
  const ENG=new T.Group();
  const make=(n=90)=>{
    const g=new T.BufferGeometry();
    for(const k of ['position','normal']){
      const a=new Float32Array(n*3+6).subarray(3,-3);
      g.setAttribute(k,new T.BufferAttribute(a,3));
    }
    ENG.add(new T.Mesh(g));
    return g;
  };
  const seam=make();
  seam.attributes.normal.setXYZ(2,0,1,0);
  seam.attributes.position.setXYZ(4,-0,0,0);
  seam.setDrawRange(3,30);
  seam.addGroup(3,30,1);
  const dynamic=make(),custom=make(),morph=make(),indexed=make(),unique=make();
  dynamic.attributes.position.setUsage(T.DynamicDrawUsage);
  custom.setAttribute('uv',new T.BufferAttribute(new Float32Array(180),2));
  morph.morphAttributes.position=[morph.attributes.position.clone()];
  indexed.setIndex([1,3,5]);
  for(let i=0;i<90;i++)unique.attributes.position.setX(i,i);
  const wide=make(3*65536);
  for(let i=0;i<wide.attributes.position.count;i++)wide.attributes.position.setX(i,i%65536);
  // A registered part can share geometry with an independently moving overlay.
  const part=new T.Mesh(seam),overlay=ENG.children[0];
  part.userData.p={};part.position.x=3;ENG.add(part);
  assert.equal(FBGeometry.compact({ENG}).converted,2);
  assert.equal(part.matrixAutoUpdate,false);
  assert.equal(overlay.matrixAutoUpdate,true);
  overlay.position.x=7;ENG.updateMatrixWorld();
  assert.equal(part.matrixWorld.elements[12],3);
  assert.equal(overlay.matrixWorld.elements[12],7);
  assert.equal(wide.index.array.constructor,Uint32Array);
  assert.equal(wide.index.getX(65535),65535);
  assert.equal(seam.index.array.constructor,Uint16Array);
  assert.equal(seam.attributes.position.count,3);
  assert.equal(seam.attributes.normal.getY(seam.index.getX(2)),1);
  assert.equal(seam.attributes.position.getX(seam.index.getX(4)),-0);
  assert.deepEqual(seam.groups,[{start:3,count:30,materialIndex:1}]);
  assert.deepEqual(seam.drawRange,{start:3,count:30});
  assert.equal(indexed.index.count,3);
  for(const g of [dynamic,custom,morph,unique])assert.equal(g.index,null);
}

function animatedPose(M){
  const poses=[],cover=M.P.covR;
  for(const [angle,state] of [
    [0,{crank:true}], [142,{crank:true}], [334,{thr:.62}], [615,{thr:1}],
    [680,{tear:3}], [720,{tear:6,service:true,camGap:9}]
  ]){
    M.ENG.rotation.z=state.thr ? .02 : 0;
    cover.h[1].position.x=state.tear?cover.dir[0]:0;
    M.update(angle*Math.PI/180,{avcs:12,exAvcs:2.5,rpm:2500,...state});
    M.ENG.updateMatrixWorld();
    M.ENG.traverse(m=>{
      if(!m.isMesh)return;
      poses.push(new Uint8Array(Float64Array.from(m.matrixWorld.elements).buffer));
      if(m.isInstancedMesh)poses.push(m.instanceMatrix.array.slice());
      if(m.morphTexture)poses.push(m.morphTexture.image.data.slice());
    });
  }
  cover.h[1].position.x=0;
  M.update(0,{crank:true});M.update(0,{});M.ENG.updateMatrixWorld(true);
  return poses;
}

function pick(M){
  const meshes=M.parts.flatMap(p=>p.meshes);
  return [[1,2,-90],[0,85,4],[80,0,1],[-5,-70,-3]].map(point=>{
    const from=new T.Vector3(...point);
    const ray=new T.Raycaster(from,from.clone().normalize().negate());
    const hits=ray.intersectObjects(meshes,false);
    assert.ok(hits.length);
    return hits.map(h=>[h.object.id,h.instanceId,h.faceIndex,h.distance,h.normal?.toArray()]);
  });
}

(async()=>{
  fixtures();
  const M=await FBModel.build(),original=new Map();
  const pose=animatedPose(M),hits=pick(M);
  const field=FBLook.bakeContacts(M).image.data;
  M.ENG.traverse(m=>{
    if(!m.isMesh||original.has(m.geometry))return;
    const g=m.geometry;
    original.set(g,{attrs:{...g.attributes},index:g.index});
  });
  const stats=FBGeometry.compact(M);
  assert.ok(stats.converted>300);
  assert.ok(stats.after<stats.before*.45);
  M.ENG.traverse(o=>{
    assert.equal(o.matrixAutoUpdate,!o.isMesh,'only part leaves cache their local matrix');
    assert.equal(o.matrixWorldAutoUpdate,true);
  });
  let corners=0;
  for(const [g,{attrs,index}] of original){
    if(index||!g.index){
      assert.equal(g.index,index);
      for(const k in attrs)assert.equal(g.attributes[k],attrs[k]);
      continue;
    }
    const ids=g.index.array;
    assert.equal(ids.length,attrs.position.count);
    corners+=ids.length;
    for(const k in attrs){
      const src=words(attrs[k]),dst=words(g.attributes[k]);
      for(let i=0;i<ids.length;i++){
        const a=i*3,b=ids[i]*3;
        if(src[a]!==dst[b]||src[a+1]!==dst[b+1]||src[a+2]!==dst[b+2])
          assert.fail('Changed '+k+' at corner '+i+' on mesh '+g.id);
      }
    }
  }
  assert.deepEqual(animatedPose(M),pose);
  assert.deepEqual(pick(M),hits);
  assert.deepEqual(FBLook.bakeContacts(M).image.data,field);
  const twice=FBGeometry.compact(M);
  assert.equal(twice.converted,0);
  assert.equal(twice.after,stats.after);
  console.log('Detail',FBK_DETAIL,'• geometry bytes',stats.before,'to',stats.after,
    '• verified',corners,'corners, animation, picking and contact texture.');
})().catch(e=>{console.error(e);process.exitCode=1;});
