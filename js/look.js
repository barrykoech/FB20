/* FB20 teardown: materials, studio lighting, renderer and floor. */
(function () {
'use strict';
const T = THREE;

/* 3D value noise, injected into the standard physical shader so castings, forgings and pipes get grain,
   blotchy roughness and a little surface relief without any texture files. */
const GLSL = `
varying vec3 vObj; uniform vec4 uNz; uniform highp sampler3D fbField; uniform float fbContact; uniform mat3 fbLevel;
#ifdef FB_LATTICE
uniform highp sampler3D fbLattice;
float fbN(vec3 p){
  vec3 f=fract(p),u=f*f*(3.0-2.0*f);
  return textureLod(fbLattice,(floor(p)+u+.5)/96.,0.).r;
}
#else
float fbH(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float fbN(vec3 p){ vec3 i=floor(p), f=fract(p); vec3 u=f*f*(3.0-2.0*f);
  return mix(mix(mix(fbH(i),fbH(i+vec3(1,0,0)),u.x),mix(fbH(i+vec3(0,1,0)),fbH(i+vec3(1,1,0)),u.x),u.y),
             mix(mix(fbH(i+vec3(0,0,1)),fbH(i+vec3(1,0,1)),u.x),mix(fbH(i+vec3(0,1,1)),fbH(i+vec3(1,1,1)),u.x),u.y),u.z); }
#endif
float fbF(vec3 p){ return .55*fbN(p)+.3*fbN(p*2.07+5.1)+.15*fbN(p*4.13+9.7); }
`;
// Replace eight corner hashes per noise sample with hardware trilinear
// interpolation on phones. The cubic curve, spatial scales, octave weights
// and roughness modulation are unchanged. One shared, deterministic R8 tile.
const lattice={value:null};
function grainTile(){
  const data=new Uint8Array(96**3);
  let x=1009;
  for(let i=0;i<data.length;i++){
    x^=x<<13;x^=x>>>17;x^=x<<5;data[i]=x>>>24;
  }
  const t=new T.Data3DTexture(data,96,96,96);
  t.format=T.RedFormat;t.minFilter=t.magFilter=T.LinearFilter;
  t.wrapS=t.wrapT=t.wrapR=T.RepeatWrapping;t.needsUpdate=true;
  return t;
}
(function smoothPCF() {
  const C = T.ShaderChunk, k = 'shadowmap_pars_fragment', src = C[k];
  const a = src.indexOf('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;'), b = a < 0 ? -1 : src.indexOf(') * 0.2;', a);
  if (a < 0 || b < 0) return;
  C[k] = src.slice(0, a) + 'shadow = 0.0;\n\t\t\t\tfor ( int k = 0; k < 16; k ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( k, 16, 0.7 ) * radius, shadowCoord.z ) );\n\t\t\t\tshadow *= 0.0625;' + src.slice(b + 8);
})();
// Low-frequency contact shading for the assembled engine. Rasterise surfaces
// into a 6 mm grid once. A blurred occupancy field approximates how much of the
// studio light neighbouring parts obstruct, even on devices without GTAO.
const field={value:null}, fieldWeight={value:0}, fieldLevel={value:new T.Matrix3()};
function bakeContacts(model){
  const nx=160,ny=112,nz=144,plane=nx*ny,count=plane*nz;
  let cells=new Uint8Array(count),scratch=new Uint8Array(count);
  const pt=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  function deposit(x,y,z){
    const ix=Math.floor(x/.6+nx/2),iy=Math.floor(y/.6+ny/2),iz=Math.floor(z/.6+nz/2);
    if(ix>=0&&ix<nx&&iy>=0&&iy<ny&&iz>=0&&iz<nz)cells[ix+nx*iy+plane*iz]=255;
  }
  model.ENG.updateMatrixWorld(true);
  for(const p of model.parts){
    // Do not bake an outline of the removable hoses, shield or moving internals.
    if(p.id==='radiator'||p.id==='heatShields'||(p.asm==='rot'&&p.id!=='damper'&&p.id!=='fly'))continue;
    for(const mesh of p.meshes){
      if(mesh.isInstancedMesh)continue;
      const {attributes,index}=mesh.geometry,pos=attributes.position;
      const n=index?index.count:pos.count;
      const get=(v,i)=>v.fromBufferAttribute(pos,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld);
      for(let i=0;i<n;i+=3){
        get(a,i);get(b,i+1);get(c,i+2);
        deposit(a.x,a.y,a.z);deposit(b.x,b.y,b.z);deposit(c.x,c.y,c.z);
        // Long cast faces and shields need coverage between sparse vertices.
        const length=Math.max(a.distanceToSquared(b),a.distanceToSquared(c),b.distanceToSquared(c));
        if(length<.58)continue;
        const rows=Math.ceil(Math.sqrt(length)/.51);
        b.sub(a);c.sub(a);
        const steps=Math.max(1,Math.ceil(b.length()/.5));
        for(let j=0;j<rows;j++){
          pt.copy(a).addScaledVector(c,j/rows);
          const m=Math.ceil(steps*(1-j/rows)),scale=(1-j/rows)/m;
          for(let k=0;k<=m;k++){
            deposit(pt.x,pt.y,pt.z);
            pt.addScaledVector(b,scale);
          }
        }
      }
    }
  }
  // Two separable five-tap kernels. The unused margin exceeds both radii.
  for(let pass=0;pass<2;pass++)for(const step of [1,nx,plane]){
    for(let i=2*step;i<count-2*step;i++){
      scratch[i]=(cells[i-2*step]+cells[i-step]+cells[i]+cells[i+step]+cells[i+2*step]+2)/5;
    }
    [cells,scratch]=[scratch,cells];
  }
  const t=new T.Data3DTexture(cells,nx,ny,nz);
  t.format=T.RedFormat;t.minFilter=t.magFilter=T.LinearFilter;t.needsUpdate=true;
  field.value=t;return t;
}
function phys(o, nz, flags) {
  flags = flags || {};
  o.side = T.DoubleSide;
  // Solid parts still write depth and render in the opaque queue. Explicit
  // NoBlending keeps the same alpha-capable shader when a layer fades.
  o.blending = T.NoBlending;
  const m = new T.MeshPhysicalMaterial(o);
  if (m.emissive) m.emissive.setRGB(0, 0, 0);
  m.userData.nz = nz || [3, 0.06, 0.14, 0.06];
  m.userData.heat = !!flags.heat;
  // Preserve Three's STANDARD and PHYSICAL defines for the clearcoat and sheen lobes.
  m.defines = {...m.defines};
  if(lattice.value)m.defines.FB_LATTICE='';
  if (flags.heat) m.defines.FB_HEAT = '';
  if (flags.mach) m.defines.FB_MACH = '';
  if (flags.sand) m.defines.FB_SAND = '';
  if (flags.hone) m.defines.FB_HONE = '';
  if (flags.polymer) m.defines.FB_POLYMER = '';
  if (flags.cells) m.defines.FB_CELLS = '';
  m.onBeforeCompile = sh => {
    if(lattice.value)sh.uniforms.fbLattice=lattice;
    sh.uniforms.fbField=field;sh.uniforms.fbContact=fieldWeight;sh.uniforms.fbLevel=fieldLevel;
    sh.uniforms.uNz = {value: new T.Vector4().fromArray(m.userData.nz)};
    sh.vertexShader = 'varying vec3 vObj;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vObj=transformed;');
    sh.fragmentShader = GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float nA=fbF(vObj*uNz.x), nB=fbN(vObj*uNz.x*3.1+7.3);
        #ifdef FB_CELLS
          // Light reaches the lip of each ceramic passage, then falls off rapidly.
          float depthInCell=max(0.,3.21-abs(vObj.x-15.2));
          diffuseColor.rgb*=.065+.935*exp(-7.8*depthInCell);
        #endif
        #ifdef FB_HEAT
          float hx=smoothstep(6.0,24.0,abs(vObj.x)) * smoothstep(-26.0,-8.6,vObj.y)
            + (fbF(vObj*0.45+2.0)-0.5)*0.30;
          /* heat discolouration: straw along the cooler runs, bronze, then blue-violet within a few
             centimetres of the hot exhaust ports */
          vec3 c1=vec3(0.35,0.31,0.26), c2=vec3(0.39,0.24,0.133), c3=vec3(0.228,0.207,0.225);
          vec3 hc=mix(c1,c2,smoothstep(0.3,0.6,hx)); hc=mix(hc,c3,smoothstep(0.68,0.98,hx));
          diffuseColor.rgb=mix(diffuseColor.rgb,hc,0.47+0.34*smoothstep(0.42,0.95,hx));
        #endif
        diffuseColor.rgb*=1.0+(nA*0.7+nB*0.3-0.5)*2.0*uNz.w;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor+(nB-0.5)*uNz.z+(nA-0.5)*uNz.z*0.6,0.04,1.0);
        #ifdef FB_POLYMER
          /* Fine tool grain on moulded plastic, filtered to avoid glitter while orbiting. */
          vec3 grainPoint=vObj*13.0;
          float grainWeight=1.0-smoothstep(.4,1.35,length(fwidth(grainPoint)));
          float grainDelta=0.;
          if(grainWeight>0.)grainDelta=(fbN(grainPoint)-.5)*grainWeight;
          roughnessFactor=clamp(roughnessFactor+.15*grainDelta,.18,.82);
          diffuseColor.rgb*=1.+.085*grainDelta;
        #endif
        #ifdef FB_MACH
          /* turning and fly-cutting marks: rings round the crank axis (concentric on pulleys and the flywheel,
             arcs on deck faces), fine and coarse, each faded out before it gets finer than a pixel */
          vec3 fn=abs(cross(dFdx(vObj),dFdy(vObj)));
          float tr=fn.x>max(fn.y,fn.z) ? length(vObj.yz) : (fn.y>fn.z ? length(vObj.xz) : length(vObj.xy));
          float tq=tr*48.0, tw=fwidth(tq), tc=tr*7.0, tcw=fwidth(tc);
          float coarse=0.;
          if(tcw<1.6)coarse=0.012*sin(tc+fbN(vObj*0.8)*3.0)*(1.0-smoothstep(0.6,1.6,tcw));
          roughnessFactor=clamp(roughnessFactor+0.07*sin(tq)*(1.0-smoothstep(0.6,1.6,tw))+coarse,0.04,1.0);
        #endif
        #ifdef FB_HONE
          /* Two opposed honing passes. Wrap Z to the bore centre on the staggered banks. */
          float dz=mod(vObj.z-2.825*sign(vObj.x)+5.65,11.3)-5.65;
          float az=atan(dz,vObj.y);
          vec2 tracks=az*36.0+vec2(1.0,-1.0)*(vObj.x*20.0+0.55*nA);
          vec2 grain=pow(.5+.5*cos(tracks),vec2(5.0))*(1.0-smoothstep(vec2(.5),vec2(2.5),fwidth(tracks)));
          roughnessFactor+=.14*(grain.x+grain.y);
          diffuseColor.rgb*=1.0-.09*(grain.x+grain.y);
        #endif
        #ifdef FB_SAND
          /* sand-cast grain: about a millimetre, with the same derivative fade */
          vec3 sp=vObj*11.5; float sw=length(fwidth(sp)), sa=1.0-smoothstep(0.35,0.95,sw);
          /* plus a coarser mottle of a few millimetres that still reads from across the room */
          vec3 sq=vObj*3.1; float qa=1.0-smoothstep(0.35,0.95,length(fwidth(sq)));
          // Compute screen derivatives on every lane. Only skip noise whose
          // contribution has already faded to zero at this pixel footprint.
          float sg=.5,qg=.5;
          if(sa>0.)sg=fbN(sp+3.7);
          if(qa>0.)qg=fbN(sq+17.1);
          roughnessFactor=clamp(roughnessFactor+(sg-0.5)*0.16*sa+(qg-0.5)*0.12*qa,0.04,1.0);
          diffuseColor.rgb*=1.0+(sg-0.5)*0.07*sa+(qg-0.5)*0.05*qa;
        #endif`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        if(fbContact>0.001) {
          vec3 fbWorld=cameraPosition-(vec4(vViewPosition,0.0)*viewMatrix).xyz;
          vec3 fbDir=inverseTransformDirection(normal,viewMatrix);
          // Sample the shadow field in the engine's rest frame as the mounts flex.
          fbWorld=fbLevel*fbWorld;
          fbDir=fbLevel*fbDir;
          vec3 fbScale=1.0/vec3(96.,67.2,86.4);
          float nearOcclusion=texture(fbField,.5+(fbWorld+1.23*fbDir)*fbScale).r;
          float farOcclusion=texture(fbField,.5+(fbWorld+3.2*fbDir)*fbScale).r;
          float contact=fbContact*smoothstep(.055,.445,.72*nearOcclusion+.28*farOcclusion);
          #ifdef FB_SAND
            // Slightly warmer deposits collect where oil and dust are sheltered
            // by bolt heads and flanges. Keep exposed machined faces clean.
            float deposit=contact*smoothstep(.25,.79,nA+.12*nB);
            reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(.84,.74,.63),deposit);
            reflectedLight.directDiffuse*=mix(vec3(1.),vec3(.9,.82,.75),deposit);
          #endif
          reflectedLight.indirectDiffuse*=1.-.84*contact;
          reflectedLight.indirectSpecular*=1.-.80*contact;
          reflectedLight.directDiffuse*=1.-.62*contact;
          reflectedLight.directSpecular*=1.-.62*contact;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 np=vObj*uNz.x*2.3; float na=1.0-smoothstep(0.35,0.95,length(fwidth(np)));
        vec3 nd=vec3(0.);
        if(na>0.)nd=vec3(fbN(np+11.1),fbN(np+23.7),fbN(np+37.9))-0.5;
        normal=normalize(normal+nd*uNz.y*na);
        #ifdef FB_SAND
          vec3 sd=vec3(0.),qd=vec3(0.);
          if(sa>0.)sd=vec3(fbN(sp+11.3),fbN(sp+23.9),fbN(sp+41.2))-0.5;
          if(qa>0.)qd=vec3(fbN(sq+5.3),fbN(sq+29.1),fbN(sq+47.7))-0.5;
          normal=normalize(normal+sd*0.105*sa+qd*0.038*qa);
        #endif`);
  };
  m.customProgramCacheKey = () => 'fb20' + Object.keys(m.defines).sort().join(',');
  return m;
}

