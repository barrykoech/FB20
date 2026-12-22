/* Camera gestures in CSS pixels. The dashboard owns the single frame loop. */
(function(){
'use strict';
function create({canvas,cam,cv,ct,fit,reduce,wake,tap,hover}){
  const pointers=new Map(),right=new THREE.Vector3(),up=new THREE.Vector3();
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
  let bounds,travel=0,pending=false,rate=0,lastInput=0;
  function begin(speed){
    if(!rate){
      // Interrupt a preset view where it is currently displayed.
      ct.y=cv.y;ct.p=cv.p;ct.z=cv.z;ct.pan.copy(cv.t).sub(fit.c);
    }
    rate=speed;
    lastInput=performance.now();
    wake(lastInput);
  }
  function translate(x0,y0,x1,y1,zoom){
    // Project both samples onto the camera's target plane. Scaling the
    // offset as well as the distance keeps the zoom focus under the fingers.
    const cx=bounds.left+bounds.width/2,cy=bounds.top+bounds.height/2;
    const scale=2*cam.position.distanceTo(cv.t)*Math.tan(cam.fov*Math.PI/360)/(bounds.height*cv.z);
    const z=clamp(zoom,.3,2.4);
    right.setFromMatrixColumn(cam.matrix,0);
    up.setFromMatrixColumn(cam.matrix,1);
    ct.pan.addScaledVector(right,scale*((x0-cx)*ct.z-(x1-cx)*z));
    ct.pan.addScaledVector(up,scale*((y1-cy)*z-(y0-cy)*ct.z));
    ct.z=z;
  }
  function sample(){
    if(!pending)return;
    pending=false;
    const [a,b]=pointers.values();
    if(!a)return;
    if(b){
      // The two touch events arrive separately. Use their latest positions
      // together, including the last pair before either finger lifts.
      const span=Math.hypot(a.x-b.x,a.y-b.y),old=Math.hypot(a.x0-b.x0,a.y0-b.y0);
      translate((a.x0+b.x0)/2,(a.y0+b.y0)/2,(a.x+b.x)/2,(a.y+b.y)/2,
        span>8&&old>8?ct.z*old/span:ct.z);
      b.x0=b.x;b.y0=b.y;
    }else if(a.pan){
      translate(a.x0,a.y0,a.x,a.y,ct.z);
    }else{
      const sensitivity=Math.min(.007,3.6/Math.min(bounds.width,bounds.height))*Math.min(1,Math.sqrt(ct.z));
      ct.y-=(a.x-a.x0)*sensitivity;
      ct.p=clamp(ct.p+(a.y-a.y0)*sensitivity,-1.2,1.54);
    }
    a.x0=a.x;a.y0=a.y;
  }
  canvas.addEventListener('pointerdown',ev=>{
    if(pointers.size>=2)return;
    sample();
    bounds=canvas.getBoundingClientRect();
    canvas.setPointerCapture(ev.pointerId);
    const {clientX:x,clientY:y}=ev;
    travel=pointers.size?Infinity:0;
    pointers.set(ev.pointerId,{x,y,x0:x,y0:y,pan:ev.button===2||ev.shiftKey});
    canvas.classList.add('drag');
  });
  canvas.addEventListener('pointermove',ev=>{
    const q=pointers.get(ev.pointerId);
    if(!q){
      if(!pointers.size&&!rate&&ev.pointerType==='mouse')hover(ev);
      return;
    }
    const dx=ev.clientX-q.x,dy=ev.clientY-q.y;
    if(!dx&&!dy)return;
    travel+=Math.abs(dx)+Math.abs(dy);
    q.x=ev.clientX;q.y=ev.clientY;
    pending=true;begin(60);
  });
  function end(ev){
    const q=pointers.get(ev.pointerId);
    if(!q)return;
    sample();
    pointers.delete(ev.pointerId);
    if(!pointers.size){
      canvas.classList.remove('drag');
      if(travel<6&&!q.pan&&ev.type==='pointerup')tap(ev);
    }
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,end);
  canvas.addEventListener('contextmenu',ev=>ev.preventDefault());
  canvas.addEventListener('wheel',ev=>{
    ev.preventDefault();
    if(!ev.deltaY||pointers.size)return;
    if(!rate)bounds=canvas.getBoundingClientRect();
    const unit=ev.deltaMode===1?16:ev.deltaMode===2?bounds.height:1;
    const pinch=ev.ctrlKey&&ev.deltaMode===0;
    const delta=ev.deltaY*unit*(pinch?.01:.0012);
    begin(pinch?60:32);
    const x=ev.clientX,y=ev.clientY;
    translate(x,y,x,y,ct.z*Math.exp(delta));
  },{passive:false});
  function cancel(){
    pending=false;rate=0;
    pointers.clear();
    canvas.classList.remove('drag');
  }
  function step(now,dt){
    sample();
    if(!rate)return 0;
    // Frame-rate independent tracking with a bounded tail. The first
    // frame after sleep has no timer delta but should already respond.
    if(reduce||now-lastInput>=6000/rate){rate=0;return 1}
    return 1-Math.exp(-rate*(dt||1/60));
  }
  return {step,cancel,get held(){return pointers.size>0}};
}
window.FBOrbit={create};
})();
