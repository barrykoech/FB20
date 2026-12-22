window.FBStart=()=>{
const $=id=>document.getElementById(id);
const R2D=Math.PI/180,clamp=(v,a,b)=>v<a?a:v>b?b:v,fmt=n=>Math.round(n).toLocaleString('en-US');
const STROKE=['Power','Exhaust','Intake','Compression'];
const BANK={1:'right',3:'right',2:'left',4:'left'};

/* ---------- theme: follows the viewer or device until the toggle is used ---------- */
const root=document.documentElement,mq=matchMedia('(prefers-color-scheme: dark)');
const isDark=()=>root.dataset.theme?root.dataset.theme==='dark':mq.matches;
function syncTheme(){const d=isDark();$('thL').setAttribute('aria-pressed',!d);$('thD').setAttribute('aria-pressed',d);$('dark').checked=d}
function setTheme(d){root.dataset.theme=d?'dark':'light';try{localStorage.setItem('fb20-theme',root.dataset.theme)}catch(e){}syncTheme()}
$('thL').onclick=()=>setTheme(false);$('thD').onclick=()=>setTheme(true);$('dark').onchange=ev=>setTheme(ev.target.checked);
new MutationObserver(syncTheme).observe(root,{attributes:true,attributeFilter:['data-theme']});
mq.addEventListener?.('change',syncTheme);syncTheme();

/* ---------- static drawings: dial, manifold scale, pedal holes ---------- */
const DA=v=>135+270*v/7,PT=(r,a)=>[+(100+r*Math.cos(a*R2D)).toFixed(2),+(100+r*Math.sin(a*R2D)).toFixed(2)];
const ARC=(r,a,b)=>{const p=PT(r,a),q=PT(r,b);return `M${p[0]} ${p[1]}A${r} ${r} 0 ${b-a>180?1:0} 1 ${q[0]} ${q[1]}`};
$('dial').innerHTML=`<path class="d0" d="${ARC(86,DA(0),DA(7))}"/><path class="dr" d="${ARC(86,DA(6.5),DA(7))}"/><path class="dv" id="dV" pathLength="1" d="${ARC(86,DA(0),DA(7))}"/>`+
  Array.from({length:15},(_,i)=>{const a=DA(i/2),m=i%2===0,p=PT(m?72:77,a),q=PT(84,a);return `<line class="tk${m?' mj':''}" x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}"/>`}).join('')+
  Array.from({length:8},(_,v)=>{const p=PT(57,DA(v));return `<text x="${p[0]}" y="${p[1]}">${v}</text>`}).join('')+
  `<g id="dN"><path class="nd" d="M90 100L100 98.2L174 100L100 101.8Z"/></g><circle class="hb" cx="100" cy="100" r="7"/>`;
const MX=v=>12+216*(v+1);
$('man').innerHTML=`<rect class="vf" id="mF" x="${MX(0)}" y="22" width="0" height="6"/><line class="ax" x1="${MX(-1)}" y1="28" x2="${MX(0)}" y2="28"/>`+
  Array.from({length:11},(_,i)=>{const x=MX(-1+i/10),m=i%5===0;return `<line class="tk" x1="${x}" y1="${m?14:21}" x2="${x}" y2="28"/>`}).join('')+
  `<text x="${MX(-1)}" y="45">−1.0</text><text x="${MX(-.5)}" y="45" text-anchor="middle">−0.5</text><text x="${MX(0)}" y="45" text-anchor="end">0</text>`+
  `<g id="mN"><path class="nd" d="M-6 2L6 2L0 12Z"/><line class="nl" x1="0" y1="12" x2="0" y2="30"/></g>`;
$('pH').innerHTML=Array.from({length:12},(_,r)=>{const odd=r%2,n=odd?4:5;return Array.from({length:n},(_,c)=>{const x=(odd?35:30)+c*10,y=20+r*10.6;
  return `<circle cx="${x}" cy="${y}" r="3.3" fill="#1d1f22"/><circle cx="${x+.7}" cy="${y+.9}" r="2.4" fill="#4a4e54"/>`}).join('')}).join('');
$('cyls').innerHTML=[1,3,2,4].map(n=>`<div class="cy" id="cy${n}" title="Cylinder ${n}, ${BANK[n]} bank"><b>${n}</b><span class="st">–</span><div class="br"><i></i></div></div>`).join('');

if(!window.THREE||!window.FBModel||!window.FBLook){$('msg').textContent='The 3D library could not load. Check your connection and reload the page.';}
else boot().catch(err=>{$('msg').hidden=false;$('msg').textContent='The engine could not be built in this browser ('+(err&&err.message||err)+').';console.error(err)});

async function boot(){
const T=THREE,TAU=Math.PI*2,D=Math.PI/180;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas=$('gl'),stage=$('stage'),msg=$('msg');
const desktop=matchMedia('(min-width:901px)');
const small=innerWidth<=900||matchMedia('(pointer:coarse)').matches;
const force=/hq/.test(location.hash);
const perf=FBPerformance.create({small,force});
const graphics=$('graphics'),renderState=$('renderState');
try{perf.select(localStorage.getItem('fb20-graphics'))}catch{}
graphics.value=perf.mode;graphics.disabled=force;
const {ren,scene,cam,key}=FBLook.setup(canvas,small&&!force);
const post=FBLook.post(ren,scene,cam,!small||force);
// Update the light's shadow texture once per changed pose, even with
// multiple render passes. Changing only the camera does not move the light.
ren.shadowMap.autoUpdate=false;
const M=await FBModel.build((s,f)=>{msg.textContent=`Building the engine: ${s}, ${Math.round(f*100)}%`});
const {ENG,parts,P,A,ASM,LAYERS,CY}=M;
FBSound.setHeaders(A.acousticLengths,A.acousticIntake,A.alt.ratio);
if(!document.hidden)FBSound.prepare();
FBLook.bakeContacts(M);
scene.add(ENG);
const section=FBSection.create(M,ren);
let dirty=true,shadowDirty=true,onScreen=true;
const frames=FBPerformance.scheduler(loop,cb=>requestAnimationFrame(cb),id=>cancelAnimationFrame(id));
function invalidate(){
  dirty=true;
  frames.wake();
}
function sceneChange(){
  shadowDirty=true;
  invalidate();
}
const ASMN=Object.fromEntries(ASM);
const NL=LAYERS.length;
const ink=()=>getComputedStyle(document.body).color;
const FL=FBLook.floor(scene,-27.45,new T.Color().setStyle(ink()));
const theme=()=>{FL.ring.color.setStyle(ink());const c=new T.Color().setStyle(ink());FL.glow.visible=c.r+c.g+c.b>1.5;tColor=null;invalidate()};
let tColor=null;
new MutationObserver(theme).observe(root,{attributes:true,attributeFilter:['data-theme','class','style']});
mq.addEventListener?.('change',theme);
theme();

/* per-part boxes in the assembled pose, one per bank holder, for camera fitting; and a count of modelled pieces */
const pieces={};let nPieces=0;
{const tb=new T.Box3(),mx=new T.Matrix4();ENG.updateMatrixWorld(true);
 for(const p of parts){p.box={};let n=0;for(const k of ['1','-1','0']){const b=new T.Box3();
   p.h[k].traverse(o=>{if(!o.isMesh)return;const g=o.geometry;if(!g.boundingBox)g.computeBoundingBox();
     if(o.isInstancedMesh){n+=o.count;for(let i=0;i<o.count;i++){o.getMatrixAt(i,mx);tb.copy(g.boundingBox).applyMatrix4(mx).applyMatrix4(o.matrixWorld);b.union(tb)}}
     else{n++;tb.copy(g.boundingBox).applyMatrix4(o.matrixWorld);b.union(tb)}});
   if(!b.isEmpty())p.box[k]=b}
  pieces[p.asm]=(pieces[p.asm]||0)+n;nPieces+=n}}
const pick=parts.flatMap(p=>p.meshes);
// The exhaust has a long overhang on one side. A sphere fit clips one flange
// or wastes space depending on the view. Keep samples in assembly coordinates.
const outline=[],outerPoints=[];
for(const part of parts)for(const mesh of part.meshes){
  const pos=mesh.geometry.attributes.position,exh=part.asm==='exh';
  if(mesh.isInstancedMesh)continue;
  for(let i=0;i<pos.count;i+=exh?19:119){
    const point=new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);
    if(exh)outline.push(point);
    if(point.x**2+point.z**2>22**2)outerPoints.push(point);
  }
}
// Preserve the original triangle sampling for contact shading and fitting.
const memory=FBGeometry.compact(M);
const detail=FBDetail.create(M);
// WebKit can defer building blend pipelines until the first translucent
// draw. Exercise them in one pixel before the first visible frame, while
// all internal meshes are already resident. Never warm in the input path.
function primeFades(){
  const state=[];
  for(const p of parts)for(const mat of Object.values(p.mats)){
    state.push([mat,mat.transparent,mat.forceSinglePass,mat.blending,mat.depthWrite]);
    mat.transparent=mat.forceSinglePass=true;
    mat.blending=T.NormalBlending;mat.depthWrite=false;
  }
  ren.setScissor(0,0,1,1);ren.setScissorTest(true);
  try{ren.render(scene,cam)}
  finally{
    ren.setScissorTest(false);ren.setScissor(0,0,W,H);
    for(const [m,tr,single,blend,write] of state){
      m.transparent=tr;m.forceSinglePass=single;m.blending=blend;m.depthWrite=write;
    }
  }
}
// Oblique views put the harness plug and hose ends on opposite edges.
// Fit both in perspective, retaining the user's pan and zoom offsets.
function fitSides(ar){
  const {sin,cos,tan}=Math,{y,p}=cv,vf=cam.fov*D/2,kw=tan(vf)*ar*.90;
  const toward=new T.Vector3(sin(y)*cos(p),sin(p),cos(y)*cos(p));
  const right=new T.Vector3(cos(y),0,-sin(y));
  let lo=Infinity,hi=-Infinity;
  for(const point of outerPoints){
    const x=point.dot(right),z=point.dot(toward);
    lo=Math.min(lo,x-z*kw);hi=Math.max(hi,x+z*kw);
  }
  const d=(hi-lo)/(2*kw)-fitT.c.dot(toward);
  const minimum=d*sin(Math.min(vf,Math.atan(ar*tan(vf))))/.86;
  const weight=clamp((minimum/fitT.r-.82)/.18,0,1);
  fitT.c.addScaledVector(right,((hi+lo)/2-fitT.c.dot(right))*weight);
  fitT.r=Math.max(fitT.r,minimum);
}
function fitExhaust(){
  const {sin,cos,tan}=Math, {y,p}=cv;
  const toward=new T.Vector3(sin(y)*cos(p),sin(p),cos(y)*cos(p));
  const right=new T.Vector3(cos(y),0,-sin(y)),up=toward.clone().cross(right);
  const vf=cam.fov*D/2,hf=Math.atan(tan(vf)*W/H);
  const kw=tan(hf)*.91,kh=tan(vf)*Math.max(.53,1-131/H);
  // For an eye at distance d the admissible horizontal extent at z is
  // (d-z)*kw. Intersect those constraints to fit both flanges in perspective.
  let l=Infinity,r=-Infinity,t=-Infinity,b=Infinity;
  for(const point of outline){
    const x=point.dot(right),h=point.dot(up),z=point.dot(toward);
    l=Math.min(l,x-z*kw);r=Math.max(r,x+z*kw);
    b=Math.min(b,h-z*kh);t=Math.max(t,h+z*kh);
  }
  const centre=fitT.c.dot(toward);
  const d=Math.max((r-l)/(2*kw),(t-b)/(2*kh))-centre;
  fitT.c.copy(toward).multiplyScalar(centre).addScaledVector(right,(l+r)/2).addScaledVector(up,(b+t)/2);
  fitT.r=d*sin(Math.min(vf,hf))/.86;
}

/* ---------- codes, assemblies (A), subsystems (C), callouts ---------- */
const CODE={blk:'BLK',rot:'ROT',hd:'HED',tim:'TIM',acc:'ACC',ind:'IND',ign:'IGN',exh:'EXH',oil:'OIL'};
const pcode={};ASM.forEach(([k])=>parts.filter(p=>p.asm===k).forEach((p,i)=>{pcode[p.id]=CODE[k]+'-'+String(i+1).padStart(2,'0')}));
$('asms').innerHTML=ASM.map(([k,n])=>`<button class="as" data-a="${k}" aria-pressed="false" title="${parts.filter(p=>p.asm===k).length} parts, ${pieces[k]||0} modelled pieces"><span class="c">${CODE[k]}</span><span class="nm">${n}</span><span class="ct">${fmt(pieces[k]||0)}</span></button>`).join('');
$('tot').textContent=`${parts.length} · ${fmt(nPieces)} pieces`;
const asBtn=Object.fromEntries([...document.querySelectorAll('.as')].map(b=>[b.dataset.a,b]));
$('list').innerHTML=ASM.map(([k,n])=>`<div class="grp"><h3>${CODE[k]} / ${n}</h3>${parts.filter(p=>p.asm===k).map(p=>`<button class="pt" data-id="${p.id}" aria-pressed="false"><span class="c">${pcode[p.id]}</span><span class="nm">${p.name}</span><span class="sv" id="sv-${p.id}">–</span></button>`).join('')}</div>`).join('');
const ptBtn=Object.fromEntries([...document.querySelectorAll('.pt')].map(b=>[b.dataset.id,b]));
const svEl=Object.fromEntries(parts.map(p=>[p.id,$('sv-'+p.id)]));
const ANCH={blk:'caseL',rot:'crank',hd:'headR',tim:'cover',acc:'alt',ind:'plenum',ign:'coils',exh:'coll',oil:'filter'};
const labsEl=$('labels'),leads=$('leads');
labsEl.innerHTML=ASM.map(([k,n])=>`<div class="lab" data-a="${k}"><b>${CODE[k]}</b>${n}</div>`).join('')+'<div class="lab on" id="selLab" hidden></div>';
leads.innerHTML=ASM.map(([k])=>`<g data-a="${k}"><line/><circle r="3"/></g>`).join('')+'<g class="on" id="selLead"><line/><circle r="3.5"/></g>';
const LB=ASM.map(([k],i)=>({k,el:labsEl.children[i],g:leads.children[i],w:0,h:22}));
const selLab=$('selLab'),selLead=$('selLead');
document.fonts?.ready?.then(()=>{LB.forEach(L=>{L.w=0});invalidate()});

/* ---------- state ---------- */
const S=FBSim.create(FBCycle.create(),{start:'cold',ambient:10});
const idleReadout=document.querySelector('#pre [data-r="740"] span');
// An invisible or paused stand freezes. A visible, sleeping stand still
// exchanges heat without scheduling frames, crank ticks or audio packets.
let sleepAt=0;
function finishSoak(now=performance.now()){
  if(sleepAt&&now>sleepAt&&!paused&&!service)S.cool((now-sleepAt)/1000);
  sleepAt=0;
}
let th=0,key2=false,e=0,eT=0,keep=false,iso=null,slow=false,xray=false,showLab=false,airOn=false,turn=false,sndOn=true,rumble=false;
let sel=null,hov=null,hovA=null,low=small&&!force,lastIn=-1e9,paused=false,hold=0,pedV=0,pv=0,carRes=0;
let ang={1:0,2:0,3:0,4:0};
let hoses=true,shield=true,expanded=false,cutOptions=null,exReturn=null;
const V=[{y:3.88,p:.194},{y:Math.PI,p:.153},{y:0,p:1.54},{y:Math.PI/2,p:.06},{y:2.86,p:-.93}];
const cv={y:V[0].y,p:V[0].p,z:1,t:new T.Vector3()},ct={y:V[0].y,p:V[0].p,z:1,pan:new T.Vector3()};
const fit={c:new T.Vector3(0,-1,4),r:44,y:-17.8},fitT={c:new T.Vector3(0,-1,4),r:44,y:-17.8};
const ease=u=>u*u*(3-2*u);

const air=FBFx.airflow(ENG,A.paths,CY,small?250:600,A.ports,A.valves);
const flame=FBFx.flame(ENG,CY,M.DECK,A.pistons);

function paint(hoverOnly=false){
  if(hoverOnly)frames.wake();else invalidate();
  for(const p of parts){const k=p.id===sel?.3:(p.id===hov||p.asm===hovA)?.16:0;
    for(const n in p.mats){const m=p.mats[n];m.emissive.setHex(k?0xff4f1f:0);m.emissiveIntensity=k}}
  for(const id in ptBtn)ptBtn[id].setAttribute('aria-pressed',id===sel);
}
function select(id){
  sel=id||null;paint();const p=P[sel];
  if(!p){$('card').hidden=true;selLab.hidden=true;selLead.style.display='none';return}
  $('cAsm').innerHTML=`<b>${pcode[p.id]}</b>${ASMN[p.asm]}`;$('cName').textContent=p.name;$('cDesc').textContent=p.desc;$('cSpec').textContent=p.spec;
  $('cIso').setAttribute('aria-pressed',iso===p.asm);$('cIso').textContent=iso===p.asm?'Show the whole engine':'Isolate '+ASMN[p.asm].toLowerCase();
  $('card').hidden=false;selLab.textContent=pcode[p.id]+' '+p.name;
}
let catalystView=false,catReturn=null;
function inspectCatalyst(on){
  if(catalystView===on)return;
  catalystView=on;
  ren.localClippingEnabled=on;
  for(const [k,m] of Object.entries(P.coll.mats)){
    if(!A.catalyst.shell(k))continue;
    m.clippingPlanes=on?A.catalyst.cut:null;
    m.clipIntersection=on;
    m.clipShadows=on;
    m.needsUpdate=true;
  }
  if(on){
    catReturn={y:ct.y,p:ct.p,z:ct.z,pan:ct.pan.clone()};
    view(0);
    ct.y=3.87;ct.p=.19;
  }else{
    Object.assign(ct,catReturn);catReturn=null;
  }
  $('catView').setAttribute('aria-pressed',on);
  $('catView').title=on?'Restore the exhaust assembly':'Inspect the catalytic converter in section';
  select(null);fitBox();
}
$('catView').onclick=()=>inspectCatalyst(!catalystView);
function setIso(a){
  orbit.cancel();
  if(catalystView)inspectCatalyst(false);
  if(a&&section.active)cutaway(0);
  if(iso==='exh'&&a!=='exh'&&exReturn){
    Object.assign(ct,exReturn);exReturn=null;
  }
  if(a&&eT&&!parts.some(p=>p.asm===a&&p.g.visible)){
    setTear(0);e=0;
  }
  if(a==='exh'&&iso!=='exh'){
    if(eT)setTear(0);
    e=0;
    exReturn={y:ct.y,p:ct.p,z:ct.z,pan:ct.pan.clone()};
    view(4);
  }
  iso=a||null;air.clear();hov=null;
  if(sel&&iso&&P[sel].asm!==iso)select(null);else select(sel);
  stage.classList.toggle('exhaust',iso==='exh');
  $('catView').hidden=$('shields').hidden=iso!=='exh';$('showHoses').hidden=!!iso&&iso!=='oil';
  $('exView').setAttribute('aria-pressed',iso==='exh');
  $('exView').textContent=iso==='exh'?'Whole engine':'Exhaust';
  $('exView').title=iso==='exh'?'Return to the assembled engine':'Inspect the front exhaust from underneath';
  for(const p of parts)ptBtn[p.id].classList.toggle('off',!!iso&&p.asm!==iso);
  for(const k in asBtn)asBtn[k].setAttribute('aria-pressed',k===iso);
  lastIn=performance.now();
  layout();fitBox();
}
function accessories(id,on){
  if(id==='radiator'){hoses=on;$('showHoses').setAttribute('aria-pressed',on)}
  if(id==='heatShields'){shield=on;$('shields').setAttribute('aria-pressed',on)}
  if(!on&&sel===id)select(null);
}
$('showHoses').onclick=()=>accessories('radiator',!hoses);
$('shields').onclick=()=>accessories('heatShields',!shield);
$('exView').onclick=()=>{select(null);setIso(iso==='exh'?null:'exh')};
function enlarge(on){
  instruments.close();
  if(mixer.open)closeMixer();
  expanded=on;stage.classList.toggle('expanded',on);
  $('expand').setAttribute('aria-expanded',on);
  $('expand').title=on?'Return to controls':'Enlarge the model';
  $('expand').querySelector('span').textContent=on?'Close':'Enlarge';
  size();fitBox();
}
$('expand').onclick=()=>enlarge(!expanded);
$('list').addEventListener('click',ev=>{const b=ev.target.closest('.pt');if(!b)return;const id=b.dataset.id;
  if(!section.includes(P[id]))cutaway(0);
  if(iso&&P[id].asm!==iso)setIso(null);accessories(id,true);select(sel===id?null:id)});
$('asms').addEventListener('click',ev=>{const b=ev.target.closest('.as');if(b)setIso(iso===b.dataset.a?null:b.dataset.a)});
$('asms').addEventListener('pointerover',ev=>{const b=ev.target.closest('.as');const a=b?b.dataset.a:null;if(a!==hovA){hovA=a;paint()}});
$('asms').addEventListener('pointerleave',()=>{if(hovA){hovA=null;paint()}});
$('cX').onclick=()=>select(null);
$('cIso').onclick=()=>{const p=P[sel];if(p)setIso(iso===p.asm?null:p.asm)};

/* ---------- opacity: teardown fade, see-through casings, airflow veils, isolate ---------- */
const rotating=new Set(['crank','rods','pistons','fly']);
const chamber=new Set(['valR','valL','plugs']);
function layout(){
  for(const p of parts){
    // In a live cutaway the journals, pins and flywheel stay connected.
    // Service still separates the individual pieces for hand inspection.
    const u=!service&&rotating.has(p.id)?0:ease(clamp(e-(p.layer-1),0,1)),d=p.dir;
    p.g.position.set((d[3]||0)*u,d[1]*u,d[2]*u);
    p.h['1'].position.x=d[0]*u;p.h['-1'].position.x=-d[0]*u;
    let o=keep||(!service&&chamber.has(p.id))?1:1-clamp((e-p.layer)/.6,0,1);
    if(iso&&p.asm!==iso)o=xray?Math.min(o,.06):0;
    if(!section.includes(p)||(!hoses&&p.id==='radiator')||(!shield&&p.id==='heatShields'))o=0;
    if(xray&&!section.active&&p.casing)o*=p.id===sel?.42:.13;
    if(airOn&&!catalystView&&S.rpm>30&&!service&&p.veil&&e<.05)o*=.5;
    const tr=o<.995,single=tr&&!xray&&e>p.layer;
    if(o===p.op&&single===p.single)continue;
    for(const n in p.mats){
      const m=p.mats[n];
      // Both faces can fade together. Avoid two draws and two new shader
      // variants per material while keeping the separate X-ray passes.
      m.forceSinglePass=single;
      m.transparent=tr;m.blending=tr?T.NormalBlending:T.NoBlending;
      m.opacity=o;m.depthWrite=o>.55;
    }
    p.g.visible=o>.01;
    if(((p.op??1)>.5)!==(o>.5))for(const m of p.meshes)m.castShadow=o>.5;
    p.op=o;p.single=single;
  }
}
function fitBox(){
  if(section.active){section.fit(fitT,W,H);return}
  const b=new T.Box3(),tb=new T.Box3(),off=new T.Vector3();
  const fade=keep?0:ease(clamp((e-Math.floor(e))/.6,0,1));
  const retained=fade>0&&fade<1&&e>1?new T.Box3():null;
  for(const p of parts){if(!p.g.visible)continue;
    for(const k in p.box){
      off.copy(p.g.position);off.x+=p.h[k].position.x;
      tb.copy(p.box[k]).translate(off);b.union(tb);
      if(retained&&(p.layer>e||(!service&&chamber.has(p.id))))retained.union(tb);
    }
  }
  if(b.isEmpty())return;
  // Give the outgoing layer progressively less influence on framing.
  // Travelling backwards along the range produces the same camera path.
  if(retained&&!retained.isEmpty()){
    b.min.lerp(retained.min,fade);b.max.lerp(retained.max,fade);
  }
  b.getCenter(fitT.c);fitT.r=Math.max(10,b.getSize(off).length()/2);fitT.y=Math.min(-17.8,b.min.y-.8);
  // A near-side spring projects beyond the static bounds on narrow phones.
  if(!service&&!iso&&!keep&&W<H)fitT.r*=1+.1*ease(clamp(e-6.6,0,1))*clamp((1-W/H)*6,0,1);
  // Reserve room for the controls while keeping shallow assemblies large in frame.
  if(catalystView){
    fitT.c.copy(A.catalyst.center).add(new T.Vector3(0,1.3,0));
    fitT.r=Math.max(17.6*H/W,14.8)*Math.min(W/H,1);
    return;
  }
  if(iso==='exh'&&!xray){fitExhaust();return}
  if(!showLab&&e<.6&&!iso){
    const center=off.copy(fitT.c),radius=fitT.r;
    const ar=W/H,u=Math.abs(Math.sin(cv.y)),v=Math.abs(Math.sin(cv.p));
    const width=46-5*u,height=35+7*v+4*u*v;
    fitT.r=Math.max(width/ar,height*(expanded?1.03:1.12))*Math.min(ar,1)/.9;
    fitT.c.set(0,-2.1,-2);
    if(ar<1.5)fitSides(ar);
    // Leave room above the lower inspection toolbar on a short Drive stage.
    if(S.mode==='drive'&&!expanded&&H<400){
      const short=clamp((400-H)/98,0,1);
      fitT.r*=1+.105*short;
      fitT.c.y-=3.2*short;
    }
    const weight=ease(e/.6);
    fitT.c.lerp(center,weight);fitT.r+=(radius-fitT.r)*weight;
  }
}

/* ---------- engine mode and the bench ---------- */
let service=false,handPlay=false,handBase=0,engineRevs=0,visualTime=0;
let currentSpark=0, lastCycleBurn=false, lastCycleStop=false;
const sparkUntil=[0,0,0,0,0], sparkAt=[0,-Infinity,-Infinity,-Infinity,-Infinity];
const motionAngle=()=>th/D;
const cycleAngle=a=>((a%720)+720)%720;
function targetRPM(r){
  S.targetRPM=clamp(Math.round(r/50)*50,1200,6400);
  $('target').value=S.targetRPM;
  $('targetValue').textContent=fmt(S.targetRPM)+' rpm';
  $('ratedT').setAttribute('aria-pressed',S.targetRPM===4200);
  $('ratedP').setAttribute('aria-pressed',S.targetRPM===6200);
}
function rotateHand(v){
  handPlay=!!v;
  $('handPlay').textContent=handPlay?'Stop':'Rotate';
  $('handPlay').setAttribute('aria-pressed',handPlay);
}
function handTurn(deg){
  if(!service)return;
  th=(handBase+deg)*D;
  S.angle=handBase+deg;
  $('hand').value=Math.round(deg);
  $('handValue').textContent=Math.round(deg)+'° / 720°';
}
function stepHand(delta){
  // Keep absolute angle continuous across 720° for pulleys and chain links.
  const deg=motionAngle()-handBase+delta;
  handBase+=Math.floor(deg/720)*720;
  handTurn(cycleAngle(deg));
}
// Changing the cylinder changes the zero of the hand dial, never the shaft position.
function rebaseHand(){
  const fire=section.c?.fire||0,phase=motionAngle()-fire;
  handBase=fire+Math.floor(phase/720)*720;
  handTurn(cycleAngle(phase));
}
function changeMode(mode){
  finishSoak();
  const wasService=service,enter=mode==='service';
  if(paused)setPause(false);
  service=enter;
  driveClutchKey=driveBrakeKey=false;
  document.body.dataset.mode=mode;
  releaseRev();
  driver.mode(mode==='drive');
  rotateHand(false);
  if(enter){
    pendingTurn=0;S.halt();quiet=true;
    S.angle=motionAngle();
    rebaseHand();
    FBSound.reset();air.clear();
    currentSpark=0;sparkUntil.fill(0);sparkAt.fill(-Infinity);
    key2=pedKey=sKey=false;pedPid=stPid=null;pedV=0;pv=0;
    $('slow').checked=slow=false;$('slowB').setAttribute('aria-pressed',false);
  }else{
    S.selectMode(mode);
    if(wasService){S.halt();S.angle=motionAngle();air.clear()}
    // Changing benches releases the pedal so removing the brake cannot cause a sudden flare.
    pedV=0;key2=pedKey=false;pedPid=null;
  }
  flashT=0;stShown='';last=0;lastPC=-Infinity;lastSV=-Infinity;lastUI=-Infinity;
  const dyno=mode==='dyno';
  for(const m of ['free','dyno','drive','service'])$(m).setAttribute('aria-pressed',mode===m);
  $('serviceTools').hidden=!service;
  $('dynoTools').hidden=!dyno;
  $('loadMode').textContent=service?'Stopped':dyno?'Dyno':mode==='drive'?'Drive':'Free rev';
  $('presetLabel').textContent=dyno?'Dyno pulls':'RPM presets';
  $('presetHelp').textContent=dyno?'Full pedal':'Warm RPM';
  $('pedal').setAttribute('aria-disabled',service);
  $('pedal').tabIndex=service?-1:0;
  for(const id of ['hold','slow','slowB','pause'])$(id).disabled=service;
  PRE.forEach((b,i)=>{
    b.disabled=service;
    if(i===3){b.dataset.r=dyno?'6200':'6500';b.querySelector('b').textContent=dyno?'Peak':'Limit';b.querySelector('span').textContent=b.dataset.r}
  });
  syncLiveView();setHold(0);targetRPM(S.targetRPM);sndPause();
}
for(const m of ['free','dyno','drive','service'])$(m).onclick=()=>{
  if(service?m==='service':S.mode===m)return;
  cutReturn=null;changeMode(m);
};
$('target').oninput=ev=>{targetRPM(+ev.target.value);setHold(hold)};
$('fullPull').onclick=()=>{
  setHold(hold===1?0:1);
  if(hold&&S.st==='off')flash('Hold Start to crank');
};
$('ratedT').onclick=()=>{targetRPM(4200);setHold(hold)};
$('ratedP').onclick=()=>{targetRPM(6200);setHold(hold)};
$('hand').oninput=ev=>{rotateHand(false);handTurn(+ev.target.value)};
$('handBack').onclick=()=>{rotateHand(false);stepHand(-15)};
$('handNext').onclick=()=>{rotateHand(false);stepHand(15)};
$('handPlay').onclick=()=>rotateHand(!handPlay);

/* ---------- sound ---------- */
const gesture=()=>{if(sndOn&&!paused&&!service&&(S.st!=='off'||!S.parked())){FBSound.init();$('sndHint').hidden=true}};
addEventListener('pointerdown',gesture,true);addEventListener('keydown',gesture,true);
$('sndHint').onclick=gesture;
let quiet=true;
const clock=FBPerformance.engineClock(advance);
let pendingTurn=0;
function sndPause(){
  const asleep=document.hidden||paused||service||quiet;
  clock.active(!asleep);
  FBSound.pause(asleep);
}
function postEngine(initial=false){
  const packet=FBAudioPacket(S,mix);
  packet.rumble=+rumble;
  packet.live=true;
  if(initial)packet.events=[];
  FBSound.set(packet);
}
function advance(elapsed,now){
  const before=S.angle,wasRunning=S.st==='run';
  S.step(elapsed);
  if(elapsed>=1/FBSim.HZ||S.mode!=='drive')roadChanged=false;
  const moving=!S.parked();
  if(moving&&quiet){quiet=false;sndPause();gesture()}
  const delta=S.angle-before;
  engineRevs+=delta/360;
  pendingTurn+=delta;
  // Capture every crossing while multiple sound packets may precede a draw.
  if(!slow)for(const event of S.events){
    if(event.type!=='spark'||!event.burn)continue;
    currentSpark=event.cyl;
    sparkAt[event.cyl]=event.angle;
    sparkUntil[event.cyl]=event.time+.009;
  }
  if(S.st!=='off'||S.rpm>0||moving)lastSpin=now;
  // Drain the exhaust and starter before suspending both clocks.
  if(!quiet&&S.st==='off'&&!S.rpm&&now-lastSpin>850){quiet=true;sndPause()}
  if(!quiet)postEngine();
  if(wasRunning&&S.drive.stalled){key2=false;setHold(0)}
}
document.addEventListener('visibilitychange',()=>{
  finishSoak();
  if(document.hidden){releaseKeys();orbit.cancel()}
  last=0;
  frames.hide(document.hidden);
  if(!document.hidden)sceneChange();
  sndPause();
});

/* The dock leaves throttle, starter and brake controls live while auditioning.
   Narrow screens and the enlarged 3D view use a native modal dialog. */
const mixer=$('soundMixer'),dockMix=matchMedia('(min-width:1101px)');
const rightPanel=document.querySelector('.right'),mixButtons=[$('mixOpen'),$('stageMixer')];
const mix={view:0,vol:.8,mechMix:1,intakeMix:1,exhaustMix:1};
const places=[
  ['mixBay','Bay',64,106,'Listen up close to the valve gear, starter and intake.'],
  ['mixCabin','Cabin',240,46,'Hear the engine through the firewall and cabin.'],
  ['mixPipe','Tailpipe',463,140,'Listen behind the car to the pulses leaving the muffler.']
];
let solo=null;
const mixSources=[['mechMix','Engine'],['intakeMix','Intake'],['exhaustMix','Exhaust']].map(([key,name])=>{
  const band=document.createElement('div');band.className='mixBand';
  band.innerHTML=`<label for="${key}">${name}</label><output for="${key}">100%</output>
    <button class="btn solo" aria-label="Solo ${name.toLowerCase()}" aria-pressed="false">Solo</button>
    <button class="btn mute" aria-label="Mute ${name.toLowerCase()}" aria-pressed="false">Mute</button>
    <input type="range" id="${key}" min="0" max="100" value="100">`;
  $('mixSources').append(band);
  const channel={key,band,input:$(key),muted:false,solo:band.querySelector('.solo'),mute:band.querySelector('.mute')};
  channel.input.oninput=syncMix;
  channel.solo.onclick=()=>{
    solo=solo===channel?null:channel;
    if(solo)channel.muted=false;
    syncMix();
  };
  channel.mute.onclick=()=>{
    if(solo===channel)solo=null;
    channel.muted=!channel.muted;
    syncMix();
  };
  return channel;
});
function sliderLevel(input){
  const label=input.value+'%';
  input.parentElement.querySelector('output').value=label;
  input.setAttribute('aria-valuetext',label);
  return input.valueAsNumber/100;
}
function syncMix(){
  mix.vol=sliderLevel($('mixVol'));
  for(const channel of mixSources){
    const level=sliderLevel(channel.input);
    const silent=channel.muted||(solo!==null&&solo!==channel);
    mix[channel.key]=silent?0:level;
    channel.solo.setAttribute('aria-pressed',solo===channel);
    channel.mute.setAttribute('aria-pressed',channel.muted);
    channel.band.classList.toggle('quiet',silent);
  }
  $('mixMute').setAttribute('aria-pressed',!sndOn);
  $('mixRumble').checked=$('rumble').checked=rumble;
  mixStatus();
}
function mixPosition(i){
  mix.view=i;
  places.forEach(([id],n)=>$(id).setAttribute('aria-pressed',i===n));
  const [,,x,y,description]=places[i];
  $('mixMarker').setAttribute('transform',`translate(${x} ${y})`);
  $('mixDetail').textContent=description;
  mixStatus();
}
function audible(){return sndOn&&mix.vol>0&&(mix.mechMix>0||mix.intakeMix>0||mix.exhaustMix>0)}
function mixStatus(){
  const muted=!audible(),short=service?'Service':paused?'Paused':muted?'Muted':solo?'Solo':places[mix.view][1];
  if($('sndSt').textContent!==short)$('sndSt').textContent=short;
  if(!mixer.open)return;
  const state=service?'Service':paused?'Paused':muted?'Muted':S.st==='crank'?'Cranking':
    S.rpm>5?fmt(S.rpm)+' rpm':!S.parked()?'Coasting':'Stopped';
  if($('mixState').textContent!==state)$('mixState').textContent=state;
}
function setSound(on){
  sndOn=$('snd').checked=on;
  if(on)gesture();
  FBSound.mute(on);syncMix();
}
function mixVisibility(){
  rightPanel.inert=mixer.open&&mixer.classList.contains('docked');
  for(const b of mixButtons)b.setAttribute('aria-expanded',mixer.open);
}
function closeMixer(){mixer.close();mixVisibility()}
function openMixer(){
  instruments.close();
  if(mixer.open){closeMixer();return}
  const dock=dockMix.matches&&!expanded;
  mixer.classList.toggle('docked',dock);
  if(dock)mixer.show();else mixer.showModal();
  mixVisibility();mixStatus();
}
for(const b of mixButtons)b.onclick=openMixer;
$('mixClose').onclick=$('mixDone').onclick=closeMixer;
mixer.addEventListener('close',mixVisibility);
dockMix.addEventListener('change',()=>{if(mixer.open)closeMixer()});
places.forEach(([id],i)=>$(id).onclick=()=>mixPosition(i));
$('mixVol').oninput=syncMix;
$('mixMute').onclick=()=>setSound(!sndOn);
$('snd').onchange=ev=>setSound(ev.target.checked);
$('mixRumble').onchange=$('rumble').onchange=ev=>{rumble=ev.target.checked;syncMix()};
function resetMix(){
  // Preserve master mute, including when restoring the default levels.
  solo=null;rumble=false;$('mixVol').value=80;
  for(const c of mixSources){c.muted=false;c.input.value=100}
  mixPosition(0);syncMix();
}
$('mixReset').onclick=resetMix;
$('snd').checked=sndOn;
resetMix();

/* ---------- throttle: hold slider, pedal and keys combine; the highest wins ---------- */
const liveRev=$('liveRev'),liveStart=$('liveStart'),liveSlow=$('liveSlow');
let revPointer=null,revY=0,revValue=0;
function throttleInput(){return service?0:Math.max(hold,pedV,revValue,key2?1:0)}
function releaseRev(){
  if(revPointer===null)return;
  revPointer=null;revValue=0;liveRev.setAttribute('aria-pressed',false);applyThr();
}
function pressRev(id,y){
  if(service||paused||!eT||revPointer!==null||S.st!=='run')return;
  revPointer=id;revY=y;revValue=1;liveRev.setAttribute('aria-pressed',true);applyThr();
}
liveRev.addEventListener('pointerdown',ev=>{
  if(ev.button)return;
  ev.preventDefault();pressRev(ev.pointerId,ev.clientY);
  if(revPointer===ev.pointerId)liveRev.setPointerCapture(ev.pointerId);
});
liveRev.addEventListener('pointermove',ev=>{
  if(ev.pointerId!==revPointer)return;
  revValue=clamp(1-(revY-ev.clientY)/110,0,1);applyThr();
});
for(const name of ['pointerup','pointercancel','lostpointercapture']){
  liveRev.addEventListener(name,ev=>{if(ev.pointerId===revPointer)releaseRev()});
}
liveRev.addEventListener('contextmenu',ev=>ev.preventDefault());
for(const name of ['keydown','keyup'])liveRev.addEventListener(name,ev=>{
  if(ev.key!=='Enter'&&ev.key!==' ')return;
  ev.preventDefault();ev.stopPropagation();
  if(ev.type==='keydown'){if(!ev.repeat)pressRev(ev.key,0)}
  else if(revPointer===ev.key)releaseRev();
});
liveRev.addEventListener('blur',releaseRev);
function applyThr(){
  const v=throttleInput();
  if(S.thr!==v){clock.flush();S.thr=v;frames.wake()}
  $('oThr').textContent=Math.round(v*100);$('thrBar').style.width=(v*100).toFixed(1)+'%';$('pedal').setAttribute('aria-valuenow',Math.round(v*100));
}
const PRE=[...document.querySelectorAll('#pre button')];
function setHold(v,sliding=false){
  if(sliding)frames.wake();else invalidate();
  hold=service?0:clamp(v,0,1);
  const full=$('fullPull'),fullText=hold===1?'Release':'Full pull';
  if(full.textContent!==fullText){full.setAttribute('aria-pressed',hold===1);full.textContent=fullText}
  if(!sliding)$('hold').value=Math.round(hold*100);
  $('oHold').textContent=Math.round(hold*100)+' %';
  for(const b of PRE){
    const r=+b.dataset.r;
    const match=r===740?hold===0:S.mode==='dyno'?S.targetRPM===r&&hold===1:Math.abs(FBSim.throttleForRPM(r)-hold)<.005;
    if(b.getAttribute('aria-pressed')!==String(!service&&match))b.setAttribute('aria-pressed',!service&&match);
  }
  applyThr();
}
$('hold').addEventListener('input',()=>setHold($('hold').value/100,true));
$('pre').onclick=ev=>{
  const b=ev.target.closest('button');if(!b||service)return;
  const r=+b.dataset.r;
  if(S.mode==='dyno'&&r>740){targetRPM(r);setHold(1)}
  else setHold(FBSim.throttleForRPM(r));
  if(S.st==='off')flash('Hold Start to crank');
};
const ped=$('pedal');let pedPid=null,pedY=0,pedKey=false;
ped.addEventListener('pointerdown',ev=>{if(service||ev.button)return;ev.preventDefault();ped.setPointerCapture(ev.pointerId);pedPid=ev.pointerId;pedY=ev.clientY;pedV=1;applyThr()});
ped.addEventListener('pointermove',ev=>{if(ev.pointerId!==pedPid)return;pedV=clamp(1-(pedY-ev.clientY)/110,0,1);applyThr()});
const pedUp=ev=>{if(ev.pointerId!==pedPid)return;pedPid=null;pedV=0;applyThr()};
['pointerup','pointercancel','lostpointercapture'].forEach(n=>ped.addEventListener(n,pedUp));
ped.addEventListener('keydown',ev=>{
  if(ev.key==='Enter'){ev.preventDefault();if(!pedKey){pedKey=true;pedV=1;applyThr()}}
  else if(ev.key==='ArrowUp'||ev.key==='ArrowRight'){ev.preventDefault();setHold(hold+.05)}
  else if(ev.key==='ArrowDown'||ev.key==='ArrowLeft'){ev.preventDefault();setHold(hold-.05)}});
ped.addEventListener('keyup',ev=>{if(ev.key==='Enter'&&pedKey){pedKey=false;pedV=0;applyThr()}});

/* ---------- start: press and hold to crank; let go before it catches and it stays off ---------- */
const stB=$('start');let stPid=null,stKey=false,flashT=0;
function flash(t){setTimeout(invalidate,2850);const h=$('stHint');h.textContent=t;h.classList.add('warn');flashT=performance.now()+2800}
function crankBegin(){
  if(service||S.rpm>5)return false;
  if(paused)setPause(false);
  if(S.st!=='off')return false;
  finishSoak();flashT=0;
  last=performance.now()/1000;
  if(!S.start()){driver.hint('Press the clutch fully before starting.');return false}
  quiet=false;lastSpin=performance.now();sndPause();
  // Give the panel and sound path the starter edge before the next GPU draw.
  updateStarter(lastSpin);postEngine(true);gesture();sceneChange();return true;
}
function crankEnd(){if(S.st==='crank'){S.stop();flash('Hold until the engine starts');driver.hint('Hold Start until the engine catches.')}}
function stopEngine(){releaseRev();if(paused)setPause(false);S.stop();setHold(0);flashT=0}
ped.addEventListener('contextmenu',ev=>ev.preventDefault());
for(const button of [stB,liveStart]){
  button.addEventListener('pointerdown',ev=>{if(ev.button)return;ev.preventDefault();
    if(S.st==='off'){button.setPointerCapture(ev.pointerId);stPid=ev.pointerId;crankBegin()}else stopEngine()});
  const stUp=ev=>{if(ev.pointerId!==stPid)return;stPid=null;crankEnd()};
  ['pointerup','pointercancel','lostpointercapture'].forEach(n=>button.addEventListener(n,stUp));
  button.addEventListener('contextmenu',ev=>ev.preventDefault());
  button.addEventListener('keydown',ev=>{if(ev.key!=='Enter'&&ev.key!==' ')return;ev.preventDefault();ev.stopPropagation();if(ev.repeat)return;
    if(S.st==='off'){stKey=true;crankBegin()}else stopEngine()});
  button.addEventListener('keyup',ev=>{if(ev.key!=='Enter'&&ev.key!==' ')return;ev.preventDefault();ev.stopPropagation();if(stKey){stKey=false;crankEnd()}});
}

let driveClutchKey=false,driveBrakeKey=false,savedBrake=0,roadChanged=false;
function selectGear(gear){
  if(!S.shift(gear))driver.hint(S.drive.reason);
  invalidate();
}
const driver=FBDriver.create({
  s:S,onShift:selectGear,
  onClutch(value,ease){driveClutchKey=false;S.clutch(value,ease);invalidate()},
  onBrake(value){driveBrakeKey=false;S.drive.brakePedal=value;invalidate()},
  onThrottle:setHold,
  onOptions(options){
    finishSoak();
    S.configureDrive(options);
    roadChanged=true;invalidate();
  },
  onRoad(grade,payload){
    finishSoak();
    roadChanged=true;
    S.configureDrive({grade,payload});
    invalidate();
  },
  onReset(){
    finishSoak();
    driveClutchKey=driveBrakeKey=key2=false;
    S.resetDrive();setHold(0);driver.mode(true);
    sceneChange();
  }
});

const instruments=FBInstruments.create({
  s:S,
  onReset(kind,ambient){
    finishSoak();
    if(!S.resetThermal(kind,ambient))return;
    FBSound.reset();quiet=true;sndPause();air.clear();
    driveClutchKey=driveBrakeKey=key2=pedKey=false;pedPid=null;pedV=0;flashT=0;
    setHold(0);invalidate();
  },
  onCool(){finishSoak();S.cool(600);invalidate()},
  onLoad(value){S.thermal.accessory=value;invalidate()},
  onOpen(){if(mixer.open)closeMixer()},
  onCrank(){if(S.st==='off')crankBegin();else if(S.st==='run')stopEngine()},
  onRelease:crankEnd
});

/* ---------- teardown, views, toggles ---------- */
const tearEl=$('tear'),tearPercent=$('oTear').firstElementChild,tearCaption=$('oTear').lastElementChild;
let scrubFrame=false,stepShown=-1,tearPointer=null;
tearEl.addEventListener('pointerdown',ev=>{tearPointer=ev.pointerId});
for(const name of ['pointerup','pointercancel','blur']){
  addEventListener(name,ev=>{
    if(ev.pointerId===tearPointer||ev.target===window)tearPointer=null;
  },true);
}
const liveLayers={5:'Camshafts and valve lift',6:'Heads and rockers off',8:'Crank, pistons and valves'};
const fireCells=[...$('liveOrder').children];
function syncLiveView(){
  const k=Math.ceil(eT),live=k>0&&!service;
  stage.classList.toggle('live',live);
  $('liveBar').hidden=!live;
  if(!live)releaseRev();
  liveSlow.setAttribute('aria-pressed',slow);
  const title=live&&liveLayers[k]||LAYERS[k-1];
  $('step').innerHTML=k?`<span>Step ${k} of ${NL}</span> · ${title}`:'Assembled · <span>press Explode or Next</span>';
}
function setTear(v,fromSlider=false){
  // Touch samples change the pose, not every panel and graph. Layout is
  // updated once per displayed sample and the change event commits the UI.
  if(fromSlider)frames.wake();else sceneChange();
  const target=clamp(v,0,NL);
  // Separation is purely visual. Only closing a section changes the phone layout.
  const top=fromSlider&&target&&section.active?tearEl.getBoundingClientRect().top:null;
  if(target&&section.active)cutaway(0);
  if(target&&iso)setIso(null);
  if(target&&!eT)air.clear();
  eT=target;
  if(!fromSlider)tearEl.value=eT.toFixed(2);
  // Direct manipulation takes over even halfway through a button animation.
  // The frame scheduler draws only the latest input in a burst.
  scrubFrame=fromSlider;
  if(fromSlider||reduce)e=eT;
  const k=Math.ceil(eT),percent=Math.round(eT/NL*100)+' %';
  if(tearPercent.textContent!==percent)tearPercent.textContent=percent;
  if(k!==stepShown){
    stepShown=k;
    tearCaption.textContent=k?`Step ${k} / ${NL}`:'Assembled';
    syncLiveView();
    $('explode').setAttribute('aria-pressed',!!k);$('exT').textContent=k?'Assemble':'Explode';
  }
  if($('prev').disabled!==(eT===0))$('prev').disabled=eT===0;
  if($('next').disabled!==(eT===NL))$('next').disabled=eT===NL;
  if(top!==null){
    if(top>=0&&top<innerHeight){
      const dy=tearEl.getBoundingClientRect().top-top;
      if(dy)window.scrollBy({top:dy,behavior:'instant'});
    }
    if(W!==stage.clientWidth||H!==stage.clientHeight)size();
  }
  lastIn=performance.now();
}
tearEl.addEventListener('input',()=>setTear(+tearEl.value,true));
const nextStep=()=>setTear(Math.floor(eT)+1),prevStep=()=>setTear(Math.ceil(eT)-1);
$('next').onclick=nextStep;$('prev').onclick=prevStep;$('explode').onclick=()=>setTear(eT?0:NL);
$('keep').onchange=ev=>{keep=ev.target.checked};
function view(i){orbit.cancel();invalidate();const v=V[i];ct.y=v.y;ct.p=v.p;ct.z=1;ct.pan.set(0,0,0);let d=ct.y-cv.y;d=((d+Math.PI)%TAU+TAU)%TAU-Math.PI;cv.y=ct.y-d;lastIn=performance.now()}
$('inspectViews').onclick=$('views').onclick=ev=>{const b=ev.target.closest('button');if(b)view(+b.dataset.v)};
$('xray').onchange=ev=>{if(section.active)cutaway(0);xray=ev.target.checked};
$('air').onchange=ev=>{airOn=ev.target.checked;if(!airOn)air.clear()};
$('turn').onchange=ev=>{turn=ev.target.checked};
$('labs').onchange=ev=>{showLab=ev.target.checked};
$('slow').onchange=ev=>{slow=ev.target.checked;sparkUntil.fill(0);sparkAt.fill(-Infinity);if(!slow)th=S.angle*D;$('slowB').setAttribute('aria-pressed',slow);liveSlow.setAttribute('aria-pressed',slow)};
liveSlow.onclick=$('slowB').onclick=()=>$('slow').click();
function setPause(v){if(service)return;finishSoak();sceneChange();last=0;paused=v;if(v)releaseRev();liveRev.disabled=v||S.st!=='run';$('pause').setAttribute('aria-pressed',v);$('paT').textContent=v?'Resume':'Pause';$('pause').setAttribute('aria-label',(v?'Resume':'Pause')+' (P)');sndPause()}
$('pause').onclick=()=>setPause(!paused);
let sKey=false;
let cutReturn=null,savedView=null;
function cutaway(n,detail='cycle'){
  orbit.cancel();
  const entering=n&&!section.active;
  if(!n&&!section.active)return;
  if(entering){
    if(eT)setTear(0);
    e=0;
    if(iso)setIso(null);
    cutOptions={showLab,airOn};
    showLab=$('labs').checked=!small;airOn=$('air').checked=!reduce;
    savedView={y:ct.y,p:ct.p,z:ct.z,pan:ct.pan.clone()};
    if(!service&&S.st==='off'&&S.rpm<1){
      cutReturn=S.mode;changeMode('service');
    }
  }
  air.clear();hov=null;select(null);
  section.set(n,detail);
  if(service)rebaseHand();
  stage.classList.toggle('section',!!n);
  $('cut').setAttribute('aria-pressed',!!n);
  $('cutText').textContent=n?'Exit cutaway':'Cutaway';
  $('cutTools').hidden=$('cutInfo').hidden=!n;
  for(const el of $('cutTools').querySelectorAll('button')){
    el.setAttribute('aria-pressed',el.dataset.cyl?+el.dataset.cyl===n:el.dataset.focus===detail);
  }
  for(const p of parts)ptBtn[p.id].classList.toggle('off',!section.includes(p));
  $('pressureTitle').textContent='Cyl '+section.n+' · bar';
  $('strokeTitle').textContent='Cylinder '+section.n+' stroke';
  $('pc').setAttribute('aria-label','Cylinder '+section.n+' pressure over one 720 degree cycle');
  if(n){
    ct.y=Math.PI-section.c.b*(detail==='cycle'?.13:.09);
    ct.p=detail==='cycle'?.105:.065;ct.z=1;ct.pan.set(0,0,0);
  }else{
    Object.assign(ct,savedView);
    showLab=$('labs').checked=cutOptions.showLab;airOn=$('air').checked=cutOptions.airOn;
    if(service&&cutReturn)changeMode(cutReturn);
    cutReturn=null;
  }
  lastIn=performance.now();lastUI=lastPD=-Infinity;
  // Snap across the bank stagger. Easing the camera across the crank can show an empty frame.
  size();layout();fitBox();fit.c.copy(fitT.c);fit.r=fitT.r;cv.t.copy(fit.c).add(ct.pan);
  cv.y=ct.y;cv.p=ct.p;cv.z=ct.z;
}
$('cut').onclick=()=>cutaway(section.active?0:1);
$('cutTools').onclick=ev=>{
  const b=ev.target.closest('button');if(!b)return;
  cutaway(+b.dataset.cyl||section.n,b.dataset.focus||section.focus);
};
addEventListener('keydown',ev=>{
  if(ev.defaultPrevented||ev.metaKey||ev.ctrlKey||ev.altKey||ev.target.matches('select'))return;
  if(instruments.open){
    if(ev.key==='Escape'){ev.preventDefault();instruments.close();return}
    const panel=$('thermalPanel');
    if(panel.contains(ev.target)||!panel.classList.contains('docked'))return;
  }
  if(mixer.open){
    if(ev.key==='Escape'){ev.preventDefault();closeMixer();return}
    if(mixer.contains(ev.target)||!mixer.classList.contains('docked'))return;
  }
  if(ev.key===' '&&ev.target.matches('button, input'))return;
  if(!service&&S.mode==='drive'){
    const key=ev.key.toLowerCase();
    // Physical digit codes also work with Shift held.
    const digit=/^(Digit|Numpad)[1-5]$/.test(ev.code)?Number(ev.code.slice(-1)):0;
    if(key==='shift'||key==='b'||key==='n'||key==='r'||digit){
      ev.preventDefault();
      if(!ev.repeat){
        if(key==='shift'){driveClutchKey=true;S.clutch(1)}
        else if(key==='b'){
          savedBrake=S.drive.brakePedal;driveBrakeKey=true;S.drive.brakePedal=1;
        }else selectGear(key==='r'?-1:digit);
      }
      return;
    }
  }
  if(service&&['w','s','p',' '].includes(ev.key.toLowerCase()))return;
  if(ev.key===' '||ev.key==='w'||ev.key==='W'){ev.preventDefault();if(!key2){key2=true;applyThr()}return}
  if(ev.repeat)return;
  if(ev.key==='e'||ev.key==='E')ev.shiftKey?prevStep():nextStep();
  else if(ev.key==='s'||ev.key==='S'){if(S.st==='off'){sKey=true;crankBegin()}else stopEngine()}
  else if(ev.key==='p'||ev.key==='P')setPause(!paused);
  else if(ev.key.toLowerCase()==='c')cutaway(section.active?0:1);
  else if(ev.key==='Escape'){if(sel)select(null);else if(section.active)cutaway(0);else if(catalystView)inspectCatalyst(false);else if(expanded)enlarge(false);else if(iso)setIso(null)}
  else if(ev.key>='1'&&ev.key<='5')view(+ev.key-1);
});
addEventListener('keyup',ev=>{
  if(ev.key==='Shift'&&driveClutchKey){driveClutchKey=false;S.clutch(0,true)}
  if(ev.key.toLowerCase()==='b'&&driveBrakeKey){driveBrakeKey=false;S.drive.brakePedal=savedBrake}
  if(key2&&(ev.key===' '||ev.key==='w'||ev.key==='W')){ev.preventDefault();key2=false;applyThr()}
  else if((ev.key==='s'||ev.key==='S')&&sKey){sKey=false;crankEnd()}});
function releaseKeys(){
  releaseRev();
  if(driveClutchKey){driveClutchKey=false;S.clutch(1)}
  if(driveBrakeKey){driveBrakeKey=false;S.drive.brakePedal=savedBrake}
  if(key2||pedKey||pedPid!==null){key2=pedKey=false;pedPid=null;pedV=0;applyThr()}
  if(sKey||stKey||stPid!==null){sKey=stKey=false;stPid=null;crankEnd()}
}
addEventListener('blur',releaseKeys);

/* ---------- camera input ---------- */
let lastHov=0;
const ray=new T.Raycaster(),mv=new T.Vector2();
function hit(ev){
  const r=canvas.getBoundingClientRect();mv.set((ev.clientX-r.left)/r.width*2-1,-(ev.clientY-r.top)/r.height*2+1);
  ray.setFromCamera(mv,cam);
  const hs=ray.intersectObjects(pick.filter(m=>m.visible&&m.userData.p.op>.08),false).filter(section.accepts)
    .filter(h=>!catalystView||!h.object.material.clipIntersection||A.catalyst.cut.some(plane=>plane.distanceToPoint(h.point)>=0));
  if(!hs.length)return null;
  const s=hs.find(h=>h.object.userData.p.op>.5)||hs[0];return s.object.userData.p.id;
}
function hoverPart(id){
  if(id===hov)return;
  hov=id;
  canvas.classList.toggle('hov',!!id);
  paint(true);
}
const orbit=FBOrbit.create({
  canvas,cam,cv,ct,fit,reduce,
  wake(now){
    lastIn=now;
    // The hovered mesh may have moved away from the pointer. Leave an
    // explicit selection alone and resume picking on the next mouse move.
    hoverPart(null);
    frames.wake();
  },
  tap(ev){
    const h=hit(ev);
    if(h&&iso&&P[h].asm!==iso)return;
    select(h&&h===sel?null:h);
  },
  hover(ev){
    if(ev.timeStamp-lastHov<90)return;
    lastHov=ev.timeStamp;
    hoverPart(hit(ev));
  }
});
canvas.addEventListener('pointerleave',()=>{
  if(!orbit.held)hoverPart(null);
});
addEventListener('blur',orbit.cancel);

/* ---------- sizing and quality ---------- */
let W=1,H=1,screenDpr=devicePixelRatio;
const carEl=$('car'),lamp=$('tailLamp'),rail=carEl.parentElement;
const vehicle=FBVehicle.create($('carBody'),$('carPlume'),reduce);
let locatorVisible=true,graphVisible=true,listVisible=true,lastLocator=-Infinity;
const frontWheel=$('wF'),rearWheel=$('wR');
// The photographed rims show at rest. In motion the disc and caliper remain
// behind the ten spinning spokes. Front and rear follow their own axle angles.
$('spokeSet').innerHTML=Array.from({length:10},(_,i)=>
  `<g transform="rotate(${i*36})"><path d="M-11-100L-8-32L-14-9H14L8-32L11-100Z"/>`+
  (i%2?'':'<circle cy="-23" r="4.1" fill="#a5a5a7"/>')+'</g>').join('');
function rollRim(axle,angle,rate){
  const turning=Math.abs(rate)>.1;
  axle.classList.toggle('turning',turning);
  if(!turning)return;
  const rim=axle.querySelector('.wheelRim');
  // With the nose right, positive travel is clockwise. Soften the
  // spokes near the temporal resolution limit to reduce strobing.
  rim.setAttribute('transform','rotate('+(angle/D%360).toFixed(2)+')');
  rim.style.opacity=clamp(1.15-Math.abs(rate)*.036,.23,1).toFixed(2);
}
function vehicleLocator(){
  const d=S.drive;
  vehicle.draw(S,paused,service,isDark());
  lamp.classList.toggle('lit',d.brake>.05||d.hillHold>0);
  if(reduce)return;
  rollRim(frontWheel,d.frontAngle,d.front);
  rollRim(rearWheel,d.rearAngle,d.rear);
}
function applyQuality(){
  const {ratio,shadows,post:effects}=perf.settings(W,H,devicePixelRatio);
  if(ren.shadowMap.enabled!==shadows){
    ren.shadowMap.enabled=key.castShadow=shadows;
    for(const p of parts)for(const mat of Object.values(p.mats))mat.needsUpdate=true;
  }
  low=!shadows;
  if(ren.getPixelRatio()!==ratio)ren.setPixelRatio(ratio);
  ren.setSize(W,H,false);
  if(effects&&post.ao){post.on=true;post.setSize(W,H,ratio)}
  else post.off();
  sceneChange();
}
function size(){
  if(W>480&&stage.clientWidth<=480){showLab=false;$('labs').checked=false}
  if(W!==stage.clientWidth)LB.forEach(l=>l.w=0);
  const resized=W!==stage.clientWidth||H!==stage.clientHeight||screenDpr!==devicePixelRatio;
  screenDpr=devicePixelRatio;
  W=Math.max(1,stage.clientWidth);H=Math.max(1,stage.clientHeight);
  cam.aspect=W/H;cam.updateProjectionMatrix();air.setScale(H*.9);leads.setAttribute('viewBox',`0 0 ${W} ${H}`);
  const cr=carEl.getBoundingClientRect(),sr=stage.getBoundingClientRect();carRes=cr.height&&cr.top>sr.top&&cr.bottom<=sr.bottom+1?sr.bottom-cr.top+8:0;
  if(resized)applyQuality();else invalidate();
  sizeP();fitBox();
}
desktop.addEventListener?.('change',invalidate);
const ro=new ResizeObserver(size);ro.observe(stage);ro.observe(carEl);
graphics.onchange=()=>{
  perf.select(graphics.value);
  try{localStorage.setItem('fb20-graphics',perf.mode)}catch{}
  applyQuality();
};
if('IntersectionObserver' in window){
  new IntersectionObserver(entries=>{
    onScreen=entries[entries.length-1].isIntersecting;
    if(onScreen)sceneChange();
    else renderState.textContent='Offscreen';
  }).observe(stage);
  // Phones place the locator below the pedals. It can be visible while
  // the main WebGL stage is off screen and no longer being rendered.
  new IntersectionObserver(entries=>{
    locatorVisible=entries[entries.length-1].isIntersecting;
    if(locatorVisible)invalidate();
  }).observe(carEl);
  // Phones often show the engine while the trace and parts list are several
  // screens away. Refresh their current state just before they scroll in.
  const panels=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(entry.target.id==='pc')graphVisible=entry.isIntersecting;
      else listVisible=entry.isIntersecting;
      if(entry.isIntersecting)invalidate();
    }
  },{rootMargin:'96px'});
  panels.observe($('pc'));panels.observe($('list'));
}

