// All launches use pedal commands at fixed timestamps, starting from rest.
'use strict';
const assert=require('node:assert/strict');
const sim=require('../js/sim.js');

function ready(start='warm',ambient=20){
  const s=sim.create(null,{start,ambient});
  s.selectMode('drive');assert(s.start());s.step(5);
  assert.equal(s.st,'run');
  return s;
}
function prepare(s,gear,grade,payload,surface){
  const d=s.drive;
  d.brakePedal=1;s.step(.25);
  s.configureDrive({grade,payload,surface});
  assert(s.shift(gear));s.step(.45);
  assert(!d.speed&&!d.sync);
  if(grade*gear>3.5)assert(d.hillHold>0);
}
let launches=0;
for(const [start,ambient] of [['warm',20],['cold',-20],['cold',10]]){
  for(const gear of [1,-1])for(const surface of ['dry','wet','gravel']){
    for(const slope of [0,5,8,12,15])for(const payload of [0,350])for(const delay of [0,.3,.7]){
      const s=ready(start,ambient),d=s.drive;
      prepare(s,gear,slope*gear,payload,surface);
      assert(d.assist&&d.launchThrottle>=.22&&d.launchThrottle<=.42);
      if(!payload&&!slope&&surface==='dry')assert.equal(d.launchThrottle,.22);
      if(slope===8&&payload===350&&surface==='dry')assert.equal(d.launchThrottle,.33);
      const gas=s.thr=d.launchThrottle;
      d.brakePedal=0;s.step(delay);s.clutch(0,true);
      for(let i=0;i<120;i++){
        s.step(.04);
        assert(d.speed*gear>=-.05,'rollback');
        assert.equal(s.thr,gas,'assist changed throttle');
        assert(Math.abs(d.twist)<.2&&Math.abs(s.pitch)<.025);
      }
      assert(s.burn&&d.speed*gear>1&&d.locked&&!d.easing&&!d.stalled,
        JSON.stringify({start,ambient,gear,surface,slope,payload,delay}));
      launches++;
    }
  }
}
{
  // A deliberately underpowered start can still stall with assistance on.
  const s=ready(),d=s.drive;
  prepare(s,1,8,350,'dry');
  d.brakePedal=0;s.thr=.22;s.step(.3);s.clutch(0,true);s.step(5);
  assert(d.stalled&&s.st==='off');
}
{
  // Turning assistance off should never dump an easing clutch.
  const s=ready(),d=s.drive;
  prepare(s,1,0,0,'dry');d.brakePedal=0;s.thr=.22;s.clutch(0,true);s.step(.55);
  assert(d.easing&&d.clutch>.28&&d.clutch<.64);
  const held=d.clutch;
  s.configureDrive({assist:false});s.step(.2);
  assert.equal(d.clutch,held);assert(!d.easing);
  s.clutch(1);s.step(.12);s.clutch(0,true);s.step(.16);
  assert.equal(d.clutch,0);
  s.configureDrive({grade:100,payload:900,surface:'invalid'});
  assert.equal(d.grade,15);assert.equal(d.payload,350);assert.equal(d.surface,'dry');
  s.resetDrive();assert(!d.assist&&!d.twist&&!s.pitch&&!d.grindCount&&!d.impactCount);
}
{
  const s=ready(),d=s.drive;
  assert(s.shift(1));s.step(.25);s.thr=.22;s.clutch(0,true);s.step(3);
  s.thr=.7;s.step(1.2);
  assert(d.twist>.004&&d.shaftTorque>0&&s.pitch>0&&s.roll<0);
  assert(!s.shift(2)&&d.grindCount===1&&d.grindSeverity>0&&d.gear===1);
  assert(!s.shift(2)&&d.grindCount===1,'key repeat');
  s.thr=0;s.step(.54);
  assert(d.twist<-.004&&d.shaftTorque<0&&s.pitch<0&&s.roll>0);
  const before=d.impactCount;
  let gap=false,engaged=false,peak=0,unwind=false;
  s.thr=.8;
  for(let i=0;i<600;i++){
    s.step(1/sim.HZ);
    assert(d.locked&&Math.abs(s.rpm-d.shaftRPM*d.ratio)<1e-6);
    if(Math.abs(d.twist)<.0035&&Math.abs(d.shaftTorque)<5)gap=true;
    if(gap&&d.twist>.0035)engaged=true;
    if(engaged){
      peak=Math.max(peak,d.twist);
      if(peak-d.twist>.001)unwind=true;
    }
  }
  assert(gap&&engaged&&unwind,'shaft must traverse lash, wind up and oscillate');
  assert.equal(d.impactCount,before+1);assert(d.impactSeverity>0&&d.impactSeverity<=1);
  s.thr=0;s.clutch(1);s.step(.15);assert(s.shift(2));
  assert.equal(d.grindCount,1,'clean shift should not grind');
  s.shift(0);s.stop();d.brakePedal=1;s.step(6);
  assert(!s.rolling()&&!s.pitch&&!d.twist&&s.parked());
}
console.log(launches,'assisted starts passed. Manual release, stalls, missed shifts, shaft lash and mount motion passed.');