/* [colour, metalness, roughness, noise [scale, bump, roughness spread, colour spread], extra] */
const DEF = {
  cast:    [0xb5b6b8, 0.57, 0.44, [.93, .019, .13, .082], {}, {sand: true}],
  aluminum:[0xbabec3, 0.76, 0.405, [1.65,0.017,0.11,0.06], {}, {sand:true}],
  valveCover:[0xbcbec0,0.60,.405,[.92,.021,.14,.09],{},{sand:true}],
  galvanized:[0xa6afa3,.91,.35,[3,.006,.08,.043]],
  weldTint:[0x86634f,.83,.53,[3,.019,.14,.15]],
  weld:    [0x8e8171,.94,.36,[3.5,.034,.16,.1]],
  oxidized:[0x80624a,.65,.59,[1.65,.056,.21,.18],{},{sand:true}],
  substrate:[0xb59374,0,.84,[4.6,.021,.17,.13],{specularIntensity:.23},{cells:true}],
  exhaustDark:[0x2f2a27,.46,.77,[2.4,.034,.12,.12]],
  pulleyBlack:[0x313136,.27,.305,[2.6,.012,.045,.024],{clearcoat:.41,clearcoatRoughness:.21}],
  passivated:[0xabb6b4,.73,.39,[2.4,.016,.13,.095],{},{mach:true}],
  panEnamel:[0x222329,.27,.395,[2.65,.015,.074,.042],{clearcoat:.33,clearcoatRoughness:.29}],
  enamel:  [0x292b35,.22,.30,[2,.01,.043,.024],{clearcoat:.58,clearcoatRoughness:.175}],
  beltRubber:[0x373337,0,.74,[6,.03,.12,.065],{sheen:.35,sheenRoughness:.75,sheenColor:0x544f47}],
  redBoot: [0xca2835,0,.43,[3,.008,.06,.04],{ior:1.48},{polymer:true}],
  yellowPlastic:[0xf9bf1e,0,.38,[4,.009,.052,.023],{ior:1.47},{polymer:true}],
  bluePlastic:[0x2066ab,0,.39,[3,.014,.04,.026],{ior:1.48},{polymer:true}],
  satinPlastic:[0x2b2d35,0,.415,[2,.011,.062,.029],{ior:1.49},{polymer:true}],
  plugGrey:[0x727478,0,.47,[2.1,.012,.07,.04],{ior:1.49},{polymer:true}],
  translucent:[0xd5dbcc,0,.39,[2,.01,.05,.03],{ior:1.46},{polymer:true}],
  hose:    [0x292a31,0,.635,[2.85,.021,.105,.075],{sheen:.25,sheenRoughness:.74,sheenColor:0x545258}],
  oilSteel:[0xb5b2a7, 0.96, 0.21, [3, 0.002, 0.065, 0.016], {clearcoat: 0.62, clearcoatRoughness: 0.115}],
  bronze:  [0xbf9055, 0.93, 0.32, [5, 0.005, 0.045, 0.026], {clearcoat: 0.22, clearcoatRoughness: 0.19}],
  seal:    [0x322d29, 0.01, 0.64, [5, 0.02, 0.09, 0.04]],
  anodized:[0x4d5864, 0.76, 0.32, [4, 0.002, 0.05, 0.02]],
  portIn:  [0x7796aa, 0.68, 0.41, [2.0, 0.012, 0.09, 0.05], {}, {sand:true}],
  portEx:  [0xa06b4e, 0.64, 0.48, [1.6, 0.023, 0.15, 0.12], {}, {sand:true}],
  honed:   [0x706f6b, 0.85, 0.32, [4, 0.004, 0.036, 0.025], {clearcoat:0.22,clearcoatRoughness:0.22}, {hone:true}],
  castDk:  [0x55585c, 0.5, 0.5, [1.15, 0.008, 0.14, 0.06], {}, {sand: true}],
  mach:    [0xe4e6e9, 1.0, 0.26, [5, 0.002, 0.03, 0.01], {}, {mach: true}],
  piston:  [0xc3c6c7, 0.9, 0.36, [2.4, 0.004, 0.05, 0.012]],
  steel:   [0xc9cdd2, 1.0, 0.17, [6, 0.003, 0.05, 0.02]],
  forged:  [0x8e9297, 1.0, 0.3, [1.6, 0.008, 0.07, 0.03]],
  dsteel:  [0x55595e, 1.0, 0.36, [5, 0.012, 0.1, 0.05]],
  zinc:    [0xa7abb0, 1.0, 0.33, [6, 0.01, 0.1, 0.05]],
  bolt:    [0x9fa3a8, 1.0, 0.4, [6, 0.01, 0.08, 0.05]],
  iron:    [0x55585c, 0.7, 0.66, [3, 0.02, 0.18, 0.12], {}, {sand: true}],
  carbon:  [0x2d2b29, 0.3, 0.8, [3, 0.1, 0.1, 0.2]],
  resin:   [0x30313a,0,.36,[1.4,.012,.05,.035],{ior:1.51,specularIntensity:.93},{polymer:true}],
  plastic: [0x1d1e22,0,.46,[3.2,.023,.065,.04],{ior:1.47},{polymer:true}],
  rubber:  [0x131313, 0.0, 0.86, [4, 0.03, 0.08, 0.06], {sheen: 0.35, sheenRoughness: 0.75, sheenColor: 0x5e5e5e}],
  ceramic: [0xebe8df, 0.0, 0.28, [5, 0.004, 0.04, 0.03]],
  heat:    [0x77736d, 1.0, 0.42, [1.6, 0.05, 0.16, 0.1], {}, {heat: true}],
  shield:  [0xc6c3b9,.84,.395,[1.6,.024,.13,.07]],
  loom:    [0x1c1e25, 0.0, 0.66, [5, 0.02, 0.08, 0.04]],
  stain:   [0xa9a6a0, 1.0, 0.34, [2.0, 0.015, 0.12, 0.05]],
  gasket:  [0x6a6e72, 0.8, 0.45, [5, 0.04, 0.1, 0.08]],
  blue:    [0x2c4f7c, 0, 0.42, [5, 0.015, 0.1, 0.05], {ior:1.5},{polymer:true}],
  yellow:  [0xd9a714, 0.0, 0.5, [5, 0.015, 0.1, 0.05]],
  copper:  [0xb87350, 1.0, 0.32, [6, 0.01, 0.1, 0.06]],
  wire:    [0x121316,0,.39,[4,.012,.06,.028],{ior:1.48},{polymer:true}]
};
function material(key) {
  const d = DEF[key];
  if(!d)throw new Error('Missing FB20 material '+key);
  const mat=phys(Object.assign({color: d[0], metalness: d[1], roughness: d[2], envMapIntensity: 1.0}, d[4] || {}), d[3], d[5]);
  mat.name=key;
  return mat;
}

