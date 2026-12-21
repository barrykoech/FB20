/* FB20 · stepped section. Retain the actual simulated parts, their pose and pick targets.
   Z offsets follow the stagger of the selected cylinder and never move with the camera. */
(function () {
'use strict';
const T=THREE;
function create(M, renderer) {
  const {parts,CY,ENG}=M;
  let cylinder=null, focus='cycle', shown=new Set(), changes=[];
  const slices=new T.Group();
  ENG.add(slices);
  // The cut faces across the sleeve are closed explicitly. The bevels follow the liner profile.
  const face=new T.MeshStandardMaterial({color:0xa69178,metalness:.42,roughness:.41,side:T.DoubleSide});
  const outline=[[9,4.26],[9.12,4.2],[M.DECK-.09,4.2],[M.DECK-.02,4.25],[M.DECK-.02,4.6],[9,4.6]];
  for(const side of [-1,1]){
    const geo=new T.ShapeGeometry(FBK.loopShape(outline.map(([x,y])=>[x,y*side])));
    slices.add(new T.Mesh(geo,face));
  }
  slices.visible=false;
  const front = (p,k)=>{
    if(p.id==='crank')return k==='oilSteel'?-.91:-.84;
    if(p.id==='liners')return 0;
    if(p.id.startsWith('case'))return .15;
    if(p.id.startsWith('head')){
      if(k==='portIn'||k==='portEx')return -1.60;
      if(['seal','bronze','oilSteel'].includes(k))return -2.21;
      if(k==='gasket')return 0;
      return 1.86; // expose the near branch and keep the far wall of the casting
    }
    if(p.id.startsWith('cam'))return -2.49;
    if(p.id==='pistons')return -4.24;
    // Peel away the near cheek to see the roller on its axle in the close view.
    if(focus==='rocker'&&p.id.startsWith('rock')&&k==='forged')return -2.33;
    return -3.49;
  };
  function set(n,detail='cycle'){
    for(const {m,base} of changes){
      m.clippingPlanes=null;m.clipShadows=false;m.needsUpdate=true;
      if(base)m.color.copy(base);
    }
    changes=[];
    cylinder=CY.find(c=>c.n===n)||null;
    focus=detail;
    renderer.localClippingEnabled=!!cylinder;
    slices.visible=!!cylinder&&focus==='cycle';
    shown.clear();
    if(!cylinder)return;
    const {b,z}=cylinder, suffix=b===1?'R':'L';
    slices.position.z=z;slices.scale.x=b;
    shown=new Set(['head','cam','val','rock'].map(k=>k+suffix));
    if(focus!=='rocker')shown.add('plugs');
    if(focus==='cycle')for(const id of ['case'+suffix,'crank','rods','pistons','liners'])shown.add(id);
    // Full bank groups contain both cylinders. Two parallel planes select exactly one.
    const far=new T.Plane(new T.Vector3(0,0,-1),z+5.10);
    const bank=new T.Plane(new T.Vector3(b,0,0),0);
    for(const p of parts){
      if(!shown.has(p.id))continue;
      for(const [key,m] of Object.entries(p.mats)){
        const near=new T.Plane(new T.Vector3(0,0,1),-z-front(p,key));
        m.clippingPlanes=(p.id==='crank'||p.id==='rods')?
          [near,new T.Plane(new T.Vector3(0,0,-1),z+2.80)]:[near,far,bank];
        if(focus==='rocker')m.clippingPlanes.push(new T.Plane(new T.Vector3(0,1,0),-.04));
        // Colour is an inspection aid. Restore the physical finish on leaving section.
        const tint={portIn:0x55a3cc,portEx:0xce7243,bronze:0xe9ad5c};
        const base=tint[key]||key==='cast'?m.color.clone():null;
        if(tint[key])m.color.setHex(tint[key]);
        if(key==='cast')m.color.multiplyScalar(.63);
        m.clipShadows=true;m.needsUpdate=true;
        changes.push({m,base});
      }
    }
  }
  function fit(target,w,h){
    // Choose the distance from the active frustum including the controls' reserved margins.
    const {b,z}=cylinder;
    const [x,y,dz,halfW,halfH]=focus==='rocker'?[28.45,3.85,-1.6,7.9,4.18]:
        focus==='head'?[27.5,0,-.95,8.8,8.35]:[13.55,0,0,22.55,10.6];
    target.c.set(b*x,y,z+dz);
    const usableH=Math.max(.45,1-116/Math.max(1,h));
    const aspect=Math.max(.25,w/Math.max(1,h));
    target.r=Math.max(halfW/Math.max(1,aspect),halfH*Math.min(1,aspect)/usableH)*1.20+.5;
  }
  function accepts(hit){
    return !cylinder||hit.object.material.clippingPlanes.every(plane=>plane.distanceToPoint(hit.point)>=-1e-5);
  }
  const v=new T.Vector3();
  function leaders(svg,cam,w,h,enable){
    if(!enable||!cylinder||w<486||h<320){svg.style.display='none';return}
    svg.style.display='';
    if(!svg.firstChild)svg.innerHTML='<g><path/><circle r="3.3"/><text/></g>'.repeat(4);
    const {b,z,n}=cylinder;
    const item=M.A.valves[b].items.find(it=>it.c===cylinder&&it.s>0);
    let count=0;
    // Keep labels at the margins. Project their actual pick points so leaders follow motion and orbit.
    function add(name,p,side,y){
      const g=svg.children[count++], [path,point,text]=g.children;
      v.copy(p).project(cam);
      const x=(1+v.x)*w/2,py=(1-v.y)*h/2,left=side*b<0;
      if(x<4||x>w-4||py<12||py>h-12){g.style.display='none';return}
      g.style.display='';
      const start=left?19:w-19,end=start+(left?1:-1)*(7.2*name.length+5);
      if(text.textContent!==name)text.textContent=name;
      text.setAttribute('x',start);text.setAttribute('y',y-5);
      text.setAttribute('text-anchor',left?'start':'end');
      path.setAttribute('d','M'+start+' '+y+'H'+end+'L'+x.toFixed(1)+' '+py.toFixed(1));
      point.setAttribute('cx',x);point.setAttribute('cy',py);
    }
    if(focus==='rocker'){
      add('PIVOT',item.pivot,-1,87);
      add('CAM LOBE',v.copy(item.camCenter).add(new T.Vector3(1.42*b,.6,-.60)),-1,h*.49);
      add('ROLLER',item.roller,1,93);
      add('SPRING',v.copy(item.springSeat).addScaledVector(item.u,1.02),1,h-87);
    }else if(focus==='head'){
      add('INTAKE',v.fromArray(M.A.ports[n].in[0][3]),1,94);
      add('EXHAUST',v.fromArray(M.A.ports[n].ex[0][3]),1,h-83);
      add('ROCKER',item.roller,-1,108);
      add('SPARK PLUG',v.set(b*(M.DECK+4.4),0,z),-1,h*.56);
    }else{
      const off=n>2?16:0;
      const pin=M.A.pistons[b][0].instanceMatrix.array[off+12];
      const rod=M.A.rods[b][0].instanceMatrix.array;
      add('VALVE GEAR',item.roller,-1,75);
      add('WRIST PIN',v.set(pin,0,z-3),-1,h-75);
      add('CRANKPIN',v.set(rod[off+12],rod[off+13],z-.9),1,75);
    }
    while(count<svg.children.length)svg.children[count++].style.display='none';
  }
  return {set,fit,accepts,leaders,includes:p=>!cylinder||shown.has(p.id),get active(){return !!cylinder},
    get focus(){return focus},get n(){return cylinder?.n||1},get c(){return cylinder}};
}
window.FBSection={create};
})();
