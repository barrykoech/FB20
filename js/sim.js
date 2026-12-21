/* FB20 stand model. One crank clock drives geometry, instrumentation and audio.
   The torque envelope and actuator responses are estimates, not ECU calibration. */
(function () {
'use strict';
const Thermal=typeof module!=='undefined'&&module.exports ? require('./thermal.js') : window.FBThermal;
const Drive=typeof module!=='undefined'&&module.exports ? require('./drivetrain.js') : window.FBDrivetrain;
const LIMIT = 6500, IDLE = 740, HZ = 1200, H = 1 / HZ;
const RPM_PER_RAD_S = 30 / Math.PI, DEG = Math.PI / 180;
const CY = [{n: 1, fire: 0}, {n: 3, fire: 180}, {n: 2, fire: 360}, {n: 4, fire: 540}];
const GEARS = {ring: 132, pinion: 10, crank: 17, cam: 34};
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const sat = x => clamp(x, 0, 1);
const lag = (x, goal, rate) => x + (goal - x) * (1 - Math.exp(-H * rate));

/* Estimated mount properties about the crank axis. The block's roll inertia
   (kg·m²), stiffness (N·m/rad) and damping (N·m·s/rad) give an 8.8 Hz mode.
   This small-angle displacement does not feed back into the crank clock. */
const ROLL_INERTIA = 5.4, ROLL_STIFFNESS = 16500, ROLL_DAMPING = 240;

/* Brake torque in N·m at full charge. The two rating anchors are 197 N·m at
   4,200 rpm and 110 kW at 6,200 rpm. Intermediate points are interpolated. */
const TQ = [[0, 120], [1000, 150], [2000, 172], [3000, 184], [4000, 195],
  [4200, 197], [5000, 190], [5500, 184], [6000, 174],
  [6200, 110 * 30000 / Math.PI / 6200], [6500, 159], [7000, 140]];
function torque(r) {
  for (let i = 1; i < TQ.length; i++) {
    const [x, a] = TQ[i - 1], [y, b] = TQ[i];
    if (r <= y) return a + (b - a) * sat((r - x) / (y - x));
  }
  return TQ[TQ.length - 1][1];
}

/* Both phasers use positive cam degrees. Advancing the intake opens it
   earlier, retarding the exhaust opens it later, all on a 720° crank cycle. */
function valveEvents(s) {
  return {inO: 340 - 2 * (s.avcs || 0), inD: 250, exO: 130 + 2 * (s.exAvcs || 0), exD: 250};
}

/* Approximate warm engine. Pressures in kPa absolute. The pumping work per
   four-stroke cycle is pressure drop times displacement, spread over 4π rad. */
const AMBIENT = 101.3, WOT = 98, FLOOR = 18, VOLUME = 0.001995;
const friction = r => 10.5 + 0.00245 * r + 2.2e-7 * r * r;
const pumping = map => Math.max(0, WOT - map) * 1000 * VOLUME / (4 * Math.PI);
const CHARGE_FLOOR=11, CHARGE_SPAN=WOT-CHARGE_FLOOR;
const charge = map => Math.pow(sat((map-CHARGE_FLOOR)/CHARGE_SPAN),1.3);

/* Approximate effective opening of an 82° butterfly. Balance throttle flow
   against cylinder demand and let the plenum fill toward this equilibrium. */
const FULL = 82 * DEG, AREA_SCALE = 1 - Math.cos(FULL);
const demand = r => 0.32 * Math.max(220, r) / LIMIT;
function manifold(r, area) {
  const d = demand(r);
  return FLOOR + (WOT - FLOOR) * area * Math.sqrt((1 + d * d) / (area * area + d * d));
}

/* Invert the free-running torque balance for the pedal presets and the
   electronic throttle's transient response. Neither directly sets RPM. */
function balancedPlate(r,extra=0,efficiency=1) {
  // Solve for normalized manifold pressure with four Newton iterations.
  // The derivative is strictly positive over the operating range. This
  // runs at idle-control rate, so evaluate the torque curve only once.
  const loss=friction(r),gross=efficiency*(torque(r)+loss);
  const pump=pumping(CHARGE_FLOOR);
  let x=.35;
  for(let j=0;j<4;j++){
    const factor=gross*x**.3;
    x-=(x*(factor+pump)-pump-loss-extra)/(1.3*factor+pump);
  }
  const z=sat((CHARGE_FLOOR+x*CHARGE_SPAN-FLOOR)/(WOT-FLOOR)),d=demand(r);
  const area = z * d / Math.sqrt(1 + d * d - z * z);
  return Math.acos(1 - area * AREA_SCALE) / FULL;
}
const IDLE_PLATE = balancedPlate(IDLE);
const PEDAL_EXP = 1.65;
const trim = Array.from({length: LIMIT / 100 + 1}, (_, i) => balancedPlate(100 * i));
function throttlePlate(pedal, rpm, flare, dyno, thermal) {
  const idle=thermal.idlePlate+flare*thermal.flarePlate;
  // A warm-up schedule acts on idle air only, fading as the pedal opens.
  // Near cold idle a small pedal movement must add air before tapering
  // off the warm-up bypass. Keep the calibrated curve above idle.
  const nearIdle=sat((thermal.idleTarget+650-rpm)/550),travel=sat(pedal*5);
  const blend=travel+(sat(pedal*pedal*12)-travel)*nearIdle;
  const base=idle+(IDLE_PLATE-idle)*blend;
  const request=clamp(base+(1-base)*Math.pow(pedal,PEDAL_EXP),.02,1);
  if (dyno) return request;
  /* In neutral, open farther while the engine speeds up, then settle to
     the small opening needed to overcome its internal losses. */
  const a = clamp(rpm, IDLE, LIMIT) / 100, i = Math.min(Math.floor(a), trim.length - 2);
  const steady = trim[i] + (a - i) * (trim[i + 1] - trim[i]);
  return clamp(request + 2.6 * (request - steady) * sat(pedal * 7) * (1 - request), IDLE_PLATE, 1);
}
function throttleForRPM(r) {
  if (r <= IDLE) return 0;
  if (r >= LIMIT) return 1;
  return Math.pow(sat((balancedPlate(r) - IDLE_PLATE) / (1 - IDLE_PLATE)), 1 / PEDAL_EXP);
}

/* The same event repeats every 180° in firing order. Intersect the moving
   event angle with the crank's path over a tick, including changes in cam
   phase and spark advance. Offsets are relative to a cylinder's firing TDC. */
function crossing(s, type, a0, off0, off1, rpm0) {
  const x = a0 - off0, y = s.angle - off1;
  const n = Math.floor(y / 180);
  if (n <= Math.floor(x / 180)) return;
  const f = (180 * n - x) / (y - x);
  s.events.push({
    time: s.time - (1 - f) * H, angle: a0 + (s.angle - a0) * f,
    type, cyl: CY[n & 3].n, rpm: rpm0 + (s.rpm - rpm0) * f,
    load: s.load, thr: s.plate, burn: s.burn, crank: s.st === 'crank',
    on: s.st === 'run', cut: s.cut, fcut: s.fcut
  });
}
function schedule(s, a0, rpm0, was, adv0, pressure) {
  if (s.angle <= a0) return;
  const now = valveEvents(s);
  crossing(s, 'spark', a0, -adv0, -s.adv, rpm0);
  const count=s.events.length;
  crossing(s, 'fire', a0, 0, 0, rpm0);
  if(pressure && s.burn && s.events.length>count)pressure.acousticPulse(s,s.events[count]);
  crossing(s, 'evo', a0, was.exO, now.exO, rpm0);
  crossing(s, 'evc', a0, was.exO + was.exD, now.exO + now.exD, rpm0);
  crossing(s, 'inj', a0, 220, 220, rpm0);
  crossing(s, 'ivo', a0, was.inO, now.inO, rpm0);
  crossing(s, 'ivc', a0, was.inO + was.inD, now.inO + now.inD, rpm0);
}

function create(pressure,options) {
  const thermal=Thermal.create(options),drive=Drive.create(thermal.ambient);
  let sub=0,fuel=0,work=0,frictionHeat=0;
  let ticks = 0, remainder = 0, unloading = false, rollRate = 0, pitchRate = 0;
  const s = {
    thermal,drive, accessoryNm:0, st: 'off', stT: 0, rpm: 0, angle: 0, roll: 0, pitch: 0, time: 0, events: [],
    mode: 'free', targetRPM: 4200, thr: 0, thS: 0, plate: 0,
    cut: false, fcut: false, burn: false, flare: 0, map: AMBIENT,
    grossNm: 0, frictionNm: 0, dragNm: 0, brakeNm: 0, nm: 0, kw: 0, ps: 0,
    adv: 0, avcs: 0, exAvcs: 0, load: 0, limit: LIMIT
  };

  function controls(dt){
    const t=thermal;
    Thermal.control(t,s,dt);
    if(s.st!=='run')return;
    const rpm=t.idleTarget,err=rpm-s.rpm;
    const extra=t.accessoryNm+t.oilDrag*(1+.38*rpm/LIMIT);
    // Feed-forward idle air compensates drag and late ignition. The slow
    // integrator corrects residual error only near idle, with anti-windup.
    const near=s.thS<.015&&s.stT>1.2&&Math.abs(err)<350&&!s.fcut;
    t.feedback=near?clamp(t.feedback+dt*err*.000007,-.006,.006):t.feedback*Math.exp(-dt*5);
    t.idlePlate=balancedPlate(rpm,extra,t.efficiency)+
      (near?clamp(err*.000014,-.004,.004):0)+t.feedback;
    t.flarePlate=s.flare>0?balancedPlate(rpm+810+250*t.cold,extra,t.efficiency)-t.idlePlate:0;
  }
  function flush(){
    if(!sub)return;
    const dt=sub*H;
    Thermal.advance(thermal,dt,s,fuel,work,frictionHeat);
    controls(dt);
    sub=fuel=work=frictionHeat=0;
  }
  s.rolling=()=>s.mode==='drive'&&Drive.moving(drive);
  s.parked=()=>s.mode!=='drive'||!(drive.speed||drive.front||drive.rear);
  s.shift=gear=>s.mode==='drive'&&Drive.shift(drive,gear);
  s.clutch=(value,ease=false)=>Drive.clutch(drive,value,ease);
  s.configureDrive=(options)=>{
    if(s.mode!=='drive')return;
    const {surface,assist,absEnabled,tcsEnabled,grade,payload}=options;
    if(surface==='dry'||surface==='wet'||surface==='gravel')drive.surface=surface;
    if(typeof assist==='boolean'){
      drive.assist=assist;
      // Turning assistance off mid-launch leaves the pedal under the foot.
      if(!assist&&drive.easing)Drive.clutch(drive,drive.clutch,false);
    }
    if(typeof absEnabled==='boolean')drive.absEnabled=absEnabled;
    if(typeof tcsEnabled==='boolean')drive.tcsEnabled=tcsEnabled;
    if(Number.isFinite(grade))drive.grade=clamp(grade,-15,15);
    if(Number.isFinite(payload))drive.payload=clamp(payload,0,350);
    drive.mass=1395+drive.payload;
    drive.launchThrottle=Drive.launch(drive);
  };
  s.resetDrive=()=>{
    s.pitch=pitchRate=0;
    Drive.reset(drive,thermal.ambient);
    s.thr=s.thS=0;
  };
  s.resetThermal=(kind,ambient=thermal.ambient)=>{
    if(!s.parked()||s.st!=='off'||s.rpm>0||!['cold','warm'].includes(kind))return false;
    sub=fuel=work=frictionHeat=0;
    Thermal.reset(thermal,kind,ambient);
    if(s.mode==='drive')s.resetDrive();
    s.map=AMBIENT;s.avcs=s.exAvcs=s.load=s.accessoryNm=0;
    return true;
  };
  s.cool=seconds=>{
    if(!s.parked()||s.st!=='off'||s.rpm>0||!Number.isFinite(seconds)||seconds<=0)return false;
    flush();
    if(s.mode==='drive')Drive.cool(drive,thermal.ambient,seconds);
    // No shaft ticks or sound packets during a soak. A 1 s maximum step
    // resolves block/coolant heat exchange even for the ten-minute button.
    for(let remaining=seconds;remaining>0;){
      const dt=Math.min(1,remaining);
      Thermal.advance(thermal,dt,s,0,0,0);controls(dt);
      remaining-=dt;
    }
    return true;
  };
  s.selectMode = mode => {
    if (mode !== 'free' && mode !== 'dyno' && mode !== 'drive') throw new RangeError('Unknown stand mode');
    if (mode === s.mode) return;
    // Retain the absorber while the throttle closes and the manifold empties.
    // Releasing the brake first would turn stored charge into a spurious rev flare.
    unloading = s.mode === 'dyno' && s.brakeNm > 0 && s.st === 'run';
    if(mode==='drive'||s.mode==='drive')s.resetDrive();
    s.thr = 0;
    s.mode = mode;
  };
  s.stop = () => {
    flush();Thermal.stop(thermal);s.accessoryNm=0;
    unloading = false;
    s.st = 'off'; s.stT = 0; s.cut = s.fcut = s.burn = false;
    s.flare = s.adv = s.grossNm = s.brakeNm = s.nm = s.kw = s.ps = 0;
  };
  s.halt = () => {
    /* Enter service with the crank still at its current angle. The time
       and angle remain continuous across hand rotation and reassembly. */
    s.stop(); s.events = []; s.map = AMBIENT;
    s.rpm = s.thr = s.thS = s.plate = s.load = s.avcs = s.exAvcs = 0;
    s.frictionNm = s.dragNm = 0;
    s.roll = rollRate = 0;
    if(s.mode==='drive')s.resetDrive();
    thermal.oilBar=thermal.fan=thermal.vapor=thermal.exhaustFlow=0;
  };
  s.start = () => {
    if(s.st!=='off'||s.rpm>5)return false;
    if(s.mode==='drive'&&Math.min(drive.clutch,drive.clutchPedal)<.85)return false;
    drive.stalled=false;
    flush();Thermal.start(thermal,s.angle);
    s.st = 'crank'; s.stT = 0; s.adv = 5;controls(0);return true;
  };
  s.idle = () => {
    s.stop(); s.events = []; s.st = 'run'; s.burn = true; s.rpm = IDLE; s.stT = 2;
    s.roll = rollRate = 0;
    s.plate = IDLE_PLATE; s.thS = 0; s.avcs = s.exAvcs = 0; s.adv = 10;
    s.map = manifold(IDLE, (1 - Math.cos(FULL * s.plate)) / AREA_SCALE);
    s.load = charge(s.map);
    s.frictionNm = friction(IDLE);
    s.dragNm = s.grossNm = s.frictionNm + pumping(s.map);
    controls(0);
  };

  function tick() {
    const r = s.rpm, a0 = s.angle, adv0 = s.adv, was = valveEvents(s);
    s.time = ++ticks / HZ;
    s.stT += H;
    s.thS = lag(s.thS, sat(s.thr), s.thr>s.thS ? 32 : 16);
    const t=thermal,driving=s.mode==='drive';
    if(driving&&s.st==='crank'&&drive.clutch<.78)s.stop();
    if(s.st==='crank'){
      t.cranked=s.angle-t.startAngle;
      t.startProgress=sat(t.cranked/(t.catchAngle-t.startAngle));
      // The first combustible compression must be reached by the real crank.
      if(r>50&&a0>=t.catchAngle-12){
        t.lastStart=s.stT;t.startProgress=1;
        s.st='run';s.stT=0;s.flare=1;
        s.load=charge(s.map);s.burn=true;controls(0);
      }
    }
    const run=s.st==='run',crank=s.st==='crank',dyno=s.mode==='dyno';
    // A short initial pedal travel opens the electronic throttle more
    // quickly in the car than on the dyno, easing low-speed modulation.
    const pedal=driving?s.thS*(1+.22*(1-s.thS)):s.thS;
    s.plate=run?throttlePlate(pedal,r,s.flare,dyno||driving,t):s.thS;
    // Close the butterfly during a mechanically driven overrun.
    if(driving&&run&&r>LIMIT&&s.cut)s.plate=Math.min(s.plate,.045);
    if(s.flare)s.flare=s.flare<1e-7?0:lag(s.flare,0,1.65-.4*t.cold);
    const area = (1 - Math.cos(s.plate * FULL)) / AREA_SCALE;
    const spinning = run || r > 80;
    const targetMap = crank ? 78 : spinning ? manifold(r, area) : AMBIENT;
    s.map = lag(s.map, targetMap, crank ? 5 : spinning ? 6 + 0.003 * r + 28 * area : 2.8);
    // Traction control scales the firing charge. Share the intervention
    // with fuel delivery, combustion pressure, heat and acoustic events.
    s.load = run ? charge(s.map)*(driving?drive.torqueScale:1) : 0;

    /* Single ECU decision for the shaft, pressure trace, visuals and sound. */
    s.cut = run && (r >= LIMIT || (s.cut && r > LIMIT - 110));
    const beforeBurn=s.burn;
    s.fcut = run && (s.fcut ? r > Math.max(1250,t.idleTarget+260) && s.thS < .035 :
      r > Math.max(1700,t.idleTarget+550) && s.thS < .015 && s.stT > 1);
    s.burn = run && !s.cut && !s.fcut;
    if(s.burn!==beforeBurn)controls(0);
    s.adv = run ? clamp(12 + 24 * sat((r - 800) / 3200) - 11 * s.load-t.retard, -6, 40) : crank ? 5 : 0;
    const band = run ? sat((r - 1000) / 1800) * (1 - 0.7 * sat((r - 4500) / 2000)) : 0;
    const hydraulic=clamp(t.oilBar/1.25,.06,1)/(1+.15*t.oilDrag);
    s.avcs = lag(s.avcs, 18 * band * (0.3 + 0.7 * s.load), 4*hydraulic);
    s.exAvcs = lag(s.exAvcs, 4 * band * (1 - 0.5 * s.load), 3.5*hydraulic);

    /* Full-charge data already include mechanical losses. Restore those
       before scaling by charge, then subtract actual friction and pumping. */
    const baseFriction=friction(r);
    s.frictionNm=r>0||crank||run?baseFriction+t.oilDrag*(1+.38*r/LIMIT):0;
    s.accessoryNm=run?t.accessoryNm:0;
    s.dragNm=s.frictionNm+s.accessoryNm+(r>0||crank||run?pumping(s.map):0);
    const phase=2*a0*DEG;
    // Repeatable cycle variation from mixture preparation at cold idle.
    // Smooth unequal impulses, without adding or deleting crank events.
    const uneven=t.cold&&r<2600?
      t.cold*(.019*Math.sin(.25*phase+.4)+.012*Math.sin(.703*phase))*sat((2600-r)/1200):0;
    const mixture=1-.45*Math.max(0,Math.abs((t.lambda||1)-1)-.16);
    s.grossNm=s.burn?(torque(r)+baseFriction)*s.load*t.efficiency*mixture*(1+uneven):0;
    // Combustion becomes unstable below sustainable idle.
    if(driving&&run&&s.stT>.38&&r<620)s.grossNm*=sat((r-210)/410);
    s.nm = run ? s.grossNm - s.dragNm : 0;

    /* The virtual absorber can hold speed or slow the engine but cannot
       drive it. Free revving and cranking use only the engine's inertia. */
    const target = clamp(s.targetRPM, IDLE, LIMIT);
    s.brakeNm = dyno && run && target < LIMIT ? clamp(s.nm + 1.2 * (r - target), 0, 300) : 0;
    if (unloading && (s.nm <= 0 || s.thr > 0)) unloading = false;
    if (unloading) s.brakeNm = s.nm;
    const inertia = 0.185 + (dyno && run ? 0.055 : 0); // kg·m²
    let net=s.nm-s.brakeNm;
    if(crank)net=t.starterTorque*sat(1-r/t.starterFree)-s.dragNm+(20-4*t.cold)*Math.sin(phase);
    else if(!run)net=-s.dragNm;
    else if(s.burn)net+=(.65+.09*t.cold)*s.grossNm*sat((1400+580*t.cold-r)/(660+190*t.cold))*Math.sin(phase);
    if(driving){
      // Stronger cylinder-to-cylinder variation under high load at low rpm.
      if(s.burn)net+=drive.lug*s.grossNm*(.17*Math.sin(phase)+.07*Math.sin(phase*.25));
      s.rpm=Drive.step(drive,s,H,net,inertia);
    }else s.rpm = Math.max(0, r + net * H * RPM_PER_RAD_S / inertia);
    s.angle += (r + s.rpm) * 3 * H;

    // Housing reaction opposes positive crank rotation (+Z). The block
    // carries torque used to accelerate the shaft AND torque sent to the
    // external absorber, even when the dyno holds the shaft at constant RPM.
    const reaction = -inertia * (s.rpm - r) / (H * RPM_PER_RAD_S) - s.brakeNm - (driving?drive.torque:0);
    rollRate += (reaction - ROLL_STIFFNESS * s.roll - ROLL_DAMPING * rollRate) * H / ROLL_INERTIA;
    s.roll += rollRate * H; // radians, semi-implicit Euler at the crank tick
    if (!s.rpm && Math.abs(s.roll) < 1e-8 && Math.abs(rollRate) < 1e-7) s.roll = rollRate = 0;

    if(driving){
      // Separate fore/aft rocking about the transverse mount axis. Assume
      // a 155 kg assembly with its centre 0.13 m above the support line.
      // The mount pair is a damped spring driven by chassis acceleration.
      pitchRate+=(20.15*drive.accel-14200*s.pitch-285*pitchRate)*H/8.6;
      s.pitch+=H*pitchRate;
      if(!drive.speed&&Math.abs(s.pitch)<1e-8&&Math.abs(pitchRate)<1e-7)s.pitch=pitchRate=0;
    }
    s.kw = s.nm * s.rpm * Math.PI / 30000;
    s.ps = s.kw / 0.73549875;
    schedule(s, a0, r, was, adv0, pressure);
    // Sum delivered fuel and work at the shaft clock, including limiter cuts.
    // Keep expensive thermal and ECU math off the 1,200 Hz hot path.
    const delivered=t.feed*H,evap=Math.min(t.film,t.evaporated*H);
    t.film+=delivered*t.filmFraction-evap;
    t.fuelLitres+=delivered/Thermal.DENSITY;
    if(driving){
      drive.fuel+=delivered/Thermal.DENSITY;
      drive.avg=drive.distance>=100?100000*drive.fuel/drive.distance:null;
    }
    if(s.burn)fuel+=delivered*(1-t.filmFraction)+evap;
    const radians=(s.angle-a0)*DEG;
    work+=s.grossNm*radians*.001;
    frictionHeat+=s.frictionNm*radians*.001;
    if(++sub===24)flush();
    if(driving&&run&&(s.rpm<55||(s.rpm<345&&s.stT>.38))){
      s.stop();drive.stalled=true;
    }
  }

  /* The caller supplies elapsed simulation seconds. Wall-clock time never
     changes ignition or crank position. Keep fractional ticks across calls. */
  s.step = (dt, t) => {
    s.events = [];
    if (!Number.isFinite(dt) || dt <= 0) return s;
    remainder += dt * HZ;
    const count = Math.floor(remainder + 1e-9);
    remainder -= count;
    for (let i = 0; i < count; i++) tick();
    s.events.sort((a, b) => a.time - b.time);
    return s;
  };
  return s;
}
const api = {create, torque, throttleForRPM, valveEvents, CY, GEARS, LIMIT, IDLE, HZ};
if (typeof window !== 'undefined') window.FBSim = api;
if (typeof module !== 'undefined') module.exports = api;
})();
