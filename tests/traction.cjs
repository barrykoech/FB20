'use strict';
const assert=require('node:assert/strict');
const sim=require('../js/sim.js');
const drive=require('../js/drivetrain.js');

function start(surface){
  const s=sim.create(null,{ambient:20,start:'warm'});
  s.selectMode('drive');s.start();s.step(5);
  const d=s.drive;
  assert.equal(s.st,'run');
  assert.equal(d.surface,'dry');
  assert(d.absEnabled&&d.tcsEnabled&&!d.absActive&&!d.tcsActive);
  d.surface=surface;
  return s;
}
function moving(surface,kmh){
  // Begin identical neutral coast-downs, without variation in shift timing.
  const s=start(surface),d=s.drive;
  d.kmh=kmh;d.speed=kmh/3.6;
  d.front=d.rear=d.outputOmega=d.speed/drive.R;
  d.shaftRPM=d.outputOmega*drive.FINAL*30/Math.PI;
  return s;
}
function brake(surface,kmh,enabled){
  const s=moving(surface,kmh),d=s.drive,dir=Math.sign(kmh);
  d.absEnabled=enabled;d.brakePedal=1;
  let peak=0,modulated=false;
  for(let i=0;i<1200&&!s.parked();i++){
    s.step(1/60);
    assert(d.speed*dir>=0&&!d.tcsActive);
    assert(d.frontPressure>=0&&d.rearPressure>=0);
    assert(d.frontPressure<=d.brake&&d.rearPressure<=d.brake);
    if(d.absActive){
      assert(d.frontPressure<d.brake||d.rearPressure<d.brake);
      modulated=true;
    }
    if(Math.abs(d.speed)>2)peak=Math.max(peak,-dir*d.frontSlip,-dir*d.rearSlip);
  }
  assert(s.parked()&&!d.absActive&&d.frontSlip===0&&d.rearSlip===0);
  assert.equal(modulated,enabled);
  assert(enabled?peak<.45:peak>.98,'ABS should prevent sustained wheel lock');
  return d.distance;
}
function launch(surface,gear,enabled){
  const s=start(surface),d=s.drive;
  d.tcsEnabled=enabled;
  assert(s.shift(gear));s.step(.6);
  s.thr=1;s.step(.75);s.clutch(0);
  let peak=0,cut=false,axleBrake=false;
  for(let i=0;i<240;i++){
    s.step(1/120);
    assert(!d.absActive&&d.torqueScale>=0&&d.torqueScale<=1);
    peak=Math.max(peak,gear*d.frontSlip,gear*d.rearSlip);
    if(d.tcsActive&&d.torqueScale<.98)cut=true;
    if(d.frontTCS>0||d.rearTCS>0)axleBrake=true;
  }
  assert(!d.stalled&&gear*d.speed>1);
  assert.equal(cut,enabled);
  assert.equal(axleBrake,enabled);
  s.thr=0;s.clutch(1);s.step(.2);
  assert(!d.tcsActive&&d.frontTCS===0&&d.rearTCS===0&&d.torqueScale===1);
  return peak;
}

let previous=0;
for(const surface of ['dry','wet','gravel']){
  const stop=brake(surface,100,true);
  assert(stop>previous&&stop<brake(surface,100,false));
  previous=stop;
  assert(brake(surface,-35,true)<brake(surface,-35,false));
  const coast=moving(surface,65);
  coast.drive.brakePedal=.15;coast.step(1);
  assert(!coast.drive.absActive&&!coast.drive.tcsActive);
  for(const gear of [1,-1]){
    if(surface!=='dry'){
      const assisted=launch(surface,gear,true),unassisted=launch(surface,gear,false);
      assert(assisted<unassisted*.75,'TCS should curtail launch wheelspin');
    }
    const s=start(surface),d=s.drive;
    d.payload=350;d.brakePedal=1;d.grade=15*gear;s.step(.3);
    assert(s.shift(gear));s.step(.5);
    d.brakePedal=0;s.step(.3);
    assert(s.parked()&&d.hillHold>0&&!d.absActive&&!d.tcsActive);
    s.thr=.4;s.clutch(0,true);s.step(3);
    assert(d.speed*gear>0&&s.burn&&!d.hillHold);
  }
}
{
  const s=moving('wet',70),d=s.drive;
  d.brakePedal=1;s.step(.5);assert(d.absActive);
  d.absEnabled=false;s.step(.5);
  assert(!d.absActive&&d.frontSlip<-.95&&d.rearSlip<-.95);
  d.absEnabled=true;s.step(.7);
  assert(d.absActive&&d.frontSlip>-.4&&d.rearSlip>-.4);
  d.absEnabled=d.tcsEnabled=false;
  s.resetDrive();
  assert.equal(d.surface,'wet');
  assert(!d.absEnabled&&!d.tcsEnabled&&!d.absActive&&!d.tcsActive);
  assert(!d.frontSlip&&!d.rearSlip&&d.torqueScale===1);
}
console.log('Traction passed dry, wet and gravel braking, wheel lock, reverse, ABS, TCS, loaded hill starts and reset.');
