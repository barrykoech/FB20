// One continuous run from the cabin. All commands go to the real pedals
// and gear selector. Neither engine speed nor road speed is prescribed.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
global.window=global;
require('./vendor/three-r186.min.js');
for(const name of ['kit','look','thermal','drivetrain','sim','cycle','heads','exhaust','model'])
  require('./js/'+name+'.js');
const DSP=require('./js/dsp.js');
FBLook.castMark=()=>FBLook.material('cast');
const sr=48000,fps=60,frames=sr/fps,seconds=28;
const commands=[
  // Warm start and controlled slip at the bite point.
  [1.7,{gear:1}],[2,{gas:.23}],[2.25,{clutch:.41}],[3.25,{clutch:0}],[3.4,{gas:.78}],
  // A mistimed selection before the pedal goes down, then two clean
  // upshifts and a closed-throttle coast on wet asphalt.
  [4.8,{miss:2}],
  [5,{gas:0}],[5.1,{clutch:1}],[5.3,{gear:2}],[5.65,{clutch:0}],[5.9,{gas:.82}],
  [8,{gas:0}],[8.1,{clutch:1}],[8.3,{gear:3}],[8.6,{clutch:0}],[8.9,{gas:.44}],
  [11,{gas:0,surface:'wet'}],
  // Blip while downshifting. Use engine braking, then demand a hard stop.
  [12.7,{clutch:1}],[12.9,{gear:2,gas:.51}],[13.2,{gas:0}],[13.3,{clutch:0}],
  [15,{brake:1,clutch:1}],[17.2,{gear:0}],
  // Stop completely before reversing onto gravel and parking.
  [20,{gear:-1,surface:'gravel'}],[20.5,{brake:0,gas:.24}],[20.75,{clutch:.41}],[21.75,{clutch:0}],
  [23.5,{gas:0}],[24.4,{clutch:1,brake:.38}],[24.9,{gear:0}],[25.2,{clutch:0}],
  [26,{stop:true}]
];
const schedule=new Map(commands.map(([sec,action])=>[Math.round(sec*fps),action]));
function drive(s,frame){
  const action=schedule.get(frame);
  if(!action)return;
  const {gear,gas,brake,clutch,stop,miss,surface}=action;
  if(surface)s.configureDrive({surface});
  if(miss){
    assert(!s.shift(miss)&&s.drive.gear===1&&s.drive.grindCount===1);
    console.log(frame/fps+' s',s.drive.reason);
  }
  if(gear!==undefined){
    assert(s.shift(gear),s.drive.reason);
    console.log(frame/fps+' s',gear===-1?'R':gear||'N',s.drive.kmh.toFixed(1)+' km/h');
  }
  if(gas!==undefined)s.thr=gas;
  if(brake!==undefined)s.drive.brakePedal=brake;
  if(clutch!==undefined)s.clutch(clutch,clutch===0);
  if(stop)s.stop();
}
(async()=>{
  const {A}=await FBModel.build();
  const d=new DSP(sr,{...FBSim.GEARS,headerLengths:A.acousticLengths,
    intakeLengths:A.acousticIntake,altRatio:A.alt.ratio});
  const s=FBSim.create(FBCycle.create(),{start:'warm',ambient:20});
  const send=()=>d.set(DSP.packet(s,{view:1,vol:.8,rumble:0}));
  const l=new Float32Array(frames),r=new Float32Array(frames);
  const out=Buffer.alloc(44+4*sr*seconds);
  out.write('RIFF',0);out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8);
  out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(2,22);
  out.writeUInt32LE(sr,24);out.writeUInt32LE(4*sr,28);out.writeUInt16LE(4,32);
  out.writeUInt16LE(16,34);out.write('data',36);out.writeUInt32LE(out.length-44,40);
  let pos=44,peak=0,forward=0,reverse=0,abs=0;
  s.selectMode('drive');s.start();send();
  for(let frame=0;frame<seconds*fps;frame++){
    drive(s,frame);s.step(1/fps);send();
    assert(!s.drive.stalled);
    if(s.drive.absActive)abs++;
    forward=Math.max(forward,s.drive.kmh);reverse=Math.min(reverse,s.drive.kmh);
    d.process(l,frames,r);
    for(let i=0;i<frames;i++){
      peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));
      assert.ok(peak<1,'Non-finite or clipped audio');
      out.writeInt16LE(Math.round(l[i]*32767),pos);
      out.writeInt16LE(Math.round(r[i]*32767),pos+2);
      pos+=4;
    }
  }
  assert(peak>.05&&forward>40&&reverse< -6&&s.rpm===0&&s.drive.speed===0);
  assert(abs>0&&s.drive.impactCount>0,'Missing ABS or shaft contact');
  assert(l.every(x=>Math.abs(x)<1e-5)&&r.every(x=>Math.abs(x)<1e-5),'Incomplete shutdown');
  console.log('Peak speeds',forward.toFixed(1),reverse.toFixed(1),'km/h, peak dBFS',(20*Math.log10(peak)).toFixed(1));
  const file=path.resolve(__dirname,'..','FB20-Phase-5.5-drive.wav');
  fs.writeFileSync(file,out);console.log('Wrote',file);
})().catch(e=>{console.error(e);process.exitCode=1});
