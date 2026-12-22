/* Manually picked centers, in pixels in the original three reference photos.
   Fit a single perspective camera per photo using only the registration row.
   The measurements below that row do not take part in camera fitting.
   No image files or online resources are required to repeat this check. */
'use strict';
const path=require('node:path');
const args=require.main===module?process.argv.slice(2):[];
const folder=args.find(a=>a!=='--mobile');
const root=folder?path.resolve(folder):path.join(__dirname,'..');
if(args.includes('--mobile'))global.FBK_DETAIL=.55;
global.window=global;
require(root+'/vendor/three-r186.min.js');
for(const f of ['kit','look','sim','heads','exhaust','model'])require(root+'/js/'+f+'.js');
FBLook.castMark=()=>FBLook.material('cast');
const refs=[
 {name:'Top',width:850, start:[0,1.52,0,10.7,500,430,1/188],
  fit:{cap:[145,225],map:[502,467],alternatorBody:[604,274],elbowL:[221,386],elbowR:[780,475],beltAC:[351,205]},
  check:{filterTop:[221,224],positive:[575,326],beltAlt:[619,218],tenBody:[473,277],
    topFL:[443,376],topFR:[561,376],topRL:[443,508],topRR:[561,508],
    elbowLR:[217,503],elbowRF:[782,355],dip:[742,268],hoseTop:[432,173]}},
 {name:'Front',width:840,start:[3.14,.24,-.04,9.8,502,518,1/190],
  fit:{crank:[508,575],alt:[400,392],ac:[658,402],rightIn:[165,530],leftIn:[839,500],map:[502,210]},
  check:{idler:[613,510],tensioner:[539,448],pump:[656,679],rightEx:[179,624],leftEx:[831,592],
    cap:[864,380],filterTop:[783,361],positive:[434,278],dip:[259,348],
    hoseTop:[578,434],hoseBottom:[821,780],switch:[747,500],acSocket:[714,321]}},
 {name:'Oblique',width:765,start:[3.98,.13,.1,10,433,399,1/116],
  fit:{crank:[288,422],alt:[227,238],ac:[368,244],rightIn:[137,343],leftIn:[554,382],coil4:[758,386]},
  check:{idler:[355,366],tensioner:[309,292],pump:[393,574],rightEx:[145,417],leftEx:[559,515],
    cap:[566,224],filterTop:[489,202],dip:[184,184],switch:[465,352],
    coil2:[706,400],plug:[825,289],coolantReturn:[539,629]}}
];
function coordinates({A,P,HX,CAMY,CY}){
  function center(id,key,where=()=>true){
    const box=new THREE.Box3(),v=new THREE.Vector3();
    for(const m of P[id]?.meshes||[]){
      if(m.material.name!==key)continue;
      const pos=m.geometry.attributes.position;
      for(let i=0;i<pos.count;i++){
        v.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld);
        if(where(v))box.expandByPoint(v);
      }
    }
    return box.isEmpty()?null:box.getCenter(v).toArray();
  }
  const [crank,tensioner,alt,ac,pump,idler]=A.belt.wheels;
  const wheel=(q,z=-23.25)=>[q.x,q.y,z];
  const points={};
  for(const [name,q] of Object.entries({crank,alt,ac,idler,pump,tensioner}))points[name]=wheel(q);
  // Historical builds predate this layout export. Their original mould
  // dimensions are retained for the comparison against Rev 10.
  const {halfWidth:h,roof,front,back}=A.plenumBounds || {halfWidth:5.32,roof:24.67,front:-6.14,back:6.42};
  const temp=q=>[q.x,q.y+q.r,-21.8];
  const mid=c=>A.paths.in[c].at(-4);
  const coil=n=>center('coils','satinPlastic',v=>v.x< -35&&Math.abs(v.z-CY.find(c=>c.n===n).z)<2.53&&Math.abs(v.y)<1.8);
  const neck=top=>center('radiator','seal',v=>top?v.y>0:v.y<0);
  return {...points,
    beltAC:temp(ac),beltAlt:temp(alt),alternatorBody:wheel(alt,-15),
    tenBody:center('belt','cast',v=>Math.hypot(v.x+1.9,v.y-16.45)<3.45&&v.z<=-10&&v.z>=-19.52),
    topFL:[-h,roof,front],topFR:[h,roof,front],topRL:[-h,roof,back],topRR:[h,roof,back],
    elbowL:mid(2),elbowR:mid(3),elbowLR:mid(4),elbowRF:mid(1),
    rightIn:[HX,CAMY,-21.65],rightEx:[HX,-CAMY,-21.65],leftIn:[-HX,CAMY,-21.65],leftEx:[-HX,-CAMY,-21.65],
    map:center('plenum','bluePlastic'),cap:center('fillCap','yellowPlastic'),
    filterTop:center('filter','enamel',v=>v.y>16.8),dip:center('dip','yellowPlastic',v=>v.y>15.5),
    positive:center('alt','redBoot'),hoseTop:neck(true),hoseBottom:neck(false),
    coil2:coil(2),coil4:coil(4),plug:center('coils','plugGrey',v=>v.z>14),
    switch:center('oilSwitch','plastic'),acSocket:center('ac','oxidized',v=>v.y>18),
    coolantReturn:center('hoses','mach',v=>v.y< -8&&v.x< -18)};
}
const {cos,sin,hypot}=Math;
function basis([x,y,z],yaw,pitch,k){
  const h=x*sin(yaw)+z*cos(yaw);
  return [x*cos(yaw)-z*sin(yaw),h*sin(pitch)-y*cos(pitch),1/(1-k*(h*cos(pitch)+y*sin(pitch)))];
}
function project(p,[yaw,pitch,roll,s,u,v,k,cy]){
  const [a,b,f]=basis(p,yaw,pitch,k);
  return [500+f*(s*(a*cos(roll)-b*sin(roll))+u-500),cy+f*(s*(a*sin(roll)+b*cos(roll))+v-cy)];
}
// For each camera pose solve the weighted, isotropic image similarity in closed
// form. No per-bank adjustment or nonuniform scaling. Optical center at frame center.
function register(ref,points){
  const cy=ref.name==='Oblique'?333.5:500;
  const test=([yaw,pitch,k])=>{
    const row=Object.entries(ref.fit).map(([id,[x,y]])=>{
      const [a,b,f]=basis(points[id],yaw,pitch,k);
      return [a,b,(x-500)/f,(y-cy)/f,f*f];
    });
    const weight=row.reduce((s,r)=>s+r[4],0);
    const [a0,b0,x0,y0]=[0,1,2,3].map(i=>row.reduce((s,r)=>s+r[i]*r[4],0)/weight);
    let c=0,d=0,n=0;
    for(const [a,b,x,y,w] of row){
      c+=w*((a-a0)*(x-x0)+(b-b0)*(y-y0));
      d+=w*((a-a0)*(y-y0)-(b-b0)*(x-x0));
      n+=w*((a-a0)**2+(b-b0)**2);
    }
    const roll=Math.atan2(d,c),s=hypot(c,d)/n;
    const q=[yaw,pitch,roll,s,x0-(a0*c-b0*d)/n+500,y0-(a0*d+b0*c)/n+cy,k,cy];
    const loss=Object.entries(ref.fit).reduce((e,[id,[x,y]])=>{
      const [a,b]=project(points[id],q);return e+(a-x)**2+(b-y)**2;
    },0);
    return {q,loss};
  };
  const [yaw,pitch]=ref.start;
  let best=test([yaw,pitch,1/180]);
  for(let j=0;j<=8;j++){
    const [y,p,,,u,v,k]=best.q;
    for(let i=-3;i<=3;i++)for(let l=-3;l<=3;l++)for(let m=-3;m<=3;m++){
      const yy=y+i*.086/2**j,pp=p+l*.085/2**j,kk=k+m*.002/2**j;
      if(kk<.001||kk>.014||Math.abs(yy-yaw)>.32||Math.abs(pp-pitch)>.30)continue;
      const attempt=test([yy,pp,kk]);
      if(attempt.loss<best.loss)best=attempt;
    }
  }
  return best.q;
}
module.exports={refs,coordinates,register,project};
if(require.main===module)(async()=>{
  const m=await FBModel.build();m.ENG.updateMatrixWorld(true);
  if(args.includes('--mobile')&&FBK.detail!==.55)throw Error('Missing mobile detail profile');
  console.log('Model detail',FBK.detail);
  const pins=coordinates(m);
  let total=0,pass=0;
  const errors=[];
  for(const ref of refs){
    const q=register(ref,pins),before=pass;
    console.log(ref.name,'camera',q.map(v=>+v.toFixed(5)).join(', '));
    for(const [name,[u,v]] of Object.entries({...ref.fit,...ref.check})){
      const anchor=name in ref.fit;
      const [x,y]=pins[name]?project(pins[name],q):[NaN,NaN];
      const gap=hypot(x-u,y-v),ok=gap<=ref.width*.03;
      if(!anchor){
        total++;
        if(ok)pass++;
        errors.push(Number.isFinite(gap)?100*gap/ref.width:Infinity);
      }
      if(!Number.isFinite(gap))console.log('OUT',name,'missing');
      else console.log(anchor?'fit':ok?'   ':'OUT',name,Math.round(x),Math.round(y),'delta',Math.round(x-u),Math.round(y-v),'err',(gap*100/ref.width).toFixed(2)+'%');
    }
    console.log(ref.name,'within tolerance',pass-before,'/',Object.keys(ref.check).length);
  }
  errors.sort((a,b)=>a-b);
  console.log('Median distance / reference width:',errors[Math.floor(total/2)].toFixed(2)+'%');
  console.log('Within 3% of reference width:',pass,'/',total,(100*pass/total).toFixed(1)+'%');
  if(!folder&&(total!==37||pass!==total))throw new Error('Expected all 37 checked projections within 3% of photo width');
})().catch(err=>{console.error(err);process.exitCode=1});
