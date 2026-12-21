// Check the serialized worklet without requiring a browser or sound card.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm');
global.window=global;
const DSP=require('../js/dsp.js'),Sim=require('../js/sim.js');
require('../js/cycle.js');
const Voice=vm.runInNewContext('('+DSP.toString()+')');
const parked={drive:1,gear:0,shaft:0,input:0,vehicle:0,shifts:0,slipPower:0,
  lug:0,brake:0,transmitted:0,sync:0};
function render(d,seconds){
  const n=Math.round(seconds*d.sr),l=new Float32Array(n),r=new Float32Array(n);
  d.process(l,n,r);
  let power=0,side=0;
  for(let i=0;i<n;i++){
    assert(Math.max(Math.abs(l[i]),Math.abs(r[i]))<.98,'clipped or non-finite output');
    power+=l[i]**2+r[i]**2;
    side+=(l[i]-r[i])**2;
  }
  function amplitude(hz){
    const step=2*Math.PI*hz/d.sr;
    let a=0,b=0;
    for(let i=0;i<n;i++){a+=l[i]*Math.sin(step*i);b+=l[i]*Math.cos(step*i)}
    return 2*Math.hypot(a,b)/n;
  }
  return {l,power:power/(2*n),side,amplitude};
}
function acoustics(sr){
  // Hold the transmission at 30 rev/s without any combustion or starter
  // samples. The reverse idler, second gear and pinion have different tones.
  const rolling={...parked,shaft:1800,vehicle:Math.PI*.309*60/4.111};
  const second={...rolling,gear:2,input:3398.4};
  function sample(o){
    const d=new DSP(sr);
    d.set(o);render(d,.24);
    return render(d,.30);
  }
  const pull=sample({...second,transmitted:176});
  const coast=sample({...second,transmitted:-45});
  const neutral=sample(rolling),free=sample(second);
  const reverse=sample({...rolling,gear:-1,shaft:-1800,vehicle:-rolling.vehicle,input:6000,transmitted:120});
  const mesh=30*34,diff=30*9;
  assert(pull.amplitude(mesh)>free.amplitude(mesh)*3);
  assert(coast.amplitude(mesh)>free.amplitude(mesh)*3);
  assert(pull.amplitude(diff)>neutral.amplitude(diff)*2);
  assert(pull.amplitude(mesh)>neutral.amplitude(mesh)*8);
  assert(reverse.amplitude(30*40)>pull.amplitude(mesh)*2);
  assert(reverse.amplitude(30*80)>pull.amplitude(2*mesh)*3);
  const fast=sample({...rolling,vehicle:rolling.vehicle*2,shaft:3600});
  assert(fast.power>neutral.power*1.6&&fast.side>0);
  // Tire contact continues with the engine stopped. Wet asphalt should
  // move more energy towards spray hiss than the gravel texture does.
  const wet=sample({...rolling,surface:'wet'}),gravel=sample({...rolling,surface:'gravel'});
  const brightness=({l,power})=>{
    let high=0;
    for(let i=1;i<l.length;i++)high+=(l[i]-l[i-1])**2;
    return high/l.length/power;
  };
  assert(wet.power>neutral.power*1.5&&gravel.power>neutral.power*1.5);
  assert(brightness(wet)>brightness(gravel)*1.5);
  const skid=sample({...rolling,frontSlip:-.8});
  assert(skid.power>neutral.power*4);
  assert(sample({...rolling,rearSlip:.7}).power>neutral.power*4);
  assert(sample({...rolling,absActive:true,relief:.5}).power>neutral.power*1.5);
  assert.equal(sample({...parked,surface:'wet',absActive:true}).power,0);
  assert.equal(sample({...parked,surface:'gravel',clutchTemp:320}).power,0);
  assert.equal(sample({...second,mechMix:0}).power,0);
  assert.equal(sample({...second,vol:0}).power,0);
  // Dissipated power should produce friction sound. An unloaded input or
  // a stationary clutch transmitting zero slip power should stay quiet.
  const holding={...parked,gear:1,transmitted:60};
  assert.equal(sample(holding).power,0);
  assert(sample({...holding,slipPower:6}).power>1e-6);
  const slipping={...holding,slipPower:8};
  assert(sample({...slipping,clutchTemp:310}).power>sample(slipping).power*2);
  assert.equal(sample({...holding,clutchTemp:310}).power,0);
  const engine={...second,on:1,rpm:1300,load:.8,thr:.7,view:1};
  assert.notDeepEqual(sample(engine).l,sample({...engine,lug:.85}).l);
  assert.deepEqual(sample({...engine,mechMix:0}).l,
    sample({...engine,drive:0,mechMix:0}).l,'no road or gear leakage in isolated intake/exhaust');

  const d=new Voice(sr);
  d.set(parked);render(d,.1);
  const selected={...parked,gear:1,shifts:1};
  d.set(selected);assert(render(d,.1).power>1e-5);
  d.set(selected);assert(render(d,.1).power<1e-10,'repeated shift sound');
  // These transients can arrive even when shaft speeds are zero in the
  // next snapshot. A stale or duplicate packet must not create a new one.
  const grind={...selected,grindCount:1,grindSeverity:.72};
  d.set(grind);const scrape=render(d,.16);
  assert(scrape.power>1e-4);
  d.set(grind);render(d,.24);
  d.set(grind);assert(render(d,.10).power<1e-10,'repeated gear grind');
  const lash={...grind,impactCount:1,impactSeverity:.83};
  d.set(lash);const clunk=render(d,.12);
  assert(clunk.power>1e-5&&brightness(clunk)<brightness(scrape)*.15);
  d.set(lash);render(d,.25);
  d.set(lash);assert(render(d,.1).power<1e-10,'repeated lash impact');
  d.set(parked);assert(render(d,.1).power<1e-10,'trip reset replayed contact');
  d.set(rolling);render(d,.1);
  d.set({drive:0});render(d,.5);
  assert(render(d,.1).power<1e-12,'transmission must fade on leaving Drive');
  return 10*Math.log10(pull.power);
}
const levels=[44100,48000,96000].map(acoustics);
assert(Math.max(...levels)-Math.min(...levels)<1);

