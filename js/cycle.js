/* One-degree cylinder pressure preview. The crankshaft model is authoritative.
   Integrate the motored and heat-release terms independently, then scale the
   heat input so the area of the p-V loop agrees with the net indicated work. */
(function(){
'use strict';
const area=Math.PI/4*.084**2, radius=.045, rod=.1305, displacement=area*2*radius;
const clearance=displacement/9.5, V=new Float64Array(721);
for(let i=0;i<=720;i++){
  const t=(i-360)*Math.PI/180;
  V[i]=clearance+area*(radius*(1-Math.cos(t))+rod-Math.sqrt(rod**2-(radius*Math.sin(t))**2));
}
const burnDuration=(load,cold)=>56+16*(1-load)+5*cold;
function fraction(elapsed,load,cold=0){
  return elapsed<=0?0:1-Math.exp(-5*(elapsed/burnDuration(load,cold))**3);
}
// Brightest during the fastest heat release. A steady motoring cycle stays dark.
function glow(s,ageDegrees){
  if(!s.burn||ageDegrees<0||ageDegrees>100)return 0;
  return Math.min(1,(fraction(ageDegrees+2,s.load,s.thermal?.cold)-fraction(ageDegrees-2,s.load,s.thermal?.cold))*7);
}
// The inspection crank turns at 1/40 speed while the ignition map still
// changes in real time. Find the latest firing angle, even on a long frame.
// Once a plug fires, a timing adjustment cannot undo or repeat that spark.
function inspectionSpark(angle,advance,sparkAt){
  let latest=-Infinity,current=0;
  for(const {n,fire} of FBSim.CY){
    const phase=fire-advance;
    const candidate=phase+720*Math.floor((angle-phase)/720);
    // The timing map spans less than half a 720° cycle.
    if(candidate-sparkAt[n]>360)sparkAt[n]=candidate;
    if(sparkAt[n]>latest){latest=sparkAt[n];current=n}
  }
  return current;
}
function create(){
  const base=new Float64Array(721),heat=new Float64Array(721),p=new Float32Array(721);
  function compute(s){
    const ev=FBSim.valveEvents(s),ivc=ev.inO+ev.inD-720,evo=ev.exO;
    const pin=s.map*1000,pex=101300,gamma=1.32;
    if(s.st==='off'&&s.rpm<1){
      p.fill(0);
      return {p,ivc,evo,burn:false,stopped:true,peak:0,peakAt:0,imep:0,indicated:0};
    }
    let w0=0,w1=0;
    for(let i=0;i<=720;i++){
      const t=i-360;
      if(t<=ivc){base[i]=pin;heat[i]=0}
      else if(t<=evo){
        const ratio=(V[i-1]/V[i])**gamma;
        base[i]=base[i-1]*ratio;
        heat[i]=heat[i-1]*ratio+(gamma-1)*(fraction(t+s.adv,s.load,s.thermal?.cold)-fraction(t-1+s.adv,s.load,s.thermal?.cold))/V[i];
      }else{
        const fade=Math.exp(-1/16);
        base[i]=pex+(base[i-1]-pex)*fade;heat[i]=heat[i-1]*fade;
        // A gradual transfer during valve overlap avoids a discontinuity at the plot seam.
        if(t>ev.inO){
          const mix=(t-ev.inO)/(360-ev.inO);
          base[i]+=mix*(pin-base[i]);heat[i]*=1-mix;
        }
      }
      if(i){
        const dv=(V[i]-V[i-1])*.5;
        w0+=(base[i]+base[i-1])*dv;
        w1+=(heat[i]+heat[i-1])*dv;
      }
    }
    // Four identical cylinders, 4π radians per complete cycle.
    const q=s.burn&&w1>0?Math.max(0,((s.nm+s.frictionNm+(s.accessoryNm||0))*Math.PI-w0)/w1):0;
    let peak=0,peakAt=0;
    for(let i=0;i<=720;i++){
      p[i]=(base[i]+heat[i]*q)*1e-5;
      if(p[i]>peak){peak=p[i];peakAt=i-360}
    }
    const work=w0+w1*q;
    return {p,peak,peakAt,imep:work/displacement/1e5,indicated:work/Math.PI,ivc,evo,burn:s.burn,stopped:false};
  }
  // Sample the closed part of the same p-V loop once per permitted fire.
  // The final whole degree precedes the exhaust valve's opening ramp.
  function acousticPulse(s,event){
    const curve=compute(s);
    let rise=0;
    for(let i=325;i<=425;i++)rise=Math.max(rise,p[i]-p[i-1]);
    event.rise=rise;                     // bar per crank degree
    event.peakAt=curve.peakAt;           // degrees after firing TDC
    event.releaseBar=p[360+Math.floor(curve.evo)];
  }
  return {compute,p,acousticPulse};
}
window.FBCycle={create,glow,inspectionSpark};
})();