/* a small studio rendered once to a PMREM cube: soft boxes and a warm floor give metal something to reflect */
function studio(ren) {
  const sc = new T.Scene();
  sc.add(new T.Mesh(new T.BoxGeometry(40, 24, 40), new T.MeshBasicMaterial({color: new T.Color(0.173, 0.174, 0.18), side: T.BackSide})));
  const panel = (w, h, p, i, warm) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({color: new T.Color(i, i * (warm || 1), i * (warm || 1) * (warm || 1)), side: T.DoubleSide}));
    m.position.set(p[0], p[1], p[2]); m.lookAt(0, 0, 0); sc.add(m);
  };
  panel(18, 9, [0, 11, 2], 3.05);
  panel(16, 5, [-5,9,-13],3.25,1.012);
  panel(5,14,[15,1,-11],3.8,.992);
  panel(11,7,[-10,-7,-14],2.35,.99);
  panel(15,6,[0,-9,7],1.28,1.015);
  panel(8, 14, [-17, 3, 6], 5.3, 0.994);
  panel(7, 13, [17, 4, -7], 2.75, 1.008);
  panel(14, 9, [18, 2, 9], 1.1);
  panel(13, 9, [-6, 3, -19], 2.02,1.015);
  panel(20, 2, [0, 1.5, 18], 1.4);
  panel(20, 1.5, [0, 5, -18], 1.8);
  panel(1.3, 15, [10, -1, -18], 3.25, 1.03);
  panel(1.8, 13, [-14, -1, -15], 4.7, .98);
  panel(3, 3, [9, 10, 10], 5.5);
  const fl = new T.Mesh(new T.PlaneGeometry(40, 40), new T.MeshBasicMaterial({color: new T.Color(0.32, 0.3, 0.27)}));
  fl.rotation.x = -Math.PI / 2; fl.position.y = -11.9; sc.add(fl);
  const pm = new T.PMREMGenerator(ren), tex = pm.fromScene(sc, 0.035).texture; pm.dispose();
  return tex;
}

