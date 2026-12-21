/* Signal checks are for the simulated car. These are neither microphone SPL
   specifications nor targets measured on an instrumented FB20. */
'use strict';
const assert=require('node:assert/strict');
global.window=global;
const sim=require('../js/sim.js'), DSP=require('../js/dsp.js');
require('../js/cycle.js');
const db=x=>20*Math.log10(Math.max(x,1e-12));

function render(d,seconds){
  const n=Math.round(seconds*d.sr),l=new Float32Array(n),r=new Float32Array(n);
  d.process(l,n,r);
  let sum=0,diff=0,hi=0,peak=0;
  for(let i=0;i<n;i++){
    peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));
    sum+=(l[i]+r[i])**2;diff+=(l[i]-r[i])**2;
    if(i)hi+=(l[i]-l[i-1])**2;
  }
  assert.ok(peak<.99,'non-finite or clipped output');
  return {l,r,rms:Math.sqrt(sum/n)/2,width:Math.sqrt(diff/sum),peak,brightness:Math.sqrt(hi/sum)};
}
function bin(x,f,sr){
  const k=2*Math.cos(2*Math.PI*f/sr);
  let a=0,b=0;
  for(let i=0;i<x.length;i++){
    const t=k*a-b+x[i]*(.5-.5*Math.cos(2*Math.PI*i/x.length));
    b=a;a=t;
  }
  return Math.sqrt(a*a+b*b-k*a*b)/x.length;
}
function motor(d,s,mix={}){
  d.set({time:s.time,events:s.events,rpm:s.rpm,angle:s.angle,load:s.load,thr:s.plate,
    cut:+s.cut,fcut:+s.fcut,crank:+(s.st==='crank'),on:+(s.st==='run'),...mix});
}
function steady(sr,view,load=1,mix={}){
  const d=new DSP(sr,sim.GEARS);
  d.set({rpm:4200,on:1,thr:load,load,view,...mix});
  render(d,.48);
  return render(d,.5);
}
const allOff={mechMix:0,intakeMix:0,exhaustMix:0};
const levels=[[],[],[]];
for(const sr of [44100,48000,96000]){
  const off=new DSP(sr);
  off.set({rpm:0,on:0,thr:1,load:0});
  assert.equal(render(off,.36).peak,0,'throttle must be silent on a stopped engine');
  const views=[0,1,2].map(view=>steady(sr,view));
  for(const [v,x] of views.entries()){
    assert.ok(x.rms>.01 && x.width>.015 && x.width<.6,'stereo balance');
    assert.ok(bin(x.l,140,sr)>5*bin(x.l,147,sr),'missing second engine order');
    levels[v].push(db(x.rms));
    assert.equal(steady(sr,v,1,allOff).peak,0,'muted bus leaked');
  }
  assert.ok(views[1].brightness<views[0].brightness*.67,'cabin lost its high frequency attenuation');
  assert.ok(views[2].rms>views[1].rms,'rear should be more direct');
  const solo=['mechMix','intakeMix','exhaustMix'].map(k=>steady(sr,0,1,{...allOff,[k]:1}));
  for(const stem of solo)assert.ok(stem.rms>.005);
  assert.ok(solo[0].brightness>solo[2].brightness,'mechanical transients should be distinguishable');
  assert.ok(views[2].rms>steady(sr,2,.15).rms*1.65,'charge needs audible headroom at constant speed');
  const custom=steady(sr,2,1,{rumble:1});
  assert.ok(bin(custom.l,70,sr)>bin(views[2].l,70,sr)*1.5,'alternate header lacks asymmetry');
  // A changed perspective ramps new paths in instead of snapping.
  const a=new DSP(sr),b=new DSP(sr);
  for(const d of [a,b]){
    d.set({on:1,rpm:3000,load:.57,thr:.6});render(d,.14);
  }
  a.set({view:2,mechMix:0});
  const moved=render(a,.19),still=render(b,.19);
  assert.ok(Math.abs(moved.l[0]-still.l[0])<.002 && a.tail>.995);
  assert.notDeepEqual(moved.l.slice(-100),still.l.slice(-100));
  a.set({vol:0});render(a,.4);assert.ok(render(a,.04).peak<1e-8);
  // Verify the actual evolving read time and the impulse arrival in a hot
  // primary, independently of the nominal cold-start test in exterior.cjs.
  const hot=new DSP(sr,{...sim.GEARS,headerLengths:{1:.690612}});
  const initial=hot.D;
  hot.set({on:1,rpm:6150,load:1,thr:1});render(hot,1.2);
  const speed=hot.speed;
  assert.ok(speed>520&&speed<650&&hot.D<initial);
  hot.bx.fill(0);hot.charge[0]=1;hot.event(0,'evo',6150,120/6150);
  let m=0;
  for(let i=0;i<hot.L;i++)m+=hot.bx[i]*((i-hot.w)&hot.m);
  const magnitude=hot.bx.reduce((a,b)=>a+b,0);
  assert.ok(Math.abs(m/magnitude/sr-(40/48000+.690612/speed))<1e-8);
  hot.set({thr:0,fcut:1,load:0});render(hot,.48);
  assert.ok(hot.speed<speed,'overrun must cool the hot pipe');
  console.log(sr+' Hz • RMS dBFS (bay, cabin, tip)',views.map(v=>db(v.rms).toFixed(1)),
    '• hot primary m/s',speed.toFixed(1));
}
for(const set of levels)assert.ok(Math.max(...set)-Math.min(...set)<1.1,'sample rate changed source balance');

