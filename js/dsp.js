/* The dashboard and offline preview send the same scalar observations.
   Keep the full thermal model on the simulation thread. Events already own
   the pressure measurements for each individual firing. */
function FBAudioPacket(s,mix){
  const o={time:s.time,angle:s.angle,rpm:s.rpm,load:s.load,thr:s.plate,
    cut:+s.cut,fcut:+s.fcut,crank:+(s.st==='crank'),on:+(s.st==='run'),
    ...mix,events:s.events};
  const d=s.mode==='drive'&&s.drive;
  o.drive=+!!d;
  if(d){
    // Snapshot the two shafts independently. The road can keep moving
    // with the engine stopped or the clutch disengaged.
    o.gear=d.gear;o.shifts=d.shiftCount;
    o.shaft=d.shaftRPM;o.input=d.inputRPM;o.vehicle=d.speed;
    o.transmitted=d.torque;o.slipPower=d.slipPower;
    o.sync=d.sync;o.brake=d.brake;o.lug=d.lug;
    o.surface=d.surface;o.clutchTemp=d.clutchTemp;
    o.frontSlip=d.frontSlip;o.rearSlip=d.rearSlip;
    o.patch=Math.max(Math.abs(d.front*.309-d.speed),Math.abs(d.rear*.309-d.speed));
    o.absActive=d.absActive;
    o.relief=d.absActive?Math.max(0,d.brake-Math.min(d.frontPressure,d.rearPressure)):0;
    o.grindCount=d.grindCount;o.grindSeverity=d.grindSeverity;
    o.impactCount=d.impactCount;o.impactSeverity=d.impactSeverity;
  }
  const a=s.thermal;
  if(a){
    o.gasK=273.15+a.egt;
    o.midK=273.15+a.midGas;
    o.rearK=273.15+a.tail;
    // Use the same charge temperature as the speed-density estimate.
    o.inletK=273.15+a.inlet;
    o.oilBar=a.oilBar;
    o.coolOil=Math.max(0,Math.min(1,(75-a.oil)/85));
    o.afterStart=a.heatRequest;
    o.fan=a.fan;
    o.accessory=+a.accessory;
  }
  return o;
}

/* Event-driven FB20 audio. This class is serialized into the browser worklet
   and runs unchanged in the fallback and the offline renderer. All distances
   are in metres. The resonators and listening positions are estimates. */
