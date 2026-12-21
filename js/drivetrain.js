/* Longitudinal model, 2012 Impreza 2.0i five-door 5MT. Positive road speed
   is forward. Reverse changes the sign of the ratio, never the crank clock.
   SI internally. One allocation on reset, no allocations in the shaft tick. */
(function(){
'use strict';
const gearRatios=Object.freeze([0,3.454,1.888,1.296,.972,.738]);
const FINAL=4.111, R=.309, RPM=30/Math.PI, G=9.80665;
const Jw=5.1, Jdiff=4.4, Ji=.012; // both axles, differential mode, input shaft, kg m²
const ratio=g=>g===-1?-3.333:gearRatios[g];
const clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const sat=x=>clamp(x,0,1);
const toward=(x,y,step)=>x+clamp(y-x,-step,step);
// One equivalent propeller shaft and two half-shafts, referred to wheel
// speed. The central rotating inertia is separate from the four road wheels.
// A small gap separates the driven/coast tooth flanks. The spring acts in
// compression only, so it cannot pull the unloaded flank across the gap.
const Jo=.56, GAP=.0035, STIFF=36500, DAMP=275;
function shaft(d,mean,h){
  const relative=d.outputOmega-mean;
  const x=d.twist+=h*relative;
  const face=x>GAP?1:x< -GAP?-1:0;
  d.impactWait=Math.max(0,d.impactWait-h);
  if(face&&face!==d.flank){
    if(!d.impactWait&&face*relative>.34){
      d.impactSeverity=sat((face*relative-.22)/3.3);
      d.impactCount++;
      d.impactWait=.065;
    }
    d.flank=face;
  }
  const elastic=face*x-GAP;
  // Bearing and seal drag gently equalize the two sides in free play.
  return 1.7*relative+face*Math.max(0,STIFF*elastic+DAMP*face*relative);
}
// Recommended accelerator position for a standing start. Pedal commands
// remain under driver control. Reverse swaps the uphill direction.
function launch(d){
  const grade=clamp(d.grade*(d.gear<0?-1:1),0,15);
  const extra=clamp(d.payload/350,0,1);
  const loose=d.surface==='gravel'?1.5:0;
  return Math.round(22+.84*grade+4*extra+loose)/100;
}
function reset(d,ambient){
  Object.assign(d,{
    assist:d.assist!==false,launchThrottle:.22,grindCount:0,grindSeverity:0,grindWait:0,
    outputOmega:0,twist:0,flank:0,shaftTorque:0,impactCount:0,impactSeverity:0,impactWait:0,
    gear:0,ratio:0,shiftCount:0,reason:'',pending:0,sync:0,stalled:false,easing:false,
    clutchPedal:1,clutch:1,brakePedal:0,brake:0,locked:false,slip:0,torque:0,
    clutchTemp:ambient,slipPower:0,slipEnergy:0,hillHold:0,
    speed:0,kmh:0,distance:0,fuel:0,avg:null,accel:0,force:0,
    grade:0,payload:0,mass:1395,lug:0,
    surface:d.surface==='wet'||d.surface==='gravel'?d.surface:'dry',
    absEnabled:d.absEnabled!==false,tcsEnabled:d.tcsEnabled!==false,
    absActive:false,tcsActive:false,torqueScale:1,frontTCS:0,rearTCS:0,
    frontSlip:0,rearSlip:0,frontPressure:0,rearPressure:0,
    front:0,rear:0,frontAngle:0,rearAngle:0,frontForce:0,rearForce:0,transfer:0,
    inputRPM:0,shaftRPM:0,targetRPM:0,overSpeed:false,drag:0,slope:0,rolling:0
  });
  d.launchThrottle=launch(d);
  return d;
}
function shift(d,gear,buffered=false){
  d.pending=0;
  d.reason='';
  if(!Number.isInteger(gear)||gear< -1||gear>5)d.reason='Choose R, N or 1–5';
  else if(gear===d.gear)return true;
  else if(gear&&!buffered&&d.clutchPedal<.78){
    d.reason='Press the clutch to shift';
    // Speed mismatch across the requested synchronizer. The selector stays
    // in its previous position. Ignore an idle stick and key repeat.
    const mismatch=Math.abs(d.inputRPM-d.shaftRPM*ratio(gear));
    if(d.clutch<.64&&mismatch>140&&!d.grindWait&&!(gear<0&&Math.abs(d.speed)>.35)){
      d.grindCount++;
      d.grindWait=.23;
      d.grindSeverity=sat(.14+(mismatch-140)/2600)*sat((.64-d.clutch)/.28);
    }
  }
  else if(gear===-1&&(Math.abs(d.speed)>.35||Math.max(Math.abs(d.front),Math.abs(d.rear))*R>.55))d.reason='Stop before selecting reverse';
  else if(gear>0&&d.speed<-.65)d.reason='Brake before selecting a forward gear';
  else if(Math.abs(d.shaftRPM*ratio(gear))>6500)d.reason='Too fast for that gear';
  if(d.reason)return false;
  // A quick Shift+digit chord may arrive between physics frames. Keep
  // the request until the pressure plate actually clears the disc.
  if(gear&&d.clutch<.78){d.pending=gear;return true}
  d.gear=gear;d.ratio=ratio(gear);d.locked=false;d.torque=0;
  d.targetRPM=d.shaftRPM*d.ratio;
  d.sync=gear ? .07+Math.min(.11,Math.abs(d.inputRPM-d.targetRPM)*.000025):0;
  d.shiftCount++;
  d.launchThrottle=launch(d);
  return true;
}
function clutch(d,value,ease){
  d.clutchPedal=sat(value);
  d.easing=!!(d.assist&&ease&&value===0);
  if(!ease&&value<.78)d.pending=0;
}
function cool(d,ambient,dt){
  d.clutchTemp=ambient+(d.clutchTemp-ambient)*Math.exp(-dt/550);
}
function moving(d){
  return !!(d.pending||d.speed||d.front||d.rear||d.sync||d.inputRPM||d.outputOmega||d.hillHold||
    d.clutch!==d.clutchPedal||d.brake!==d.brakePedal);
}
// Estimated tire curves. Peak friction, slip at peak, relative loss
// towards a locked wheel and low-speed rolling resistance respectively.
const dry={mu:.98,peak:.139,loss:.20,roll:.0108};
const wet={mu:.63,peak:.115,loss:.32,roll:.0135};
const gravel={mu:.46,peak:.19,loss:.16,roll:.026};
function slipRatio(w,v){
  const tread=R*w;
  return (tread-v)/Math.max(4.6,Math.abs(tread),Math.abs(v));
}
function tire(slip,load,road){
  const x=Math.abs(slip)/road.peak,y=x-1;
  // Smooth peak and falling branch. Sliding loses grip, so a locked wheel
  // produces less braking force than a rotating tire near peak slip.
  const grip=x<1?x*(1.5-.5*x*x):1-road.loss*y*y/(1+y*y);
  return Math.sign(slip)*load*road.mu*grip;
}
// Independent front and rear hydraulic response. Dump pressure when the
// tire slides beyond peak, then reapply as the wheel spins back up.
function modulate(pressure,demand,slip,h){
  const rate=slip>1?-18:slip>.77?2:10;
  return clamp(pressure+h*rate,0,demand);
}
function step(d,s,h,net,J){
  d.grindWait=Math.max(0,d.grindWait-h);
  d.launchThrottle=launch(d);
  const v=d.speed,absV=Math.abs(v),omega=s.rpm/RPM;
  const m=d.mass=1395+clamp(d.payload,0,350); // 1320 kg plus driver
  const slope=clamp(d.grade,-15,15)*.01,normal=m*G/Math.sqrt(1+slope*slope);
  const grade=d.slope=normal*slope;
  const ambient=s.thermal.ambient;
  // 195/65R15 rolling radius, estimated 2.12 m² frontal area. No wind.
  const rho=101325/(287.05*(273.15+ambient));
  const drag=d.drag=.5*rho*.33*2.12*v*absV;
  const road=d.surface==='wet'?wet:d.surface==='gravel'?gravel:dry;
  const rolling=d.rolling=normal*(road.roll+.000045*absV)+8+.45*absV;

  const oldBrake=d.brake;
  d.brake=toward(oldBrake,sat(d.brakePedal),h*8);
  // The release shortcut moves a foot quickly across free travel and
  // progressively through the bite. Direct pedal input bypasses the assist.
  let rate=7;
  if(d.easing){
    rate=absV>=4?3.2:1.65;
    // On launch let the disc approach crank speed before crossing
    // the last part of the bite. The driver can override at any point.
    if(absV<4&&d.clutch<=.54){
      const biting=d.clutch>.28&&!d.locked&&Math.abs(d.slip)>130;
      rate=biting?.16:1.8;
    }
  }
  const command=d.sync>0||d.pending?1:sat(d.clutchPedal);
  d.clutch=toward(d.clutch,command,h*(command<d.clutch?rate:12));
  if(d.pending&&d.clutch>=.78)shift(d,d.pending,true);
  if(d.clutch===d.clutchPedal)d.easing=false;

  const K=d.ratio*FINAL;
  const uphill=slope*Math.sign(K)>.035;
  if(!uphill||absV>.15||s.st!=='run')d.hillHold=0;
  else if(d.brake>.2&&d.clutch>.78)d.hillHold=1.6;
  else if(d.shaftTorque*Math.sign(K)/R>Math.abs(grade)+rolling)d.hillHold=0;
  else d.hillHold=Math.max(0,d.hillHold-h);
  const brakes=Math.max(d.brake,d.hillHold>0?.34:0);
  const fs=slipRatio(d.front,v),rs=slipRatio(d.rear,v);
  const abs=d.absEnabled&&brakes>0&&absV>1.6;
  const sign=Math.sign(v);
  d.frontPressure=abs?modulate(d.frontPressure,brakes,-sign*fs/road.peak,h):brakes;
  d.rearPressure=abs?modulate(d.rearPressure,brakes,-sign*rs/road.peak,h):brakes;
  d.absActive=abs&&Math.min(d.frontPressure,d.rearPressure)<brakes-.01;

  // Only driven wheelspin in the selected direction can trigger a cut.
  // Trim the engine load on the next crank tick. While a slipping clutch
  // can still transmit flywheel energy, brake each spinning axle locally.
  if(d.tcsEnabled&&K&&!d.sync&&d.clutch<.64&&s.burn&&s.thr>.04&&
      s.rpm>1100&&v*Math.sign(K)>=-.15&&brakes<.05){
    const q=Math.sign(K)/road.peak;
    const front=fs*q,rear=rs*q,spin=Math.max(front,rear);
    d.frontTCS=toward(d.frontTCS,sat((front-.9)*2.5),h*25);
    d.rearTCS=toward(d.rearTCS,sat((rear-.9)*2.5),h*25);
    const target=1-.85*sat((spin-.82)*1.35);
    d.torqueScale=toward(d.torqueScale,target,h*(target<d.torqueScale?18:8));
  }else{
    d.torqueScale=1;d.frontTCS=d.rearTCS=0;
  }
  d.tcsActive=d.torqueScale<.995||d.frontTCS>.01||d.rearTCS>.01;

  // Front and rear axle inertia are split into mean speed (the gearbox
  // output) and differential speed. The open center divides torque equally.
  // The viscous element only opposes a front/rear speed difference.
  let mean=.5*(d.front+d.rear),diff=.5*(d.front-d.rear);
  const frontShare=clamp(.595-.54/2.645*(d.accel/G+slope),.32,.79);
  const f=tire(fs,normal*frontShare,road),r=tire(rs,normal*(1-frontShare),road);
  const visc=d.transfer=clamp(diff*(26+3*Math.abs(diff)),-370,370);
  const wheelJ=Jw, outputJ=Jo+(d.sync?0:Ji*K*K);
  const transmitted=d.shaftTorque=shaft(d,mean,h);
  mean+=h*transmitted/wheelJ;
  let output=d.outputOmega-h*transmitted/outputJ;
  mean-=h*R*(f+r)/wheelJ;
  diff-=h*((f-r)*R+2*visc)/Jdiff;
  // Solve brake and rolling resistance in axle coordinates. Clamp the
  // impulses individually so that one axle can lock while the other rolls.
  const frontMax=(rolling+normal*1.20*d.frontPressure)*frontShare+normal*.27*d.frontTCS;
  const rearMax=(rolling+normal*1.20*d.rearPressure)*(1-frontShare)+normal*.27*d.rearTCS;
  const resist=frontMax+rearMax;
  const a=wheelJ*mean/(h*R),b=Jdiff*diff/(h*R);
  const stopF=.5*(a+b),stopR=.5*(a-b);
  const cross=(Jdiff-wheelJ)/(wheelJ+Jdiff);
  let bf=clamp(stopF,-frontMax,frontMax);
  const br=clamp(stopR+cross*(stopF-bf),-rearMax,rearMax);
  bf=clamp(stopF+cross*(stopR-br),-frontMax,frontMax);
  mean-=h*R*(bf+br)/wheelJ;
  diff-=h*R*(bf-br)/Jdiff;
  if(Math.abs(mean)<1e-10)mean=0;
  if(Math.abs(diff)<1e-9)diff=0;

  // With the selector between gears the synchronizer exchanges angular
  // momentum with the output, independently of the engine and flywheel.
  const previousInput=d.inputRPM/RPM;
  let input=previousInput;
  if(d.sync){
    const impulse=(input-K*output)/(1/Ji+K*K/Jo)*Math.min(1,h/d.sync);
    output+=K*impulse/Jo;
    input-=impulse/Ji;
    d.sync=Math.max(0,d.sync-h);
  }
  const coupled=K!==0&&!d.sync;
  if(coupled)input=K*output;
  else if(!d.sync)input=toward(input,0,h*(42+.36*Math.abs(input)));

  // Integrate the unconstrained crank first. Solve for the impulse that
  // would make both clutch faces rotate together. If it exceeds the
  // clamp load, kinetic friction transfers only the available torque.
  const free=Math.max(0,omega+h*net/J);
  const slip=free-input;
  const eta=coupled?(slip*input<0?1/.91:.91):1;
  const invOut=coupled?eta*K*K/outputJ:1/Ji;
  const required=slip/(h*(1/J+invOut));
  const travel=sat((.64-d.clutch)/.57);
  const grip=travel*travel*(2-travel);
  const fade=1-.45*sat((d.clutchTemp-240)/170);
  // Protect against a missed shift where the car gathers speed with the
  // pedal down after a gear was already selected.
  d.overSpeed=coupled&&Math.abs(input)*RPM>6800&&!d.locked;
  const capacity=(d.overSpeed||d.sync)?0:grip*fade*(d.locked?292:261);
  const torque=d.torque=clamp(required,-capacity,capacity);
  d.locked=capacity>0&&Math.abs(required)<=capacity;
  if(coupled){
    output+=h*K*eta*torque/outputJ;
    input=output*K;
  }else input+=h*torque/Ji;
  let crank=Math.max(0,free-h*torque/J);
  if(crank===0&&d.locked){
    // Crank compression resists being driven backwards. The output has
    // to obey the same non-reversing constraint when the faces stick.
    input=0;
    if(coupled)output=0;
  }
  // Static contact patch and parking resistance. At a stop the brakes
  // can react driveline torque directly without tire creep on a slope.
  let next=v+h*(f+r-grade-drag)/m;
  const wheelForce=transmitted/R;
  const holding=grade*K>0&&d.locked?capacity:Math.min(45,capacity);
  const compression=coupled&&s.st==='off'&&omega<2?holding*Math.abs(K)*.91/R:0;
  // Include the residual slip velocity needed for a stationary tire to
  // hold a grade. Capture only if applied forces can maintain the stop.
  const stationary=absV<.12&&Math.abs(mean)<.5&&Math.abs(diff)<.35&&
    Math.abs(wheelForce-grade)<=resist+compression;
  if(stationary){
    mean=diff=next=0;
    // The clutch can still wind up the shaft against stopped wheels.
    // Stop the final oscillation once both sides have settled.
    if((coupled&&d.locked&&s.st==='off'&&crank<.3)||
        (Math.abs(output)<.003&&Math.abs(transmitted)<.1&&Math.abs(torque*K)<.1)){
      output=d.twist=d.flank=0;
      if(coupled){input=0;if(d.locked)crank=0}
    }
  }
  d.frontAngle+=.5*h*(d.front+mean+diff);
  d.rearAngle+=.5*h*(d.rear+mean-diff);
  d.front=mean+diff;d.rear=mean-diff;
  d.frontSlip=slipRatio(d.front,next);d.rearSlip=slipRatio(d.rear,next);
  d.frontForce=stationary?grade*.5:f;
  d.rearForce=stationary?grade*.5:r;
  d.force=d.frontForce+d.rearForce;
  d.accel+=(clamp((next-v)/h,-12,12)-d.accel)*h*16;
  d.speed=next;d.kmh=3.6*next;
  d.distance+=.5*(absV+Math.abs(next))*h;
  d.outputOmega=output;
  d.shaftRPM=output*FINAL*RPM;
  d.inputRPM=input*RPM;
  d.targetRPM=d.shaftRPM*d.ratio;
  d.slip=(crank-input)*RPM;
  d.slipPower=d.locked?0:Math.abs(torque*.5*(omega-previousInput+crank-input))*.001;
  d.slipEnergy+=h*d.slipPower;
  d.clutchTemp+=h*(d.slipPower/7.5-(d.clutchTemp-ambient)*(.00182+absV*.00024));
  d.lug=s.burn&&coupled?grip*sat((1650-s.rpm)/850)*sat((s.load-.33)/.54):0;
  return crank*RPM;
}
const api={launch,create:ambient=>reset({},ambient),reset,clutch,shift,cool,moving,step,ratio,FINAL,R};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBDrivetrain=api;
})();
