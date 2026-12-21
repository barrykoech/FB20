// Exercise the production outlet rasterizer without a DOM or a GPU.
'use strict';
const assert=require('node:assert/strict');
const {create}=require('../js/vapor.js');

function setup(reduced=false){
  global.devicePixelRatio=3;
  global.matchMedia=()=>({matches:reduced});
  const frames=[],layers=[];
  const ownerDocument={
    createElement(type){
      assert.equal(type,'canvas');
      const layer={
        createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},
        putImageData({data}){this.pixels=data},
        getContext(){return this}
      };
      layers.push(layer);
      return layer;
    }
  };
  const ctx={
    drawImage(src,...args){
      if(args.length===2){frames.push({mist:[],beads:0});return}
      assert.ok(src===layers[1]);
      assert.ok(args.every(Number.isFinite)&&this.globalAlpha>=0&&this.globalAlpha<1);
      frames.at(-1).mist.push({args,opacity:this.globalAlpha});
    },
    arc(...args){
      assert.ok(args.every(Number.isFinite));
      frames.at(-1).beads++;
    },
    beginPath(){},fill(){}
  };
  const canvas={ownerDocument,clientWidth:292,clientHeight:92,getContext:()=>ctx};
  const s={st:'off',time:0,rpm:0,load:0,thermal:{water:0,vapor:0,ambient:10,tail:10}};
  const outlet=create(canvas);
  const draw=()=>{outlet.draw(s);return frames.at(-1)};
  return {s,canvas,layers,frames,outlet,draw};
}

{
  const {s,canvas,layers,frames,draw,outlet}=setup();
  canvas.clientWidth=0;
  draw();assert.equal(layers.length,0,'hidden panel allocated a canvas');
  canvas.clientWidth=292;
  assert.deepEqual(draw(),{beads:0,mist:[]});
  assert.equal(canvas.width,584);assert.equal(canvas.height,184);
  assert.equal(layers.length,1);
  assert.ok(layers[0].pixels.every((v,i)=>i%4!==3||v===255));
  s.time+=1;draw();assert.equal(frames.length,1,'redrew dry stationary view');
  s.thermal.vapor=.83;
  s.st='crank';s.rpm=220;s.time+=1;
  assert.equal(draw().mist.length,0,'a starter cannot emit a cold exhaust cloud');
  s.st='run';s.rpm=1470;s.load=.2;s.thermal.water=.4;s.time+=.05;
  const cold=draw();
  assert.ok(cold.beads>0&&cold.mist.length>1&&cold.mist.length<=30);
  assert.equal(layers.length,2,'one shared scattering atlas');
  const bytes=layers.reduce((sum,v)=>sum+v.pixels.byteLength,0);
  assert.ok(bytes<600000,'unexpected mobile cache volume');
  assert.ok(layers[1].pixels.some((v,i)=>i%4===3&&v>120&&v<255));
  const count=frames.length;
  draw();assert.equal(frames.length,count,'frozen clock animated the plume');
  s.time+=.05;assert.notDeepEqual(draw().mist,cold.mist);
  const opacity=()=>frames.at(-1).mist.reduce((sum,v)=>sum+v.opacity,0);
  const dense=opacity();
  s.burn=false;s.thermal.vapor=.2;
  draw();
  assert.ok(opacity()>0&&opacity()<dense,'the plume should fade with outlet vapour on lift');
  s.st='off';s.rpm=0;s.time+=.05;
  const stopped=draw();
  assert.ok(stopped.beads>0&&stopped.mist.length===0);
  s.thermal.water=0;s.thermal.vapor=0;
  assert.deepEqual(draw(),{mist:[],beads:0});
  assert.equal(layers.length,2,'rasterized the tip or mist repeatedly');
  outlet.clear();draw();assert.equal(layers.length,2);
  canvas.clientWidth=390;draw();assert.equal(canvas.width,780);
  assert.equal(layers.length,3,'size change should rebuild the static background only');
}

function interval(fps,reduced=false){
  const {draw,s}=setup(reduced);
  s.thermal.vapor=.6;s.st='run';s.rpm=1300;s.load=.23;
  draw();
  for(let i=1;i<=fps;i++){s.time=i/fps;draw()}
  return draw().mist.map(m=>m.args[4]);
}
const slow=interval(12),fast=interval(24);
assert.equal(slow.length,fast.length);
assert.ok(slow.every((x,i)=>Math.abs(x-fast[i])<1e-8));
assert.notDeepEqual(fast,interval(24,true));
assert.deepEqual(interval(12,true),interval(24,true));

// Feed the actual thermal solver to the vignette. Compare the integrated
// opacity of the plume under the same throttle schedule and time base.
const sim=require('../js/sim.js');
function coldStart(kind,ambient){
  const {outlet,frames}=setup();
  const engine=sim.create();
  engine.resetThermal(kind,ambient);
  engine.start();
  for(let i=0;i<120;i++){
    engine.step(1/24);outlet.draw(engine);
  }
  assert.equal(engine.st,'run');
  return frames.at(-1).mist.reduce((a,b)=>a+b.opacity,0);
}
const chill=coldStart('cold',10);
assert.ok(chill>coldStart('warm',10));
assert.ok(coldStart('cold',-15)>chill);
assert.equal(coldStart('cold',35),0);
console.log('Tailpipe water, cold mist, dry stop, resize, frame independence and reduced motion passed.');