// Real engine, clutch and road model. Even after key-off in neutral, the
// wheels and final drive keep moving and only go silent when parked.
const s=Sim.create(FBCycle.create(),{start:'warm',ambient:20}),d=new DSP(48000);
const initial=DSP.packet(s,{});
assert.equal(initial.drive,0);
s.selectMode('drive');s.idle();
const snapshot=DSP.packet({...s,drive:{...s.drive,surface:'wet',frontSlip:.2,rearSlip:-.08,
  front:10,rear:2,speed:2,brake:.9,frontPressure:.46,rearPressure:.61,absActive:true,
  impactCount:3,impactSeverity:.55,grindCount:2,grindSeverity:.46,clutchTemp:159}},{});
assert.equal(snapshot.surface,'wet');
assert(Math.abs(snapshot.relief-.44)<1e-6&&Math.abs(snapshot.patch-1.382)<1e-6);
assert.deepEqual([snapshot.frontSlip,snapshot.rearSlip,snapshot.clutchTemp,snapshot.impactCount,
  snapshot.impactSeverity,snapshot.grindCount,snapshot.grindSeverity],[.2,-.08,159,3,.55,2,.46]);
const send=()=>d.set(DSP.packet(s,{view:1}));
function run(n){
  let result;
  for(let frame=0;frame<n;frame++){
    s.step(1/60);send();
    result=render(d,1/60);
  }
  return result;
}
send();run(12);assert(s.shift(1));run(12);
s.thr=.26;run(15);s.clutch(.41);run(60);s.clutch(0,true);
s.thr=.66;run(75);assert(s.drive.locked&&s.drive.kmh>12);
s.thr=0;s.clutch(1);run(12);assert(s.shift(0));s.stop();
const rolling=run(210);
assert.equal(s.rpm,0);assert(s.drive.kmh>5&&rolling.power>1e-6);
s.drive.brakePedal=.9;run(90);s.clutch(0);
assert(run(60).power<1e-10);
assert.equal(s.drive.speed,0);
console.log('Drive audio passed mesh, reverse, hot clutch, detents, grind, lash, surfaces, skid, ABS, solo and shutdown checks at 44.1, 48 and 96 kHz.');
