// Lossless indexing of the static triangle lists produced by FBK.merge.
// Run once, after sampling the original vertices and before the first draw.
(function(){
'use strict';
const T=THREE;

function plain(a){
  return a && a.constructor===T.BufferAttribute && a.itemSize===3 && !a.normalized &&
    a.array instanceof Float32Array && a.usage===T.StaticDrawUsage && a.gpuType===T.FloatType;
}
function bits(a){
  return new Uint32Array(a.array.buffer,a.array.byteOffset,a.array.length);
}

// Hash to find candidates only. Compare all six words, including normal seams,
// before sharing a vertex. Keep the triangle order used by picking and groups.
function indexGeometry(g,work){
  const p=g.attributes.position,n=g.attributes.normal;
  const size=1<<Math.ceil(Math.log2(p.count)),mask=size-1;
  if(size>work.size){
    work.size=size;
    work.table=new Uint32Array(size);
    work.offset=new Uint32Array(size);
    work.index=new Uint32Array(size);
  }else work.table.fill(0,0,size);
  const {table,offset,index}=work;
  const P=bits(p),N=bits(n);
  let unique=0;
  for(let i=0,k=0;i<p.count;i++,k+=3){
    const x=P[k],y=P[k+1],z=P[k+2],a=N[k],b=N[k+1],c=N[k+2];
    const h=Math.imul(x,0x9e3779b1)^Math.imul(y,0x85ebca77)^Math.imul(z,0xc2b2ae3d)^a^b^c;
    let slot=(h^(h>>>16))&mask;
    while(table[slot]){
      const j=offset[table[slot]-1];
      if(P[j]===x&&P[j+1]===y&&P[j+2]===z&&N[j]===a&&N[j+1]===b&&N[j+2]===c)break;
      slot=(slot+1)&mask;
    }
    if(!table[slot]){
      offset[unique]=k;
      table[slot]=++unique;
      // Skip a mesh if the index would cost as much as the saved attributes.
      if(24*unique+(unique<=65535?2:4)*p.count>=24*p.count)return;
    }
    index[i]=table[slot]-1;
  }
  const xyz=new Uint32Array(3*unique),norm=new Uint32Array(3*unique);
  for(let i=0,k=0;i<unique;i++,k+=3){
    const j=offset[i];
    xyz[k]=P[j]; xyz[k+1]=P[j+1]; xyz[k+2]=P[j+2];
    norm[k]=N[j]; norm[k+1]=N[j+1]; norm[k+2]=N[j+2];
  }
  const Index=unique<=65535?Uint16Array:Uint32Array; // reserve WebGL's restart value
  g.setIndex(new T.BufferAttribute(new Index(index.subarray(0,p.count)),1));
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(xyz.buffer),3));
  g.setAttribute('normal',new T.BufferAttribute(new Float32Array(norm.buffer),3));
}

function compact(model){
  const seen=new Set(),work={size:0};
  let before=0,after=0,converted=0,verticesBefore=0,verticesAfter=0;
  model.ENG.traverse(mesh=>{
    if(!mesh.isMesh)return;
    // Part meshes move through their holders, instance matrices and morphs.
    // Cache only their local transforms. World matrices still follow each
    // parent during mount motion, cranking and teardown, even on shared geometry.
    if(mesh.userData.p&&mesh.children.length===0&&mesh.matrixAutoUpdate){
      mesh.updateMatrix();
      mesh.matrixAutoUpdate=false;
    }
    if(seen.has(mesh.geometry))return;
    const g=mesh.geometry;
    seen.add(g);
    const p=g.attributes.position,n=g.attributes.normal,attrs=Object.keys(g.attributes);
    const bytes=()=>attrs.reduce((s,k)=>s+(g.attributes[k].array?.byteLength||0),g.index?.array.byteLength||0);
    before+=bytes();
    verticesBefore+=p?.count||0;
    // Preserve UVs, morph targets, skinned and other specialized attributes.
    // Instanced assemblies animate their transforms, not these base vertices.
    if(!g.index && g.type==='BufferGeometry' && !mesh.isSkinnedMesh && !mesh.isBatchedMesh &&
       !Object.keys(g.morphAttributes).length && attrs.length===2 && plain(p) && plain(n) &&
       p.count===n.count && p.count>=24 && p.count%3===0){
      indexGeometry(g,work);
      if(g.index)converted++;
    }
    verticesAfter+=g.attributes.position?.count||0;
    after+=bytes();
  });
  return {before,after,converted,verticesBefore,verticesAfter};
}

window.FBGeometry={compact};
})();
