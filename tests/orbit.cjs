'use strict';
const assert=require('node:assert/strict');
global.window=global;
require('../vendor/three-r186.min.js');
require('../js/orbit.js');
const vec=()=>new THREE.Vector3();
const close=(a,b)=>assert(Math.abs(a-b)<1e-8,a+' != '+b);
function setup(width,height,reduce=false){
  const actions={},cx=width/2+31,cy=height/2+54;
  let taps=0,last=0;
  const canvas={
    getBoundingClientRect:()=>({left:31,top:54,width,height}),
    setPointerCapture(){},classList:{add(){},remove(){}},
    addEventListener(name,fn){actions[name]=fn}
  };
  const fit={c:vec()},ct={y:0,p:0,z:1,pan:vec()},cv={y:0,p:0,z:1,t:vec()};
  const cam=new THREE.PerspectiveCamera(28,width/height,4,900);
  cam.position.z=150;cam.updateMatrixWorld();
  const controls=FBOrbit.create({canvas,cam,ct,cv,fit,reduce,
    wake(now){last=now},tap(){taps++},hover(){}});
  const send=(type,id,x=0,y=0,props={})=>actions[type]({
    type,pointerId:id,clientX:cx+x,clientY:cy+y,preventDefault(){},...props
  });
  function frame(ms=0,dt=0){
    const k=controls.step(last+ms,dt);
    cv.z+=(ct.z-cv.z)*k;cv.t.lerp(ct.pan,k);
    cam.position.copy(cv.t);cam.position.z+=150*cv.z;cam.updateMatrixWorld();
    return k;
  }
  const project=p=>p.clone().project(cam).multiply(new THREE.Vector3(width/2,-height/2,1));
  const at=(x,y)=>vec().set(x,-y,0).multiplyScalar(300*Math.tan(cam.fov*Math.PI/360)/height);
  return {send,frame,project,at,ct,controls,get taps(){return taps}};
}
for(const [w,h] of [[320,340],[390,484],[820,732],[1440,612]]){
  const v=setup(w,h),{send,frame,at,project,ct}=v;
  const point=at(30,20);
  send('pointerdown',1,-10,20);send('pointerdown',2,70,20);
  // Several asymmetric pairs can arrive before the first displayed frame.
  send('pointermove',1,-30,22);send('pointermove',1,-38,28);
  send('pointermove',2,122,28);
  const gain=frame();
  assert(gain>0&&gain<1);close(ct.z,.5);
  assert.equal(frame(110,.016),1);
  close(project(point).x,42);close(project(point).y,28);
  send('pointermove',1,-19,17);send('pointermove',2,141,17);
  send('pointerup',2);frame(120);
  close(project(point).x,61);close(project(point).y,17);
  close(ct.y,0);close(ct.p,0);close(ct.z,.5);
  send('pointermove',1,-9,17);frame(110);
  assert(ct.y<0&&ct.y>-.07);
  send('pointerup',1);assert.equal(v.taps,0);
  send('pointerdown',3);send('lostpointercapture',3);
  assert(!v.controls.held);assert.equal(v.taps,0);
  send('pointerdown',4);send('pointerup',4);assert.equal(v.taps,1);

  const wheel=setup(w,h),focus=wheel.at(-57,48);
  // A wheel zoom preserves the full ray, including points in front of the target plane.
  focus.multiplyScalar(.8);focus.z=30;
  for(const deltaY of [-100,-100,-10000,10000]){
    wheel.send('wheel',0,-57,48,{deltaY});
    for(const t of [0,33,200]){
      wheel.frame(t,t?1/60:0);
      close(wheel.project(focus).x,-57);close(wheel.project(focus).y,48);
    }
    assert(wheel.ct.z>=.3&&wheel.ct.z<=2.4);
  }
  const direct=setup(w,h,true);
  direct.send('wheel',0,0,0,{deltaY:-3,deltaMode:1});
  assert.equal(direct.frame(),1);close(direct.ct.z,Math.exp(-48*.0012));
  direct.send('pointerdown',1);direct.send('pointerdown',2);
  direct.send('pointermove',2,1,0);direct.frame();
  assert(Number.isFinite(direct.ct.z));
  direct.controls.cancel();assert(!direct.controls.held);
}
// At a common instant the easing is independent of the refresh rate.
for(const hz of [30,60,90,120]){
  const c=setup(390,484);
  c.send('pointerdown',1);c.send('pointermove',1,38,20);
  let remaining=1;
  for(let i=0;i<hz/30;i++)remaining*=1-c.frame(i*1000/hz,1/hz);
  close(remaining,Math.exp(-2));
}
console.log('Orbit, touch handoff, focal zoom, pan, capture loss and reduced motion passed.');
