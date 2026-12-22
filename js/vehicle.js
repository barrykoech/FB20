/* Side-view motion and condensation. Reuse the simulation clock, the
   camera's visible-only locator updates and the thermal panel's mist masks. */
(function(){
'use strict';
const sat=x=>Math.max(0,Math.min(1,x));
const width=216,height=186;

function create(body,canvas,reduced){
  let ctx,atlas,last=-1,phase=0,visible=false;
  function clear(){
    if(visible)ctx.clearRect(0,0,width,height);
    visible=false;
  }
  function draw(s,paused,service,dark=true){
    if(reduced||service||s.st==='off'){
      if(last>=0){body.style.transform='';clear();last=-1;phase=0}
      return;
    }
    if(paused||last===s.time)return;
    const dt=last<0?0:Math.max(0,s.time-last);
    last=s.time;
    const running=s.st==='run',t=s.thermal;
    const drive=s.mode==='drive',load=running?s.load*s.thS:0;
    // The 8.8 Hz mount mode makes a torque transient legible in a small
    // side view. Keep the once-per-cycle pulse below the display Nyquist.
    const reaction=Math.tanh(95*s.roll);
    const amplitude=sat(Math.abs(reaction)+.26*load);
    const vibration=55.3*s.time;
    const pulse=sat(1-s.rpm/1450)*Math.sin(s.angle*Math.PI/360);
    const sway=amplitude*Math.sin(vibration)+.23*pulse;
    const x=.0024*amplitude*Math.cos(vibration),y=.008*sway;
    // Screen y points down. Positive vehicle acceleration raises the nose.
    const pitch=.012*Math.tanh(.29*reaction+.25*sway-(drive?150*s.pitch:0));
    body.style.transform=`translate(${(100*x).toFixed(3)}%,${(100*y).toFixed(3)}%) rotate(${pitch.toFixed(5)}rad)`;

    const road=drive?sat(Math.abs(s.drive.speed)/24):0;
    const flow=sat(Math.sqrt(s.rpm/6500*(.19+.81*s.load)*(t.tail+273.15)/480));
    // Condensate dominates on cold starts. At a hot, dry outlet show only
    // a faint haze under throttle. Fuel cut lets the exhaust stream decay.
    const opacity=(Math.sqrt(sat(t.vapor))*(.48+.18*flow)+.09*load*t.exhaustFlow)/(1+.65*road);
    clear();
    if(!running||opacity<.012)return;
    if(!ctx){
      canvas.width=width;canvas.height=height;
      ctx=canvas.getContext('2d');
      if(!ctx)return;
      atlas=FBVapor.mistAtlas(canvas);
    }
    visible=true;
    phase=(phase+dt*(.82+1.32*flow+1.8*road))%1;
    const rise=(.33+.18*sat((t.tail-t.ambient)/150))/(1+flow+1.8*road);
    // The lip is at 3.8%, 80.5% of the 5:2 image. Only fresh exhaust
    // follows the moving outlet. Older eddies rise into the slipstream.
    const dx=.89*x/.24,dy=(y-.462*2.5*pitch)/.58;
    const tile=atlas.height;
    for(let i=0;i<24;i++){
      const age=(phase+i/24)%1,travel=age*(1.42-.42*age);
      const swirl=Math.sin(i*2.4+age*9),near=(1-age)**3;
      const a=.85+dx*near-travel*(.62+.13*flow+.12*road);
      const b=.733+dy*near+.038*travel-rise*age*age+.105*age*swirl;
      const size=height*(.115+age*(.52+.13*Math.sin(i*4.3)));
      ctx.globalAlpha=opacity*sat(36*age)*(1-age)**1.35*(.92+.22*swirl);
      ctx.drawImage(atlas,i%3*tile,0,tile,tile,a*width-size*.67,b*height-size*.5,size*1.34,size);
    }
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation='source-in';
    ctx.fillStyle=dark?'#e3e9f0':'#5f6a77';
    ctx.fillRect(0,0,width,height);
    ctx.globalCompositeOperation='source-over';
  }
  return {draw};
}
const api={create};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBVehicle=api;
})();
