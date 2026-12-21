'use strict';
const assert=require('node:assert/strict');
global.window=global;
const sim=require('../js/sim.js');
require('../js/cycle.js');
const s=sim.create(), curve=FBCycle.create();
const near=(x,y,tol=1e-5)=>assert(Math.abs(x-y)<tol,x+' vs '+y);
assert(curve.compute(s).stopped);
s.idle();
s.selectMode('dyno');
for(const speed of [4200,6200]){
  s.targetRPM=speed;s.thr=1;s.step(5);
  const p=curve.compute(s),ev=sim.valveEvents(s);
  assert(p.burn);
  assert(p.p.every(v=>Number.isFinite(v)&&v>0));
  near(p.indicated,s.nm+s.frictionNm);
  near(p.ivc,ev.inO+ev.inD-720);near(p.evo,ev.exO);
  assert(p.peakAt>0&&p.peakAt<40);
  assert(FBCycle.glow(s,25)>0);
  assert.equal(FBCycle.glow(s,-1),0);
  s.selectMode('free');
  let cut=false;
  for(let i=0;i<300;i++){
    s.step(1/600);
    assert(s.rpm<speed+1,'unloading causes a rev flare');
    if(s.fcut){
      assert(s.nm<0);
      if(!cut){
        const motor=curve.compute(s);
        assert(!motor.burn&&motor.indicated<0);
        assert.equal(FBCycle.glow(s,25),0);
        cut=true;
      }
    }
  }
  assert(cut);
  s.selectMode('dyno');
}
s.stop();
s.start();assert.equal(s.st,'off','starter must stay disengaged at speed');
s.halt();
assert(curve.compute(s).stopped&&curve.p.every(v=>v===0));
console.log('Pressure, valve phasing, release from dyno, cut, starter interlock and service checks passed.');