function setup(canvas, small) {
  if(small&&!lattice.value)lattice.value=grainTile();
  const ren = new T.WebGLRenderer({canvas, antialias: true, alpha: true, powerPreference: 'high-performance'});
  ren.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2));
  ren.toneMapping = T.NeutralToneMapping; ren.toneMappingExposure = .87; ren.info.autoReset = false;
  ren.shadowMap.enabled = !small; ren.shadowMap.type = T.PCFShadowMap; ren.setClearColor(0x000000, 0);
  const scene = new T.Scene();
  scene.environment = studio(ren);
  const cam = new T.PerspectiveCamera(28, 1, 4, 900);
  /* physical light units: directional and hemisphere intensities are the old values times pi */
  const key = new T.DirectionalLight(0xfffaf6, 3.44); key.position.set(-98, 78, -84);
  key.castShadow = !small; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, {left: -62, right: 62, top: 62, bottom: -62, near: 20, far: 300});
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.12; key.shadow.radius = 7; key.shadow.intensity = 0.85;
  const fill = new T.DirectionalLight(0xe2edff, 1.04); fill.position.set(85, 24, -81);
  const rim = new T.DirectionalLight(0xf5faff, 2.05); rim.position.set(28, 51, 90);
  const bounce=new T.DirectionalLight(0xf2f4ff,.81);bounce.position.set(-12,-67,-49);
  scene.add(key, fill, rim, bounce, new T.HemisphereLight(0xffffff, 0x948d85, 0.29));
  return {ren, scene, cam, key};
}

