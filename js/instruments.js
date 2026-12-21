// The instruments sample simulated time, even while the panel is closed.
// Drawing and UI updates share the dashboard scheduler.
(function(){
'use strict';
const clamp01=n=>Math.min(1,Math.max(0,n));
const formatTime=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(Math.floor(s%60)).padStart(2,'0');
const degree=n=>Math.round(n)+'°C';
const percent=n=>Math.round(n*100)+'%';
const set=(el,value)=>{if(el.textContent!==value)el.textContent=value};

// Store at most one pair per simulated second. A manual cooling jump starts
// a fresh line rather than inventing samples in the skipped interval.
function timeline(){
  const count=601,history=new Float64Array(3*count);
  let size=0,head=0,last=-Infinity,revision;
  function record(t){
    const at=t.elapsed;
    if(revision!==t.revision||at<last||at-last>5){
      revision=t.revision;
      size=head=0;
      last=-Infinity;
    }
    if(at-last<1)return false;
    history[head*3]=last=at;
    history[head*3+1]=t.coolant;history[head*3+2]=t.oil;
    head=(head+1)%count;
    size=Math.min(size+1,count);
    return true;
  }
  function plot(t){
    const start=(head-size+count)%count;
    const duration=t.elapsed-history[3*start];
    const span=duration>300?600:duration>120?300:duration>60?120:60;
    let high=Math.max(120,t.oil,t.coolant);
    for(let j=0;j<size;j++){
      const i=3*((start+j)%count);
      high=Math.max(high,history[i+1],history[i+2]);
    }
    high=20*Math.ceil(high/20);
    const y=v=>(70-clamp01((v+20)/(high+20))*60).toFixed(1);
    let water='',oil='';
    for(let j=0;j<size;j++){
      const i=3*((start+j)%count);
      const age=t.elapsed-history[i];
      if(age>span||age<.01)continue;
      const x=(water?'L':'M')+(272-236*age/span).toFixed(1)+' ';
      water+=x+y(history[i+1]);oil+=x+y(history[i+2]);
    }
    const end=water?'L272 ':'M272 ';
    return {span:span/60,high,middle:(high-20)/2,water:water+end+y(t.coolant),
      oil:oil+end+y(t.oil),endWater:y(t.coolant),endOil:y(t.oil)};
  }
  return {record,plot};
}

function create({s,onReset,onCool,onLoad,onOpen,onCrank,onRelease}){
  const $=id=>document.getElementById(id);
  const panel=$('thermalPanel'),button=$('thermalOpen'),start=$('heatStart');
  const ambient=$('ambient'),note=$('thermalNote');
  const cold=$('coldSoak'),warm=$('warmStart'),cool=$('coolSoak');
  const right=document.querySelector('.right'),dock=matchMedia('(min-width:1101px)');
  const history=timeline();
  let paused=false,service=false,revision,pending=false;
  let lastGraph=-Infinity,lastVapor=-Infinity,vapor=null,visible=true;
  let held=null,action='';
  const fmt=new Intl.NumberFormat('en-US');
  function value(id,v){set($(id),String(v))}
  function graph(t){
    const a=history.plot(t);
    $('waterTrace').setAttribute('d',a.water);
    $('oilTrace').setAttribute('d',a.oil);
    $('waterEnd').setAttribute('cy',a.endWater);
    $('oilEnd').setAttribute('cy',a.endOil);
    value('heatMax',a.high);value('heatMid',a.middle);
    value('heatSpan','−'+a.span+' min');
  }
  function drawVapor(now=performance.now()){
    if(!panel.open||!visible||now-lastVapor<1000/24)return;
    if(!vapor)vapor=FBVapor.create($('exhaustView'));
    vapor.draw(s);
    lastVapor=now;
  }
  if('IntersectionObserver' in window){
    new IntersectionObserver(entries=>{
      visible=entries[entries.length-1].isIntersecting;
      if(visible)drawVapor(performance.now());
    },{root:panel}).observe($('exhaustView'));
  }

  const unlocked=()=>s.st==='off'&&s.rpm===0&&s.parked()&&!service;
  function lock(input,disabled){
    if(input.disabled!==disabled)input.disabled=disabled;
  }
  function setup(){
    const t=s.thermal,ready=unlocked();
    if(!ready||!pending){
      if(Number(ambient.value)!==t.ambient)ambient.value=String(t.ambient);
      pending=false;
    }
    const temp=Number(ambient.value);
    const air=temp+' °C';
    if($('ambientValue').value!==air){
      $('ambientValue').value=air;
      ambient.setAttribute('aria-valuetext',temp+' degrees Celsius');
    }
    lock(ambient,!ready);lock(cold,!ready);lock(warm,!ready);
    lock(cool,!ready||pending);
    const needClutch=s.st==='off'&&!service&&s.mode==='drive'&&s.drive.clutchPedal<.85;
    lock(start,needClutch||service||pending||(s.st==='off'&&s.rpm>0));
    note.classList.toggle('pending',pending);
    const hint=service?'Select Free rev or Dyno to set up a start.':
      !s.parked()?'Stop the car to change start conditions.':
      needClutch?'Press the clutch in Drive before starting.':
      !ready?'Stop the engine to change start conditions.':
      pending?'Current air '+degree(t.ambient)+'. Choose Cold soak or Warm engine to apply.':
      action||'Cold soak sets all temperatures to ambient.';
    set(note,hint);
  }
  function render(now,force=false){
    const t=s.thermal,run=s.st==='run',crank=s.st==='crank',coast=!run&&!crank&&s.rpm>0;
    setup();
    value('thermalRpm',paused?'Paused':service?'Service':fmt.format(Math.round(s.rpm))+' rpm');
    value('heatState',crank?'Cranking':run&&t.heatRequest>.1?'Catalyst heat':
      t.cold<.04?'Warm':run?'Warming up':Math.abs(t.block-t.ambient)<1?'Cold soak':
      t.block<40?'Cold':'Part warm');
    value('inletC',t.inlet.toFixed(1));
    const crankSeconds=crank?s.stT:t.lastStart;
    value('crankTime',crankSeconds>0?crankSeconds.toFixed(2)+' s':'–');
    value('coolantC',t.coolant.toFixed(1));value('oilC',t.oil.toFixed(1));
    value('oilBar',t.oilBar.toFixed(2));
    value('oilViscosity',t.viscosity<100?t.viscosity.toFixed(1):fmt.format(Math.round(t.viscosity)));
    value('thermostat',t.thermostat<.005?'Closed':percent(t.thermostat)+' open');
    value('fanState',t.fan<.005?'Off':percent(t.fan));
    value('plumeState',degree(t.tail)+(run&&t.vapor>.02?' · Mist':''));
    value('exhaustC',Math.round(t.egt));value('catalystC',Math.round(t.catalyst));
    value('fuelMode',crank?'Cranking':!run?'Off':s.cut?'Rev limit':s.fcut?'Fuel cut':t.closedLoop?'Closed loop':'Open loop');
    const firing=run&&s.burn&&t.lambda>0;
    value('lambda',firing?t.lambda.toFixed(2):'–');
    value('afr',firing?(14.7*t.lambda).toFixed(1)+' : 1':'–');
    value('fuelRate',t.fuelLph.toFixed(2));value('fuelUsed',t.fuelLitres.toFixed(3));
    value('enrichment',t.fuelLph>0?percent(t.enrichment):'–');
    value('sparkTime',s.burn||crank?Math.abs(s.adv).toFixed(1)+'° '+(s.adv<0?'ATDC':'BTDC'):'Off');
    value('idleTarget',fmt.format(Math.round(t.idleTarget)));value('runTime',formatTime(t.runningTime));
    value('elapsedTime',formatTime(t.elapsed));value('blockC',t.block.toFixed(1));
    if($('accessory').checked!==!!t.accessory)$('accessory').checked=!!t.accessory;
    const startText=service?'Service lock':coast?'Stopping…':crank?'Cranking…':run?'Stop engine':'Hold to start';
    start.classList.toggle('run',run);
    value('heatStartText',startText);
    $('heatFill').style.transform='scaleX('+(crank?clamp01(t.startProgress):0)+')';
    if(force||now-lastGraph>=1000){graph(t);lastGraph=now}
    if(force||!run)drawVapor(now);
  }
  function update(now,isPaused,inService){
    paused=isPaused;service=inService;
    const t=s.thermal;
    if(!t)return;
    const reset=revision!==t.revision;
    if(reset){
      revision=t.revision;
      pending=false;
      lastVapor=-Infinity;
      vapor?.clear();
    }
    if(s.st!=='off'||service){pending=false;action=''}
    history.record(t);
    value('thermalQuick',degree(t.coolant));
    if(panel.open)render(now,reset);
  }
  function apply(kind){
    if(!unlocked()||(kind==='cool'&&pending))return;
    if(kind==='cool')onCool();
    else onReset(kind,Number(ambient.value));
    pending=false;
    action=kind==='cool'?'Advanced 10 min with the engine off.':
      kind==='cold'?'Cold soak applied at '+degree(s.thermal.ambient)+'.':'Warm engine ready at '+degree(s.thermal.ambient)+' ambient.';
    lastGraph=lastVapor=-Infinity;
    update(performance.now(),paused,service);
  }
  ambient.oninput=()=>{
    pending=Number(ambient.value)!==s.thermal.ambient;
    action='';
    setup();
  };
  cold.onclick=()=>apply('cold');
  warm.onclick=()=>apply('warm');
  cool.onclick=()=>apply('cool');
  $('accessory').onchange=ev=>onLoad(ev.target.checked);

  function begin(key){
    if(held!==null||start.disabled||s.st==='crank')return;
    pending=false;
    held=key;onCrank();
  }
  function end(){
    if(held===null)return;
    held=null;onRelease();
  }
  start.addEventListener('pointerdown',ev=>{
    if(ev.button!==0||held!==null)return;
    ev.preventDefault();start.setPointerCapture(ev.pointerId);begin(ev.pointerId);
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture']){
    start.addEventListener(name,ev=>{if(ev.pointerId===held)end()});
  }
  start.addEventListener('contextmenu',ev=>ev.preventDefault());
  start.addEventListener('keydown',ev=>{
    if(ev.key===' '||ev.key==='Enter'){
      ev.preventDefault();
      if(!ev.repeat)begin(ev.key);
    }
  });
  start.addEventListener('keyup',ev=>{if(ev.key===held){ev.preventDefault();end()}});
  start.addEventListener('blur',end);
  window.addEventListener('blur',end);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)end()});

  function closed(){
    if(panel.open)return;
    end();
    pending=false;action='';
    right.hidden=false;
    button.setAttribute('aria-expanded','false');
    vapor?.clear();
    lastVapor=-Infinity;
  }
  function close(){if(panel.open){panel.close();closed()}}
  button.onclick=()=>{
    if(panel.open){close();return}
    onOpen();
    panel.classList.toggle('docked',dock.matches);
    if(dock.matches){right.hidden=true;panel.show()}
    else panel.showModal();
    button.setAttribute('aria-expanded','true');
    panel.scrollTop=0;
    render(performance.now(),true);
  };
  $('thermalClose').onclick=$('thermalDone').onclick=close;
  panel.addEventListener('close',closed);
  dock.addEventListener('change',close);
  return {update,drawVapor,close,get open(){return panel.open}};
}

const api={create,timeline};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBInstruments=api;
})();
