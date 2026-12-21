'use strict';
const assert=require('node:assert/strict');
global.window=global;
const sim=require('../js/sim.js'),thermal=require('../js/thermal.js');
require('../js/cycle.js');
const engine=(ambient=10,start='cold')=>sim.create(null,{ambient,start});
const near=(a,b,tol=1e-8)=>assert(Math.abs(a-b)<=tol,a+' vs '+b);
const masses=['block','coolant','oil','radiator','pipe','catalyst','egt','midGas','tail'];
const seconds=(s,n)=>{for(let i=0;i<n;i++)s.step(1)};

// Check the Walther fit and the energy balance in the four coupled masses.
// Internal conduction cancels. 94% of friction heats the block and sump.
near(thermal.viscosity(40),45.5);
near(thermal.viscosity(100),8.5);
assert(thermal.viscosity(-20)>thermal.viscosity(0));
{
  const s=engine(20,'warm'),t=s.thermal;
  const stored=()=>40*t.block+20*t.coolant+13.5*t.oil+6.5*t.radiator;
  s.idle();
  t.thermostat=.45;t.fan=.58;t.fanDemand=.58;t.coolant=94;
  const energy=stored(),dt=.02,fuel=.04,work=.45,drag=.08;
  const losses=.010*(t.block-20)+.006*(t.coolant-20)+.004*(t.oil-20);
  thermal.advance(t,dt,s,fuel,work,drag);
  near(stored()-energy,43*fuel-work+.94*drag-dt*(t.exhaustPower+losses+t.radiatorLoss));
}

// A catch must be at the next permitted compression. Every crank position
// starts successfully, with no false overrun during the initial flare.
for(const ambient of [-20,-10,0,10,20,30,40]){
  for(let angle=0;angle<360;angle+=15){
    let cold;
    for(const mode of ['cold','warm']){
      const s=engine(ambient,mode),t=s.thermal;
      if(mode==='cold')for(const k of masses)assert.equal(t[k],ambient);
      s.angle=angle;s.start();s.step(4);
      const first=s.events.find(e=>e.type==='fire'&&e.burn);
      assert.equal(s.st,'run');assert.equal(first.angle,t.catchAngle);
      assert.ok(s.events.every(e=>!e.cut&&!e.fcut));
      assert.ok(t.lastStart>0&&t.lastStart<3&&s.rpm>650);
      if(mode==='cold')cold=t.lastStart;
      else assert(t.lastStart<cold);
    }
  }
}
{
  const s=engine(-20),t=s.thermal;
  s.start();s.step(.6);
  assert.ok(!s.burn&&t.oilBar>0&&t.startProgress>0&&t.startProgress<1&&t.fuelLph>0);
  assert.equal(s.cool(600),false);
  assert.equal(s.resetThermal('warm'),false);
  s.stop();s.step(2);
  assert.equal(s.st,'off');assert.equal(s.rpm,0);
  assert.equal(t.fuelLph,0);assert.equal(t.lastStart,0);
  assert.equal(t.vapor,0);assert.equal(t.startProgress,0);
}

