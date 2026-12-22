/* FB20 teardown: airflow particles along the real gas path, and the combustion flash. */
(function () {
'use strict';
const T = THREE;

function airflow(parent, paths, CY, N, ports, valves) {
  const tab = pts => { const c = FBK.curve(pts, false); return {sp: c.getSpacedPoints(239), len: c.getLength()}; };
  const IN = {}, EX = {}, ducts = {};
  CY.forEach(({n,b}) => {
    // Stop free-running particles upstream of the seat. The last stretch in the
    // sectional illustration bends around the moving valve instead of crossing its face.
    IN[n] = ports[n].in.map(branch=>tab(paths.in[n].concat(branch.slice(0,-1))));
    EX[n] = ports[n].ex.map(branch=>tab(branch.slice(0,-1).reverse().concat(paths.ex[n])));
    const trail=(key,s)=>ports[n][key].map(branch=>{
      const val=valves[b].items.find(it=>it.c.n===n&&it.s===s&&Math.abs(it.p0.z-branch.at(-1)[2])<1e-4);
      const r=s>0?1.5:1.25, approach=tab(branch.slice(0,-1)).sp;
      // Each sample has a fixed seat coordinate and the fraction of lift that
      // carries it away from the seat. Reverse sample order for the exhaust.
      const samples=approach.map(p=>({p,k:0}));
      const lip=[[.78,.75,0],[.47,r-.31,.3],[.26,r-.12,.5],[.10,r,.5],[-.055,r+.085,.8],[-.16,r+.06,1]];
      for(let m=1;m<lip.length;m++)for(let j=1;j<=10;j++){
        const [u,v,k]=lip[m].map((x,i)=>lip[m-1][i]+(x-lip[m-1][i])*j/10);
        samples.push({p:val.p0.clone().addScaledVector(val.u,u).addScaledVector(val.v,v),k});
      }
      return {val,samples:s>0?samples:samples.reverse()};
    });
    ducts[n] = {in:trail('in',1),ex:trail('ex',-1)};
  });
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), siz = new Float32Array(N), alp = new Float32Array(N);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setAttribute('aCol', new T.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new T.BufferAttribute(siz, 1));
  geo.setAttribute('aAlpha', new T.BufferAttribute(alp, 1));
  const mat = new T.ShaderMaterial({
    uniforms: {uScale: {value: 600}},
    vertexShader: `attribute vec3 aCol; attribute float aSize, aAlpha; uniform float uScale; varying vec3 vC; varying float vA;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*uScale/max(1.0,-mv.z); gl_Position=projectionMatrix*mv; vC=aCol; vA=aAlpha; }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ vec2 d=gl_PointCoord-0.5; float a=smoothstep(0.25,0.0,dot(d,d))*vA; if(a<0.01) discard;
        gl_FragColor=vec4(pow(vC,vec3(2.2)),a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false
  });
  const pts = new T.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 5; parent.add(pts);
  const P = Array.from({length: N}, () => ({live: false, u: 0, path: null, ex: false, cyl: null, jit: 0}));
  let next = 0;
  const branchIndex={};
  const acc = {};
  CY.forEach(c => { acc['i' + c.n] = 0; acc['e' + c.n] = 0; });
  function spawn(c, ex, hot) {
    for (let k = 0; k < N; k++) {
      const q = P[(next + k) % N];
      if (q.live) continue;
      next = (next + k + 1) % N;
      const key=(ex?'e':'i')+c.n;
      branchIndex[key]=(branchIndex[key]||0)^1;
      Object.assign(q, {live: true, hot, u: 0, path: (ex ? EX : IN)[c.n][branchIndex[key]], ex, cyl: c, jit: (Math.random() - 0.5) * 0.9, jy: (Math.random() - 0.5) * 0.9});
      return;
    }
  }
  function refresh(){
    geo.attributes.position.needsUpdate = geo.attributes.aCol.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = geo.attributes.aAlpha.needsUpdate = true;
  }
  // These are direction markers, not a CFD solution. In section they are driven by
  // crank angle, so a hand crank can be backed up without a stale puff of exhaust.
  function sectionFlow(n,angle,lifts){
    alp.fill(0);
    let i=0;
    for(const kind of ['in','ex']){
      const lift=lifts[n][kind];
      if(lift<=.005)continue;
      for(const branch of ducts[n][kind]){
        for(let j=0;j<14;j++,i++){
          const t=(angle/76+j/14)%1,{p,k}=branch.samples[Math.round((branch.samples.length-1)*t)];
          const offset=k*branch.val.lift;
          pos[i*3]=p.x-offset*branch.val.u.x;pos[i*3+1]=p.y-offset*branch.val.u.y;pos[i*3+2]=p.z;
          col[i*3]=kind==='in'?.13:1;col[i*3+1]=kind==='in'?.7:.39;col[i*3+2]=kind==='in'?1:.08;
          siz[i]=k>0?.16+.63*lift:.54+.29*lift;
          alp[i]=Math.min(1,10*t,10*(1-t))*(.45+.55*lift);
        }
      }
    }
    refresh();
  }
  function step(dt, s, lifts) {
    const k = s.slow ? 1 / 40 : 1, rate = (60 + s.rpm * 0.05) * (0.4 + s.load) * k * (s.small ? 0.5 : 1);
    if (s.running) CY.forEach(c => {
      const li = lifts[c.n].meanIn, le = lifts[c.n].meanEx;
      if ((!s.iso || s.iso === 'ind') && li > 0.05) { acc['i' + c.n] += rate * dt * li; while (acc['i' + c.n] >= 1) { acc['i' + c.n]--; spawn(c, false); } }
      if ((!s.iso || s.iso === 'exh') && le > 0.05) { acc['e' + c.n] += rate * 1.2 * dt * le; while (acc['e' + c.n] >= 1) { acc['e' + c.n]--; spawn(c, true, s.burn); } }
    });
    const base = (6 + s.rpm * 0.009) * k;
    for (let i = 0; i < N; i++) {
      const q = P[i], j = i * 3;
      if (!q.live) { alp[i] = 0; continue; }
      const l = lifts[q.cyl.n][q.ex ? 'ex' : 'in'];
      const sp = q.ex ? base * (q.u < 0.12 ? 0.5 + 1.6 * l : 1.3) : base * (q.u > 0.55 ? 0.25 + 2.2 * l : 0.9 + 0.8 * l);
      q.u += sp * dt / q.path.len;
      if (q.u >= 1) { q.live = false; alp[i] = 0; continue; }
      const f = q.u * 239, a = Math.floor(f), t = f - a, A = q.path.sp[a], B = q.path.sp[Math.min(239, a + 1)];
      pos[j] = A.x + (B.x - A.x) * t + q.jit * 0.6; pos[j + 1] = A.y + (B.y - A.y) * t + q.jy * 0.6; pos[j + 2] = A.z + (B.z - A.z) * t + q.jit * 0.4;
      if (q.ex && q.hot) { const h = Math.max(0, 1 - q.u * 1.6); col[j] = 0.45 + 0.55 * h; col[j + 1] = 0.36 + 0.14 * h; col[j + 2] = 0.34 - 0.24 * h; siz[i] = 1.2 + 0.7 * h; }
      else { col[j] = 0.12; col[j + 1] = 0.5; col[j + 2] = 1.0; siz[i] = 1.1; }
      alp[i] = Math.min(1, q.u * 14, (1 - q.u) * 10) * 0.9;
    }
    refresh();
  }
  function clear() { for(const k in acc) acc[k]=0; P.forEach(q => { q.live = false; }); alp.fill(0); geo.attributes.aAlpha.needsUpdate = true; }
  return {points: pts, step, clear, sectionFlow, setScale: v => { mat.uniforms.uScale.value = v; }};
}

/* one warm point light that jumps to whichever chamber is firing, plus a glow sprite in each chamber */
function flame(parent, CY, DECK, pistons) {
  const light = new T.PointLight(0xff8a3c, 0, 26, 2); parent.add(light);
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.3, 'rgba(255,150,60,.8)'); g.addColorStop(1, 'rgba(255,80,20,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(cv), sp = {}; tex.colorSpace = T.SRGBColorSpace;
  CY.forEach(cy => {
    const s = new T.Sprite(new T.SpriteMaterial({map: tex, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0}));
    s.position.set(cy.b * (DECK + 0.2), 0, cy.z); s.scale.set(7, 7, 1); parent.add(s); sp[cy.n] = s;
  });
  function step(degrees, sparkAt, s, on, section, exposed=0) {
    let best = 0, bc = null;
    CY.forEach(cy => {
      const age = degrees - sparkAt[cy.n];
      const sprite=sp[cy.n];
      const v = on&&(!section||section.n===cy.n) ? FBCycle.glow(s, age) * (0.35 + 0.65 * s.load + .35*exposed) : 0;
      sprite.material.opacity = Math.min(v,1); sprite.visible = v > 0.01;
      if(sprite.visible){
        // Move the heat-release marker with the crown as the crankcase clears.
        // Each bank stores the front piston first, then the rear piston.
        const deck=cy.b*(DECK+.2);
        const pin=exposed?pistons[cy.b][0].instanceMatrix.array[cy.n>2?28:12]:0;
        sprite.position.x=deck+exposed*(pin+cy.b*4.6-deck);
        sprite.scale.set(7+2*exposed,7+2*exposed,1);
      }
      if (v > best) { best = v; bc = cy; }
    });
    light.intensity = best * 170; /* candela: physical inverse-square falloff */
    if (bc) light.position.set(sp[bc.n].position.x+bc.b*(2.4*exposed-1.7), 0, bc.z);
  }
  return {step, light};
}

window.FBFx = {airflow, flame};
})();
