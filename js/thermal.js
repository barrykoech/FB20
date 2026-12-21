/* Small lumped thermal model for the FB20 test stand. Temperatures in °C,
   heat rates in kW, capacities in kJ/K, fuel in g, pressure in bar gauge.
   Engine-specific control maps and thermal coefficients are estimates. */
(function(){
'use strict';
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
const approach=(v,to,dt,tau)=>v+(to-v)*(-Math.expm1(-dt/tau));
const LHV=43, DENSITY=745, STOICH=14.7;
const viscosityAt=v=>Math.log(Math.log(v+.7));
const a=viscosityAt(45.5),b=(a-viscosityAt(8.5))/Math.log(373.15/313.15);
// Walther interpolation between published 40 °C and 100 °C values of
// a representative 0W-20. Treat sub-zero extrapolation as an estimate.
function viscosity(t){
  return Math.exp(Math.exp(a-b*Math.log((273.15+clamp(t,-20,170))/313.15)))-.7;
}
const hotOil=viscosity(80),normalOil=viscosity(82);
function properties(t){
  t.viscosity=viscosity(t.oil);
  t.cold=clamp((78-t.block)/82,0,1.2);
  const thick=clamp(Math.log(t.viscosity/normalOil)/4.4,0,1.3);
  t.oilDrag=thick*(9.5+3*thick);
  t.starterTorque=55-8*clamp((18-t.ambient)/40)*t.cold;
  t.starterFree=350-41*thick;
  t.startDegrees=565+490*clamp((66-t.block)/72,0,1.25)+65*thick;
}
function reset(t,start,ambient){
  const warm=start==='warm',air=clamp(Number.isFinite(ambient)?ambient:10,-20,40);
  const pick=v=>warm?v:air;
  Object.assign(t,{
    revision:(t.revision||0)+1,ambient:air,initial:start,elapsed:0,runningTime:0,
    block:pick(93),oil:pick(90),coolant:pick(87),radiator:pick(68),
    egt:pick(375),catalyst:pick(410),midGas:pick(250),pipe:pick(80),tail:pick(106),
    inlet:.70*air+.30*pick(93),thermostat:0,fan:0,fanDemand:0,oilBar:0,accessory:false,accessoryNm:0,
    fuelLph:0,fuelLitres:0,lambda:0,closedLoop:false,enrichment:0,
    film:0,feed:0,evaporated:0,filmFraction:0,air:0,
    trim:0,heatRequest:0,idleTarget:740,efficiency:1,oilDrag:0,
    startProgress:0,cranked:0,catchAngle:0,lastStart:0,water:0,vapor:0,
    exhaustFlow:0,exhaustPower:0,radiatorLoss:0,retard:0,combustionPower:0,
    feedback:0,lightOff:0,startAngle:0,idlePlate:0,flarePlate:0
  });
  properties(t);
  t.lightOff=clamp((t.catalyst-230)/90);
  t.idleTarget=740+400*t.cold**1.65+390*heatDemand(t);
}
function heatDemand(t){return clamp((330-t.catalyst)/115)*clamp((62-t.block)/32)}
function create(options={}){
  const t={};
  reset(t,options.start||'warm',options.ambient??20);
  return t;
}
function start(t,angle){
  properties(t);
  t.startAngle=angle;
  t.catchAngle=Math.ceil((angle+t.startDegrees)/180)*180;
  t.cranked=t.startProgress=t.runningTime=t.feedback=t.trim=0;
}
function stop(t){
  t.startProgress=t.heatRequest=t.retard=t.fuelLph=t.lambda=t.enrichment=0;
  t.feed=t.air=t.evaporated=t.trim=t.feedback=t.accessoryNm=0;
  t.closedLoop=false;t.fanDemand=0;t.efficiency=1;
}
// Slow electrical, lubrication and fuelling controls. Called every 20 ms
// and at engine transitions. The shaft, spark and cut checks stay at 1,200 Hz.
function control(t,s,dt){
  const r=s.rpm,run=s.st==='run',crank=s.st==='crank';
  const firing=run&&s.burn;
  t.runningTime=run?s.stT:t.runningTime;
  properties(t);
  const load=s.load,demand=heatDemand(t),heat=run?demand*
    clamp((62-s.stT)/18)*(1-clamp(s.thS*3)):0;
  t.heatRequest=heat;
  t.retard=heat*clamp(s.stT*3)*11.5;
  t.idleTarget=740+400*t.cold**1.65+390*(run?heat:demand)
    +(t.accessory?45:0)+25*t.fan;
  // Incremental alternator loads. The reference dynamometer envelope already
  // includes baseline belt drag. The power limit drops at cranking speed.
  const added=(t.accessory ? .72 : 0)+t.fan*.40;
  t.accessoryNm=run?9550*added/Math.max(720,r):0;
  t.efficiency=1-.072*t.cold-.114*t.retard/11.5;
  const pump=clamp(1.52*(r/800)**.8*(t.viscosity/hotOil)**.56,0,5.65);
  t.oilBar=approach(t.oilBar,pump,dt,r<50?.14:.07+.19*clamp(t.oilDrag/13));
  if(!r&&t.oilBar<.002)t.oilBar=0;
  // Even in overrun the pistons pump air through the unlit engine.
  t.inlet=.70*t.ambient+.30*t.block;
  const inlet=273.15+t.inlet;
  const ve=.67+.22*load+.109*clamp(r/3500)-.08*clamp((r-4500)/1800);
  const air=1.995*r/120*ve*s.map*1000/(287*inlet);
  t.air=air;
  if(!firing&&!crank){
    t.lambda=t.feed=t.evaporated=t.enrichment=t.fuelLph=0;
    t.closedLoop=false;
    t.film*=Math.exp(-dt/(1.4+3*t.cold));
    return;
  }
  // Cold intake walls capture part of the spray, then release it more slowly.
  const power=clamp((load-.68)/.29);
  const startExtra=crank ? .28+.36*t.cold : .24*t.cold*Math.exp(-s.stT/6);
  t.closedLoop=firing&&power<.1&&t.catalyst>245&&s.stT>1.5;
  const target=1/(1+startExtra+(t.closedLoop?0:.047*t.cold)+.137*power);
  const filmFraction=.035+.205*t.cold;
  const tau=.30+1.7*t.cold;
  const evaporation=t.film/tau;
  const wanted=air/(STOICH*target);
  // Feed-forward wall-wetting compensation plus a slow oxygen sensor trim.
  const feed=Math.max(0,(wanted-.94*evaporation)/(1-.94*filmFraction))*(1+t.trim);
  const available=Math.max(.000001,feed*(1-filmFraction)+evaporation);
  t.lambda=firing?clamp(air/(STOICH*available),.6,1.55):0;
  t.enrichment=clamp(feed*STOICH/Math.max(.0001,air)-1,0,2);
  t.feed=feed;t.evaporated=evaporation;t.filmFraction=filmFraction;
  t.fuelLph=feed*3600/DENSITY;
  t.trim=t.closedLoop?clamp(t.trim+dt*.8*(t.lambda-1),-.08,.08):approach(t.trim,0,dt,.5);
}
// Fixed accumulator interval. Energy delivered to the crank is subtracted
// before dividing combustion losses. Internal friction heats the oil and block.
function advance(t,dt,s,fuel,work,friction){
  const r=s.rpm,run=s.st==='run',ambient=t.ambient;
  const combustion=LHV*fuel/dt,fric=friction/dt;
  const lost=Math.max(0,combustion-work/dt);
  const exhaust=lost*(.52+.085*t.heatRequest);
  const jacket=lost-exhaust;
  t.exhaustPower=exhaust;t.combustionPower=combustion;
  const pump=clamp(r/4300);
  const circulation=clamp(r/690);
  // Conductances between finite masses. Stopped pump permits slow heat
  // soak from the hot castings after shutdown, with no forced circulation.
  const toWater=(t.block-t.coolant)*(.117+1.09*circulation+4.35*pump);
  const toOil=(t.block-t.oil)*(.019+.05*circulation+.19*pump);
  t.thermostat=approach(t.thermostat,clamp((t.coolant-89)/9),dt,2.8);
  if(!run)t.fanDemand=0;
  else if(t.coolant>=101)t.fanDemand=1;
  else if(t.coolant>=96&&(t.fanDemand===0||t.coolant<98))t.fanDemand=.58;
  else if(t.coolant<=91)t.fanDemand=0;
  t.fan=approach(t.fan,t.fanDemand,dt,.61);
  if(t.fan<.001)t.fan=0;
  const toRad=(t.coolant-t.radiator)*t.thermostat*(.012+1.5*circulation+7*pump);
  // A stationary test stand has a blower during sustained high-speed pulls.
  // In Drive, road speed controls ram air even in neutral or on overrun.
  const blower=s.mode==='drive'?clamp(Math.abs(s.drive.speed)/25,0,1.45):clamp((r-1550)/2500);
  const toAir=(t.radiator-ambient)*(.017+1.08*t.fan+1.65*blower);
  t.radiatorLoss=toAir;
  const blockAir=(t.block-ambient)*(.010+.011*blower);
  const oilAir=(t.oil-ambient)*(.004+.012*blower);
  const waterAir=(t.coolant-ambient)*.006;
  t.block+=dt*(jacket+.56*fric-toWater-toOil-blockAir)/40;
  t.oil+=dt*(.38*fric+toOil-oilAir)/13.5;
  t.coolant+=dt*(toWater-toRad-waterAir)/20;
  t.radiator+=dt*(toRad-toAir)/6.5;

  // Gas and metal are distinct. A small thermal mass in the primaries
  // responds to fuel cut quickly while the ceramic brick retains heat.
  const flow=clamp(r/6200*(.19+.81*s.load));
  const hot=clamp(combustion/7);
  const egt=ambient+hot*(263+372*s.load+178*clamp(r/6100)+
    160*t.heatRequest+44*clamp((t.block-ambient)/65));
  const motored=ambient+clamp(r/600)*Math.max(0,t.block-ambient)*.68;
  t.egt=approach(t.egt,Math.max(motored,egt),dt,r>60?.35+.68*(1-flow):13);
  const react=hot*t.lightOff*(12+18*t.heatRequest);
  const toCat=(t.egt+react-t.catalyst)*(.004+.065*clamp(r/1200)+.245*flow);
  t.catalyst+=dt*(toCat-(t.catalyst-ambient)*(.005+.006*blower))/2.7;
  t.lightOff=clamp((t.catalyst-230)/90);
  // At low mass flow, gas spends longer in the underfloor pipe. The
  // silencer and tip exchange heat with the stream and the outside air.
  const mix=.18+.80*flow;
  const mid=ambient+(.60+.29*Math.sqrt(flow))*(t.catalyst*(1-mix)+t.egt*mix-ambient);
  t.midGas=approach(t.midGas,r>60?mid:ambient,dt,r>60?.85:24);
  const exchange=.10+.32*flow;
  t.tail=approach(t.tail,r>60?t.pipe+(t.midGas-t.pipe)*exchange:t.pipe,dt,r>60?.64:3.4);
  t.pipe+=dt*((t.midGas-t.pipe)*(.001+flow*.020+.0035*circulation)-
    (t.pipe-ambient)*(.012+.024*blower))/4.8;

  // Condensation below an approximate 53 °C petrol exhaust dew point.
  // A wet silencer can evaporate stored condensate as the pipe warms.
  const dew=clamp((53-t.pipe)/40),dry=clamp((t.pipe-44)/38);
  t.water=clamp(t.water+dt*(hot*dew*(.023+.032*flow)-(.00023+dry*.029)*t.water));
  t.exhaustFlow=approach(t.exhaustFlow,hot,dt,.35);
  const visible=clamp((29-ambient)/27)*clamp(.12+.93*dew+.43*t.water*dry+.008*Math.max(0,-ambient));
  t.vapor=approach(t.vapor,visible*t.exhaustFlow,dt,.28);
  if(!r&&t.vapor<.003)t.vapor=0;
  t.elapsed+=dt;
}
const api={create,reset,start,stop,properties,viscosity,advance,control,DENSITY};
if(typeof window!=='undefined')window.FBThermal=api;
if(typeof module!=='undefined')module.exports=api;
})();
