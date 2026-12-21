// Run the worklet class in isolation with the same packets as the dashboard.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm');
global.window=global;
const DSP=require('../js/dsp.js');
const Voice=vm.runInNewContext('('+DSP.toString()+')');
const rates=[44100,48000,96000];
const rig={gasK:273.15,midK:290,rearK:272,inletK:280,oilBar:2,coolOil:0};
function render(d,seconds){
  const count=Math.round(d.sr*seconds),l=new Float32Array(count),r=new Float32Array(count);
  d.process(l,count,r);
  let power=0;
  for(let i=0;i<count;i++){
    assert.ok(Math.max(Math.abs(l[i]),Math.abs(r[i]))<.99,'clipped or invalid output');
    power+=(l[i]*l[i]+r[i]*r[i])*.5;
  }
  return {l,r,power:power/count};
}

// Probe propagation independently from the engine simulation and mixer.
function checkPipe(sr){
  const d=new Voice(sr,{headerLengths:{1:.71}});
  d.set(rig);render(d,.04);
  const speed=Math.sqrt(1.34*289*rig.gasK);
  assert.ok(Math.abs(d.speed-speed)<1e-6);
  assert.ok(Math.abs(d.D-2.02*sr/Math.sqrt(1.36*289*rig.midK))<1e-5);
  assert.ok(Math.abs(d.D2-.71*sr/Math.sqrt(1.38*289*rig.rearK))<1e-5);
  const inlet=d.inletSpeed;
  d.charge[0]=1;d.event(0,'evo',1600,120/1600);
  let m=0,a=0;
  for(let i=0;i<d.L;i++){
    m+=d.bx[i]*((i-d.w)&d.m);a+=d.bx[i];
  }
  assert.ok(Math.abs(m/a/sr-(40/48000+.71/speed))<1e-8);
  d.set({gasK:750,inletK:310});render(d,.2);
  assert.ok(d.speed>speed&&d.inletSpeed>inlet);
}

function steady(sr,mix){
  const d=new Voice(sr);
  d.set({...rig,rpm:910,on:1,load:.18,thr:.11,...mix});
  render(d,.24);
  return render(d,.2);
}
function checkSources(sr){
  // Separate the cold oil effect from rpm, load and gas temperature.
  const engine={intakeMix:0,exhaustMix:0};
  const normal=steady(sr,engine);
  const dry=steady(sr,{...engine,oilBar:.12,coolOil:1});
  const fan=steady(sr,{...engine,fan:1});
  assert.notDeepEqual(normal.l,dry.l);
  assert.notDeepEqual(normal.l,fan.l);
  const tail={view:2,intakeMix:0,mechMix:0};
  const pipe=steady(sr,tail);
  assert.deepEqual(pipe.l,steady(sr,{...tail,oilBar:.12,coolOil:1,fan:1}).l);
  assert.notDeepEqual(pipe.l,steady(sr,{...tail,afterStart:1}).l);
  const d=new Voice(sr);
  d.set({...rig,rpm:0,on:0,fan:1});
  assert.equal(render(d,.32).power,0,'no electric fan leak after shutdown');
}
for(const sr of rates){checkPipe(sr);checkSources(sr)}

require('../js/thermal.js');
const sim=require('../js/sim.js');
require('../js/cycle.js');
function startRun(sr,start){
  const s=sim.create(FBCycle.create(),{start,ambient:10});
  const d=new Voice(sr,sim.GEARS);
  const packet=()=>DSP.packet(s,{view:0,vol:.8});
  const initial=packet();
  assert.ok(initial.gasK>250&&initial.midK>250&&initial.rearK>250);
  let catchTime=0,power=0;
  s.start();d.set(packet());
  for(let frame=0;frame<240;frame++){
    s.step(1/60);d.set(packet());
    const out=render(d,1/60);
    if(frame>=180)power+=out.power/60;
    if(s.st==='run'&&!catchTime)catchTime=s.time-s.stT;
  }
  assert.ok(catchTime>0&&power>1e-5&&d.thermal);
  assert.equal(d.timeline.latest,s.time);
  assert.ok([d.timeline.prev,...d.timeline.frames].some(o=>d.t.gasK===o.gasK));
  assert.ok(Math.abs(d.hot-(s.thermal.egt+273.15))<30);
  const result={catchTime,idle:s.rpm,level:10*Math.log10(power)};
  s.stop();
  let residual=0;
  for(let frame=0;frame<240;frame++){
    s.step(1/60);d.set(packet());
    const out=render(d,1/60);
    if(frame>=234)residual+=out.power;
  }
  assert.ok(!s.rpm&&residual<1e-10,'engine must settle to silence after coast-down');
  return result;
}
const reference={};
for(const start of ['cold','warm']){
  const runs=rates.map(sr=>startRun(sr,start));
  reference[start]=runs[0];
  for(const r of runs){
    assert.equal(r.idle,runs[0].idle);
    assert.equal(r.catchTime,runs[0].catchTime);
    assert.ok(Math.abs(r.level-runs[0].level)<1.25);
  }
  console.log(start+' start, engine bay RMS dBFS',runs.map(r=>r.level.toFixed(1)));
}
assert.ok(reference.cold.catchTime>reference.warm.catchTime);
assert.ok(reference.cold.idle>reference.warm.idle);
assert.ok(reference.cold.level>reference.warm.level);
console.log('Thermal propagation, intake tuning, separate fan/oil/exhaust sources and stereo starts passed.');
