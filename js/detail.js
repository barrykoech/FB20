// Display detail for a *closed*, assembled FB20. The physical assembly,
// instance matrices, pressure paths and animation are always kept intact.
(function(){
'use strict';
const T=THREE;
const buried=new Set(['liners','rods','pistons','valR','valL','rockR','rockL','plugs']);
// Only the internal materials of a mixed part are eligible. In particular,
// leave the crank nose, cam phasers and visible edges of the chain in place.
const inHead=new Set(['oilSteel','bronze','seal','portIn','portEx','carbon','steel']);
function enclosed(id,key){
  if(buried.has(id))return true;
  switch(id){
    case 'headR':case 'headL':return inHead.has(key);
    case 'camR':case 'camL':return key==='oilSteel';
    case 'crank':return key==='oilSteel'||key==='carbon';
    case 'runners':return key==='plastic'||key==='bronze';
    case 'headers':return key==='exhaustDark';
    case 'coils':return key==='rubber';
    default:return false;
  }
}

// Distant timing chains retain one moving instance for every link. Match the
// original pitch, two plate planes, roller axes and caps. At desktop detail
// the outline of each plate varies by ±0.025 around the mean half-height.
// Bound pin faceting separately. One model unit is ten millimetres.
function link(halfPitch,outer){
  const simple=FBK.detail<1,hr=outer ? .26 : .25, hw=outer ? .21 : .20;
  const width=2*(halfPitch+(simple ? .20 : hr)), height=simple ? .46 : hw+hr;
  const z=outer ? .255 : .19;
  const shapes=[-z,z].map(t=>FBK.box(width,height,.06).translate(0,0,t));
  const pin=(x,r,h,n,z)=>new T.CylinderGeometry(r,r,h,n).rotateX(Math.PI/2).translate(x,0,z);
  for(const x of [-halfPitch,halfPitch]){
    shapes.push(outer?pin(x,.085,.66,4,0):pin(x,.17,.32,6,0));
    if(outer&&!simple)for(const end of [-.30,.30])shapes.push(pin(x,.12,.04,6,end));
  }
  return FBK.merge(shapes);
}

// For the small corrugated wiring branches, keep every rib, material,
// normal and longitudinal sample. Only substitute a coarser angular index
// when the maximum distance from an omitted vertex to its chord is tiny.
function conduit(g){
  if(!g.index)return null;
  const ix=g.index.array,p=g.attributes.position.array;
  const sides=FBK.detail>.7?12:9,row=6*sides;
  if(ix.length%row)return null;
  const next=new ix.constructor(ix.length*6/sides);
  let out=0,error2=0;
  for(let first=0;first<ix.length;first+=row){
    for(let edge=0;edge<sides;){
      const skip=sides===12||edge%3===0;
      const a=first+edge*6,b=skip?a+6:a;
      if(skip){
        if(ix[a+1]!==ix[b]||ix[a+4]!==ix[b+2])return null;
        for(let end=0;end<2;end++){
          const left=3*ix[a+2*end],mid=3*ix[b+2*end],right=3*ix[b+1+3*end];
          let d2=0;
          for(let k=0;k<3;k++){
            const d=p[mid+k]-(p[left+k]+p[right+k])*.5;
            d2+=d*d;
          }
          error2=Math.max(error2,d2);
        }
      }
      next[out++]=ix[a];next[out++]=ix[b+1];next[out++]=ix[a+2];
      next[out++]=ix[b+1];next[out++]=ix[b+4];next[out++]=ix[a+2];
      edge+=skip?2:1;
    }
  }
  if(out!==next.length)return null;
  const geo=new T.BufferGeometry();
  for(const k in g.attributes)geo.setAttribute(k,g.attributes[k]);
  geo.setIndex(new T.BufferAttribute(next,1));
  geo.boundingSphere=g.boundingSphere;geo.boundingBox=g.boundingBox;
  return {geo,error:Math.sqrt(error2)};
}

function create(model){
  const hidden=[],levels=[];
  for(const part of model.parts)for(const mesh of part.meshes){
    const key=mesh.material.name;
    if(!mesh.visible)continue;
    if(enclosed(part.id,key))hidden.push(mesh);
    if(key==='loom'&&['loom','ocv','oilSwitch','coils'].includes(part.id)){
      const alt=conduit(mesh.geometry);
      if(alt)levels.push({mesh,original:mesh.geometry,...alt});
    }
  }
  for(let i=0;i<2;i++){
    const geo=link(model.chainPitchMm/20,i===1);
    for(const chain of model.A.chains){
      const mesh=chain.m[i];
      levels.push({mesh,original:mesh.geometry,geo,error:.03});
    }
  }
  let closed=false;
  // Hysteresis prevents switches at the boundary during tiny camera shifts.
  // The caller forces inspection for section views, transparency, selections,
  // service, teardown and assembly isolation, regardless of camera distance.
  function update({inspect,zoom,pixelsPerUnit,eyeDistance}){
    // A pinch across the outside of a closed engine still cannot expose
    // the internals. Restore them before the eye approaches the casing.
    // Distance to the engine origin accounts for two-finger panning.
    const outside=eyeDistance===undefined?zoom>=(closed?.74:.79):eyeDistance>(closed?55:57);
    const use=!inspect&&outside;
    let changed=use!==closed;
    if(changed){
      for(const mesh of hidden)mesh.visible=!use;
      closed=use;
    }
    for(const level of levels){
      const {mesh,original,geo,error}=level;
      const limit=mesh.geometry===geo ? .62 : .49;
      const distant=closed&&zoom>=.85&&error*pixelsPerUnit<limit;
      const desired=distant?geo:original;
      if(mesh.geometry!==desired){mesh.geometry=desired;changed=true}
    }
    return changed;
  }
  return {update};
}
window.FBDetail={create};
})();