/* desktop output chain: scene into a multisampled half-float buffer, ground-truth ambient occlusion, then tone
   mapping and sRGB once in OutputPass. Phones, slow machines and browsers without the add-ons render directly. */
function post(ren, scene, cam, want) {
  const P = window.FBPost, o = {on: false, setSize() {}, render() { ren.render(scene, cam); }, off() {}};
  if (!want || !P) return o;
  try {
    const size = ren.getDrawingBufferSize(new T.Vector2());
    const rt = new T.WebGLRenderTarget(size.x, size.y, {type: T.HalfFloatType, samples: 4});
    const comp = new P.EffectComposer(ren, rt);
    comp.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    comp.addPass(new P.RenderPass(scene, cam));
    const ao = new P.GTAOPass(scene, cam, 512, 512);
    ao.updateGtaoMaterial({radius: 3.4, distanceExponent: 1.6, thickness: 2.4, scale: 2.0, samples: 16});
    ao.updatePdMaterial({lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 9, rings: 3, samples: 24});
    ao.blendIntensity = 1.0;
    /* only solid, opaque surfaces go into the occlusion buffers: see-through casings, fading parts, sprites and
       the shadow floor would otherwise darken what shows through them */
    const base = ao._overrideVisibility.bind(ao);
    ao._overrideVisibility = function () {
      base();
      const cache = this._visibilityCache;
      scene.traverse(x => {
        if (!x.visible) return;
        const m = x.material;
        if (x.isSprite || (x.isMesh && m && (m.isShadowMaterial || m.depthWrite === false || (m.transparent && m.opacity < 0.97)))) { x.visible = false; cache.push(x); }
      });
    };
    comp.addPass(ao);
    comp.addPass(new P.OutputPass());
    o.on = true;
    o.ao = ao;
    let pixelRatio=0;
    o.setSize = (w,h,dpr) => {
      const next=Math.min(dpr||window.devicePixelRatio||1,1.5);
      if(next!==pixelRatio){pixelRatio=next;comp.setPixelRatio(next)}
      comp.setSize(w,h);
    };
    o.render = (preview=false) => {
      if (!o.on) return ren.render(scene, cam);
      // Skip the normal/depth and occlusion passes while scrubbing. Reuse
      // the same render target and lighting programs on the final frame.
      ao.enabled = !preview;
      comp.render();
    };
    // Release render-target storage while using the direct path. All passes
    // remain available when the automatic policy restores higher quality.
    o.off = () => { if(o.on){o.on=false;comp.setSize(2,2)} };
  } catch (err) { console.warn('Post-processing unavailable, rendering directly', err); }
  return o;
}

