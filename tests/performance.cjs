'use strict';
const assert=require('node:assert/strict');
const {create,scheduler}=require('../js/performance.js');
global.window=global;
const sim=require('../js/sim.js');
require('../js/cycle.js');
const DSP=require('../js/dsp.js');
for(const small of [false,true]){
  const live=create({small});
  const tick=(dt,n)=>{for(let i=0;i<n;i++)live.observe(dt)};
  const best=live.level;
  tick(.3,40);assert.equal(live.level,best,'ignore suspended frames');
  tick(.012,160);assert.equal(live.level,best);
  tick(.049,200);assert.equal(live.level,4);
  const fallback=live.settings(390,844,3);
  assert.deepEqual(fallback,{ratio:1,post:false,shadows:false});
  tick(.016,200);assert.equal(live.level,4,'do not oscillate on transient improvement');
  tick(.016,5500);assert.equal(live.level,best,'recover after sustained headroom');
  live.select('quality');
  tick(.055,200);assert.equal(live.level,best);
  live.select('battery');
  assert.equal(live.settings(390,844,3).shadows,false);
  assert.ok(live.settings(390,844,3).ratio<=1.25);
  live.select('auto');assert.equal(live.level,best);
  assert.ok(live.settings(3840,2160,3).ratio**2*3840*2160<=3200001);
}
const hq=create({small:true,force:true});
hq.select('battery');
assert.deepEqual(hq.settings(390,844,3),{ratio:2,shadows:true,post:true});

// The presentation rate can drop without changing any crank events or samples.
function run(hz,mode,drive=false){
  const s=sim.create(FBCycle.create(),{start:'cold',ambient:10}),d=new DSP(48000),perf=create({small:true});
  const output=new Float32Array(48000*4);
  const events=[];
  let rendered=0;
  perf.select(mode);
  if(drive)s.selectMode('drive');
  s.start();
  for(let k=0;k<4*hz;k++){
    if(drive){
      if(k===1.5*hz){assert(s.shift(1));s.thr=.22;s.clutch(0,true)}
      if(k===3*hz)s.thr=.81;
    }else s.thr=+(k>=2*hz&&k<3*hz);
    s.step(1/hz);
    const o=DSP.packet(s,{view:2,vol:.8});
    events.push(...s.events);
    d.set(o);
    const block=output.subarray(Math.round(k*48000/hz),Math.round((k+1)*48000/hz));
    d.process(block,block.length);
    if(perf.due(1000*k/hz,false))rendered++;
  }
  if(drive)assert(s.drive.kmh>10&&s.drive.locked);
  return {rendered,events,output,drivetrain:s.drive};
}
for(const drive of [false,true])for(const hz of [60,90,120]){
  const eco=run(hz,'battery',drive),auto=run(hz,'auto',drive);
  assert.deepEqual(eco.drivetrain,auto.drivetrain);
  assert.equal(eco.rendered,120);assert.equal(auto.rendered,240);
  assert.deepEqual(eco.events,auto.events);assert.deepEqual(eco.output,auto.output);
  assert.ok(auto.output.some(v=>Math.abs(v)>.01));
}
// Deterministic demand scheduling, including a hidden tab and coalesced wakeups.
const callbacks=new Map(),first=[];
let id=0,active=false;
const frames=scheduler((t,fresh)=>{first.push(fresh);return active},
  fn=>{callbacks.set(++id,fn);return id},n=>callbacks.delete(n));
function paint(){assert.equal(callbacks.size,1);const f=callbacks.get(id);callbacks.delete(id);f(1)}
frames.wake();frames.wake();paint();
assert.equal(callbacks.size,0);assert.ok(frames.resting);
active=true;frames.wake();paint();paint();
frames.hide(true);frames.wake();assert.equal(callbacks.size,0);
active=false;frames.hide(false);paint();assert.ok(frames.resting);
assert.deepEqual(first,[true,true,false,true]);
console.log('Adaptive quality, demand rendering and identical Eco crank events and audio passed at 60/90/120 Hz.');

// Rate changes and input edges share one cursor. A 4 ms tip-in can be
// shorter than a rendered frame, but it still has to reach the ECU.
{
  const {engineClock,mountRoll}=require('../js/performance.js');
  const s=sim.create();s.idle();
  let time=0,tick=null;
  const cursor=engineClock(dt=>s.step(dt),()=>time,(fn,ms)=>{
    assert.equal(ms,10);assert.equal(tick,null);tick=fn;return 1;
  },id=>{assert.equal(id,1);tick=null});
  cursor.active(true);cursor.active(true);
  time=10;tick();cursor.flush();
  time=13;cursor.flush();s.thr=1;
  time=17;cursor.flush();s.thr=0;assert(s.thS>.08);
  time=20;tick();assert.equal(s.time,.02);
  time=130;cursor.flush(10);tick();assert.equal(s.time,.13);
  cursor.active(false);assert.equal(tick,null);
  time=4130;cursor.flush();cursor.active(true);
  time+=10;tick();assert.equal(s.time,.14);
  cursor.active(false);
  const auto=create();
  assert(!auto.observe(.08));assert(!auto.observe(.08));assert(auto.observe(.08));
  assert(!auto.settings(1280,720,1).shadows);
  s.halt();assert.equal(mountRoll(s),0);
  s.start();
  let peak=0,physical=0;
  for(let i=0;i<3000;i++){
    if(i===1800)s.thr=1;
    s.step(1/sim.HZ);
    peak=Math.max(peak,Math.abs(mountRoll(s)));
    physical=Math.max(physical,Math.abs(s.roll));
  }
  assert(peak>physical*1.45&&peak<=1.65*Math.PI/180);
}
console.log('Live timer, short taps, pause, adaptive startup and displayed mount travel passed.');
