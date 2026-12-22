'use strict';
const assert=require('node:assert/strict');
const sim=require('../js/sim.js');
const {create}=require('../js/vehicle.js');
global.FBVapor=require('../js/vapor.js');

function setup(reduced=false){
  const body={style:{transform:''}},layers=[];
  let draws=0,points=[];
  const canvas={
    ownerDocument:{createElement(){
      const layer={
        getContext(){return this},
        createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},
        putImageData(image){this.pixels=image.data}
      };
      layers.push(layer);
      return layer;
    }},
    getContext(){return this},
    clearRect(){points=[]},
    drawImage(src,sx,sy,w,h,x,y,dw,dh){
      assert.equal(src,layers[0]);
      assert([x,y,dw,dh].every(Number.isFinite));
      assert(this.globalAlpha>=0&&this.globalAlpha<=1);
      points.push([(x+dw/2)/this.width,(y+dh/2)/this.height,this.globalAlpha]);
    },
    fillRect(){assert.equal(this.globalCompositeOperation,'source-in');draws++}
  };
  const vehicle=create(body,canvas,reduced);
  return {draw:vehicle.draw,body,layers,canvas,
    get draws(){return draws},get points(){return points},
    get opacity(){return points.reduce((sum,p)=>sum+p[2],0)},
    get pose(){return (body.style.transform.match(/-?[\d.]+/g)||[]).map(Number)}};
}
function start(ambient=10,start='cold'){
  const s=sim.create(null,{start,ambient}),view=setup();
  s.start();s.step(.15);view.draw(s);
  assert.equal(s.st,'crank');assert.equal(view.layers.length,0);
  for(let i=0;i<120;i++){s.step(1/30);view.draw(s)}
  assert.equal(s.st,'run');
  return {s,view};
}
const {s,view}=start();
assert.equal(view.layers.length,1);
assert(view.layers[0].pixels.some((v,i)=>i%4===3&&v>100));
assert(view.canvas.width*view.canvas.height<=42000);
assert(view.points.length>5&&view.points.length<=30);
assert(view.points.some(([x,y])=>x>.77&&y>.64&&y<.81),'missing tip');
assert(view.points.some(([x,y])=>x<.4&&y<.62),'mist did not rise behind car');
assert(start(-15).view.opacity>view.opacity);
assert(view.opacity>2*start(10,'warm').view.opacity);
const hot=start(36,'warm');
assert.equal(hot.view.opacity,0);
hot.s.thr=1;hot.s.step(.3);hot.view.draw(hot.s);
assert(hot.view.opacity>0&&hot.view.opacity<view.opacity/2);

const before=view.draws,still=view.body.style.transform;
view.draw(s);
s.step(.1);view.draw(s,true);
assert.equal(view.draws,before);assert.equal(view.body.style.transform,still);
const reduced=setup(true);reduced.draw(s);
assert.equal(reduced.body.style.transform,'');assert.equal(reduced.layers.length,0);
function motion(thr){
  s.thr=thr;
  let min=0,max=0;
  for(let i=0;i<18;i++){
    s.step(1/30);view.draw(s);
    const [x,y,angle]=view.pose;
    assert(Math.abs(x)<.25&&Math.abs(y)<1&&Math.abs(angle)<=.012);
    max=Math.max(max,y);min=Math.min(min,y);
  }
  return max-min;
}
const idle=motion(0);
assert(motion(1)>Math.max(1,3*idle));
assert.equal(view.layers.length,1);
view.draw(s,false,true);
assert.equal(view.opacity,0);assert.equal(view.body.style.transform,'');
view.draw(s);s.stop();view.draw(s);
assert.equal(view.opacity,0);assert.equal(view.body.style.transform,'');

// The car faces right. On a real simulated launch the nose should rise,
// and pitch should reverse when the driver brakes with the clutch in.
const car=start(),d=car.s;
d.selectMode('drive');d.clutch(1);d.step(.15);assert(d.shift(1));d.step(.22);
d.thr=.4;d.clutch(0,true);d.step(1.5);car.view.draw(d);
assert(d.drive.accel>0&&car.view.pose[2]<0);
d.clutch(1);d.thr=0;d.drive.brakePedal=.7;d.step(.22);car.view.draw(d);
assert(d.drive.accel<0&&car.view.pose[2]>0);

// Different locator refresh cadences must not retime the same steady jet.
function sample(hz){
  const {s}=start(),view=setup(),t=s.time;
  for(let i=0;i<=hz;i++){s.time=t+i/hz;view.draw(s)}
  return view.points;
}
const slow=sample(12),fast=sample(30);
for(let i=0;i<slow.length;i++){
  assert(slow[i].every((v,j)=>Math.abs(v-fast[i][j])<1e-9));
}
console.log('Vehicle pitch, throttle shake, plume placement, thermal density, pause, shutdown and reduced motion passed.');