/* shadow catcher, contact shadow and a measuring ring under the engine */
function floor(scene, y, ink) {
  const g = new T.Group(); g.position.y = y; scene.add(g);
  const sh = new T.Mesh(new T.PlaneGeometry(400, 400), new T.ShadowMaterial({opacity: 0.15}));
  sh.rotation.x = -Math.PI / 2; sh.receiveShadow = true; g.add(sh);
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d'), gr = c.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = gr; c.fillRect(0, 0, 128, 128);
  const bt = new T.CanvasTexture(cv); bt.colorSpace = T.SRGBColorSpace;
  const blob = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({map: bt, transparent: true, depthWrite: false, opacity: 0.6}));
  blob.rotation.x = -Math.PI / 2; blob.scale.set(80, 51, 1); blob.position.set(0,0.02,-6); g.add(blob);
  /* on a dark page a faint pool of light under the engine lets the contact shadow read */
  const gv = document.createElement('canvas'); gv.width = gv.height = 128;
  const gc = gv.getContext('2d'), gg = gc.createRadialGradient(64, 64, 2, 64, 64, 64);
  gg.addColorStop(0, 'rgba(255,255,255,.105)'); gg.addColorStop(0.5, 'rgba(255,255,255,.044)'); gg.addColorStop(1, 'rgba(255,255,255,0)');
  gc.fillStyle = gg; gc.fillRect(0, 0, 128, 128);
  const gt = new T.CanvasTexture(gv); gt.colorSpace = T.SRGBColorSpace;
  const glow = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({map: gt, transparent: true, depthWrite: false, toneMapped: false}));
  glow.rotation.x = -Math.PI / 2; glow.scale.set(120, 120, 1); glow.position.y = 0.01; glow.renderOrder = -2; glow.visible = false; g.add(glow);
  const seg = [], R = 46;
  for (let i = 0; i < 360; i += 2) { const a = i * Math.PI / 180, b = (i + 2) * Math.PI / 180; seg.push(R * Math.cos(a), 0, R * Math.sin(a), R * Math.cos(b), 0, R * Math.sin(b)); }
  for (let i = 0; i < 360; i += 5) { const a = i * Math.PI / 180, l = i % 30 === 0 ? 2.6 : i % 10 === 0 ? 1.5 : 0.8; seg.push(R * Math.cos(a), 0, R * Math.sin(a), (R + l) * Math.cos(a), 0, (R + l) * Math.sin(a)); }
  for (let i = 0; i < 360; i += 3) { const a = i * Math.PI / 180, b = (i + 1.5) * Math.PI / 180; seg.push(30 * Math.cos(a), 0, 30 * Math.sin(a), 30 * Math.cos(b), 0, 30 * Math.sin(b)); }
  seg.push(-R - 4, 0, 0, R + 4, 0, 0, 0, 0, -R - 4, 0, 0, R + 4);
  const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(seg, 3));
  const lm = new T.LineBasicMaterial({color: ink, transparent: true, opacity: 0.052, toneMapped: false});
  const ring = new T.LineSegments(lg, lm); ring.position.y = 0.04; g.add(ring);
  return {group: g, ring: lm, blob, glow};
}

