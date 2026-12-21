/* FB20 teardown: sound output. AudioWorklet when the browser allows it, ScriptProcessor otherwise. */
(function () {
'use strict';
const S = {ac: null, node: null, gain: null, dsp: null, ready: false, on: true, paused: false, armed: false,
  pending: [], resetting: false, timer: null};
const canPost = () => S.armed && S.ready && !S.paused && !S.resetting && S.ac.state === 'running';
function flush() {
  if (!canPost()) return;
  for (const o of S.pending) S.post(o);
  S.pending.length = 0;
}
// The audio clock ramps even when a heavy WebGL frame stalls the UI. Only
// discard the old engine's filter memories or suspend once its output is quiet.
function gate() {
  if (!S.gain) return;
  clearTimeout(S.timer);
  // Anchor each ramp at this instant. An earlier completed ramp might end
  // many seconds in the past, and a rapid second click can interrupt a fade.
  const gain = S.gain.gain, now = S.ac.currentTime, value = gain.value;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(value, now);
  const quiet = S.paused || S.resetting;
  gain.linearRampToValueAtTime(S.armed && S.ready && S.on && !quiet ? 1 : 0, now + .012);
  if (quiet) S.timer = setTimeout(() => {
    if (S.resetting) {
      S.post({reset: true});
      S.resetting = false;
    }
    if (S.paused) S.ac.suspend().catch(() => {});
    else { gate(); flush(); }
  }, 22);
}
function snapshot(o) {
  // The simulation can reuse its events array next frame. postMessage already clones it.
  return o.events ? {...o, events: o.events.slice()} : {...o};
}
// Build the audio graph once during loading. Keep it suspended and muted
// until the starter gesture so the first press never waits on compilation.
async function init(prepare=false) {
  if (S.paused || (prepare && S.ac)) return;
  if (S.ac) {
    const first=!S.armed;
    if (first) { S.armed=true; gate(); }
    // A suspend request can still be in flight on an immediate first press.
    if (first || S.ac.state !== 'running') return S.ac.resume().then(flush).catch(() => {});
    flush();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try { S.ac = new AC({latencyHint: 'interactive'}); } catch { return; }
  S.ac.onstatechange = flush;
  S.armed = !prepare;
  if (prepare) S.ac.suspend().catch(() => {});
  else if (S.ac.state === 'suspended') S.ac.resume().catch(() => {});
  S.gain = S.ac.createGain(); S.gain.gain.value = 0; S.gain.connect(S.ac.destination);
  const gears = {...window.FBSim?.GEARS, ...S.geometry};
  try {
    const src = FBDSP.toString() + `
class FBP extends AudioWorkletProcessor {
  constructor(opts) {
    super();
    const gears = opts.processorOptions.gears;
    this.d = new FBDSP(sampleRate, gears);
    this.port.onmessage = e => {
      if (e.data.reset) this.d = new FBDSP(sampleRate, gears);
      else this.d.set(e.data);
    };
  }
  process(i, o) {
    const ch = o[0];
    if (ch.length) this.d.process(ch[0], ch[0].length, ch[1]);
    return true;
  }
}
registerProcessor('fb20', FBP);`;
    const url = URL.createObjectURL(new Blob([src], {type: 'application/javascript'}));
    try { await S.ac.audioWorklet.addModule(url); }
    finally { URL.revokeObjectURL(url); }
    S.node = new AudioWorkletNode(S.ac, 'fb20', {numberOfInputs: 0, outputChannelCount: [2], processorOptions: {gears}});
    S.post = o => S.node.port.postMessage(o);
  } catch (e) {
    S.dsp = new FBDSP(S.ac.sampleRate, gears);
    S.node = S.ac.createScriptProcessor(1024, 0, 2);
    S.node.onaudioprocess = ({outputBuffer}) => {
      const left = outputBuffer.getChannelData(0);
      S.dsp.process(left, left.length, outputBuffer.getChannelData(1));
    };
    S.post = o => {
      if (o.reset) S.dsp = new FBDSP(S.ac.sampleRate, gears);
      else S.dsp.set(snapshot(o));
    };
  }
  S.node.connect(S.gain); S.ready = true; gate(); flush();
}
function set(o) {
  if (S.paused) return;
  if (canPost()) { flush(); S.post(o); return; }
  // Hold the recent start-up packets while the browser compiles the worklet or unlocks audio.
  // Limit catch-up after a long wait for a gesture.
  if (!S.ac || !o.events) S.pending.length = 0;
  S.pending.push(snapshot(o));
  while (S.pending.length > 48 || o.time - S.pending[0].time > 0.1) S.pending.shift();
}
function reset() {
  S.pending.length = 0;
  if (S.ready) { S.resetting = true; gate(); }
}
function mute(on) { S.on = on; gate(); }
function pause(p) {
  if (p === S.paused) return;
  S.paused = p;
  if (!S.ac) return;
  gate();
  if (!p && S.armed) S.ac.resume().then(flush).catch(() => {});
}
function setHeaders(headerLengths, intakeLengths, altRatio) {
  S.geometry = {headerLengths: {...headerLengths}, intakeLengths: {...intakeLengths}};
  if (Number.isFinite(altRatio) && altRatio > 0) S.geometry.altRatio = altRatio;
}
window.FBSound = {setHeaders, prepare:()=>init(true), init, set, mute, pause, reset, get started() { return S.armed; }};
})();
