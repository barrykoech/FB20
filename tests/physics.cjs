// Run with node tests/physics.cjs. No DOM, network, or third-party libraries.
'use strict';
const assert = require('node:assert/strict');
const sim = require('../js/sim.js');

function near(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label} expected ${expected}, got ${actual}`);
}

// Switching display cadence cannot change the events delivered to the sound
// processor, even during cranking, limiter cut or overrun.
function run(fps) {
  const s = sim.create(), events = [], samples = [];
  s.start();
  for (const demand of [0, 0, 1, 1, 0, 0]) {
    s.thr = demand;
    for (let i = 0; i < fps; i++) {
      let at = s.time;
      const previous = s.events;
      s.step(1 / fps);
      assert.notStrictEqual(previous, s.events);
      for (const e of s.events) {
        assert.ok(e.time >= at && e.time <= s.time, 'unordered or out-of-frame event');
        assert.equal(e.burn, e.on && !e.cut && !e.fcut);
        at = e.time;
        events.push([e.time, e.angle, e.type, e.cyl, e.burn]);
      }
      if (s.fcut || s.cut) {
        assert.ok(s.nm < 0 && s.kw < 0);
        assert.equal(s.grossNm, 0);
      }
    }
    samples.push([s.time, s.rpm, s.angle, s.map, s.nm, s.roll]);
  }
  const fires = events.filter(e => e[2] === 'fire');
  const order = [1, 3, 2, 4];
  assert.equal(fires.length, Math.floor(s.angle / 180));
  fires.forEach((e, i) => {
    near(e[1], (i + 1) * 180, 1e-7, 'firing TDC');
    assert.equal(e[3], order[(i + 1) % 4]);
  });
  return {events, samples};
}
const baseline = run(60);
for (const fps of [10, 30, 144]) assert.deepEqual(run(fps), baseline);

// Observe every physics tick so a low display rate cannot hide a transient.
// The housing reacts against crank acceleration and then settles back onto
// its mounts. Startup, idle and limiter movement come from the crank model.
{
  const m = sim.create(), deg = Math.PI / 180;
  const range = seconds => {
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < Math.round(seconds * sim.HZ); i++) {
      m.step(1 / sim.HZ);
      assert.ok(Math.abs(m.roll) < deg, 'mount travel exceeds one degree');
      low = Math.min(low, m.roll);
      high = Math.max(high, m.roll);
    }
    return {low, high};
  };
  assert.equal(m.roll, 0);
  m.start();
  const crank = range(.4);
  assert.equal(m.st, 'crank');
  assert.ok(crank.low < -.05*deg && crank.high > 0, 'cranking compression reaction');
  assert.ok(range(.5).low < -.25*deg, 'engine catch leans against crank rotation');
  range(6);
  const idle = range(.5);
  assert.ok(idle.low < 0 && idle.high > 0 && idle.high-idle.low < .03*deg, 'small idle oscillation');
  m.thr = 1;
  assert.ok(range(.5).low < -.5*deg, 'free rev produces a reaction without a brake');
  range(2);
  m.thr = 0;
  range(.5);
  assert.ok(m.fcut && m.roll > .05*deg, 'engine braking reverses mount load');
  m.halt();
  assert.equal(m.roll, 0);
  assert.deepEqual(range(.25), {low:0, high:0}, 'halt also clears residual mount velocity');
  m.idle();
  m.mode = 'dyno'; m.thr = 1; m.targetRPM = 4200;
  range(2);
  near(m.roll, -197/16500, 1e-6, 'static deflection under brake load');
  const loaded = m.roll;
  m.stop();
  assert.equal(m.roll, loaded, 'switching off does not teleport the block');
  assert.ok(range(.25).high > 0, 'damped rebound');
  range(7);
  assert.equal(m.roll, 0, 'rest after shutdown');
}

const s = sim.create();
s.start(); s.step(0.3);
assert.ok(s.st === 'crank' && !s.burn && s.rpm > 0);
assert.ok(s.events.every(e => e.crank && !e.burn));
s.stop(); s.step(1);
assert.ok(s.st === 'off' && s.rpm === 0);
s.start(); s.step(8);
assert.ok(s.st === 'run' && s.burn);
near(s.rpm, 740, 12, 'idle RPM');

// No brake consumes power on the free stand. Once speed settles, the piston
// work covers internal losses and the available shaft torque approaches zero.
for (const rpm of [2500, 4200]) {
  s.thr = sim.throttleForRPM(rpm);
  s.step(7);
  near(s.rpm, rpm, 1, 'neutral preset');
  near(s.nm, 0, 0.1, 'unloaded torque');
  assert.equal(s.brakeNm, 0);
}
s.thr = 0; s.step(0.5);
assert.ok(s.fcut && !s.burn && s.nm < 0 && s.rpm < 4200);
s.step(7);
assert.ok(s.burn && !s.fcut);

// A dyno absorbs the shaft torque at the setpoint.
s.mode = 'dyno'; s.targetRPM = 4200; s.thr = 1; s.step(8);
near(s.rpm, 4200, 0.1, 'dyno torque RPM');
near(s.nm, 197, 0.01, 'peak torque');
near(s.brakeNm, s.nm, 0.01, 'absorber torque');
s.step(1);
const valve = sim.valveEvents(s);
assert.ok(valve.inO < 340 && valve.exO > 130);
const phase = {
  fire: 0, spark: -s.adv, inj: 220, ivo: valve.inO, ivc: valve.inO + valve.inD,
  evo: valve.exO, evc: valve.exO + valve.exD
};
for (const [type, offset] of Object.entries(phase)) {
  const hits = s.events.filter(e => e.type === type);
  assert.equal(hits.length, 140, `${type} count at 4,200 rpm`);
  for (const e of hits) {
    const tdc = sim.CY.find(c => c.n === e.cyl).fire;
    const cycle = (e.angle - tdc - offset) / 720;
    near(cycle, Math.round(cycle), 1e-7, type);
  }
}
s.targetRPM = 6200; s.step(2);
near(s.rpm, 6200, 0.1, 'dyno power RPM');
near(s.kw, 110, 0.01, 'peak power');
s.mode = 'free'; s.step(1);
assert.ok(s.rpm >= sim.LIMIT - 115 && s.rpm < sim.LIMIT + 10);
const pulses = s.events.filter(e => e.type === 'fire');
assert.ok(pulses.some(e => e.cut) && pulses.some(e => e.burn));
assert.ok(pulses.every(e => !e.cut || !e.burn));

// Service retains phase, including a hand crank move, without stale firings.
const {time, angle} = s;
s.halt();
assert.ok(!s.burn && !s.cut && !s.fcut && s.st === 'off');
assert.equal(s.angle, angle);
assert.equal(s.time, time);
assert.equal(s.events.length, 0);
s.angle += 135; s.step(0.25);
assert.equal(s.angle, angle + 135);
for (const key of ['rpm', 'nm', 'kw', 'thr', 'plate', 'avcs', 'exAvcs', 'load','roll']) assert.equal(s[key], 0);
assert.equal(s.events.length, 0);
s.start(); s.step(0.5);
assert.ok(s.events.length && s.events.every(e => e.angle > angle + 135));
console.log('Physics passed. Identical crank events at 10, 30, 60 and 144 Hz. Free revs, dyno, cuts and service verified.');

// The cold idle bypass must not close faster than light pedal adds air.
for(const [mode,pedal,deadline] of [['drive',.10,.5],['drive',.22,.205],['free',.22,.13]]){
  const s=sim.create(null,{start:'cold',ambient:10});
  s.selectMode(mode);s.start();s.step(4);
  const rpm=s.rpm,plate=s.plate;
  s.thr=pedal;s.step(deadline);
  assert(s.plate>plate&&s.rpm>rpm+(pedal===.1?50:100),mode+' cold tip-in');
}