/* ---------- selected cylinder pressure, synchronized to its own firing TDC ---------- */
const pcv=$('pc'),pcx=pcv.getContext('2d');let pW=1,pH=1;
function sizeP(){const r=devicePixelRatio||1;pW=pcv.clientWidth;pH=pcv.clientHeight;pcv.width=Math.max(1,Math.round(pW*r));pcv.height=Math.max(1,Math.round(pH*r));pcx.setTransform(r,0,0,r,0,0)}
const trace=FBCycle.create(),PC=trace.p;
let pk=0,pkAt=0,imep=0,pMax=20,pBurn=false;
function pCompute(){
  const curve=trace.compute(S);
  pk=curve.peak;pkAt=curve.peakAt;imep=curve.imep;pBurn=curve.burn;
  lastCycleBurn=S.burn;lastCycleStop=curve.stopped;
  pMax=pk<=20?20:Math.ceil(pk/20)*20;
  const el=$('pPk');
  el.textContent=curve.stopped?(service?'Service':'Off'):pBurn?'Peak '+pk.toFixed(0):'No burn · '+pk.toFixed(0);
  el.title=curve.stopped?'No live pressure':('Peak '+pk.toFixed(1)+' bar at '+Math.abs(pkAt)+'° '+(pkAt>=0?'after':'before')+' TDC · IMEP '+imep.toFixed(1)+' bar');
}
function pDraw(a1){
  if(!tColor)tColor={ink:getComputedStyle(pcv).color,mute:getComputedStyle($('pPk')).color};
  const c=pcx,L=34,Rr=8,Tp=16,B=16,w=pW-L-Rr,h=pH-Tp-B,X=t=>L+(t+360)/720*w,Y=p=>Tp+(1-p/pMax)*h;
  c.clearRect(0,0,pW,pH);c.font='13px "IBM Plex Mono", ui-monospace, monospace';c.textBaseline='middle';
  c.strokeStyle=tColor.mute;c.globalAlpha=.35;c.lineWidth=1;c.setLineDash([2,3]);c.beginPath();
  for(const t of[-360,-180,0,180,360]){c.moveTo(Math.round(X(t))+.5,Tp);c.lineTo(Math.round(X(t))+.5,Tp+h)}
  c.moveTo(L,Math.round(Y(pMax/2))+.5);c.lineTo(L+w,Math.round(Y(pMax/2))+.5);c.stroke();c.setLineDash([]);c.globalAlpha=1;
  c.beginPath();c.moveTo(L,Tp+h+.5);c.lineTo(L+w,Tp+h+.5);c.stroke();
  c.fillStyle=tColor.mute;c.textAlign='right';c.fillText(pMax,L-6,Tp+4);c.fillText(pMax/2,L-6,Y(pMax/2));c.fillText('0',L-6,Tp+h);
  c.textAlign='center';const nm=['Intake','Compression','Power','Exhaust'];
  if(w>360)for(let q=0;q<4;q++)c.fillText(nm[q],X(-270+q*180),Tp-8);
  for(const [t,s] of [[-360,'TDC'],[-180,'BDC'],[0,'TDC'],[180,'BDC'],[360,'TDC']]){c.textAlign=t===-360?'left':t===360?'right':'center';c.fillText(s,X(t),pH-7)}
  if(lastCycleStop){
    c.fillStyle=tColor.mute;c.textAlign='center';
    c.fillText(service?'Ignition off':'Engine stopped',X(0),Tp+h*.42);
    return;
  }
  c.beginPath();for(let i=0;i<=720;i+=2){const x=X(i-360),y=Y(Math.min(PC[i],pMax));i?c.lineTo(x,y):c.moveTo(x,y)}
  if(pBurn){c.save();c.lineTo(X(360),Tp+h);c.lineTo(X(-360),Tp+h);c.closePath();c.fillStyle='rgba(255,79,31,.10)';c.fill();c.restore();
    c.beginPath();for(let i=0;i<=720;i+=2){const x=X(i-360),y=Y(Math.min(PC[i],pMax));i?c.lineTo(x,y):c.moveTo(x,y)}}
  c.strokeStyle=pBurn?'#ff4f1f':tColor.ink;c.lineWidth=1.6;if(!pBurn)c.setLineDash([5,4]);c.stroke();c.setLineDash([]);
  const t1=a1<360?a1:a1-720,i1=clamp(Math.round(t1+360),0,720),cx=X(t1),cy=Y(Math.min(PC[i1],pMax));
  c.strokeStyle=tColor.ink;c.globalAlpha=.55;c.lineWidth=1;c.beginPath();c.moveTo(cx,Tp);c.lineTo(cx,Tp+h);c.stroke();c.globalAlpha=1;
  c.fillStyle='#ff4f1f';c.beginPath();c.arc(cx,cy,4,0,TAU);c.fill();
}