// Thermal history is deterministic even with skipped display frames.
function coldRun(rate){
  const s=engine(),t=s.thermal;
  s.start();
  for(let i=0;i<7*rate;i++){
    s.thr=+(i>=3*rate&&i<4*rate);
    s.step(1/rate);
  }
  return {angle:s.angle,rpm:s.rpm,...t};
}
const reference=coldRun(60);
for(const hz of [10,30,90,144])assert.deepEqual(coldRun(hz),reference);
{
  const s=engine(),t=s.thermal;
  s.start();s.step(5);
  assert.ok(t.lastStart>.9&&t.lastStart<1.15);
  assert.ok(s.rpm>1300&&s.rpm<1600&&t.lambda<.95&&!t.closedLoop);
  assert.ok(t.retard>8&&t.oilBar>4&&t.oilBar<=5.65&&t.water>0&&t.vapor>.4);
  assert(t.egt>t.catalyst&&t.catalyst>t.block&&t.block>t.coolant);
  const initial={...t};
  seconds(s,55);
  assert(t.catalyst>300&&t.closedLoop&&t.retard<1&&t.heatRequest<.05);
  assert(t.lambda>.98&&t.lambda<1.02&&t.fuelLph<initial.fuelLph);
  assert(t.coolant>t.oil&&t.thermostat===0&&t.fan===0&&t.viscosity<initial.viscosity);
  assert(s.rpm<1100&&s.rpm>850);
  seconds(s,1200);
  near(s.rpm,740,14);
  assert(t.oil>75&&t.coolant>t.oil&&t.coolant<100);
  assert(t.oilBar<2&&t.oilBar>.6&&t.vapor<initial.vapor/3);
  assert(t.fuelLitres>initial.fuelLitres&&t.fuelLph<1.4);
  near(t.elapsed,1260,1e-6);
}
{
  const s=engine(10,'warm'),t=s.thermal;
  s.start();s.step(9);
  const baseline=t.fuelLph,rpm=s.rpm;
  t.accessory=true;
  let low=rpm;
  for(let i=0;i<480;i++){s.step(1/120);low=Math.min(low,s.rpm)}
  assert(low<rpm-15&&s.rpm>rpm+20&&s.accessoryNm>6&&t.fuelLph>baseline);
  const p=FBCycle.create().compute(s);
  near(p.indicated,s.nm+s.frictionNm+s.accessoryNm,.0001);
  t.accessory=false;
  s.selectMode('dyno');s.targetRPM=6200;s.thr=1;seconds(s,140);
  assert(t.fan>.5&&t.thermostat>.35&&t.coolant<103&&t.oil>t.coolant);
  assert(t.egt>800&&t.catalyst>700&&t.midGas>t.tail&&t.tail<t.egt*.8);
  assert(!t.closedLoop&&t.lambda<.94&&s.kw>108);
  const hot={...t};
  s.thr=0;s.step(.45);
  assert(s.fcut&&!s.burn&&t.air>0&&t.fuelLph===0&&t.lambda===0);
  assert(t.fan>.5&&t.egt<hot.egt&&t.catalyst>t.egt);
  seconds(s,50);
  assert(t.fan<.01&&t.oil<hot.oil&&s.burn);
}

// Retain energy on key-off. A hot block can still heat the coolant after
// shutdown. Thermal-only jumps must not enqueue any phantom engine cycles.
{
  const s=engine(10,'warm'),t=s.thermal;
  s.start();s.step(5);s.selectMode('dyno');s.thr=1;s.targetRPM=6200;
  seconds(s,100);
  s.stop();s.thr=0;s.step(5);
  const {angle,time}=s,off={...t};
  assert(s.cool(20));assert(t.coolant>off.coolant&&t.block<off.block);
  assert(s.cool(580));
  assert(t.catalyst<off.catalyst&&t.oil<off.oil&&t.block>65);
  assert.equal(t.fuelLitres,off.fuelLitres);assert.equal(t.oilBar,0);
  assert.equal(s.angle,angle);assert.equal(s.time,time);
  near(t.elapsed-off.elapsed,600);assert.equal(t.fan,0);
  s.start();s.step(3);assert(t.lastStart<.75&&s.rpm<900);
  const beforeService=t.block;
  s.halt();near(t.block,beforeService,.01);assert.equal(t.oilBar,0);
  assert(s.cool(10*3600));
  for(const key of masses)near(t[key],10,.1);
  assert(s.resetThermal('cold',-20));
  assert.equal(t.elapsed,0);assert.equal(t.fuelLitres,0);assert.equal(t.water,0);
  assert(!s.cool(-1)&&!s.cool(Infinity));
}
console.log('336 starts, thermal balance, 21-minute warm-up, pressure, load, fan hysteresis, heat soak and restart passed.');
