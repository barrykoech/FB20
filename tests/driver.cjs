// Exercise the dashboard adapter with actual manual drivetrain physics.
'use strict';
const assert=require('node:assert/strict');
const {create}=require('../js/driver.js');
const sim=require('../js/sim.js');
const html=require('node:fs').readFileSync(require.resolve('../index.html'),'utf8');
function element(){
  const classes=new Set();
  return {
    style:{},value:'',hidden:false,
    setAttribute(name,value){this[name]=String(value)},
    classList:{
      add(name){classes.add(name)},
      toggle(name,on){if(on)classes.add(name);else classes.delete(name)},
      contains(name){return classes.has(name)}
    }
  };
}
const controls=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],element()]));
const gears=[...html.matchAll(/<button data-gear="(-?\d+)"/g)].map(m=>({...element(),dataset:{gear:m[1]}}));
assert.deepEqual(gears.map(b=>+b.dataset.gear).sort((a,b)=>a-b),[-1,0,1,2,3,4,5]);
function $(id){assert(controls.has(id),'missing #'+id);return controls.get(id)}
function read(id){return $(id).textContent}
function input(id,value){$(id).value=String(value);$(id).oninput()}
const surfaces=[...html.matchAll(/<button data-surface="(\w+)"/g)].map(m=>({...element(),dataset:{surface:m[1]}}));
assert.deepEqual(surfaces.map(b=>b.dataset.surface),['dry','wet','gravel']);
const gate=$('driveGears');
gate.querySelectorAll=()=>gears;
gate.getBoundingClientRect=()=>({left:0,top:0,width:150,height:132});
gate.setPointerCapture=id=>assert.equal(id,11);
$('driveSurface').querySelectorAll=()=>surfaces;
const left=element(),keys=$('driveShortcuts');
global.document={getElementById:$,querySelector:q=>q==='.left'?left:keys};
const s=sim.create(null,{start:'cold',ambient:10}),d=s.drive;
const ui=create({
  s,
  onClutch:s.clutch,
  onBrake:value=>{d.brakePedal=value},
  onThrottle:value=>{s.thr=value},
  onShift:gear=>{if(!s.shift(gear))ui.hint(d.reason)},
  onOptions:s.configureDrive,
  onRoad:(grade,payload)=>s.configureDrive({grade,payload}),
  onReset:s.resetDrive
});
let now=performance.now();
function tick(sec=.25,paused=false){
  if(!paused)s.step(sec);
  ui.update(now+=sec*1000,paused);
}
function gear(n){gears.find(b=>+b.dataset.gear===n).onclick()}
ui.mode(false);$('throttleQuick').onclick();
assert.equal(s.thr,0);
assert($('driveTools').hidden&&keys.hidden);
s.selectMode('drive');ui.mode(true);tick();
assert(!$('driveTools').hidden&&!keys.hidden);
assert.equal(read('driveGear'),'N');
assert.equal(read('clutchPct'),'100%');
assert.equal(read('driveAvg'),'–');
assert.equal(read('driveSpeed'),'0.0');
assert.equal(read('clutchQuick'),'Release');
assert.match(read('driveHint'),/Start/);
// A pointer moves the selected gear through the H, including neutral.
function drag(points,cancel=false){
  const target=gears.find(b=>+b.dataset.gear===d.gear);
  const ev=([clientX,clientY])=>({clientX,clientY,pointerId:11,button:0,target});
  gate.onpointerdown(ev(points[0]));
  for(const p of points.slice(1))gate.onpointermove(ev(p));
  if(cancel)gate.onpointercancel(ev(points.at(-1)));
  else gate.onpointerup(ev(points.at(-1)));
  assert(!gate.classList.contains('dragging'));
  tick();
}
drag([[75,66],[25,66],[25,22]]);
assert.equal(d.gear,1);
drag([[25,22],[125,22]]);
assert.equal(d.gear,1,'sideways shift must pass neutral');
drag([[25,22],[25,110]]);
assert.equal(d.gear,2);
drag([[25,110],[25,66],[75,66],[75,22]]);
assert.equal(d.gear,3);
drag([[75,22],[75,110]],true);
assert.equal(d.gear,3,'cancelled drag should spring back');
drag([[75,22],[75,110]]);
assert.equal(d.gear,4);
drag([[75,110],[75,66],[125,66],[125,22]]);
assert.equal(d.gear,5);
drag([[125,22],[125,110]]);
assert.equal(d.gear,-1);
drag([[125,110],[125,66],[75,66]]);
assert.equal(d.gear,0);
assert.equal($('gearLever').style.left,'50%');
assert.equal($('gearLever').style.top,'50%');
input('driveClutch',48);tick();
assert($('biteZone').classList.contains('engaging'));
input('driveClutch',100);tick();
assert(!$('biteZone').classList.contains('engaging'));
s.start();tick(4);
gear(1);tick();
assert.equal(read('driveGear'),'1');
assert.equal(gears.filter(b=>b['aria-pressed']==='true').length,1);
assert.equal(gears.find(b=>b.dataset.gear==='1')['aria-pressed'],'true');
assert.match(read('driveHint'),/22%/);
$('throttleQuick').onclick();tick(.6);
assert.equal(s.thr,.22);
assert.equal(read('throttleQuick'),'Lift');
$('clutchQuick').onclick();tick(.2);
assert(d.clutch>0&&d.clutch<1,'the button should ease the pedal out');
assert.equal(read('clutchPct'),Math.round(d.clutch*100)+'%');
tick(5);
assert.equal(s.st,'run');
assert(+read('driveSpeed')>5);
assert.equal(read('driveState'),'Locked');
assert.equal(read('driveSlip'),'0');
assert(Number.parseInt(read('driveTrip'))>0);
const rejected=performance.now();
gear(-1);ui.update(rejected,false);
assert.equal(d.gear,1);
assert.equal(read('driveHint'),d.reason);
assert($('driveHint').classList.contains('warn'));
$('throttleQuick').onclick();
$('clutchQuick').onclick();tick();
assert.equal(d.clutch,1);
assert.equal(s.thr,0);
gear(2);tick();
assert.equal(read('driveGear'),'2');
if(d.kmh>8&&d.targetRPM>400){
  assert.match(read('roadCondition'),/Rev match/);
  assert(!$('matchMarker').hidden);
}
input('driveClutch',35);tick();
assert.equal(d.clutchPedal,.35);
assert.equal(read('clutchPct'),'35%');
input('driveThrottle',46);tick();
assert.equal(read('throttlePct'),'46%');
assert.equal(s.thr,.46);
input('driveGrade',-5);input('drivePayload',215);tick();
assert.equal(read('gradePct'),'-5%');
assert.equal(read('payloadKg'),'215 kg');
assert.equal(read('driveMass'),'1,610 kg');
input('driveBrake',23);tick();
assert.equal(read('brakePct'),'23%');
$('brakeQuick').onclick();tick();
assert.equal(d.brake,0);
$('brakeQuick').onclick();tick();
assert.equal(d.brake,1);
tick(1,true);
assert.match(read('driveHint'),/Paused/);
$('driveReset').onclick();tick();
assert.equal(read('driveGear'),'N');
assert.equal(read('driveTrip'),'0 m');
assert.equal(read('driveSpeed'),'0.0');
assert.equal(read('driveMass'),'1,395 kg');
assert.equal(+($('driveThrottle').value),0);
assert.equal(+($('driveClutch').value),100);
gear(-1);tick();
assert.equal(read('driveGear'),'R');
// Overspeed protection has priority over a previous, rejected command.
ui.hint('Old warning');d.overSpeed=true;ui.update(now,false);
assert.equal(read('driveState'),'Overspeed');
assert.match(read('driveHint'),/clutch and brake/);
d.overSpeed=false;s.rpm=6650;ui.update(now,false);
assert.equal(read('driveState'),'Overspeed');
s.rpm=0;s.halt();tick();
for(const b of surfaces){
  b.onclick();tick();
  assert.equal(d.surface,b.dataset.surface);
  assert.equal(b['aria-pressed'],'true');
  assert.equal(surfaces.filter(btn=>btn['aria-pressed']==='true').length,1);
}
for(const [id,key] of [['driveABS','absEnabled'],['driveTCS','tcsEnabled']]){
  $(id).onclick();tick();assert.equal(d[key],false);
  assert.equal($(id)['aria-pressed'],'false');
  $(id).onclick();tick();assert.equal(d[key],true);
  assert.equal($(id)['aria-pressed'],'true');
}
// The simulator supplies these instantaneous intervention flags.
Object.assign(d,{absActive:true,frontSlip:-.113,rearSlip:.202});
tick(.25,true);
assert.equal(read('absStatus'),'Active');
assert.equal(read('shiftCue'),'ABS active');
assert.equal(read('driveFrontSlip'),'-11.3%');
assert.equal(read('driveRearSlip'),'+20.2%');
d.absActive=false;d.tcsActive=true;tick(.25,true);
assert.equal(read('tcsStatus'),'Active');
assert.equal(read('shiftCue'),'TCS active');
ui.update(now,false);
assert.equal(read('roadCondition'),'TCS active');
surfaces[0].onclick();tick();
assert(s.start());tick(4);
gear(1);tick();
input('driveBrake',100);tick();
input('driveGrade',8);input('drivePayload',350);tick();
assert(d.launchThrottle>.22);
const adaptive=Math.round(d.launchThrottle*100)+'%';
assert.equal(read('throttleQuick'),adaptive);
assert(read('driveHint').includes(adaptive));
$('throttleQuick').onclick();tick(.1);
assert.equal(s.thr,d.launchThrottle);
$('throttleQuick').onclick();tick();
$('driveAssist').onclick();tick();
assert.equal(d.assist,false);
assert.equal(read('throttleQuick'),'22%');
assert.equal(read('assistStatus'),'Off');
assert.match(read('driveHint'),/Manual clutch/);
$('clutchQuick').onclick();
assert(!d.easing);
ui.mode(false);
assert(keys.hidden&&$('driveTools').hidden);
console.log('Drive passed H-pattern drags, launch assistance, gear interlocks, pedal controls, surfaces, slip, ABS and TCS.');
