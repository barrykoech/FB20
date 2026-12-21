// Exercise the actual worklet source and the fallback against a small Web Audio double.
'use strict';
const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const bridge=fs.readFileSync(require.resolve('../js/sound.js'),'utf8');
const sim=require('../js/sim.js'), Engine=require('../js/dsp.js');
const headerLengths={1:.691,2:.600,3:.752,4:.714}, intakeLengths={1:.36,2:.38,3:.35,4:.39}, altRatio=2.42;
const gears={...sim.GEARS,headerLengths,intakeLengths,altRatio};
function harness(worklet, DSP) {
  let ac,node,processor,voice;
  const timers=new Set(), ramps=[];
  const param={value:1, cancelScheduledValues(){}, setValueAtTime(v){this.value=v;},
    linearRampToValueAtTime(v,t){ramps.push([v,t]);this.value=v;}};
  class AudioContext {
    constructor(){
      ac=this; this.currentTime=0;this.state='suspended';this.sampleRate=48000;
      this.audioWorklet={addModule:async blob=>{
        const source=await blob.text();
        if(!worklet)throw Error('No blob modules');
        vm.runInNewContext(source,{sampleRate:this.sampleRate,
          AudioWorkletProcessor:class { constructor(){this.port={};} },
          registerProcessor(name,ctor){assert.equal(name,'fb20');processor=ctor;}});
      }};
    }
    createGain(){return {gain:param,connect(){}};}
    createScriptProcessor(n,inCount,outCount){
      assert(!worklet,'unexpected fallback');
      assert.equal(inCount,0);assert.equal(outCount,2);
      return node={connect(){}};
    }
    async resume(){this.state='running';this.onstatechange();}
    async suspend(){this.state='suspended';this.onstatechange();}
  }
  class AudioWorkletNode {
    constructor(_,name,options){
      assert.equal(name,'fb20');assert.equal(options.outputChannelCount[0],2);
      voice=new processor(options);
      this.port={postMessage:packet=>voice.port.onmessage({data:structuredClone(packet)})};
    }
    connect(){}
  }
  const window={AudioContext,FBSim:sim};
  vm.runInNewContext(bridge,{window,AudioWorkletNode,Blob,FBDSP:DSP,
    URL:{createObjectURL:blob=>blob,revokeObjectURL(){}},
    setTimeout:f=>{timers.add(f);return f;},clearTimeout:f=>timers.delete(f)});
  const sound=window.FBSound;
  sound.setHeaders(headerLengths,intakeLengths,altRatio);
  return {sound,ramps,get ac(){return ac;},
    finishFade(){ac.currentTime+=.022;for(const tick of [...timers]){timers.delete(tick);tick();}},
    render(n){
      const ch=[new Float32Array(n),new Float32Array(n)];
      if(worklet)assert(voice.process([],[ch]));
      else node.onaudioprocess({outputBuffer:{getChannelData:i=>ch[i]}});
      ac.currentTime+=n/ac.sampleRate;
      return ch;
    }};
}
// Report the number of received packets and the content of their events, read
// at render time, after the producer has already reused its array.
class FBDSP {
  constructor(sr,geometry){this.geometry=geometry;this.frames=[];}
  set(o){this.frames.push(o);}
  process(left,n,right){
    left.fill(this.frames.length);
    right.fill(this.frames.reduce((s,f)=>s+f.events[0].id,0));
    left[1]=this.geometry.headerLengths[2];right[1]=this.geometry.intakeLengths[3];
    right[2]=this.geometry.altRatio;
  }
}
async function lifecycle(worklet){
  const h=harness(worklet,FBDSP), sound=h.sound, ready=sound.init();
  const send=i=>{
    const events=[{id:i}];
    sound.set({time:i/16,events});
    events.length=0;
  };
  for(let i=0;i<9;i++)send(i);
  await ready;
  const [left,right]=h.render(128);
  assert.equal(left[0],2,'drop stale pre-unlock packets');
  assert.equal(right[0],7+8,'keep both fresh packets');
  assert.equal(left[1],Math.fround(headerLengths[2]));
  assert.equal(right[1],Math.fround(intakeLengths[3]));
  assert.equal(right[2],Math.fround(altRatio));
  sound.mute(false);assert.deepEqual(h.ramps.at(-1),[0,h.ac.currentTime+.012]);
  sound.mute(true);assert.deepEqual(h.ramps.at(-1),[1,h.ac.currentTime+.012]);
  sound.pause(true);sound.pause(false);h.finishFade();
  assert.equal(h.ac.state,'running','cancel stale suspend');
  sound.reset();send(9);h.finishFade();
  assert.equal(h.render(128)[1][0],9,'new packet goes to the reset voice');
  sound.reset();sound.pause(true);send(10);h.finishFade();
  assert.equal(h.ac.state,'suspended');
  sound.pause(false);send(11);
  assert.equal(h.render(128)[1][0],11,'service cleared previous events');
  h.ac.state='interrupted';
  send(12);send(13);
  await sound.init();
  assert.equal(h.render(128)[1][0],11+12+13,'recover and flush once after a device interruption');
}
async function stereo(worklet){
  const h=harness(worklet,Engine), ref=new Engine(48000,gears);
  await h.sound.init();
  const motor=sim.create();
  motor.idle();
  let different=0,leftEnergy=0,rightEnergy=0;
  for(let frame=0;frame<20;frame++){
    motor.step(1024/48000);
    const o=Engine.packet(motor,{view:Math.floor(frame/7)});
    h.sound.set(o);ref.set(o);
    const n=worklet?128:1024;
    for(let i=0;i<1024;i+=n){
      const [left,right]=h.render(n),l=new Float32Array(n),r=new Float32Array(n);
      ref.process(l,n,r);
      assert.deepEqual(left,l);assert.deepEqual(right,r);
      for(let j=0;j<n;j++){
        leftEnergy+=left[j]**2;rightEnergy+=right[j]**2;
        different+=Math.abs(left[j]-right[j]);
      }
    }
  }
  assert(leftEnergy>0 && rightEnergy>0 && different>0,'both stereo channels must be active and distinct');
}
(async()=>{
  for(const worklet of [true,false]){
    const prepared=harness(worklet,FBDSP);
    await prepared.sound.prepare();
    assert.equal(prepared.ac.state,'suspended');
    assert.equal(prepared.sound.started,false);
    assert.equal(prepared.ramps.at(-1)[0],0);
    prepared.sound.set({time:0,events:[{id:42}]});
    await prepared.sound.init();
    assert.equal(prepared.ac.state,'running');
    assert.equal(prepared.sound.started,true);
    assert.equal(prepared.render(128)[1][0],42,'first live packet must survive preparation');
    await lifecycle(worklet);
    await stereo(worklet);
  }
  console.log('Worklet and fallback passed stereo routing, startup queue, geometry, fades, pause and reset.');
})().catch(e=>{console.error(e);process.exitCode=1;});