/* ---------- labels with leader lines ---------- */
const v3=new T.Vector3(),cs=new T.Vector3();
function scr(v){v3.copy(v).project(cam);return v3.z<1&&v3.z>-1?[(v3.x+1)/2*W,(1-v3.y)/2*H]:null}
function anchorOf(p){return v3.copy(p.anchor).add(p.g.position).setX(p.anchor.x+p.g.position.x+p.h[p.anchorKey].position.x).applyMatrix4(ENG.matrix)}
function setLead(g,a,b){const l=g.firstChild,c=g.lastChild;l.setAttribute('x1',a[0]);l.setAttribute('y1',a[1]);l.setAttribute('x2',b[0]);l.setAttribute('y2',b[1]);c.setAttribute('cx',a[0]);c.setAttribute('cy',a[1])}
let hadLabels=true;
function labels(){
  const visible=!!(showLab||sel||section.active);
  if(!visible&&!hadLabels)return;
  hadLabels=visible;
  section.leaders($('cutLabels'),cam,W,H,showLab&&!sel&&cv.z>.8);
  if(section.active)return;
  /* callouts in two columns either side of the engine, each column sorted by height so leaders never cross */
  const c=scr(cs.copy(fit.c))||[W/2,H/2],rpx=fit.r/(camDist*Math.tan(cam.fov*D/2))*H/2*.98,cols=[[],[]];
  for(const L of LB){
    let p=null;
    if(showLab&&(!iso||iso===L.k)){const pref=P[ANCH[L.k]];p=pref&&pref.op>.3?pref:parts.find(q=>q.asm===L.k&&q.op>.3)}
    const a=p&&scr(anchorOf(p));
    if(!a){L.el.hidden=true;L.g.style.display='none';continue}
    L.el.hidden=false;L.g.style.display='';
    if(!L.w){L.w=L.el.offsetWidth;L.h=L.el.offsetHeight}
    cols[a[0]<c[0]?0:1].push({L,a,y:a[1]});
  }
  cols.forEach((col,side)=>{
    if(!col.length)return;
    col.sort((p,q)=>p.y-q.y);
    const gap=8,top=H>420?96:70,bot=H-12-(side?28:carRes);
    for(let i=1;i<col.length;i++)col[i].y=Math.max(col[i].y,col[i-1].y+(col[i-1].L.h+col[i].L.h)/2+gap);
    const over=col[col.length-1].y+col[col.length-1].L.h/2-bot;if(over>0)col.forEach(o=>o.y-=over);
    for(let i=0;i<col.length;i++)col[i].y=Math.max(col[i].y,i?col[i-1].y+(col[i-1].L.h+col[i].L.h)/2+gap:top+col[i].L.h/2);
    for(const o of col){
      const w=o.L.w,edge=side?Math.min(c[0]+rpx,W-w-14):Math.max(c[0]-rpx,w+14),x=side?edge+w/2:edge-w/2;
      o.L.el.style.transform=`translate(${Math.round(x)}px,${Math.round(o.y)}px) translate(-50%,-50%)`;
      setLead(o.L.g,o.a,[edge,o.y+o.L.h/2-.5]);
    }
  });
  const p=P[sel];
  if(p&&p.op>.04){const a=scr(anchorOf(p));
    if(a){selLab.hidden=false;selLead.style.display='';
      const w=selLab.offsetWidth,y=clamp(a[1]-56,40,H-20),x=clamp(a[0]+30,w/2+6,W-w/2-6);
      selLab.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-50%)`;setLead(selLead,a,[clamp(a[0],x-w/2,x+w/2),y+11]);return}}
  selLab.hidden=true;selLead.style.display='none';
}

/* ---------- live subsystem readouts (model-derived, approximate) ---------- */
const airGs=()=>S.thermal.air;
const oilBar=()=>S.thermal.oilBar;
const firing=()=>currentSpark||'–';
function sv(id){
  const r=S.rpm,on=r>30,lit=S.burn&&on;
  if((id==='rockR'||id==='rockL')&&(!service||eT<=4)){
    const items=A.valves[id==='rockR'?1:-1].items;
    const swing=Math.max(...items.map(i=>i.rockAngle))/D;
    return [swing.toFixed(1)+'° swing',swing>.01];
  }
  if(service){
    if(id!=='crank'&&eT>0&&eT>P[id].layer-1)return ['removed',0];
    if(id==='crank'||id==='fly')return [Math.round(ang[1])+'° crank',1];
    if(id==='valL'||id==='valR'){
      const b=id==='valR'?1:-1;
      return [(Math.max(...A.valves[b].items.map(it=>it.lift))*10).toFixed(1)+' mm lift',1]
    }
    return ['stopped',0];
  }
  switch(id){
    case 'crank':case 'fly':case 'damper':case 'csprk':return on?[fmt(r)+' rpm',1]:['stopped',0];
    case 'rods':return on?[Math.round(ang[1])+'° crank',1]:['stopped',0];
    case 'pistons':return on?[(r*.003).toFixed(1)+' m/s mean',1]:['stopped',0];
    case 'camL':case 'camR':return on?[fmt(r/2)+' rpm',1]:['stopped',0];
    case 'valL':case 'valR':{const n=id==='valR'?[1,3]:[2,4],l=Math.max(...n.map(k=>Math.max(lifts[k].in,lifts[k].ex)))*9;return on?['lift '+l.toFixed(1)+' mm',1]:['at rest',0]}
    case 'chains':return on?[(M.chainSpeed(r)).toFixed(1)+' m/s',1]:['stopped',0];
    case 'guides':return on?['≈ '+oilBar(r).toFixed(1)+' bar oil',1]:['no oil feed',0];
    case 'belt':return on?[(M.beltSpeed(r)).toFixed(1)+' m/s',1]:['stopped',0];
    case 'alt':return on?[fmt(r*A.alt.ratio)+' rpm',1]:['stopped',0];
    case 'pump':return on?[fmt(r*A.pump.ratio)+' rpm',1]:['stopped',0];
    case 'ac':return ['clutch open',0];
    case 'starter':return S.st==='crank'?['engaged',1]:['disengaged',0];
    case 'plenum':return [Math.round(S.map)+' kPa',S.st!=='off'?1:0];
    case 'throttle':return [Math.round(S.plate*100)+'% open',S.plate>.01?1:0];
    case 'runners':return on?['≈ '+airGs().toFixed(1)+' g/s air',1]:['no flow',0];
    case 'inj':return S.thermal.feed>0&&r>0?['≈ '+(S.thermal.feed/(r/30)/3.2*1000+.6).toFixed(1)+' ms pulse',1]:[S.st==='run'?'fuel cut':'off',0];
    case 'loom':return [S.st==='run'?'≈ 14.1 V':S.st==='crank'?'≈ 10.5 V':'≈ 12.5 V',S.st!=='off'?1:0];
    case 'plugs':return lit?['last cyl '+firing(),1]:['–',0];
    case 'coils':return lit?['last coil '+firing(),1]:['–',0];
    case 'headers':case 'coll':return on?['≈ '+(airGs()+S.thermal.feed).toFixed(1)+' g/s gas',1]:['no flow',0];
    case 'filter':return on?['≈ '+oilBar(r).toFixed(1)+' bar',1]:['0 bar',0];
    case 'pan':return [S.thermal.oil.toFixed(1)+' °C oil',on];
    case 'dip':return ['level ok',0];
    case 'hoses':return [S.thermal.coolant.toFixed(1)+' °C coolant',on];
    case 'radiator':return [hoses?'fitted':'hidden',0];
    case 'heatShields':return [shield?'fitted':'hidden',0];
    case 'oilSwitch':return [on&&oilBar(r)>.35?'open':'closed',0];
    case 'fillCap':return ['sealed',0];
    case 'ocv':return [on?'AVCS':'at rest',on];
    default:return ['fixed',0];
  }
}

/* ---------- frame ---------- */
const lifts={};CY.forEach(c=>{lifts[c.n]={in:0,ex:0}});
const dN=$('dN'),dV=$('dV'),dT=$('dT'),mN=$('mN'),mF=$('mF'),pP=$('pP'),pS=$('pS'),ring=$('ring');
let camDist=100,last=0,lastUI=0,lastSV=0,lastPC=0,lastPD=0,first=true,stShown='';
let lastGauges=-Infinity,lastSpin=0,framesDrawn=0,frameStart=0,frameCount=0;
let prevPose=NaN,prevTear=NaN,prevRoll=0,prevPitch=0,prevAngle=NaN,prevVeil=false;
// Schedule new frames for input only. Hover and drag invalidate the scene
// themselves so casual pointer movement over the dashboard costs no 3D work.
for(const name of ['pointerdown','pointerup','pointercancel','lostpointercapture','click','input','change','keydown','keyup','blur']){
  addEventListener(name,ev=>{
    if(ev.target===canvas||name==='input'&&(ev.target===tearEl||ev.target.id==='hold'))return;
    clock.flush();
    sceneChange();
  },{capture:true,passive:true});
}
// The stage observer handles actual layout changes. A viewport-height
// change alone (mobile browser chrome) needn't reallocate every target.
addEventListener('resize',()=>{if(screenDpr!==devicePixelRatio)size()});
addEventListener('pageshow',sceneChange);
canvas.addEventListener('webglcontextrestored',sceneChange);
function loop(now,waking){
  if(document.hidden){last=0;return false}
  if(waking)finishSoak(now);
  const t=now/1000,raw=last?Math.max(0,t-last):0,dt=Math.min(.05,raw);last=t;
  if(waking||!onScreen){frameStart=now;frameCount=0}
  const follow=orbit.step(now,raw);
  const scrub=scrubFrame;scrubFrame=false;
  const previous=motionAngle();
  if(!paused){
    visualTime+=raw;
    if(service){
      if(handPlay)stepHand(raw*90);
    }else{
      // Slow draws no longer gate the sound queue. Fill a missed timer
      // beat on busy browsers, using the same clock as the timer.
      if(clock.running)clock.flush(10);
      else advance(raw,now);
      th=(slow?previous+pendingTurn/40:S.angle)*D;
      pendingTurn=0;
    }
  }
  const stationary=paused||(service?!handPlay:S.st==='off'&&S.rpm===0&&quiet&&!roadChanged&&!S.rolling()&&Math.abs(S.thS-S.thr)<.0001&&Math.abs(S.roll)<1e-7&&Math.abs(S.pitch)<1e-7);
  // A short inspection gesture shouldn't switch shader sets or resize
  // the framebuffer mid-drag. Keep adapting during live engine motion.
  const cameraOnly=follow&&stationary&&!dirty&&!scrub&&e===eT;
  if(onScreen&&!waking&&!cameraOnly&&perf.observe(raw))applyQuality();
  const changed=dirty;dirty=false;
  if(!cameraOnly&&(changed||waking||now-lastGauges>=16||stShown==='crank'&&S.st!=='crank')){
    lastGauges=now;fastGauges(now);
  }
  const moving=e!==eT;
  if(moving){
    e+=(eT-e)*(1-Math.exp(-dt*3.2));if(Math.abs(eT-e)<.001)e=eT;
  }
  // Fix the engine in its rest frame for inspection. On the road it
  // responds to both crank reaction and longitudinal chassis acceleration.
  const fixed=reduce||section.active||iso||service||slow||xray;
  const response=fixed?0:1-.55*clamp(e,0,1);
  const roll=response*FBPerformance.mountRoll(S),pitch=response*S.pitch*1.5;
  if(roll!==prevRoll||pitch!==prevPitch){
    ENG.rotation.set(pitch,0,roll);
    ENG.updateMatrix();
    FBLook.fieldLevel.value.setFromMatrix4(ENG.matrix).transpose();
  }
  // Keep the real crank and ECU clock running even when no image is due.
  const veil=airOn&&S.rpm>30;
  const layoutChanged=changed||prevTear!==e||prevVeil!==veil;
  const poseChanged=layoutChanged||prevAngle!==th||roll!==prevRoll||pitch!==prevPitch||
    prevPose!==S.plate||A.starter.engagement>0||S.st==='crank';
  if(poseChanged){
    prevTear=e;prevAngle=th;prevRoll=roll;prevPitch=pitch;prevPose=S.plate;
    shadowDirty=true;
    if(layoutChanged){layout();prevVeil=veil}
    ang=M.update(th,{avcs:S.avcs,exAvcs:S.exAvcs,thr:S.plate,st:S.st,rpm:S.rpm,time:visualTime,
    service,tear:eT,camGap:Math.abs(P.camR.h['1'].position.x-P.valR.h['1'].position.x),crank:S.st==='crank'});
  }
  const ev=FBSim.valveEvents(S),visual=motionAngle();
  for(const c of CY){
    lifts[c.n].in=M.lift(ang[c.n],ev.inO,ev.inD)/.9;
    lifts[c.n].ex=M.lift(ang[c.n],ev.exO,ev.exD)/.9;
  }
  const flow=airOn&&!catalystView&&(section.active||!service)&&e<.05&&(!iso||iso==='ind'||iso==='exh');
  air.points.visible=flow;
  if(flow&&!section.active&&S.st==='off'&&S.rpm===0&&quiet){
    air.clear();
  }else if(flow&&section.active){
    air.sectionFlow(section.n,ang[section.n],lifts);
  }else if(flow&&!paused){
    // The valves can complete several strokes between renders. Integrate
    // their opening across the swept angle so no cylinder is starved by aliasing.
    const sweep=Math.max(0,visual-previous);
    const samples=clamp(Math.ceil(sweep/25),1,144);
    for(const c of CY){
      const v=lifts[c.n];
      let intake=0,exhaust=0;
      for(let i=0;i<samples;i++){
        const a=ang[c.n]-sweep*(i+.5)/samples;
        intake+=M.lift(a,ev.inO,ev.inD);exhaust+=M.lift(a,ev.exO,ev.exD);
      }
      v.meanIn=intake/(samples*.9);v.meanEx=exhaust/(samples*.9);
    }
    air.step(Math.min(raw,.25),{rpm:S.rpm,load:S.load,slow,iso,small:low,running:S.rpm>30,burn:S.burn},lifts);
  }
  if(!S.burn){
    currentSpark=0;sparkAt.fill(-Infinity);sparkUntil.fill(0);
  }else if(!paused&&slow){
    currentSpark=FBCycle.inspectionSpark(visual,S.adv,sparkAt);
  }
  for(const c of CY){
    const m=A.tips[c.n],age=visual-sparkAt[c.n];
    const on=S.burn&&(slow?age>=0&&age<8:S.time<sparkUntil[c.n]);
    if(on){m.emissive.setHex(0xffb030);m.emissiveIntensity=1.6;m.userData.f=1}
    else if(m.userData.f){m.userData.f=0;const k=sel==='plugs'?.3:hov==='plugs'?.16:0;m.emissive.setHex(k?0xff4f1f:0);m.emissiveIntensity=k}
  }
  const exposed=reduce?0:ease(clamp((e-6.8)/.8,0,1));
  flame.step(visual,sparkAt,S,(section.active||xray||exposed>0)&&!service&&!iso,section.c,exposed);
  if(eT&&!service)for(const cell of fireCells){
    const lit=!reduce&&currentSpark===+cell.textContent;
    if(cell.classList.contains('firing')!==lit)cell.classList.toggle('firing',lit);
  }
  const oldYaw=cv.y,oldPitch=cv.p;
  if(turn&&!section.active&&iso!=='exh'&&!reduce&&now-lastIn>3000&&!orbit.held){ct.y+=dt*.14;cv.y+=dt*.14}
  const rotate=follow||1-Math.exp(-dt*8),zoom=follow||1-Math.exp(-dt*10);
  cv.y+=(ct.y-cv.y)*rotate;cv.p+=(ct.p-cv.p)*rotate;cv.z+=(ct.z-cv.z)*zoom;
  const mini=!desktop.matches&&(!showLab||expanded),host=mini?stage:rail;
  if(carEl.parentElement!==host)host.append(carEl);
  const hideCar=!desktop.matches&&!!(section.active||iso||sel||service||cv.z<.91||xray||(mini&&S.st==='off'));
  if(carEl.hidden!==hideCar)carEl.hidden=hideCar;
  if(layoutChanged||moving||oldYaw!==cv.y||oldPitch!==cv.p)fitBox();
  // Fit the displayed orientation. A second eased centre/radius would
  // keep the camera drifting long after a finger has stopped moving.
  const kf=scrub||reduce||follow?1:1-Math.exp(-dt*3);
  if(follow)cv.t.sub(fit.c).add(fitT.c);
  fit.c.lerp(fitT.c,kf);fit.r+=(fitT.r-fit.r)*kf;fit.y+=(fitT.y-fit.y)*kf;
  FL.group.position.y=fit.y;
  cv.t.lerp(v3.copy(fit.c).add(ct.pan),scrub||reduce?1:zoom);
  const vf=cam.fov*D/2,hf=Math.atan(Math.tan(vf)*cam.aspect),dist=fit.r/Math.sin(Math.min(vf,hf))*.86*cv.z;camDist=dist;
  cam.position.set(cv.t.x+dist*Math.cos(cv.p)*Math.sin(cv.y),cv.t.y+dist*Math.sin(cv.p),cv.t.z+dist*Math.cos(cv.p)*Math.cos(cv.y));
  FL.group.visible=!section.active&&iso!=='exh'&&cam.position.y>FL.group.position.y+.3;
  cam.up.set(0,1,0);cam.lookAt(cv.t);cam.updateMatrixWorld();
  // Sleep between pointer moves to avoid alternating shading on slow drags.
  // Release wakes a full-quality draw. Keyboard input gets one automatically.
  const dragging=tearPointer!==null;
  const preview=(dragging||scrub)&&onScreen&&post.on&&perf.mode==='auto';
  const wouldRest=stationary&&(follow===0||follow===1)&&(dragging||!preview)&&!(turn&&!reduce&&!section.active&&iso!=='exh')&&
    e===eT&&Math.abs(cv.y-ct.y)<.0001&&Math.abs(cv.p-ct.p)<.0001&&Math.abs(cv.z-ct.z)<.0001&&
    Math.abs(fit.r-fitT.r)<.002&&fit.c.distanceToSquared(fitT.c)<.000004&&Math.abs(fit.y-fitT.y)<.002&&
    cv.t.distanceToSquared(v3.copy(fit.c).add(ct.pan))<.000004&&
    Math.abs(pv-throttleInput())<.001;
  if(!cameraOnly&&!hideCar&&locatorVisible&&(waking||changed||wouldRest||now-lastLocator>=32)){
    vehicleLocator();
    lastLocator=now;
  }
  if(onScreen&&perf.due(now,waking||changed||wouldRest)){
    // Upload internal meshes with the initial draw. Otherwise the first
    // slider event has to allocate hundreds of buffers and link shaders.
    if(detail.update({inspect:!!(first||section.active||catalystView||iso||xray||airOn||sel||e>0||eT>0||service||force),
       zoom:cv.z,eyeDistance:small?cam.position.length():undefined,pixelsPerUnit:H/(2*Math.tan(vf)*Math.max(1,dist-54))}))shadowDirty=true;
    if(first&&small&&!force)primeFades();
    ren.info.reset();
    if(shadowDirty&&ren.shadowMap.enabled)ren.shadowMap.needsUpdate=true;
    shadowDirty=false;
    // Post processing uses a normal override that ignores per-part cut planes.
    FBLook.fieldWeight.value=iso||section.active||xray?0:Math.max(0,1-4*e)*(post.on?.79:1);
    if(section.active||catalystView)ren.render(scene,cam);else post.render(preview);
    if(first){first=false;msg.hidden=true}
    framesDrawn++;frameCount++;
    if(now-frameStart>=1000){
      renderState.textContent=Math.round(1000*frameCount/(now-frameStart))+' fps';
      frameStart=now;frameCount=0;
    }
    labels();
  }

  /* pedal follows the throttle with a little spring */
  const pt=throttleInput();pv+=(pt-pv)*(reduce?1:1-Math.exp(-dt*32));
  if(Math.abs(pv-(pP.v??-1))>.002){pP.v=pv;const k=1-.16*pv;pP.setAttribute('transform',`matrix(1 0 0 ${k.toFixed(4)} 0 ${(160*(1-k)).toFixed(2)})`);pS.setAttribute('opacity',(pv*.9).toFixed(3))}

  if(!cameraOnly||wouldRest){
    const refresh=changed||(wouldRest&&!scrub&&!dragging);
    if(refresh||now-lastUI>80||service&&handPlay||stShown==='crank'&&S.st!=='crank'){lastUI=now;ui(now)}
    if(instruments.open&&!paused&&!service)instruments.drawVapor(now);
    if(listVisible&&(refresh||now-lastSV>250)){lastSV=now;for(const p of parts){const [txt,on]=sv(p.id),el=svEl[p.id];if(el.textContent!==txt)el.textContent=txt;el.classList.toggle('on',!!on)}}
    if(graphVisible){
      if(refresh||now-lastPC>75||S.burn!==lastCycleBurn||(S.st==='off'&&S.rpm<1)!==lastCycleStop){lastPC=now;pCompute();lastPD=-Infinity}
      if(refresh||now-lastPD>40){lastPD=now;pDraw(ang[section.n])}
    }
  }
  if(wouldRest){
    if(lastGauges!==now)fastGauges(now);
    if(!paused&&!service)sleepAt=now;
    last=0;
    if(onScreen)renderState.textContent='Still';
  }
  return !wouldRest;
}
function updateStarter(now){
  const r=S.rpm;
  const st=service?'service':S.st==='off'&&r>5?'stopping':S.st;
  if(st!==stShown){
    stShown=st;stB.classList.toggle('run',st==='run');stB.classList.toggle('crank',st==='crank');
    if(st!=='run')releaseRev();
    // The mobile locator hides immediately on stop, before its next visible draw.
    if(service||S.st==='off')vehicle.draw(S,paused,service,isDark());
    liveRev.disabled=paused||st!=='run';
    liveStart.disabled=stB.disabled=service||st==='stopping';
    liveStart.textContent=st==='run'?'Stop':st==='crank'?'Cranking…':st==='stopping'?'Stopping…':'Hold start';
    stB.setAttribute('aria-label',service?'Engine locked in service mode':st==='stopping'?'Engine stopping':st==='run'?'Stop engine':st==='crank'?'Cranking':'Start engine: press and hold to crank');
    $('stT').textContent=service?'Locked':st==='stopping'?'Stopping…':st==='run'?'Stop engine':st==='crank'?'Cranking…':'Start engine';
  }
  ring.style.transform='scaleX('+(st==='crank'?S.thermal.startProgress:0).toFixed(3)+')';
}
function starterHint(now,r){
  const st=stShown;
  if(now>flashT){const h=$('stHint');h.classList.remove('warn');
    if(service)h.textContent='Select Free rev or Dyno';
    else if(st==='run'){
      h.textContent=S.cut?'On the limiter':S.mode==='dyno'&&!S.thr?'Apply throttle':(S.stT<6?'Started in '+S.thermal.lastStart.toFixed(2)+' s':'Running · tap to stop');
    }else h.textContent=st==='crank'?'Cranking… keep holding':r>5?'Stopping…':'Press and hold to crank';
  }
}
function fastGauges(now){
  const r=S.rpm,v=r/1000;
  const rpm=fmt(Math.round(r/10)*10);
  if(dT.textContent!==rpm)$('liveRPM').textContent=$('vRpm').textContent=dT.textContent=rpm;
  dN.setAttribute('transform',`rotate(${DA(clamp(v,0,7)).toFixed(2)} 100 100)`);dV.style.strokeDasharray=`${clamp(v/7,0,1).toFixed(4)} 1`;
  driver.tach();
  updateStarter(now);
}
function ui(now){
  instruments.update(now,paused,service);
  driver.update(now,paused);
  starterHint(now,S.rpm);
  const target=String(Math.round(S.thermal.idleTarget/10)*10);
  if(idleReadout.textContent!==target)idleReadout.textContent=target;
  const r=S.rpm;
  const g=(S.map-101.3)/100,gs=(g<-.005?'−':'')+Math.abs(g).toFixed(2);
  $('vMap').textContent=gs;$('vMg').textContent=gs;$('vPlate').textContent=Math.round(S.plate*100)+'%';
  const mx=MX(clamp(g,-1,0));mN.setAttribute('transform',`translate(${mx.toFixed(1)} 0)`);mF.setAttribute('x',mx.toFixed(1));mF.setAttribute('width',(MX(0)-mx).toFixed(1));
  $('vPs').textContent=Math.round(S.ps);$('vKw').textContent=Math.round(S.kw);
  $('topNm').textContent=$('vNm').textContent=Math.round(S.nm);
  $('brakeValue').textContent=Math.round(S.brakeNm*r*Math.PI/30000)+' kW';
  $('vLoad').textContent=Math.round(S.st==='run'?S.load*100:0);$('vKpa').textContent=Math.round(S.map);
  $('vAdv').textContent=S.burn?Math.round(S.adv)+'°':'off';
  const intake=Math.round(S.avcs*2),exhaust=Math.round(S.exAvcs*2);
  $('vAv').textContent=(intake?'+':'')+intake+'°';$('vEx').textContent=(exhaust?'−':'')+exhaust+'°';
  const s=service?(handPlay?'Turning':'Service'):paused?'Paused':S.st==='off'?(S.drive.stalled?'Stalled':!S.parked()?'Coasting':r>5?'Stopping':'Off'):S.st==='crank'?'Cranking':S.cut?'Limiter':S.fcut?'Fuel cut':r<S.thermal.idleTarget+250&&S.thS<.02?(S.thermal.idleTarget>850?'Fast idle':'Idle'):S.mode==='dyno'&&S.brakeNm>.1?'On brake':'Running';
  $('vSt').textContent=s;$('vSt').classList.toggle('lim',S.cut||S.drive.stalled);
  $('vRev').textContent=fmt(Math.floor(engineRevs));
  for(const c of CY){
    const e2=$('cy'+c.n),i=Math.floor(ang[c.n]/180);
    e2.classList.toggle('pw',i===0&&S.burn);
    e2.querySelector('.st').textContent=service&&eT>4?'–':[S.burn?'PWR':'EXP','EXH','INT','CMP'][i];
    e2.querySelector('.br i').style.width=(service&&eT>4?0:(ang[c.n]%180)/180*100).toFixed(1)+'%';
  }
  const a1=ang[section.n],i1=Math.floor(a1/180),t1=a1<360?a1:a1-720;
  $('sk1').textContent=service&&eT>4?'Detached':i1===0&&!S.burn?'Expansion':STROKE[i1];
  $('sk2').textContent=String(Math.round(a1)%720).padStart(3,'0')+'° / 720°';
  if(section.active){
    const valves=A.valves[section.c.b].items;
    const intakeValve=valves.find(v=>v.c===section.c&&v.s>0);
    const exhaustValve=valves.find(v=>v.c===section.c&&v.s<0);
    $('cutStroke').textContent=$('sk1').textContent+' · '+(Math.round(a1)%720)+'°';
    $('cutMotion').textContent=section.focus==='rocker'?(intakeValve.rockAngle/D).toFixed(1)+'° swing':
      service?'Hand crank':paused?'Paused':slow?'1/40 speed':'';
    $('cutIn').textContent=(intakeValve.lift*10).toFixed(2);
    $('cutEx').textContent=(exhaustValve.lift*10).toFixed(2);
  }
  $('sk3').textContent=service?'Manual · ignition off':r>5||S.st!=='off'?Math.abs(Math.round(t1))+'° '+(t1>=0?'after':'before')+' firing TDC':'Engine stopped';
  $('sndHint').hidden=FBSound.started||S.st==='off'||!sndOn;
  mixStatus();
  const cy=$('cyc');cy.hidden=!slow&&!service;
  if(service)cy.textContent='Service · '+(handPlay?'Rotating':'Hand crank')+' · '+Math.round(a1)+'° of 720°';
  else if(slow)cy.textContent='1/40 view · '+(audible()?'live audio':'muted')+' · '+Math.round(a1)+'° of 720°';
}

/* ---------- boot ---------- */

$('labs').checked=showLab;$('air').checked=airOn;$('turn').checked=turn;
setTear(0);setHold(0);targetRPM(4200);
size();layout();fitBox();fit.c.copy(fitT.c);fit.r=fitT.r;fit.y=fitT.y;cv.t.copy(fit.c);
function wallClock(){
  if(document.hidden)return;
  const now=performance.now();
  if(sleepAt){
    finishSoak(now);sleepAt=now;
    instruments.update(now,paused,service);driver.update(now,paused);
  }
  const sec=Math.floor(now/1000);
  $('vTime').textContent=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');
}
wallClock();setInterval(wallClock,1000);
paint();pCompute();fastGauges(performance.now());ui(performance.now());frames.hide(document.hidden);
window.__fb={S,M,ren,post,parts,P,air,memory,perf,redraw:sceneChange,get framesDrawn(){return framesDrawn},get resting(){return frames.resting},get e(){return e},setTear,select,setIso,view,cam,info:()=>ren.info.render,low:()=>low,setHold,setPause,pk:()=>({pk,pkAt,imep,pMax}),
  snap:()=>{sceneChange();e=eT;layout();fitBox();fit.c.copy(fitT.c);fit.r=fitT.r;fit.y=fitT.y;cv.t.copy(fit.c).add(ct.pan)},
  setCam:(y,p,z,px,py,pz)=>{orbit.cancel();invalidate();ct.y=cv.y=y;ct.p=cv.p=p;ct.z=cv.z=z||1;ct.pan.set(px||0,py||0,pz||0);lastIn=performance.now()+1e9}};
}
};
