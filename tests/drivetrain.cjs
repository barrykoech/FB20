'use strict';
const assert=require('node:assert/strict');
const sim=require('../js/sim.js');
const drive=require('../js/drivetrain.js');
const close=(a,b,tol=1e-6)=>assert(Math.abs(a-b)<tol,a+' vs '+b);
function start(ambient=20,state='warm'){
  const s=sim.create(null,{ambient,start:state});
  s.selectMode('drive');
  assert(s.start());s.step(5);
  assert.equal(s.st,'run');assert.equal(s.drive.gear,0);
  return s;
}
function change(s,g){
  s.thr=0;s.clutch(1);s.step(.14);
  assert(s.shift(g),s.drive.reason);s.step(.22);
  assert.equal(s.drive.gear,g);assert.equal(s.drive.sync,0);
}
function launch(s,gear=1){
  const d=s.drive;
  change(s,gear);
  s.thr=.22;s.clutch(0,true);s.step(.75);
  assert(d.slip>0&&d.slipPower>0&&d.torque>0);
  s.step(2.25);
  assert(d.speed*gear>0&&d.locked&&s.burn);
  close(s.rpm,d.inputRPM);close(d.slipPower,0);
  assert(d.slipEnergy>0&&d.clutchTemp>s.thermal.ambient);
  return s;
}
const gears=[0,3.454,1.888,1.296,.972,.738];
assert.deepEqual(gears.map((_,i)=>drive.ratio(i)),gears);
assert.equal(drive.ratio(-1),-3.333);
assert.equal(drive.FINAL,4.111);
for(const kind of ['warm','cold'])for(const temp of [-20,10,40])for(const kg of [0,350]){
  for(const gear of [-1,1]){
    const s=start(temp,kind);s.drive.payload=kg;
    launch(s,gear);
    assert.equal(s.drive.mass,1395+kg);
    assert(!s.shift(2),'shift without clutch');
    s.thr=0;s.drive.brakePedal=1;s.step(3);
    assert(s.drive.stalled&&!s.burn&&s.rpm===0&&!s.rolling());
    assert(!s.start(),'starter interlock');
    s.clutch(1);s.step(.15);
    assert(s.start());s.step(3);
    assert(!s.drive.stalled&&s.burn);
  }
}
for(const sign of [-1,1]){
  const s=start(),d=s.drive;
  d.grade=15*sign;d.brakePedal=.75;s.step(1);change(s,sign);
  d.brakePedal=0;s.step(.35);
  assert(d.hillHold>0&&s.parked());
  s.step(3);assert(d.speed*sign<0&&d.hillHold===0,'hill hold should expire');
  d.brakePedal=1;s.step(3);assert(s.parked(),'no grade creep');
  d.brakePedal=0;s.thr=.4;s.clutch(0,true);s.step(3);
  assert(d.speed*sign>0&&d.locked&&s.burn,'hill launch');
}
{
  const s=start(),d=s.drive;
  assert(!s.shift(6)&&!s.shift(1.5));
  change(s,3);s.clutch(0);s.step(2);
  assert(d.stalled&&s.st==='off'&&s.parked());
  // Very short key chords must still wait for real clutch travel.
  s.clutch(1);assert(s.shift(1));assert.equal(d.gear,3);
  s.clutch(0,true);s.step(.08);
  assert(d.sync>0&&d.clutch>.78&&d.gear===1);
  assert(s.shift(0));s.step(.4);
  s.resetDrive();assert(!d.stalled&&d.gear===0&&d.clutch===1);
}
function pull(kg,grade){
  const s=start(),d=s.drive;
  d.payload=kg;
  launch(s);
  d.grade=grade;s.thr=1;s.step(2);
  assert(d.frontForce>0&&d.rearForce>0&&d.accel>0&&d.transfer*(d.front-d.rear)>=0);
  return s;
}
const flat=pull(0,0);
assert(flat.drive.speed>pull(350,0).drive.speed);
assert(flat.drive.speed>pull(0,8).drive.speed);
const d=flat.drive;
flat.thr=0;flat.step(.5);
assert(flat.fcut&&flat.thermal.fuelLph===0&&d.torque<0&&d.accel<0);
change(flat,2);
assert(!flat.shift(-1),'selecting reverse while moving');
const before=flat.rpm;
flat.clutch(0);flat.step(.5);assert(d.locked);
assert(flat.rpm<before&&d.speed>0);
for(let gear=2;gear<=5;gear++){
  if(gear>2){change(flat,gear);flat.clutch(0)}
  flat.thr=1;flat.step(2.5);
  assert(d.locked&&d.gear===gear);
  // The locked clutch constrains crank to shaft speed exactly. Tires
  // follow through the elastic shaft while torque is changing.
  close(flat.rpm,d.shaftRPM*gears[gear]);
  close(d.shaftRPM,d.outputOmega*4.111*30/Math.PI);
  close(flat.rpm,.5*(d.front+d.rear)*4.111*gears[gear]*30/Math.PI,5);
}
assert(d.avg>0&&d.distance>100);
close(d.avg,1e5*d.fuel/d.distance);
close(d.fuel,flat.thermal.fuelLitres);
change(flat,0);
assert(!flat.shift(1),'destructive downshift should be refused');
flat.stop();flat.step(4);
assert(flat.rpm===0&&d.speed>10);
assert(!flat.cool(600)&&!flat.resetThermal('warm'),'moving reset');
d.brakePedal=1;flat.step(6);
assert(flat.parked()&&!flat.rolling());
flat.selectMode('free');
assert.equal(d.distance,0);assert.equal(d.gear,0);
{
  const s=start(),d=s.drive;
  change(s,1);d.brakePedal=1;s.thr=.33;s.clutch(.5);
  s.step(10);
  const peak=d.clutchTemp;
  assert(s.parked()&&peak>30);
  s.clutch(1);s.thr=0;s.stop();s.step(5);
  assert(s.cool(600)&&d.clutchTemp<peak&&d.clutchTemp>20);
}
// Compare crank events, road state and thermal history at equal command
// timestamps, including a display interval that isn't an integral tick.
function sequence(fps){
  const s=start(),events=[];
  function run(sec){
    for(let i=0;i<fps*sec;i++){
      s.step(1/fps);
      events.push(...s.events.filter(e=>e.type==='fire'));
    }
  }
  s.shift(1);s.thr=.22;s.clutch(0,true);run(3);
  s.thr=.78;run(2);
  s.thr=0;s.clutch(1);run(.5);
  s.shift(2);s.clutch(0,true);run(1);
  s.thr=.55;run(2);s.thr=0;run(1);
  return {events,angle:s.angle,drive:s.drive,thermal:s.thermal};
}
const reference=sequence(60);
for(const fps of [10,30,90,144])assert.deepEqual(sequence(fps),reference);
console.log('Manual 5MT passed launches, reverse, hills, slip, lock, stalls, restarts, overrun, thermal and cadence checks.');
