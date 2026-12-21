'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.FBK_DETAIL=Number(process.argv[2]||1);
require('../vendor/three-r186.min.js');
for(const name of ['kit','look','sim','heads','exhaust','model'])require('../js/'+name+'.js');
const DSP=require('../js/dsp.js');
FBLook.castMark=()=>FBLook.material('cast');
(async()=>{
  const model=await FBModel.build(),{P,A,CY}=model;
  const polymer={
    plenum:['resin','satinPlastic','bluePlastic'],runners:['resin'],alt:['redBoot'],
    dip:['yellowPlastic'],fillCap:['yellowPlastic'],ocv:['plastic','plugGrey'],coils:['satinPlastic']
  };
  for(const [id,keys] of Object.entries(polymer)){
    for(const key of keys){
      const m=P[id].mats[key];
      assert.ok(m && P[id].meshes.some(mesh=>mesh.material===m),id+' lacks '+key);
      assert.equal(m.metalness,0);
      assert.ok(Object.hasOwn(m.defines,'FB_POLYMER'));
      assert.ok(m.roughness>.25 && m.roughness<.56);
    }
  }
  for(const m of [P.radiator.mats.hose,P.belt.mats.beltRubber]){
    assert.equal(m.metalness,0);assert.ok(m.roughness>.60);
  }
  assert.equal(P.coll.mats.substrate.metalness,0);
  assert.ok(P.filter.mats.enamel.clearcoat>.4);
  assert.ok(P.pan.mats.panEnamel.clearcoat>.2);
  assert.ok(P.pan.mats.cast.roughness>P.pan.mats.panEnamel.roughness);
  assert.ok(P.oilSwitch.mats.plastic.metalness===0);
  assert.ok(P.headers.mats.heat.userData.heat && P.heatShields.mats.shield.metalness>.7);
  assert.ok(P.damper.mats.pulleyBlack.metalness>0);
  // Front of shell removed, rear half and the two sensors retained.
  assert.ok(!A.catalyst.shell('loom')&&!A.catalyst.shell('substrate'));
  assert.ok(A.catalyst.shell('heat')&&A.catalyst.shell('stain'));
  const removed=(x,z)=>A.catalyst.cut.every(pl=>pl.distanceToPoint(new THREE.Vector3(x,A.catalyst.center.y,z))<0);
  assert.ok(removed(15.2,-23.4));assert.ok(!removed(15.2,-14.55));
  assert.ok(!removed(8.5,-21)&&!removed(21.8,-21));
  const field=FBLook.bakeContacts(model);
  assert.ok(field.isData3DTexture && field.image.data.some(v=>v>150));
  assert.equal(field.image.data[0],0);
  for(const c of CY){
    const l=A.acousticLengths[c.n];
    assert.ok(l>A.headerLengths[c.n] && l<1);
    for(const branch of A.ports[c.n].ex){
      assert.ok(Math.abs(l-A.headerLengths[c.n]-FBK.curve(branch).getLength()/100)<1e-6);
    }
    // Recover the sub-sample arrival from the first moment of the impulse.
    for(const sr of [44100,48000,96000]){
      const dsp=new DSP(sr,{...FBSim.GEARS,headerLengths:A.acousticLengths,
        intakeLengths:A.acousticIntake,altRatio:A.alt.ratio});
      const i=dsp.index[c.n];
      assert.equal(dsp.hdr.q[i],l);
      assert.ok(A.acousticIntake[c.n]>.36&&A.acousticIntake[c.n]<.42);
      assert.equal(dsp.runner[i],A.acousticIntake[c.n]);
      assert.ok(Math.abs(dsp.gears.altRatio-2.42)<.01);
      dsp.charge[i]=1;dsp.event(i,'evo',3200,120/3200);
      const sum=dsp.bx.reduce((v,x)=>v+x,0);
      const arrival=dsp.bx.reduce((v,x,n)=>v+x*n,0)/sum;
      assert.ok(Math.abs(arrival-(40/48000+l/520)*sr)<1e-5);
    }
  }
  console.log('Exterior passed at detail',FBK_DETAIL,'including material assignments, contact field, catalyst section and four pulse delays.');
})().catch(e=>{console.error(e);process.exitCode=1;});
