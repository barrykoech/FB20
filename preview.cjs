// Compare cold and warm starts at one ambient temperature, pedal and gain.
// No samples or third-party audio tools are required.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
global.window=global;
require('./vendor/three-r186.min.js');
for(const name of ['kit','look','thermal','sim','cycle','heads','exhaust','model'])require('./js/'+name+'.js');
const DSP=require('./js/dsp.js');
FBLook.castMark=()=>FBLook.material('cast'); // No canvas needed in Node
const sr=48000, fps=60, frames=sr/fps, seconds=8,ambient=10;
const runs=[[0,'cold'],[0,'warm'],[2,'cold'],[2,'warm']];
const out=Buffer.alloc(44+4*sr*seconds*runs.length);
out.write('RIFF',0);out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8);
out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(2,22);
out.writeUInt32LE(sr,24);out.writeUInt32LE(4*sr,28);out.writeUInt16LE(4,32);
out.writeUInt16LE(16,34);out.write('data',36);out.writeUInt32LE(out.length-44,40);

function chapter(gears,[view,start],index){
  const s=FBSim.create(FBCycle.create(),{start,ambient}),d=new DSP(sr,gears);
  const l=new Float32Array(frames),r=new Float32Array(frames);
  const mix={view,vol:.8,rumble:0,mechMix:1,intakeMix:1,exhaustMix:1};
  const send=()=>d.set(DSP.packet(s,mix));
  let pos=44+4*index*sr*seconds,peak=0,caught=0,idle=0;
  s.start();send();
  for(let frame=0;frame<fps*seconds;frame++){
    if(frame===318)s.stop();
    s.step(1/fps);send();
    if(!caught&&s.st==='run')caught=s.time-s.stT;
    if(frame>=240&&frame<300)idle+=s.rpm/fps;
    d.process(l,frames,r);
    for(let j=0;j<frames;j++){
      peak=Math.max(peak,Math.abs(l[j]),Math.abs(r[j]));
      assert.ok(peak<1,'Non-finite or clipped preview');
      out.writeInt16LE(Math.round(l[j]*32767),pos);
      out.writeInt16LE(Math.round(r[j]*32767),pos+2);
      pos+=4;
    }
  }
  console.log(index*seconds+' s',view===0?'engine bay':'tailpipe',start,
    'peak dBFS',(20*Math.log10(peak)).toFixed(1),'catch',caught.toFixed(2)+' s',
    'idle (4–5 s)',Math.round(idle)+' rpm');
  assert.ok(caught>0&&idle>500&&s.rpm===0);
  assert.ok(l.every(x=>Math.abs(x)<1e-5)&&r.every(x=>Math.abs(x)<1e-5),'Incomplete shutdown');
  return {caught,idle};
}
(async()=>{
  const {A}=await FBModel.build();
  const gears={...FBSim.GEARS,headerLengths:A.acousticLengths,intakeLengths:A.acousticIntake,
    altRatio:A.alt.ratio};
  const [cold,warm,tailCold,tailWarm]=runs.map((spec,i)=>chapter(gears,spec,i));
  assert.deepEqual(cold,tailCold);assert.deepEqual(warm,tailWarm);
  assert.ok(cold.caught>warm.caught&&cold.idle>warm.idle);
  const file=path.resolve(__dirname,'..','FB20-Phase-5.5-starts.wav');
  fs.writeFileSync(file,out);
  console.log('Wrote',file);
})().catch(e=>{console.error(e);process.exitCode=1});
