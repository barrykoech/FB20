/* Presentation policy. The simulation and the worklet never use the render
   cadence, pixel ratio or detail setting as their clock. */
(function(){
'use strict';
function create({small=false,force=false}={}){
  // 0 = full post processing, 1 = shadows only, 2–4 = direct rendering.
  // Handsets retain the original shadow-free path with baked contact shading.
  const best=small&&!force?2:0;
  let mode=force?'quality':'auto',level=best,good=0,wait=0,ms=0,count=0;
  let next=0,restoreAfter=4,slow=0;
  function invalidate(){
    ms=count=good=wait=next=slow=0;restoreAfter=4;
  }
  function select(value){
    mode=force?'quality':['quality','battery'].includes(value)?value:'auto';
    level=mode==='battery'?3:best;
    invalidate();
  }
  function observe(dt){
    // Ignore first-paint shader compilation, pauses and background throttling.
    if(mode!=='auto'||dt<=0||dt>.25)return false;
    // Avoid spending the first second of cranking in an unsustainable
    // shadow and occlusion pass. One compilation hitch is not enough.
    slow=dt>.042 ? slow+1 : 0;
    if(slow>=3&&level<2){
      level=2;
      invalidate();
      return true;
    }
    if(wait<.32){wait+=dt;return false}
    ms+=dt*1000;
    count++;
    if(ms<(level===0?720:1200))return false;
    const mean=ms/count,old=level;
    ms=count=0;
    // Move down quickly under sustained load. Restore resolution only after
    // sustained spare capacity. Avoid toggling costly shader variants repeatedly.
    if(mean>(small?35:21)){
      good=0;
      // A heavy multisampled pass can miss several refresh intervals.
      // Jump directly to baked contact shading on a severely loaded GPU.
      level=level===0&&mean>42?2:Math.min(4,level+1);
    }else if(mean<18&&level>best){
      if(++good>=restoreAfter){
        level--;good=0;
        restoreAfter=Math.min(48,2*restoreAfter);
      }
    }else good=0;
    if(old===level)return false;
    wait=0;
    return true;
  }
  function settings(w,h,dpr){
    const cap=[2,1.5,1.5,1.25,1][level];
    // Bound attachment memory on enlarged, high pixel density displays.
    // Use a common scale so the camera aspect and picking stay in CSS pixels.
    const budget=mode==='quality'?Infinity:level===4?850000:level===3?1250000:small?1800000:3200000;
    const scale=Math.min(dpr||1,cap,Math.sqrt(budget/Math.max(1,w*h)));
    return {ratio:scale,shadows:level<2,post:level===0};
  }
  function due(now,dirty){
    const period=mode==='battery'?1000/30:small&&mode==='auto'?1000/60:0;
    if(!period||dirty){next=0;return true}
    // Accumulate fractional frame time on 90 or 120 Hz screens. This cap
    // applies only to GPU draws, never to the crank clock or the worklet.
    if(now+.75<next)return false;
    next=(next>0&&next>now-period?next:now)+period;
    return true;
  }
  return {settings,select,observe,invalidate,due,get mode(){return mode},get level(){return level}};
}

// Coalesce input events. When nothing can move there is no animation frame
// callback pending. The first frame after a long sleep has zero elapsed time.
function scheduler(frame,request,cancel){
  let id=null,blocked=false,resting=true;
  function wake(){
    if(id===null&&!blocked)id=request(t=>{
      id=null;
      const first=resting;
      resting=false;
      const again=frame(t,first);
      if(again)wake();
      else if(id===null)resting=true;
    });
  }
  function hide(v){
    blocked=v;
    if(v){
      if(id!==null)cancel(id);
      id=null;resting=true;
    }else wake();
  }
  return {wake,hide,get resting(){return resting}};
}
// Keep audio and crank events moving between WebGL frames. An input edge
// integrates the old pedal position up to its timestamp, including short taps.
// Timers and frames share one monotonic cursor, never two physics clocks.
function engineClock(step,now=()=>performance.now(),start=setInterval,stop=clearInterval){
  let id=null,cursor=0;
  function flush(minimum=0){
    if(id===null)return;
    const time=now(),ms=time-cursor;
    if(ms<=0||ms<minimum)return;
    cursor=time;
    step(ms/1000,time);
  }
  function active(run){
    if(run&&id===null){
      cursor=now();
      id=start(()=>flush(1),10);
    }else if(!run&&id!==null){
      stop(id);id=null;
    }
  }
  return {active,flush,get running(){return id!==null}};
}

// Exaggerate mount travel only in the displayed pose. Keep a faint
// once-per-cycle tremor at low rpm and avoid fast strobing at high rpm.
function mountRoll(s){
  const deg=Math.PI/180,phase=s.angle*deg*.5;
  const pulse=s.burn?Math.min(1,s.rpm/600)*Math.max(0,1-s.rpm/2900)*
    (.14+.08*s.thermal.cold+.12*s.load)*Math.sin(phase):0;
  return 1.65*deg*Math.tanh((2.05*s.roll/deg+pulse)/1.65);
}
const api={create,scheduler,engineClock,mountRoll};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBPerformance=api;
})();
