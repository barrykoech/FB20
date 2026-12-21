/* Run with node tests/audio.cjs. All rendering stays in memory. */
'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const DSP = require('../js/dsp.js');
global.window = {};
require('../js/sim.js');
const sim = window.FBSim;

// The browser embeds the class source into an isolated worklet.
const WorkletDSP = vm.runInNewContext('(' + DSP.toString() + ')');

function render(d, n) {
  const out = new Float32Array(n);
  d.process(out, n);
  assert(Number.isFinite(d.dc2), 'filter state must stay finite');
  assert(out.every(x => Number.isFinite(x) && Math.abs(x) < 1), 'invalid sample or clipping');
  return out;
}

function packet(s) {
  return {time: s.time, angle: s.angle, events: s.events, rpm: s.rpm, load: s.load, thr: s.plate,
    on: s.st === 'run', crank: s.st === 'crank', cut: s.cut, fcut: s.fcut, rumble: 0, vol: 0.8};
}

// Check each source impulse against the exact event that permitted it. An engine cut
// can begin after TDC, so a valid charge must still escape at exhaust valve opening.
function integration(sr, intervals) {
  const s = sim.create(), d = new DSP(sr, sim.GEARS);
  const pending = new Set(), expected = [], actual = [];
  const event = d.event, put = d.put;
  let source = null, burns = 0, limiter = 0, overrun = 0, popped = 0, ticks = 0;
  d.put = function (buffer, delay, amplitude) {
    if (buffer === d.bx) {
      assert.equal(source.type, 'evo');
      assert(pending.delete(source.cyl), 'exhaust needs a fresh charge from this cylinder');
      assert(delay > 0 && amplitude > 0);
      popped++;
    }
    if (buffer === d.bk) {
      assert.equal(source.type, 'inj');
      assert(source.burn && !source.cut && !source.fcut);
      ticks++;
    }
    return put.call(this, buffer, delay, amplitude);
  };
  d.event = function (i, type, rpm, cycle, e) {
    assert(e, 'timed playback must never manufacture extra events');
    assert.equal(this.cyl[i].n, e.cyl);
    actual.push(e);
    source = e;
    const hadCharge = pending.has(e.cyl);
    event.call(this, i, type, rpm, cycle, e);
    if (type === 'fire') {
      assert.equal(this.charge[i] > 0, e.burn, 'energy must follow the ECU decision at TDC');
      if (e.burn) { pending.add(e.cyl); burns++; }
      if (e.cut) limiter++;
      if (e.fcut) overrun++;
    }
    if (type === 'evo' && hadCharge) assert(!pending.has(e.cyl));
    source = null;
  };
  s.start();
  d.set(packet(s));
  let time = 0, samples = 0, j = 0;
  while (time < 9.5) {
    const dt = intervals[j++ % intervals.length];
    time += dt;
    const end = Math.round(time * sr), out = render(d, end - samples);
    samples = end;
    if (time > 0.3 && time < 8) assert(out.some(x => Math.abs(x) > 1e-5), 'silent audio frame');
    s.thr = time >= 2 && time < 5 ? 1 : 0;
    if (time >= 8 && s.st === 'run') s.stop();
    s.step(dt);
    expected.push(...s.events.filter(e => e.type !== 'spark'));
    const p = packet(s);
    d.set(p);
    if (j % 9 === 0) d.set(p); // duplicate delivery
  }
  render(d, Math.round(sr * 0.2));
  assert(burns && limiter && overrun && popped, 'exercise running, limiting and overrun');
  assert.equal(ticks, expected.filter(e => e.type === 'inj' && e.burn).length);
  assert.equal(actual.length, expected.length, 'no missed or duplicate events');
  expected.forEach((e, i) => assert.equal(actual[i], e, 'event order changed'));
  console.log(sr + ' Hz, ' + expected.length + ' events, ' + popped + ' exhaust pulses, ' +
    limiter + ' limiter skips and ' + overrun + ' overrun skips');
}