// The real pedal presets should give different sound levels at the same
// firing rate, with the brake absorbing the extra power in the second run.
function tailAt4200(mode){
  const s=sim.create(FBCycle.create()),d=new DSP(48000);
  s.idle();s.selectMode(mode);s.targetRPM=4200;
  s.thr=mode==='free'?sim.throttleForRPM(4200):1;
  s.step(8);
  let power=0;
  for(let frame=0;frame<120;frame++){
    s.step(1/60);motor(d,s,{view:2});
    const x=render(d,1/60);
    if(frame>=60){
      assert.ok(Math.abs(s.rpm-4200)<2);
      power+=x.rms**2;
    }
  }
  return db(Math.sqrt(power/60));
}
const free=tailAt4200('free'),full=tailAt4200('dyno');
console.log('Tailpipe at 4200 rpm, free and loaded dBFS',free.toFixed(1),full.toFixed(1));
assert.ok(full-free>4,'missing load response in simulated dyno pull');

// Integrated fire pressure, engine braking and natural stop.
{
  const d=new DSP(48000),s=sim.create(FBCycle.create());
  s.idle();s.selectMode('dyno');s.targetRPM=4200;s.thr=1;
  let loaded=0,skips=0,air=0,pulses=0;
  const put=d.put;
  d.put=function(buf,dt,x){
    if(buf===d.bx)pulses++;
    if(buf===d.bp&&x>0)air++;
    put.call(this,buf,dt,x);
  };
  let permitted=0;
  for(let i=0;i<360;i++){
    if(i===115)s.thr=0;
    if(i===167)s.stop();
    s.step(1/60);
    for(const e of s.events){
      if(e.type!=='fire')continue;
      if(e.burn){
        permitted++;
        assert.ok(e.rise>0&&e.releaseBar>0&&Number.isFinite(e.peakAt));
        if(e.releaseBar>4.5&&e.rise>1)loaded++;
      }else{
        assert.equal(e.releaseBar,undefined);
        if(e.fcut)skips++;
      }
    }
    motor(d,s,{view:2});const result=render(d,1/60);
    if(i===145)assert.ok(result.rms>.001,'swept air vanished on overrun');
    if(i===359)assert.ok(result.peak<1e-6,'residual sound after coast-down');
  }
  assert.ok(loaded&&skips&&air>pulses&&pulses===permitted);
  console.log('Pressure, overrun and shutdown passed with',permitted,'burns and',pulses,'blowdown pulses.');
}