/* raised cast-in lettering: a canvas mask used as alpha (cut-out) and bump (raised edges) on a cast material */
function castMark(text, aspect, key) {
  const H = 64, W = Math.round(H * aspect), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#fff'; c.strokeStyle = '#fff'; c.lineWidth = 5; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (text === 'DATE') {
    /* date wheel: ring, centre arrow and twelve ticks */
    c.beginPath(); c.arc(H / 2, H / 2, H / 2 - 5, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; c.fillRect(H / 2 + Math.cos(a) * (H / 2 - 14) - 2, H / 2 + Math.sin(a) * (H / 2 - 14) - 2, 4, 4); }
    c.beginPath(); c.moveTo(H / 2, 14); c.lineTo(H / 2 + 8, 30); c.lineTo(H / 2 + 3, 30); c.lineTo(H / 2 + 3, 48); c.lineTo(H / 2 - 3, 48); c.lineTo(H / 2 - 3, 30); c.lineTo(H / 2 - 8, 30); c.closePath(); c.fill();
  } else { c.font = `bold ${Math.round(H * 0.72)}px Arial, Helvetica, sans-serif`; c.fillText(text, W / 2, H / 2 + 3); }
  const t = new T.CanvasTexture(cv); t.anisotropy = 4;
  const m = material(key || 'cast');
  m.alphaMap = t; m.alphaTest = 0.5; m.bumpMap = t; m.bumpScale = 3.0;
  return m;
}

