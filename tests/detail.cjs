// Check camera-driven culling with the same indexed meshes as the viewer.
'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.FBK_DETAIL=Number(process.argv[2]||1);
require('../vendor/three-r186.min.js');
for(const name of ['kit','look','sim','heads','exhaust','model','geometry','detail'])require('../js/'+name+'.js');
FBLook.castMark=()=>FBLook.material('cast');
const T=THREE;

function count(meshes){
  let triangles=0,visible=0;
  for(const mesh of meshes)if(mesh.visible){
    const g=mesh.geometry,n=mesh.isInstancedMesh?mesh.count:1;
    triangles+=n*(g.index?.count??g.attributes.position.count)/3;
    visible++;
  }
  return {triangles,visible};
}
function validateSurface(model,meshes){
  // A raycast ignores mesh.visible, so compare the actual front intersection
  // with and without the fully enclosed meshes in several different poses.
  const ray=new T.Raycaster(),screen=new T.Vector2(),camera=new T.PerspectiveCamera(28,1,4,900);
  let tested=0;
  const views=[[0,0,190],[0,0,-190],[0,190,0],[0,-190,0],[190,0,0],[-190,0,0],
    [-110,40,-140],[105,-95,121]];
  for(const [i,view] of views.entries()){
    model.update(i*1.69,{thr:i/8,avcs:i%2?18:0,exAvcs:i%2?4:0});
    model.ENG.updateMatrixWorld(true);
    camera.position.set(...view);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
    for(const x of [-.55,-.2,.03,.28,.56])for(const y of [-.25,.024,.277]){
      ray.setFromCamera(screen.set(x,y),camera);
      const [front]=ray.intersectObjects(meshes,false);
      if(front){
        assert.ok(front.object.visible,'culled visible '+front.object.userData.p.id);
        tested++;
      }
    }
  }
  assert.ok(tested>60);
}
(async()=>{
  const model=await FBModel.build();
  FBGeometry.compact(model);
  const meshes=model.parts.flatMap(p=>p.meshes),original=meshes.map(m=>m.geometry);
  const detail=FBDetail.create(model);
  const state={zoom:1,pixelsPerUnit:48,inspect:false};
  function change(values){return detail.update(Object.assign(state,values))}
  const full=count(meshes);
  const restore=()=>{
    assert.deepEqual(count(meshes),full);
    meshes.forEach((mesh,i)=>assert.equal(mesh.geometry,original[i]));
  };
  assert.equal(change({}),true);
  assert.equal(change({}),false);
  const exterior=count(meshes);
  assert.ok(exterior.triangles<full.triangles*.8&&exterior.visible<full.visible*.85);
  assert.ok(model.P.pistons.meshes.every(m=>!m.visible));
  assert.ok(model.P.chains.meshes.every(m=>m.visible));
  validateSurface(model,meshes);

  const pixelsPerUnit=FBK_DETAIL===1?12:6;
  assert.equal(change({pixelsPerUnit}),true);
  const normal=count(meshes);
  assert.ok(normal.triangles<exterior.triangles);
  const chain=model.A.chains[0].m[0],before=chain.instanceMatrix.array.slice();
  assert.equal(change({zoom:2.35,pixelsPerUnit:2}),true);
  const far=count(meshes);
  assert.ok(far.triangles<normal.triangles);
  for(let i=0;i<meshes.length;i++){
    const m=meshes[i],g=m.geometry;
    if(g===original[i])continue;
    if(m.userData.p.id==='chains'){
      const bounds=original[i].boundingBox;
      for(const end of ['min','max'])assert.ok(g.boundingBox[end].distanceTo(bounds[end])<.04);
    }else{
      assert.equal(m.material.name,'loom');
      assert.equal(g.attributes.position,original[i].attributes.position);
      assert.equal(g.attributes.normal,original[i].attributes.normal);
      assert.ok(g.index.count<original[i].index.count);
      assert.ok(g.index.array.every(k=>k<g.attributes.position.count));
    }
  }
  model.update(4.38,{thr:.1});
  assert.notDeepEqual(chain.instanceMatrix.array,before,'link motion stopped');
  const last=chain.instanceMatrix.array.slice();
  assert.equal(change({inspect:true}),true);restore();
  assert.deepEqual(chain.instanceMatrix.array,last,'inspection changed chain pose');
  assert.equal(change({}),false);
  assert.equal(change({inspect:false}),true);
  assert.equal(change({zoom:.5}),true);restore();
  assert.equal(change({zoom:.77}),false);
  assert.equal(change({zoom:1}),true);
  assert.equal(change({zoom:.77}),true); // exact links again, internals stay hidden
  assert.deepEqual(count(meshes),exterior);
  assert.equal(change({zoom:.69}),true);restore();
  assert.equal(change({zoom:.45,eyeDistance:72,pixelsPerUnit:70}),true);
  assert.deepEqual(count(meshes),exterior);
  assert.equal(change({inspect:true}),true);restore();
  assert.equal(change({inspect:false}),true);
  assert.equal(change({zoom:1,eyeDistance:54}),true);restore();
  console.log('Detail',FBK_DETAIL,'full, exterior, '+pixelsPerUnit+' px/unit, distant',
    full,exterior,normal,far);
})().catch(e=>{console.error(e);process.exitCode=1});

