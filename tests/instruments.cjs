'use strict';
const assert=require('node:assert/strict');
const {create,timeline}=require('../js/instruments.js');
const Sim=require('../js/sim.js');

// The graph follows simulation time and retains a bounded history.
const h=timeline(),sample={elapsed:0,revision:1,coolant:-20,oil:-20};
assert.equal(h.record(sample),true);
sample.elapsed=.9;assert.equal(h.record(sample),false);
assert.equal(h.plot(sample).endWater,'70.0');
for(let i=1;i<=2000;i++){
  sample.elapsed=i;sample.coolant=95;sample.oil=130;
  h.record(sample);
}
const trace=h.plot(sample);
assert.equal(trace.span,10);
assert.equal(trace.high,140);
assert.equal(trace.water.split('L').length,601);
assert.doesNotMatch(trace.water,/NaN|Infinity/);
sample.elapsed+=600;h.record(sample);
assert.doesNotMatch(h.plot(sample).water,/L/,'No fabricated traces during a cooling jump');
sample.elapsed++;h.record(sample);
assert.match(h.plot(sample).water,/L/);
sample.revision++;h.record(sample);
assert.doesNotMatch(h.plot(sample).water,/L/);

// Bind the real instrument controller to small stand-ins for the markup.
const html=require('node:fs').readFileSync(require.resolve('../index.html'),'utf8');
function element(){
  const events={};
  return {
    style:{},classList:{toggle(){}},disabled:false,open:false,value:'',
    setAttribute(k,v){this[k]=v},setPointerCapture(){},
    addEventListener(k,f){events[k]=f},
    emit(k,p={}){events[k]({button:0,pointerId:1,preventDefault(){},...p})},
    show(){this.open=true;this.modal=false},showModal(){this.open=this.modal=true},
    close(){this.open=false}
  };
}
const nodes=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],element()]));
function $(id){assert(nodes.has(id),'Missing #'+id);return nodes.get(id)}
const right=element(),dock=element();
global.document={...element(),getElementById:$,querySelector:()=>right};
global.window=element();
global.matchMedia=()=>dock;
let draws=0,clears=0;
global.FBVapor={create:()=>({draw(){draws++},clear(){clears++}})};
const s=Sim.create(null,{start:'cold',ambient:10}),t=s.thermal;
const ui=create({
  s,onOpen(){},onReset:s.resetThermal,onCool:()=>s.cool(600),
  onLoad:v=>{t.accessory=v},
  onCrank:()=>s.st==='run'?s.stop():s.start(),
  onRelease:()=>{if(s.st==='crank')s.stop()}
});
let now=performance.now();
function update(){ui.update(now+=100,false,false)}
update();ui.drawVapor(now);
assert.equal($('thermalQuick').textContent,'10°C');
assert.equal(draws,0);
dock.matches=true;
$('thermalOpen').onclick();
assert(ui.open&&right.hidden&&!$('thermalPanel').modal);
assert.equal(draws,1);
assert.equal($('fuelMode').textContent,'Off');
const start=$('heatStart'),air=$('ambient');
air.value='-20';air.oninput();
assert(start.disabled&&$('coolSoak').disabled);
assert.equal(t.ambient,10);
$('coldSoak').onclick();
assert.equal(t.coolant,-20);
assert.equal($('thermalQuick').textContent,'-20°C');
assert(!start.disabled);
start.emit('pointerdown');
s.step(.25);update();
assert.equal($('fuelMode').textContent,'Cranking');
assert.equal($('lambda').textContent,'–');
assert.equal($('afr').textContent,'–');
assert(air.disabled&&$('warmStart').disabled);
start.emit('pointercancel');
assert.equal(s.st,'off');
s.step(2);update();
start.emit('keydown',{key:'Enter'});
s.step(3);update();start.emit('keyup',{key:'Enter'});
assert.equal(s.st,'run');
assert.equal($('heatStartText').textContent,'Stop engine');
assert.equal($('crankTime').textContent,t.lastStart.toFixed(2)+' s');
assert.equal($('inletC').textContent,t.inlet.toFixed(1));
assert.equal($('lambda').textContent,t.lambda.toFixed(2));
assert.equal($('afr').textContent,(14.7*t.lambda).toFixed(1)+' : 1');
$('accessory').onchange({target:{checked:true}});
assert.equal(t.accessory,true);
s.fcut=true;s.burn=false;update();
assert.equal($('fuelMode').textContent,'Fuel cut');
assert.equal($('lambda').textContent,'–');
start.emit('pointerdown');start.emit('pointerup');
s.step(3);update();
assert.ok(t.block<0);
assert.match($('heatState').textContent,/^Cold/,'a subzero casting is still cold after a short start');
$('warmStart').onclick();
assert.equal(t.initial,'warm');
assert.equal(t.ambient,-20);
$('coolSoak').onclick();
assert.equal($('elapsedTime').textContent,'10:00');
ui.close();
assert(!ui.open&&!right.hidden&&clears>0);
dock.matches=false;
$('thermalOpen').onclick();
assert(ui.open&&!right.hidden&&$('thermalPanel').modal);
ui.update(now+200,false,true);
assert(start.disabled&&air.disabled);
$('thermalDone').onclick();
assert(!ui.open);
console.log('Thermal instruments, cold/warm controls, cooling, sensor history and mobile dialog passed');