// Screen-printed metal can. The ink follows the cylindrical wall.
function printBand() {
  const m = material('enamel');
  if (typeof document === 'undefined') return m;
  const cv=document.createElement('canvas'); cv.width=1024; cv.height=160;
  const c=cv.getContext('2d');
  c.fillStyle='#101728'; c.fillRect(0,0,1024,160);
  for (let x=0;x<1024;x+=512) {
    c.fillStyle='#2b5091'; c.fillRect(x,30,228,51);
    c.fillStyle='#e3eaf7'; c.fillRect(x,18,478,2); c.fillRect(x,142,478,2);
    c.font='bold 32px Arial, sans-serif'; c.fillText('OIL FILTER',x+12,67);
    c.font='bold 22px Arial, sans-serif'; c.fillText('FB20   /   FULL FLOW',x+2,112);
    c.font='bold 16px Arial, sans-serif';
    for(const [i,t] of ['OIL GASKET LIGHTLY','TIGHTEN BY HAND','CHECK FOR LEAKS'].entries()) c.fillText(t,x+252,50+i*25);
    for(let i=0;i<41;i++) c.fillRect(x+253+5*i,114,1+(i%3),14);
  }
  const map=new T.CanvasTexture(cv); map.colorSpace=T.SRGBColorSpace; map.anisotropy=8;
  m.color.setHex(0xffffff); m.map=map; m.metalness=.19; m.roughness=.34;
  return m;
}

window.FBLook = {bakeContacts,fieldWeight,fieldLevel,material, setup, floor, post, castMark, printBand};
})();