class FBDSP {
  constructor(sr, gears={}) {
    this.sr=sr;
    this.gears={crank:17,ring:132,pinion:10,altRatio:6.48/2.68,...gears};
    this.t={rpm:0,load:0,thr:0,cut:0,fcut:0,crank:0,on:0,rumble:0,
      gasK:0,midK:0,rearK:0,inletK:0,oilBar:2,coolOil:0,afterStart:0,fan:0,accessory:0,
      vol:.8,mechMix:1,intakeMix:1,exhaustMix:1,view:0};
    this.p={...this.t};
    this.s=0x2545f491; this.n=this.ph=this.cum=this.base=this.prevCrank=0;
    this.timeline=null;
    this.scale=sr/48000;
    this.noiseScale=Math.sqrt(this.scale);
    // Elapsed-time smoothing at the 32 sample control cadence.
    this.smoothRPM=1-Math.exp(-32/(.006*sr));
    this.smooth=1-Math.exp(-32/(.009*sr));
    this.mixFade=1-Math.exp(-1/(.014*sr));
    this.viewFade=1-Math.exp(-1/(.033*sr));
    this.volume=.8;this.mechMix=this.intakeMix=this.exhaustMix=1;
    this.cabin=0;this.tail=0;
    this.attack=1-Math.exp(-1/(.0025*sr));
    this.release=1-Math.exp(-1/(.125*sr));
    this.env=0;
    this.cyl=[{n:1,o:0},{n:3,o:.25},{n:2,o:.5},{n:4,o:.75}];
    this.index=[];this.cyl.forEach((c,i)=>{this.index[c.n]=i});
    // Only used by scalar/offline callers. Browser playback follows the ECU.
    const OFF={fire:0,evo:130/720,inj:220/720,ivo:340/720,evc:380/720,ivc:590/720};
    this.E=[];this.ei=0;
    this.cyl.forEach((c,i)=>{for(const k in OFF)this.E.push([(c.o+OFF[k])%1,i,k])});
    this.E.sort((a,b)=>a[0]-b[0]);
    this.charge=new Float64Array(4);
    this.bark=new Float64Array(4);
    this.cw=new Float64Array(4);
    const lengths=(name,defaults)=>this.cyl.map(({n})=>this.gears[name]?.[n]??defaults[n-1]);
    this.hdr={q:lengths('headerLengths',[.69061,.60030,.75161,.71354]),u:[.61,1.48,.68,1.31]};
    this.runner=lengths('intakeLengths',[.39442,.38147,.38147,.39442]);
    this.gq=[1.133,.896,1.097,.881];this.gu=[1.03,.84,1,.8];
    // 32 ms covers the longest delay, including the optional asymmetric header.
    this.L=1<<Math.ceil(Math.log2(sr*.045+2));this.m=this.L-1;this.w=0;
    for(const k of ['bx','bb','bp','echo','bi','bk','bv','bm','side','clutch','compression'])
      this[k]=new Float32Array(this.L);
    // The two downstream pipes carry outgoing and returning pressure waves.
    // Distinct time constants for hot primaries, underfloor run and back box.
    this.hot=520*520/(1.34*289);this.midK=495;this.rearK=395;
    this.speed=520; this.gas=0;this.scatter=0;
    this.thermal=false;this.mechanical=1;this.inletSpeed=350;
    this.fanPhase=this.fanGain=this.fanStep=0;
    this.fanSeed=0x2f8ac9e1;
    this.lines=['forward','back','outlet','return','chamber','body','air','tip','room'];
    for(const k of this.lines)this[k]=new Float32Array(this.L);
    this.D=2.02*sr/Math.sqrt(1.36*289*this.midK);
    this.D2=.71*sr/Math.sqrt(1.38*289*this.rearK);
    this.dd=this.dd2=0;
    const hz=f=>1-Math.exp(-2*Math.PI*f/sr);
    const decay=ms=>Math.exp(-1000/(ms*sr));
    this.blend=hz(2950); this.cat=hz(1850);this.wall=hz(1150);
    this.vent=hz(580); this.absorb=hz(870);this.backBox=hz(620);
    this.wakeK=1-decay(11.5);this.plumeK=1-decay(4.6);
    this.jetK=decay(1.5);this.flowK=decay(4.6);this.impactK=decay(1.85);
    this.clutchK=decay(5.5);this.starterK=decay(36);
    this.dc=decay(12);this.cabinLP=hz(740);
    this.throttleK=decay(51); this.inletPole=hz(640);
    this.jet=this.flow=this.impact=this.disk=this.opening=0;
    this.y1=this.y2=this.preCat=this.ceramic=0;
    this.rev=this.tipRef=this.loss=this.baffle=0;
    this.air1=this.air2=this.ticks=this.plume=this.wake=0;
    this.lBody=this.lTail=this.lIntake=this.bayTail=0;
    this.chain=this.alt=this.mesh=this.comm=this.starterRpm=0;
    this.dc1=this.dcx1=this.dc2=this.dcx2=0;
    this.prevThr=0;
    const B=(...args)=>this.bq(...args);
    this.runnerSpan=this.runner.reduce((s,l)=>s+l,0);
    const runnerHz=350/this.runnerSpan;
    this.f={
      // Exhaust shell, rear muffler and tip radiation.
      exhHP:B('hp',19,.75), rearHP:B('hp',18,.77), box:B('bp',118,2.35),
      tip:B('bp',338,1.7), rasp:B('bp',1550,.83), gas:B('bp',715,.67),
      exhBody:B('bp',265,1.65), skin:B('bp',1070,1.4),
      // Side chamber attenuation and turbulence created near the tip.
      midNotch:B('peak',259,1.94,-6.2),lowEnd:B('lowshelf',41,.72,4.8),
      eddy:B('bp',334,.74),lip:B('bp',1010,1.22),stream:B('bp',3530,1.45),
      puff:B('bp',105,1.08),metal:B('bp',820,1.85),
      // Intake ducts and airbox. Quarter-wave frequencies include head ports.
      helm:B('bp',126,1.58),runner:B('bp',runnerHz,2.45),runner3:B('bp',runnerHz*3,2.2),
      suction:B('hp',54,.72),rush:B('bp',970,.83),hiss:B('bp',2950,1.35),
      // Individual block, head, drive and starter modes.
      valve:B('bp',3370,3.1),tappet:B('bp',5470,3.4),inj:B('bp',4270,3.1),
      bank:B('bp',2340,1.8),block:B('bp',346,3.1),block2:B('bp',754,3.9),
      block3:B('bp',1590,3.4),knock:B('bp',2730,2.2),chain:B('bp',3750,1.15),
      race:B('bp',660,.81),drive:B('bp',1620,.94),case:B('bp',181,2.1),
      clunk:B('bp',392,2.2),click:B('bp',1900,2.5),brush:B('bp',2870,1.28),
      starter:B('bp',523,1.65),crank:B('bp',118,1.46),
      shroud:B('bp',420,.62),fins:B('bp',1670,.78),
      cabinFloor:B('bp',85,1.6),firewall:B('lp',1350,.64),cabinWall:B('bp',233,1.51),
      outL:B('lp',11900,.66),outR:B('lp',11900,.66)
    };
    // The angular speeds come from the simulated gearbox. Estimated
    // driven-wheel tooth counts are consistent with the rounded ratios.
    this.road={
      teeth:[40,0,38,34,35,35,31],pawl:new Float32Array(this.L),
      active:false,remaining:0,seed:0x412fa73d,shifts:0,
      shaft:0,input:0,vehicle:0,angle:0,step:0,gear:0,tooth:0,
      mesh:0,final:0,reverse:0,sliding:0,lug:0,spinning:0,
      roll:0,wind:0,brake:0,impact:0,center:0,spread:0,stick:0,
      grindCount:0,grind:0,grindStep:0,teethLeft:0,contact:0,rasp:0,
      impactCount:0,lash:0,hit:0,judder:0,judderPhase:0,judderStep:0,ring:0,
      spray:0,gravel:0,stones:0,skid:0,abs:0,pump:1,pulse:0,pumpStep:0,squealHz:920,
      surfaceMix:1-Math.exp(-32/(.057*sr)),
      contactK:decay(.73),lashK:decay(7),pumpK:decay(9),
      rattle:B('bp',1720,3.1),scrape:B('bp',3550,1.6),shaftCase:B('bp',94,3.2),
      sprayBand:B('bp',2620,.76),stone:B('bp',1290,4.4),squeal:B('bp',920,22),
      hydraulic:B('bp',242,1.85),
      thud:B('bp',148,2.3),lever:B('bp',1390,1.7),lining:B('bp',348,.9),
      tunnel:B('bp',69,2.2),tyre:B('bp',224,3.2),tread:B('bp',876,.81),
      buffeting:B('bp',380,.73),mirror:B('bp',1980,.63)
    };
  }
  controls(o) {
    // Keep nonnumeric packet fields out of the smoothing loop.
    for(const k in this.t)if(o[k]!=null&&Number.isFinite(+o[k]))this.t[k]=+o[k];
    const road=this.road;
    if(o.drive){
      // Event counters change once per mechanical contact. Repeated worklet
      // interpolation and resetting the trip cannot replay an old sound.
      if(road.active&&o.grindCount>road.grindCount){
        const energy=o.grindSeverity||0;
        road.grind=energy;
        road.grindStep=(85+200*energy)/this.sr;
        road.teethLeft=(.065+.145*energy)*this.sr;
        road.contact=1;
        road.ring=road.remaining=this.sr*.36;
      }
      if(road.active&&o.impactCount>road.impactCount){
        road.hit=Math.max(road.hit,o.impactSeverity||0);
        road.ring=road.remaining=this.sr*.36;
      }
      road.grindCount=o.grindCount||0;road.impactCount=o.impactCount||0;
      if(road.active&&o.shifts>road.shifts){
        // Two short impacts from the lever and the selected gear's detent.
        // The counter avoids replaying them as packets are interpolated.
        const hit=(o.gear ? .74 : .44)+.22*Math.min(1,Math.abs(road.input-o.input)/2000);
        this.put(road.pawl,0,hit);
        this.put(road.pawl,.018*this.sr,-.68*hit);
        road.remaining=this.sr*.36;
      }
      road.active=true;road.shifts=o.shifts;road.gear=o.gear;
      road.input=o.input;road.vehicle=o.vehicle;road.shaft=o.shaft;
      road.frame=o;
    }else if(o.drive===0){
      road.frame=null;road.active=false;
    }
    const t=this.t;
    if(!this.thermal&&t.gasK>0&&t.midK>0&&t.rearK>0&&t.inletK>0){
      // Start the delay lines at the actual soak temperature. No sweep
      // from a default warm value when the very first packet is cold.
      this.thermal=true;
      this.p.gasK=this.hot=t.gasK;this.p.midK=this.midK=t.midK;
      this.p.rearK=this.rearK=t.rearK;this.p.inletK=t.inletK;
      this.speed=Math.sqrt(1.34*289*this.hot);
      this.D=2.02*this.sr/Math.sqrt(1.36*289*this.midK);
      this.D2=.71*this.sr/Math.sqrt(1.38*289*this.rearK);
      this.dd=this.dd2=0;
    }
    if(!this.mixed){
      this.volume=t.vol;
      this.mechMix=t.mechMix;this.intakeMix=t.intakeMix;this.exhaustMix=t.exhaustMix;
      this.cabin=t.view===1?1:0;this.tail=t.view===2?1:0;
      this.mixed=true;
    }
  }
  set(o) {
    if (!Number.isFinite(o.time) || !Array.isArray(o.events)) {
      // Original scalar API, including partial updates. The old "lim" hint is intentionally ignored.
      this.controls(o);
      return;
    }
    const start = o.events.length ? Math.min(o.time, o.events[0].time) : o.time;
    // The parked clock can resume at the very same sample as the last off packet.
    // Accept that starter edge only once, after the preceding queue has drained.
    const old = this.timeline, prev = old?.prev;
    const restart = o.live && o.crank && !o.events.length && prev && !prev.crank &&
      !prev.on && !prev.rpm && !prev.vehicle && o.time >= old.latest;
    if (!old || (!old.frames.length && (restart || start - old.latest > 0.25))) {
      this.charge.fill(0);
      this.bark.fill(0);
      // Live packets arrive every 10 ms. Keep 6 ms of jitter margin there,
      // retaining the original timing for offline renders and slower senders.
      this.timeline = {frames: [], prev: null, at: start - (o.live ? .016 : .032), start, index: 0, latest: -Infinity,
        step: 1 / this.sr, gap: 0};
    }
    const q = this.timeline;
    if (o.time <= q.latest) return;
    const dt = o.time - q.latest;
    q.latest = o.time;
    q.frames.push(o);
    // A blocked main thread can leave a long queue behind. Compress just
    // the excess buffered time, without dropping or replaying crossings.
    const reserve = o.live ? Math.max(.016, dt + .006) : Math.max(.05, dt + .012);
    const excess = Math.max(0, o.time - q.at - reserve);
    q.step = (1 + (o.live ? Math.min(.05, excess * 2) : Math.min(.02, excess * .5))) / this.sr;
  }
  playback() {
    const q = this.timeline;
    if (q.at < q.start) { q.at += q.step; return; }
    const b = q.frames[0];
    if (!b) {
      // Fade sustained sources if the page stalls. Don't invent any new firings.
      if (++q.gap === Math.round(this.sr * 0.15)) this.t.vol = 0;
      return;
    }
    q.gap = 0;
    const a = q.prev;
    const f = a ? Math.min(1, (q.at - a.time) / (b.time - a.time)) : 1;
    if (!(this.n & 31)) {
      this.controls(a && f < 0.5 ? a : b);
      if (a) {
        this.t.rpm = a.rpm + f * (b.rpm - a.rpm);
        this.t.load = a.load + f * (b.load - a.load);
        this.t.thr = a.thr + f * (b.thr - a.thr);
        if(a.drive&&b.drive){
          this.road.shaft=a.shaft+f*(b.shaft-a.shaft);
          this.road.vehicle=a.vehicle+f*(b.vehicle-a.vehicle);
          if(a.gear===b.gear)this.road.input=a.input+f*(b.input-a.input);
        }
      }
    }
    // The real crank angle modulates the starter and accessory whine even in visual slow motion.
    const angle = a ? a.angle + f * (b.angle - a.angle) : b.angle - 6 * b.rpm * (b.time - q.at);
    this.cum = angle / 720;
    const end = q.at + 0.5 * q.step;
    while (q.index < b.events.length && b.events[q.index].time <= end) {
      const e = b.events[q.index++], i = this.index[e.cyl];
      if (i !== undefined && e.type !== 'spark') this.event(i, e.type, e.rpm, 120 / Math.max(30, e.rpm), e);
    }
    if (b.time <= end) {
      this.controls(b);
      if (!b.rpm && !b.on && !b.crank) this.charge.fill(0);
      q.prev = q.frames.shift();
      q.index = 0;
    }
    q.at += q.step;
  }
  rnd() { let x = this.s; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.s = x >>> 0; return this.s / 2147483648 - 1; }
  gauss() { return (this.rnd() + this.rnd() + this.rnd()) * 0.577; }
  /* RBJ biquads: bp (0 dB peak), peak, lp, hp, lowshelf */
  bq(type, f, q, g) {
    const w = 2 * Math.PI * Math.min(f, this.sr * 0.45) / this.sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, (g || 0) / 40);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else { const r = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) - (A - 1) * c + r); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - r); a0 = (A + 1) + (A - 1) * c + r; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - r; }
    return {b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0, z1: 0, z2: 0};
  }
  run(f, x) { const y = f.b0 * x + f.z1; f.z1 = f.b1 * x - f.a1 * y + f.z2; f.z2 = f.b2 * x - f.a2 * y; return y; }
  // Retune an existing unity-peak bandpass in place. Keep its delay states
  // so changes in intake temperature cannot restart the resonance.
  retune(f,hz,q){
    const w=2*Math.PI*hz/this.sr,a=Math.sin(w)/(2*q),d=1/(1+a);
    f.b0=a*d;f.b2=-f.b0;f.a1=-2*Math.cos(w)*d;f.a2=(1-a)*d;
  }
  /* drop an impulse into a future buffer, split between two samples for sub-sample timing */
  put(buf, d, a) { const i = Math.floor(d), fr = d - i, k = (this.w + i) & this.m; buf[k] += a * (1 - fr); buf[(k + 1) & this.m] += a * fr; }
  // Fractional circular delay. The caller writes to the current unconsumed slot.
  read(buf,d){
    const i=d|0, w=(this.w-i)&this.m;
    return buf[w]+(buf[(w-1)&this.m]-buf[w])*(d-i);
  }
  event(i,k,r,cycS,state){
    const p=this.p,t=state||this.t,sr=this.sr;
    const burn=t.on&&!t.crank&&!t.cut&&!t.fcut&&(t.burn==null||t.burn);
    const load=Math.max(0,Math.min(1,t.load??p.load)),rr=Math.min(1,r/6500);
    const bank=i<2?-1:1,side=bank*((i&1) ? .82 : 1);
    if(k==='fire'){
      this.charge[i]=this.bark[i]=0;
      if(r>15){
        // Compression torque and piston reversal still excite the case with
        // no fuel. They must never enqueue a combustion or injector event.
        this.put(this.compression,.00019*sr,(t.crank?1.04:.22+.32*load)*(.93+.11*this.rnd()));
      }
      if(!burn)return;
      const opening=Math.max(0,(t.releaseBar??(.19+5.36*load))-1.013);
      const release=Math.min(1.15,Math.sqrt(opening/4.52));
      const rise=Math.sqrt(Math.max(.01,t.rise??(.10+load*(1+1.9*rr)))/2.95);
      // Correlated variation by cylinder, strongest at idle. Neither the
      // firing angle nor a later fuel cut can invalidate this stored charge.
      this.cw[i]=.942*this.cw[i]+.019*this.gauss();
      const variation=Math.max(.55,1+this.cw[i]+(.12-.077*load+.037*p.afterStart)*this.gauss());
      this.charge[i]=(.105+.16*Math.sqrt(load)+.674*release+.072*rr)*variation;
      // Retarded catalyst-heating firings are already represented in the
      // pressure trace. Add texture only to their brief gas jet.
      this.bark[i]=(.026+.23*load+.61*release)*variation*(1+.29*p.afterStart);
      const phase=Math.min(.004,Math.max(0,t.peakAt??10)/(6*Math.max(250,r)));
      const d=(.00022+.28*phase+.00011*this.rnd())*sr;
      const impulse=(.146+.71*rise+.113*rr)*variation;
      this.put(this.bm,d,impulse);
      this.put(this.side,d,side*impulse*.38);
      return;
    }
    if(k==='inj'){
      if(burn){
        const d=sr*(.00021+.00007*this.rnd()),tick=(.84+.18*load)*(1+.22*this.rnd());
        this.put(this.bk,d,tick);
        this.put(this.side,d,side*tick*.22);
      }
      return;
    }
    if(k==='evo'){
      const ru=p.rumble>.5,hd=(ru?this.hdr.u:this.hdr.q)[i]/this.speed;
      // The Rumble option deliberately exaggerates pulse separation. Its
      // additional delay is capped at low rpm and never moves a crank event.
      const skew=ru&&(i&1)?Math.min(.006,(i===1?.041:.028)*cycS):0;
      const delay=(40/48000+hd+skew)*sr;
      if(this.charge[i]){
        const a=this.charge[i]*(ru?this.gu:this.gq)[i];
        this.put(this.bx,delay,a);
        this.put(this.bb,delay,this.bark[i]);
        // Valve curtain flow changes the attack of the pressure front. Keep
        // the first arrival locked to the calculated travel time.
        this.scatter=.87*this.scatter+.055*this.gauss();
        // First reflected rarefaction in each individual primary.
        this.put(this.echo,delay+sr*2*hd,-a*(.155+.038*load));
        this.charge[i]=this.bark[i]=0;
      }
      // Air exchange continues on coast. A separate, much softer bipolar
      // pulse avoids reusing an ignition event during overrun or cranking.
      if(r>30){
        const a=(.025+.103*rr+.054*(t.crank?1:0)+
          (t.fcut?.042+.072*rr:0))*(1+.13*this.rnd());
        this.put(this.bp,delay,a);
        this.put(this.bp,delay+sr*Math.min(.006,cycS*.077),-.58*a);
      }
    }
    if((k==='ivo'||k==='ivc')&&r>15){
      const air=(.18+.51*Math.sqrt(load)+.44*Math.sqrt(Math.max(0,t.thr??p.thr)))*
                (.32+.75*Math.sqrt(rr))*(1+.063*this.gauss());
      const d=(this.runner[i]/this.inletSpeed+.00034)*sr;
      this.put(this.bi,d,(k==='ivo'?-1:.34)*air);
    }
    if(r>30&&(k==='ivo'||k==='evo'||k==='ivc'||k==='evc')){
      const strike=(k==='ivo'||k==='evo' ? .31 : .90)*(.45+.55*Math.sqrt(rr))*(1+.23*this.gauss())*this.mechanical;
      const d=(.00014+.00024*Math.abs(this.rnd()))*sr;
      this.put(this.bv,d,strike);
      this.put(this.side,d,side*strike*.42);
    }
  }
  // All gains and frequency conversions run at the control rate. Let the
  // resonances die away after a stop, then skip the entire transmission.
  updateRoad(){
    const d=this.road,o=d.frame,s=this.smooth;
    const v=o?Math.abs(d.vehicle):0,shaft=o?Math.abs(d.shaft):0;
    const input=o?Math.abs(d.input):0,torque=o?o.transmitted:0;
    const lug=o?o.lug:0;
    if(v+shaft+input+Math.abs(torque)+lug+(o?o.slipPower:0)>.0001)d.remaining=this.sr*.36;
    else if((d.remaining-=32)<=0){
      d.remaining=d.center=d.spread=d.stick=0;
      return;
    }
    const load=Math.min(1,Math.abs(torque)/197);
    const speed=Math.min(1.75,v/28),rolling=Math.min(1,v*.18);
    const meshSpeed=Math.min(1,shaft/900),reverse=+(d.gear<0);
    // A sliding clutch radiates with dissipated power. A locked clutch
    // transmits torque but produces no friction sound.
    const friction=o?o.slipPower:0;
    const coast=Math.max(0,Math.min(1,-torque/24));
    const engaged=d.gear&&o&&!o.sync;
    const whine=(engaged?meshSpeed:0)*(.0014+.0065*load+.005*coast)*(1+reverse*3.1);
    const ratio=2*Math.PI/(60*this.sr);
    d.step+=this.smoothRPM*(Math.min(shaft,9700)*ratio-d.step);
    d.mesh+=s*(whine-d.mesh);
    d.final+=s*(meshSpeed*(.0014+.0045*load+.001*coast)-d.final);
    d.reverse+=s*(reverse-d.reverse);
    d.sliding+=s*(Math.min(1.25,Math.sqrt(friction/11))-d.sliding);
    d.lug+=s*(lug-d.lug);
    d.spinning+=s*(Math.min(1,input/5000)-d.spinning);
    d.roll+=s*(rolling*Math.sqrt(speed)-d.roll);
    d.wind+=s*(speed*speed-d.wind);
    d.brake+=s*((o?o.brake*rolling:0)-d.brake);
    // A hot, stationary lining cannot judder without dissipating energy.
    const heat=o?Math.min(1,Math.max(0,((o.clutchTemp||0)-130)/150)):0;
    d.judder+=s*(Math.min(1,friction/12)*Math.max(heat,Math.min(.55,(friction-12)/24))-d.judder);
    d.judderStep=(10+4*load+2*heat)/this.sr;
    if(d.judder>.0001)d.ring=Math.max(d.ring,.16*this.sr);
    else if(d.ring>0)d.ring-=32;
    // Blend surface textures smoothly. Skid energy needs both longitudinal
    // slip and relative motion at the patch, including wheelspin at rest.
    const wet=o&&o.surface==='wet',gravel=o&&o.surface==='gravel';
    const slip=o?Math.max(Math.abs(o.frontSlip||0),Math.abs(o.rearSlip||0)):0;
    const patch=o?o.patch??slip*Math.max(v,4.6):0;
    const scrub=Math.min(1,Math.max(0,slip-.048)*4)*Math.min(1,Math.sqrt(patch/4));
    const travel=Math.min(1.3,Math.sqrt((v+.6*patch)/18));
    d.skid+=s*((gravel?0:wet?.36:1)*scrub-d.skid);
    if(d.skid>.0001){
      const hz=810+Math.min(patch*29,395);
      d.squealHz+=s*(hz-d.squealHz);
      this.retune(d.squeal,d.squealHz,22);
    }
    const blend=travel>.1?d.surfaceMix:s;
    d.spray+=blend*((wet?travel*(travel+.35*scrub):0)-d.spray);
    d.gravel+=blend*((gravel?travel+.72*scrub:0)-d.gravel);
    d.stones=(45+440*travel+500*scrub)/this.sr;
    const relief=o?.relief||0;
    d.abs+=s*((o&&o.absActive?rolling*(.53+.69*relief):0)-d.abs);
    d.pumpStep=(15-4*relief)/this.sr;
  }
  // Excite the shaft housing as the gear teeth take up backlash. A bad
  // selection instead chatters against the synchronizer until it releases.
  transmissionNoise(d,a,b){
    let strike=2.8*d.hit*this.scale;
    d.lash=d.hit+d.lash*d.lashK;d.hit=0;
    let judder=0;
    if(d.judder>.0001){
      d.judderPhase+=d.judderStep;
      if(d.judderPhase>=1)d.judderPhase--;
      judder=d.judder*(1+Math.cos(2*Math.PI*d.judderPhase));
    }
    if(d.teethLeft>0){
      d.teethLeft--;
      d.contact+=d.grindStep*(.77+2.2*d.teethLeft/this.sr);
      if(d.contact>=1){
        d.contact-=1+.13*a;
        d.rasp=d.grind*(.84+.17*b)*Math.min(1,d.teethLeft/(.032*this.sr));
        strike+=.57*d.rasp*this.scale;
      }
    }
    d.rasp*=d.contactK;
    const housing=this.run(d.shaftCase,strike*4+(1.18*d.lash+.86*judder)*a);
    const chatter=1.7*this.run(d.rattle,b*d.rasp)+.47*this.run(d.scrape,a*d.rasp);
    return housing+chatter;
  }
  roadNoise(d,a,b,tunnel,tread){
    let sound=0;
    if(d.spray>.0001)sound+=d.spray*(.036*this.run(d.sprayBand,b)+.054*tread);
    if(d.gravel>.0001){
      // Sparse reflections from loose aggregate hitting the wheel well.
      const stone=(d.seed/4294967296<d.stones)?(.57+.5*a)*this.scale:0;
      sound+=d.gravel*(.44*tunnel+.069*tread+1.09*this.run(d.stone,stone));
    }
    if(d.skid>.0001)sound+=d.skid*(1.05*this.run(d.squeal,a)+.105*tread);
    if(d.abs>.0001){
      // Pressure relief drives intensity. Approximate the hydraulic unit's
      // pulse rhythm independently of the control packet cadence.
      d.pump+=d.pumpStep;
      if(d.pump>=1){d.pump--;d.pulse=1}
      d.pulse*=d.pumpK;
      sound+=d.abs*(.20+.94*d.pulse)*this.run(d.hydraulic,b);
    }
    return sound;
  }
  roadSample(force,ripple){
    const d=this.road,turn=2*Math.PI;
    d.angle+=d.step;
    if(d.angle>turn)d.angle-=turn;
    // Shaft eccentricity and loaded crank pulses put weak sidebands on
    // the mesh. The final drive pinion keeps turning through neutral.
    const count=d.teeth[d.gear+1],eccentric=.004*Math.sin(d.angle);
    d.tooth+=d.step*count;
    if(d.tooth>turn)d.tooth-=turn;
    const tooth=d.tooth+eccentric*count+.063*ripple;
    const gears=d.mesh*(Math.sin(tooth)+(.16+.32*d.reverse)*Math.sin(2*tooth))+
      d.final*Math.sin(9*(d.angle+eccentric));
    // Independent noise keeps the intake and exhaust identical in solo.
    let x=d.seed;x^=x<<13;x^=x>>>17;x^=x<<5;d.seed=x>>>0;
    const a=(d.seed/2147483648-1)*this.noiseScale;
    x^=x<<13;x^=x>>>17;x^=x<<5;d.seed=x>>>0;
    const b=(d.seed/2147483648-1)*this.noiseScale;
    const detent=d.pawl[this.w];d.pawl[this.w]=0;
    d.impact=d.impact*this.clutchK+Math.abs(detent);
    const shift=this.run(d.lever,detent*this.scale+.29*d.impact*a);
    const shudder=this.run(d.thud,detent*this.scale+(.55*d.lug+.12*d.sliding)*force);
    const slip=this.run(d.lining,b)*(.118*d.sliding+.022*d.spinning);
    const tunnel=this.run(d.tunnel,a),tread=this.run(d.tread,a);
    const tyre=.19*tunnel+.127*this.run(d.tyre,a)+.031*tread;
    const wind=.062*this.run(d.buffeting,b)+.027*this.run(d.mirror,b);
    const road=this.roadNoise(d,a,b,tunnel,tread);
    const rolling=tyre*(d.roll+.38*d.brake)+road;
    const contact=d.ring>0?this.transmissionNoise(d,a,b):0;
    d.center=rolling+wind*d.wind;
    d.spread=.36*rolling-.48*wind*d.wind;
    // A second path runs directly through the selector and cabin floor
    // instead of the engine bay's attenuated path through the firewall.
    d.stick=.49*shift+2.85*shudder+.41*slip+.68*gears+.81*contact;
    return gears+1.25*shift+5.4*shudder+slip*(1+.13*ripple)+contact;
  }
  // Recalculate slow controls once per 32 samples. Slope the read heads
  // between updates, so warming pipes do not jump across the waveform.
  update(){
    const p=this.p,t=this.t,dt=32/this.sr;
    if(this.road.active||this.road.remaining>0)this.updateRoad();
    for(const k in t)p[k]+=(t[k]-p[k])*(k==='rpm'?this.smoothRPM:this.smooth);
    const rr=Math.min(1,p.rpm/6500),q=p.load,run=p.on;
    this.rr=rr;this.spin=Math.min(1,p.rpm/370);
    this.gas+=(run*(1-p.cut)*(1-p.fcut)-this.gas)*(1-Math.exp(-dt/.037));
    if(this.thermal){
      this.hot=p.gasK;this.midK=p.midK;this.rearK=p.rearK;
      const inlet=Math.sqrt(1.4*287*p.inletK);
      if(Math.abs(inlet-this.inletSpeed)>.12){
        this.inletSpeed=inlet;
        this.retune(this.f.runner,inlet/this.runnerSpan,2.45);
        this.retune(this.f.runner3,3*inlet/this.runnerSpan,2.2);
      }
      // Brief extra chain and valve noise as the gallery fills, followed
      // by a smaller cold mechanical component as the oil warms.
      this.mechanical=1+.19*p.coolOil+.39*Math.max(0,1-p.oilBar/1.1);
      // Fan shaft speed comes from the cooling circuit. The blade count
      // and loaded speed are estimates. No phase lock to the crankshaft.
      const speed=p.fan*Math.min(1,p.on+this.spin*(1-p.crank));
      this.fanStep=2*Math.PI*7*30*speed/this.sr;
      this.fanGain=speed*speed;
    }else{
      // Older scalar callers can still use the local pipe estimate.
      const heat=this.gas*(.24+.76*q);
      this.hot+=(365+heat*(617+92*rr)-this.hot)*(1-Math.exp(-dt*(.08+rr*.49+heat*.41)));
      this.midK+=(316+.77*(this.hot-316)-this.midK)*(1-Math.exp(-dt/4.6));
      this.rearK+=(302+.68*(this.midK-302)-this.rearK)*(1-Math.exp(-dt/9.2));
    }
    this.speed=Math.sqrt(1.34*289*this.hot);
    this.dd=(2.02*this.sr/Math.sqrt(1.36*289*this.midK)-this.D)/32;
    this.dd2=(.71*this.sr/Math.sqrt(1.38*289*this.rearK)-this.D2)/32;
    const perMs=1000/this.sr;
    this.a=1-Math.exp(-perMs/(.185+.27*(1-q)+.11*(1-rr)));
    this.b=1-Math.exp(-perMs/(.63+2.87/(1+7.8*rr)+.61*(1-q)));
    this.inDecay=1-Math.exp(-perMs/(1.06+2.8/(1+6.7*rr)));
    this.opening=Math.max(this.opening,Math.max(0,p.thr-this.prevThr)/dt*.052);
    this.prevThr=p.thr;
    this.rushGain=(.046+.164*rr)*Math.sqrt(Math.max(0,p.thr))*(.11+.89*q);
    this.hissGain=.009*rr*(1-q)*this.spin;
    // A coasting engine still moves air, with markedly less jet energy.
    this.tailFlow=this.spin*(.0065+.058*rr**1.43)*(.45+.55*this.gas+.96*q);
    this.whine=(.0016+.0037*rr)*this.spin;
    this.clatter=(.004+.009*rr)*this.spin*this.mechanical;
    this.coast=p.fcut*(.18+.82*rr);
    if(t.crank>.5&&this.prevCrank<.5)this.put(this.clutch,0,1);
    if(t.crank<.5&&this.prevCrank>.5)this.put(this.clutch,0,-.47);
    this.prevCrank=t.crank;
  }
  process(left,n,right){
    const p=this.p,t=this.t,sr=this.sr,TAU=Math.PI*2,F=this.f;
    for(let i=0;i<n;i++){
      if(this.timeline)this.playback();
      if((this.n++&31)===0)this.update();
      const r=Math.max(0,p.rpm),rr=this.rr,load=p.load;
      if(!this.timeline){
        const cf=r/120;
        this.cum+=cf/sr;
        while(this.cum>=this.base+this.E[this.ei][0]){
          const e=this.E[this.ei];
          if(cf>.05)this.event(e[1],e[2],r,1/cf);
          if(++this.ei===this.E.length){this.ei=0;this.base++}
        }
        if(this.base>1e6){this.base-=1e6;this.cum-=1e6}
      }
      this.ph=this.cum-Math.floor(this.cum);
      const w=this.w,scale=this.scale,ns=this.noiseScale;
      const ix=this.bx[w],jet=this.bb[w],air=this.bp[w],echo=this.echo[w],ii=this.bi[w];
      const inj=this.bk[w],valve=this.bv[w],burn=this.bm[w],pan=this.side[w],click=this.clutch[w],tdc=this.compression[w];
      this.bx[w]=this.bb[w]=this.bp[w]=this.echo[w]=this.bi[w]=0;
      this.bk[w]=this.bv[w]=this.bm[w]=this.side[w]=this.clutch[w]=this.compression[w]=0;
      const gasNoise=this.rnd()*ns,airNoise=this.rnd()*ns,metalNoise=this.rnd()*ns;

      // Blowdown and gas displacement share a collector, with a fast pressure
      // front followed by a slower discharge. Suppress discrete impulse fizz.
      this.y1+=(ix+air+echo)-this.b*this.y1;
      this.y2+=this.a*(1+this.scatter)*(this.y1-this.y2);
      this.jet=this.jet*this.jetK+jet;
      this.flow=this.flow*this.flowK+ix+.5*air;
      const chuff=this.run(F.gas,gasNoise)*(.25*this.flow+.025*rr*this.spin);
      const hiss=this.run(F.rasp,gasNoise)*(.25*this.jet+.012*rr*this.gas);
      const source=this.run(F.exhHP,this.y2+chuff+hiss);
      this.preCat+=this.blend*(source-this.preCat);
      this.ceramic+=this.cat*(this.preCat-this.ceramic);
      const headers=.42*source+.32*this.run(F.exhBody,source)+.31*this.run(F.skin,source)+.19*hiss;

      // Mid-pipe and chambered silencer. Decouple counter-propagating waves,
      // absorb high frequencies on each return and invert at the open tip.
      this.D+=this.dd;this.D2+=this.dd2;
      this.forward[w]=this.ceramic+.44*this.read(this.back,this.D);
      const arrive=this.read(this.forward,this.D),ref=this.read(this.return,this.D2);
      this.rev+=this.wall*(arrive-this.rev);
      this.back[w]=-.47*this.rev+.27*ref;
      const returning=this.read(this.chamber,sr*.00236);
      this.baffle+=this.absorb*(returning-this.baffle);
      this.chamber[w]=.72*this.rev-.39*this.baffle+.16*ref;
      this.loss+=this.backBox*(this.rev-this.loss);
      this.outlet[w]=.47*this.loss+.26*this.rev+.29*this.baffle+.24*ref;
      const tip=this.read(this.outlet,this.D2);
      this.tipRef+=this.vent*(tip-this.tipRef);
      this.return[w]=-.69*this.tipRef;
      const radiation=this.run(F.rearHP,tip-.35*this.tipRef);
      // The muffler cannot attenuate noise created downstream of it.
      // The trailing wake outlasts each individual pressure pulse.
      this.plume+=this.plumeK*(Math.abs(radiation)-this.plume);
      this.wake+=this.wakeK*(this.plume-this.wake);
      const gust=this.rnd()*ns,swirl=this.run(F.puff,gasNoise);
      const flow=this.tailFlow+.20*this.plume+.058*this.wake;
      const lowJet=swirl*(.18*this.wake+.068*this.spin*(.2+rr));
      const airJet=(this.run(F.eddy,gust)*1.33+this.run(F.lip,gust)*.83+
        this.run(F.stream,gust)*(.34+.71*rr))*flow;
      const tone=this.run(F.lowEnd,this.run(F.midNotch,radiation+.58*this.run(F.box,radiation)+
        .22*this.run(F.tip,radiation)));
      const pipe=tone+lowJet+airJet;

      // Intake. The throttle progressively couples the runner pressure field
      // to the snorkel. Rapid opening creates an induction gulp that decays.
      this.air1+=ii-this.inDecay*this.air1;
      this.air2+=this.inletPole*(this.air1-this.air2);
      this.opening*=this.throttleK;
      const pulse=this.run(F.suction,this.air2);
      const ind=.31*pulse+.64*this.run(F.helm,pulse)+.86*this.run(F.runner,pulse)+.36*this.run(F.runner3,pulse);
      const breath=this.spin*this.run(F.rush,airNoise)*(this.rushGain+.052*this.opening)*(.67+.8*Math.abs(this.air2));
      const intake=(.22+.60*p.thr+.15*this.opening)*ind+breath+this.hissGain*this.run(F.hiss,airNoise);

      // The case receives the force at TDC, well before the travel through
      // the manifold. Impulse and broadband sources scale differently with sr.
      this.impact=this.impact*this.impactK+burn;
      this.ticks=this.ticks*this.impactK+valve+inj;
      const ticks=this.run(F.inj,inj*scale)*.19+this.run(F.valve,valve*scale)*.20+
                  this.run(F.tappet,valve*scale)*.13;
      const bank=this.run(F.bank,pan*scale);
      const force=burn*scale;
      const casing=3.8*this.run(F.block,force)+1.51*this.run(F.block2,force)+
                  .74*this.run(F.block3,force)+.28*this.run(F.knock,force);
      const main=this.run(F.case,(burn+.33*tdc)*scale);
      const phase=TAU*4*this.ph;
      const torqueRipple=Math.cos(phase);
      const crank=this.run(F.crank,tdc*scale);
      const crankSpeed=TAU*r/(60*sr);
      this.chain+=this.gears.crank*crankSpeed*(1+.003*metalNoise);
      this.alt+=this.gears.altRatio*12*crankSpeed;
      if(this.chain>TAU)this.chain-=TAU;
      if(this.alt>TAU)this.alt-=TAU;
      const gear=(Math.sin(this.chain+.19*torqueRipple)+(.38+p.on*(.12*p.accessory+.07*p.fan))*Math.sin(this.alt))*
                  this.whine*(1+.22*torqueRipple);
      const bearings=this.run(F.race,metalNoise)*(.017+.032*rr)*this.spin*(1+.23*torqueRipple);
      const head=this.run(F.chain,metalNoise)*(this.clatter+.012*this.ticks);
      const drive=this.run(F.drive,metalNoise)*(.009*rr+.104*this.impact)+
        this.run(F.metal,metalNoise)*this.spin*(.017+.027*rr+.139*this.impact);
      // Under closed-throttle engine braking the alternating compression
      // loads on the crank are still transmitted through the mounts.
      const decel=this.coast*(crank*5.2+1.6*main+.015*torqueRipple);
      let engine=ticks+casing+5.2*main+crank*2.1+decel+gear+bearings+head+drive;
      if(this.road.remaining>0)engine+=this.roadSample(force,torqueRipple);
      if(this.fanGain>1e-6){
        // Independent noise keeps fan activation out of the exhaust and
        // intake sources even when the user solos one of them.
        let x=this.fanSeed;x^=x<<13;x^=x>>>17;x^=x<<5;this.fanSeed=x>>>0;
        const wind=(this.fanSeed/2147483648-1)*ns;
        this.fanPhase+=this.fanStep;
        if(this.fanPhase>TAU)this.fanPhase-=TAU;
        const blade=Math.sin(this.fanPhase);
        const air=.045*this.run(F.shroud,wind)+.022*this.run(F.fins,wind);
        engine+=this.fanGain*((1+.14*blade)*air+.0028*blade);
      }

      // Solenoid engagement, brush noise, pinion load and a short run-down.
      // A disengaged starter does not follow the subsequent engine flare.
      this.disk=this.disk*this.clutchK+Math.abs(click);
      if(t.crank>.5)this.starterRpm=r*this.gears.ring/this.gears.pinion;
      else this.starterRpm*=this.starterK;
      const motor=this.starterRpm*TAU/(60*sr);
      this.mesh+=motor*this.gears.pinion;
      this.comm+=motor*24;
      if(this.mesh>TAU)this.mesh-=TAU;
      if(this.comm>TAU)this.comm-=TAU;
      const comp=.5+.5*Math.cos(phase+.38);
      // Higher gear load in thick oil, with the brush hiss following
      // motor speed. Keep tooth frequency locked to the simulated shaft.
      const pinion=(Math.sin(this.mesh+.35*comp)+.22*Math.sin(this.comm))*(.019+.004*p.coolOil);
      const spd=Math.min(1,this.starterRpm/2200);
      const brush=this.run(F.brush,airNoise);
      const start=5.6*this.run(F.clunk,click*scale)+1.4*this.run(F.click,click*scale)+
        .13*this.disk*brush+spd*(.51+comp)*(pinion+(.028+.018*spd)*brush+.086*this.run(F.starter,gasNoise))+
        (9.2*crank+2.8*main)*p.crank;

      // Smooth gains at sample rate. Direct sound and reflections use the
      // same source faders. Muting exhaust removes both header and tail.
      const a=this.mixFade;
      this.volume+=a*(t.vol-this.volume);
      this.mechMix+=a*(t.mechMix-this.mechMix);
      this.intakeMix+=a*(t.intakeMix-this.intakeMix);
      this.exhaustMix+=a*(t.exhaustMix-this.exhaustMix);
      this.cabin+=this.viewFade*((t.view===1?1:0)-this.cabin);
      this.tail+=this.viewFade*((t.view===2?1:0)-this.tail);
      const cab=this.cabin,rear=this.tail,bay=1-cab-rear;
      const body=(engine+start)*this.mechMix,duct=intake*this.intakeMix;
      const tail=pipe*this.exhaustMix,front=headers*this.exhaustMix;
      this.body[w]=body;this.air[w]=duct;this.tip[w]=tail;
      this.lBody+=this.cabinLP*(body-this.lBody);
      this.lTail+=this.cabinLP*(tail-this.lTail);
      this.lIntake+=this.cabinLP*(duct-this.lIntake);
      const far=this.read(this.tip,sr*.0087);
      this.bayTail+=this.cabinLP*(far-this.bayTail);
      const floor=this.run(F.cabinFloor,this.lBody+.72*this.lIntake+.93*this.lTail);
      const firewall=this.run(F.firewall,.38*body+.36*duct+.11*front+.46*this.lTail);
      const wall=this.run(F.cabinWall,firewall);
      const interior=firewall+.45*floor+.25*wall;
      const near=1.08*body+.50*duct+.43*front+.34*this.bayTail;
      const laggedBody=this.read(this.body,sr*.0092),laggedAir=this.read(this.air,sr*.0086);
      const behind=1.13*tail+.107*laggedBody+.092*laggedAir;
      const roadGain=this.mechMix*(.48*bay+cab+.65*rear);
      const center=bay*near+cab*(interior+this.mechMix*this.road.stick)+rear*behind+roadGain*this.road.center;
      const spread=bay*(.35*bank*this.mechMix+.17*(body-this.read(this.body,sr*.00026))+
        .16*(this.read(this.air,sr*.00021)-duct)+.036*front)+
        rear*(.045*tail+.069*(tail-this.read(this.tip,sr*.00013)))+cab*(.073*wall-.034*floor)+roadGain*this.road.spread;

      // Separate early reflections from the bulkhead/body and the ground.
      // Modest stereo width keeps the downmix usable on a single speaker.
      this.room[w]=center;
      const dry=center+(.105+.08*cab)*this.read(this.room,sr*.00467);
      const wetL=.133*this.read(this.room,sr*.00831)-.074*this.read(this.room,sr*.01613);
      const wetR=.117*this.read(this.room,sr*.00673)-.079*this.read(this.room,sr*.01347);
      const l=dry+spread+wetL,rt=dry-spread+wetR;
      this.dc1=l-this.dcx1+this.dc*this.dc1;this.dcx1=l;
      this.dc2=rt-this.dcx2+this.dc*this.dc2;this.dcx2=rt;
      // Stereo-linked attenuation prevents the image moving on loud peaks.
      const peak=Math.max(Math.abs(this.dc1),Math.abs(this.dc2));
      this.env+=(peak-this.env)*(peak>this.env?this.attack:this.release);
      const gain=2.1/Math.sqrt(1+9.2*this.env*this.env);
      const L=this.run(F.outL,Math.tanh(this.dc1*gain)*.84)*this.volume;
      const R=this.run(F.outR,Math.tanh(this.dc2*gain)*.84)*this.volume;
      left[i]=right?L:(L+R)*.5;
      if(right)right[i]=R;
      this.w=(w+1)&this.m;
    }
  }
}
if(typeof module!=='undefined'){
  module.exports=FBDSP;
  FBDSP.packet=FBAudioPacket;
}else{
  self.FBDSP=FBDSP;
  self.FBAudioPacket=FBAudioPacket;
}
