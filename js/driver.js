// Drive controls share the main dashboard clock. The simulator owns the
// pedal positions, so keyboard and touch inputs share exactly one readout.
(function(){
'use strict';
const formatter=new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
const whole=x=>formatter.format(Math.round(x)||0);
const overspeed=s=>s.drive.overSpeed||s.rpm>6600;
const gearName=g=>g<0?'R':g===0?'N':String(g);
const tenth=x=>Math.abs(x)<.05?'0.0':x.toFixed(1);
const percent=x=>Math.round(x*100);
const launch=d=>d.assist ? d.launchThrottle : .22;
const slipText=x=>(x>=.0005?'+':'')+tenth(100*x)+'%';

function guide(s,paused,status){
  const d=s.drive,speed=Math.abs(d.kmh);
  if(overspeed(s))return 'Too fast for this gear. Press the clutch and brake.';
  if(paused)return 'Paused. Resume to continue driving.';
  if(s.st==='crank')return 'Keep holding Start until the engine catches.';
  if(s.st==='off'){
    if(d.stalled)return 'Stalled. Press the clutch and hold Start to restart.';
    if(d.clutchPedal<.95)return 'Press the clutch fully before starting.';
    if(s.rpm>5)return 'Wait for the engine to stop turning.';
    return 'Hold Start with the clutch pressed.';
  }
  if(s.cut||s.rpm>6380&&s.thr>.7)return 'Rev limit. Lift the throttle and shift up if possible.';
  if(d.gear*d.speed<-.35)return 'Rolling against the gear. Press the clutch and brake.';
  if(!d.assist)return d.clutchPedal>=.95&&speed<3?'Manual clutch. Release is immediate.':status;
  const gas=percent(launch(d))+'%';
  if(d.hillHold>0&&d.brakePedal>.05)return 'Hill hold ready. Release the brake, then use '+gas+' throttle.';
  if(d.hillHold>0)return 'Hill hold active. Try '+gas+' throttle and ease off the clutch.';
  if(d.gear===0){
    if(d.clutchPedal<.95)return 'Press the clutch fully before selecting a gear.';
    return speed<2?'Select 1 to pull away or R to reverse.':'Choose a gear to match your road speed.';
  }
  if(s.rpm<1300&&d.brakePedal>.05&&d.clutchPedal<.5)return 'Press the clutch before stopping to avoid a stall.';
  if(d.lug>.24&&d.gear>1)return 'Engine lugging. Ease off the throttle and shift down.';
  if(d.easing&&d.clutch>.01)return 'Easing the clutch out. Drag the slider for manual control.';
  if(d.pending||d.sync>0)return 'Matching gearbox speeds.';
  if(d.clutch>.6){
    if(speed<4){
      if(d.gear>1)return 'Select 1 for a standing start.';
      if(d.brakePedal>.05)return 'Release the brake when ready to pull away.';
      if(s.thr<.01)return 'Tap '+gas+' throttle, then Release on the clutch.';
      if(s.thr<launch(d)-.04)return 'Raise throttle to about '+gas+' before releasing the clutch.';
      if(s.thr>.45)return 'Ease the throttle before engaging the clutch.';
      return 'Tap Release to ease the clutch out gradually.';
    }
    if(d.targetRPM>6500)return 'Select a higher gear to avoid over-revving.';
    if(d.slip<-500)return 'Blip the throttle to match engine and gearbox speed.';
    return 'Ease out the clutch to engage the selected gear.';
  }
  if(!d.locked&&d.clutch>.01)return 'Clutch slipping. Add throttle gently and ease the clutch out.';
  if(d.gear<0)return 'Reversing. Stop before selecting a forward gear.';
  if(s.fcut)return 'Engine braking. Fuel delivery has stopped.';
  return d.gear<5?'Lift, press the clutch and select the next gear.':
    'Top gear. Lift to slow down or downshift for more torque.';
}

// Coordinates run from -1 to 1 on each axis. Only the selected gear
// captures a drag. Other buttons keep native tap and keyboard activation.
function shifter(gate,lever,s,shift,cue){
  let drag=null;
  const bound=a=>Math.max(-1,Math.min(1,a));
  function position(x,y){
    lever.style.left=(50+x*100/3)+'%';
    lever.style.top=(50+y*100/3)+'%';
  }
  const lane=g=>g===0?0:g<0?1:Math.floor((g-1)/2)-1;
  const row=g=>g===0?0:g>0&&g%2?-1:1;
  function reset(){
    drag=null;
    cue('');
    gate.classList.toggle('dragging',false);
    position(lane(s.drive.gear),row(s.drive.gear));
  }
  gate.onpointerdown=ev=>{
    const gear=s.drive.gear;
    if(drag||ev.button!==0||Number(ev.target.dataset.gear)!==gear)return;
    const rect=gate.getBoundingClientRect();
    gate.setPointerCapture(ev.pointerId);
    drag={id:ev.pointerId,gear,rect,x:lane(gear),y:row(gear),startX:ev.clientX,startY:ev.clientY,moved:false};
  };
  gate.onpointermove=ev=>{
    const d=drag;
    if(!d||d.id!==ev.pointerId)return;
    if(!d.moved){
      if(Math.hypot(ev.clientX-d.startX,ev.clientY-d.startY)<6)return;
      d.moved=true;
      gate.classList.add('dragging');
    }
    const x=bound(3*(ev.clientX-d.rect.left)/d.rect.width-1.5);
    const y=bound(3*(ev.clientY-d.rect.top)/d.rect.height-1.5);
    // Leave a slot through the neutral crossbar before moving sideways.
    // A straight 1→2 drag may cross the bar in a single pointer event.
    if(d.y*y>0&&Math.abs(y)>.3)d.y=y;
    else if(Math.abs(y)>.38&&Math.abs(x-Math.round(x))<.4){
      d.x=Math.round(x);d.y=y;
    }else{d.x=x;d.y=0}
    position(d.x,d.y);
    const target=Math.abs(d.y)<.5?0:2*(d.x+1)+(d.y<0?1:2);
    d.target=target===6?-1:target;
    cue('Select '+gearName(d.target));
  };
  gate.onpointerup=ev=>{
    const d=drag;
    if(!d||d.id!==ev.pointerId)return;
    gate.onpointermove(ev);
    const {left,top,width,height}=d.rect;
    const outside=ev.clientX<left-24||ev.clientX>left+width+24||
      ev.clientY<top-24||ev.clientY>top+height+24;
    if(d.moved&&!outside&&s.drive.gear===d.gear)shift(d.target);
    reset();
  };
  gate.onpointercancel=gate.onlostpointercapture=ev=>{if(drag&&ev.pointerId===drag.id)reset()};
  return reset;
}

function create({s,onShift,onClutch,onBrake,onThrottle,onRoad,onOptions,onReset}){
  const $=id=>document.getElementById(id);
  const panel=$('driveTools'),keys=$('driveShortcuts');
  const gears=[...$('driveGears').querySelectorAll('button')];
  const surfaces=[...$('driveSurface').querySelectorAll('button')];
  const left=document.querySelector('.left');
  const hintEl=$('driveHint'),needle=$('driveNeedle');
  let active=false,lastGear=null,lastSurface=null,lastRoad=-Infinity,warningUntil=0;
  const shift=command(onShift);
  let dragCue='',intervention='';
  const syncLever=shifter($('driveGears'),$('gearLever'),s,shift,text=>{
    dragCue=text;
    write('shiftCue',intervention||dragCue||'Drag or tap');
  });
  function write(id,text){
    const el=$(id);
    if(el.textContent!==text)el.textContent=text;
  }
  function range(id,number){
    const el=$(id);
    if(Number(el.value)!==number)el.value=String(number);
  }
  function quick(id,action,description){
    const el=$(id);
    if(el.textContent!==action||el.title!==description){
      el.textContent=action;
      el.title=description;
      el.setAttribute('aria-label',description);
    }
  }
  function toggle(id,output,on,working=false){
    const b=$(id),status=working?'Active':on?'On':'Off';
    if($(output).textContent===status)return;
    b.setAttribute('aria-pressed',on);
    b.classList.toggle('working',working);
    write(output,status);
  }
  function mode(on){
    active=on;
    panel.hidden=keys.hidden=!on;
    lastGear=lastSurface=null;lastRoad=-Infinity;warningUntil=0;
    syncLever();
    if(on)left.scrollTop=0;
  }
  function hint(text){
    if(!active)return;
    warningUntil=performance.now()+2600;
    write('driveHint',text);
    hintEl.classList.add('warn');
  }
  function tach(){
    if(!active)return;
    write('driveSpeed',tenth(s.drive.kmh));
    write('driveRPM',whole(s.rpm));
    needle.style.transform='scaleX('+Math.min(1,s.rpm/7000).toFixed(3)+')';
  }
  function update(now,paused){
    if(!active)return;
    const d=s.drive;
    if(d.gear!==lastGear){
      lastGear=d.gear;
      syncLever();
      write('driveGear',gearName(d.gear));
      for(const b of gears)b.setAttribute('aria-pressed',Number(b.dataset.gear)===d.gear);
    }
    if(d.surface!==lastSurface){
      lastSurface=d.surface;
      for(const b of surfaces)b.setAttribute('aria-pressed',b.dataset.surface===d.surface);
    }
    const abs=d.absEnabled&&d.absActive,tcs=d.tcsEnabled&&d.tcsActive;
    toggle('driveAssist','assistStatus',d.assist);
    toggle('driveABS','absStatus',d.absEnabled,abs);
    toggle('driveTCS','tcsStatus',d.tcsEnabled,tcs);
    intervention=abs?'ABS active':tcs?'TCS active':d.clutchTemp>=240?'Clutch hot':
      Math.max(Math.abs(d.frontSlip),Math.abs(d.rearSlip))>.2?'Wheel slip':'';
    write('shiftCue',intervention||dragCue||'Drag or tap');
    $('shiftCue').classList.toggle('warn',!!intervention);
    tach();
    // While the clutch is open, the white mark on the tach shows the
    // speed of the selected gear. It never commands the throttle.
    const match=d.gear&&d.clutch>.2&&Math.abs(d.kmh)>8&&d.targetRPM>400;
    const marker=$('matchMarker');
    marker.hidden=!match;
    if(match)marker.style.left=Math.min(99,100*d.targetRPM/7000).toFixed(2)+'%';
    const label=paused?'Paused':d.stalled?'Stalled':overspeed(s)?'Overspeed':
      intervention?intervention:d.hillHold>0?'Hill hold':match?'Rev match · '+whole(d.targetRPM)+' rpm':
      !d.gear?'Neutral':d.brake>.05?'Braking':d.clutch>=.64?'Clutch open':
      !d.locked?'Clutch slipping':s.fcut?'Engine braking':d.lug>.24?'Lugging':'Clutch locked';
    write('roadCondition',label);
    if(overspeed(s)||s.st==='crank')warningUntil=0;
    if(now>=warningUntil){
      write('driveHint',guide(s,paused,label));
      hintEl.classList.toggle('warn',overspeed(s)||!!d.stalled||s.cut||(s.rpm>6380&&s.thr>.7)||(d.lug>.24&&d.gear>1));
    }
    range('driveClutch',percent(d.easing?d.clutch:d.clutchPedal));range('driveBrake',percent(d.brakePedal));
    range('driveThrottle',percent(s.thr));
    $('biteZone').classList.toggle('engaging',d.clutch>=.28&&d.clutch<=.64);
    write('clutchPct',percent(d.clutch)+'%');
    write('brakePct',percent(d.brake)+'%');
    write('throttlePct',percent(s.thr)+'%');
    if(d.clutchPedal>=.95)quick('clutchQuick','Release',d.assist===false?'Release clutch immediately':'Release clutch gradually for launch');
    else quick('clutchQuick','Press','Press clutch fully');
    if(d.brakePedal>0)quick('brakeQuick','Release','Release brake');
    else quick('brakeQuick','Press','Press brake fully');
    if(s.thr>0)quick('throttleQuick','Lift','Lift off throttle');
    else{
      const gas=percent(launch(d))+'%';
      quick('throttleQuick',gas,'Hold '+gas+' throttle for launch');
    }
    write('driveState',overspeed(s)?'Overspeed':d.stalled?'Stalled':d.hillHold>0?'Hill hold':!d.gear?'Neutral':
      d.sync>0?'Synchronizing':d.locked?'Locked':d.clutch>=.64?'Clutch open':'Slipping');
    // Keep these speeds in the same frame as the corresponding status.
    write('driveSlip',d.gear?whole(d.locked?0:d.slip):'–');
    write('driveMatch',d.gear?whole(d.targetRPM):'–');
    write('driveFrontSlip',slipText(d.frontSlip));
    write('driveRearSlip',slipText(d.rearSlip));
    if(now-lastRoad<200)return;
    lastRoad=now;
    write('driveTrip',d.distance>=1000?(d.distance/1000).toFixed(2)+' km':Math.floor(d.distance)+' m');
    write('driveAvg',Number.isFinite(d.avg)?d.avg.toFixed(1):'–');
    write('driveTorque',whole(d.torque));
    write('driveTemp',whole(d.clutchTemp));
    write('driveForce',whole(d.force));
    write('driveAccel',tenth(d.accel));
    write('driveMass',whole(d.mass)+' kg');
    range('driveGrade',d.grade);
    range('drivePayload',d.payload);
    write('gradePct',(d.grade>0?'+':'')+d.grade+'%');
    write('payloadKg',d.payload+' kg');
  }
  // A new driver command supersedes the previous transient warning.
  function command(callback){
    return value=>{
      if(!active)return;
      warningUntil=0;lastRoad=-Infinity;
      callback(value);
    };
  }
  for(const b of gears)b.onclick=()=>shift(Number(b.dataset.gear));
  for(const b of surfaces)b.onclick=command(()=>onOptions({surface:b.dataset.surface}));
  $('driveAssist').onclick=command(()=>onOptions({assist:s.drive.assist===false}));
  $('driveABS').onclick=command(()=>onOptions({absEnabled:!s.drive.absEnabled}));
  $('driveTCS').onclick=command(()=>onOptions({tcsEnabled:!s.drive.tcsEnabled}));
  $('driveClutch').oninput=command(()=>onClutch(Number($('driveClutch').value)/100));
  $('driveBrake').oninput=command(()=>onBrake(Number($('driveBrake').value)/100));
  $('driveThrottle').oninput=command(()=>onThrottle(Number($('driveThrottle').value)/100));
  $('clutchQuick').onclick=command(()=>{
    if(s.drive.clutchPedal>=.95)onClutch(0,s.drive.assist!==false);
    else onClutch(1);
  });
  $('brakeQuick').onclick=command(()=>onBrake(s.drive.brakePedal>0?0:1));
  $('throttleQuick').onclick=command(()=>onThrottle(s.thr>0?0:launch(s.drive)));
  $('driveGrade').oninput=$('drivePayload').oninput=command(()=>
    onRoad(Number($('driveGrade').value),Number($('drivePayload').value)));
  $('driveReset').onclick=command(onReset);
  return {mode,hint,update,tach};
}

if(typeof module!=='undefined'&&module.exports)module.exports={create};
else window.FBDriver={create};
})();