// At 6,335 rpm the old proximity hint used to invent limiter cuts, even with fuel enabled.
function scalar(flags) {
  const d = new WorkletDSP(48000);
  d.set({rpm: 6335, load: 1, thr: 0.92, on: 1, ...flags});
  return render(d, 48000);
}
const permitted = scalar({lim: 0});
assert.deepEqual(permitted, scalar({lim: 1}));
assert.notDeepEqual(permitted, scalar({cut: 1}));
assert.notDeepEqual(permitted, scalar({fcut: 1}));

// A cut after a permitted firing must preserve that charge until the matching valve
// opens. The following cut cycle must not leave energy for a second exhaust pulse.
{
  const d = new DSP(48000);
  const on = {rpm: 3000, load: 1, thr: 1, on: true, burn: true, cut: false, vol: 0.8};
  const cut = {...on, burn: false, cut: true};
  const send = (time, state, type) => d.set({...state, time, angle: time * 18000,
    events: type ? [{...state, time, type, cyl: 1}] : []});
  send(0, on, 'fire');
  send(0.007, cut, 'evo');
  send(0.04, cut, 'fire');
  send(0.047, on, 'evo');
  render(d, Math.round(0.035 * d.sr));
  assert(d.charge[0] > 0 && !d.bx.some(Boolean), 'blowdown before opening');
  render(d, Math.round(0.005 * d.sr));
  assert(!d.charge[0] && d.bx.some(Boolean), 'first charge failed to reach header');
  render(d, Math.round(0.040 * d.sr));
  assert(!d.charge[0] && !d.bx.some(Boolean), 'combustion during cut');
  render(d, d.sr / 4);
  send(20, on, 'fire');
  render(d, Math.round(0.05 * d.sr));
  assert(d.charge[0] > 0, 'restart must not replay the idle gap');
}

// Send the starter command directly, before the first crossing or display frame.
// A stopped stand can sleep without advancing simulation time.
for (const sr of [44100, 48000, 96000]) {
  const d = new WorkletDSP(sr), s = sim.create();
  s.start();
  const start = {...packet(s), live:true, events:[]};
  d.set(start);
  const onset = render(d, Math.round(.02 * sr)).findIndex(x => Math.abs(x) > 1e-5);
  assert(onset >= 0 && onset < .018 * sr, 'starter should respond within 18 ms of its packet');
  d.set({...start, time:.03, crank:0});
  render(d, Math.round(.3 * sr));
  assert.equal(d.t.crank, 0);
  const restart = {...start, time:.03};
  d.set(restart);
  render(d, Math.round(.02 * sr));
  assert.equal(d.t.crank, 1, 'fresh start at the parked timestamp');
  d.set(restart);
  assert.equal(d.timeline.frames.length, 0, 'duplicate starter packet must stay consumed');
}

// Model one long rendering stall during acceleration. Check the actual
// playhead, and verify that catching up preserves every timed crank event.
{
  const sr = 48000, d = new WorkletDSP(sr), s = sim.create();
  const expected = [], played = [], event = d.event;
  d.event = function(i, k, r, period, e) {
    played.push(e);
    event.call(this, i, k, r, period, e);
  };
  s.idle();
  d.set({...packet(s), live:true});
  function step(dt) {
    render(d, Math.round(dt * sr));
    s.step(dt);
    expected.push(...s.events.filter(e => e.type !== 'spark'));
    const o = {...packet(s), live:true};
    d.set(o);
    d.set(o);
    assert(d.timeline.step * sr <= 1.050001, 'recovery rate exceeds 5%');
  }
  const depth = () => d.timeline.latest - d.timeline.at;
  for (let i = 0; i < 30; i++) step(.01);
  assert(depth() < .020, 'steady live queue');
  s.thr = 1;
  step(.15);
  assert(depth() > .14, 'exercise accumulated backlog');
  for (let i = 0; i < 200; i++) step(.01);
  assert(depth() < .060, 'stale throttle response after stall');
  for (let i = 0; i < 150; i++) step(.01);
  assert(depth() < .020, 'live queue failed to settle');
  render(d, sr / 10);
  assert(played.length && played.length === expected.length);
  expected.forEach((e, i) => assert.equal(played[i], e));
}

for (const rate of [44100, 48000, 96000]) integration(rate, [1 / 60]);
integration(48000, [1 / 120, 1 / 144, 1 / 12, 1 / 30, 1 / 60]);
console.log('Audio checks passed');
