/* 2012 naturally aspirated FB20 front crossover, based on the federal
   44620AC780 assembly. Routing and sections between visible hard points are
   illustrative. One unit is 10 mm. The rest of the car starts at the outlet. */
(function () {
'use strict';
const T=THREE, K=FBK, pi=Math.PI, tau=2*pi, full=K.detail>.7;
const V=(x,y,z)=>new T.Vector3(x,y,z), N=full?28:20;
const Y=-22.15, Z=-18.95, dy=1.78, dz=1.72;
const R=1.595, PIPE=2.22, WALL=.16, IN=-2.45, MID=2.15, OUT=7.35;
const clamp=x=>Math.min(1,Math.max(0,x));
const ease=x=>{const t=clamp(x);return t*t*(3-2*t);};
const ring=(fn,n=N)=>Array.from({length:n},(_,i)=>fn(i*tau/n,i));
const samples=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n,i));

// Matching cross sections keep an uninterrupted inside wall through each bend
// and fork. Reverse winding on the gas side. No cap triangles block the flow.
function loft(rows,reverse=false,closed=true,omit) {
  const g=new T.BufferGeometry(), pos=[], idx=[], n=rows[0].length;
  rows.forEach((row,i)=>{
    for (const p of row) pos.push(p.x,p.y,p.z);
    if (!i) return;
    for (let j=0;j<n-(closed?0:1);j++) {
      if (omit && omit(i-1,j)) continue;
      const a=(i-1)*n+j, b=(i-1)*n+(j+1)%n;
      if (reverse) idx.push(a,a+n,b,b,a+n,b+n);
      else idx.push(a,b,a+n,b,b+n,a+n);
    }
  });
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

// Walk the frame back from the outlet. This fixes the angular seam even
// where two tubes turned in different planes before arriving side by side.
function tube(add,points,radius,endAxis,startAxis=V(0,-1,0)) {
  const cv=K.curve(points), len=cv.getLength(), n=Math.ceil(len*(full?1.26:.92));
  const centres=cv.getSpacedPoints(n), normals=[], sides=[];
  let u=V(0,1,0), tangent=endAxis;
  const q=new T.Quaternion();
  for (let i=n;i>=0;i--) {
    const next=i===n?endAxis:i===0?startAxis:cv.getTangentAt(i/n);
    u=u.clone().applyQuaternion(q.setFromUnitVectors(tangent,next)).normalize();
    tangent=next; normals[i]=u; sides[i]=tangent.clone().cross(u);
  }
  for (const depth of [0,WALL]) {
    const rows=centres.map((p,i)=>{
      const r=radius(len*i/n)-depth;
      return ring(a=>p.clone().addScaledVector(normals[i],r*Math.cos(a)).addScaledVector(sides[i],r*Math.sin(a)));
    });
    add(loft(rows,!!depth),depth?'exhaustDark':'heat');
  }
  return cv;
}

// A slightly irregular crown and repeated shallow ripples catch the light
// along the circular fusion line between the two formed sections.
function seam(add,p,axis,r,width=.10) {
  const n=full?96:48, roll=1.74*p[0]+.53*p[1]+p[2];
  const g=loft(samples(5,t=>{
    const a=(t-.5)*pi;
    return ring(phi=>{
      const f=1+.122*Math.sin(22*phi+2.6*a+roll)+.066*Math.sin(7*phi);
      const rr=r+width*(f*Math.cos(a)-.15);
      const offset=width*(1.19*Math.sin(a)+.11*Math.sin(5*phi+roll));
      return V(rr*Math.cos(phi),offset,rr*Math.sin(phi));
    },n);
  }),true);
  add(K.alignY(g,axis).translate(...p),'weld');
  // A straw-coloured heat-affected zone feathers out around the bead. Keep
  // the outside edge irregular and let each end run back into the pipe.
  if (r<1.45) return;
  const band=loft([-1,-.69,0,.69,1].map(t=>ring(phi=>{
    const w=2.12+.31*Math.sin(7*phi+roll)+.23*Math.cos(3*phi-roll);
    const rr=r+(Math.abs(t)===1?-.035:.013);
    return V(rr*Math.cos(phi),t*w*width,rr*Math.sin(phi));
  },full?56:32)),true);
  add(K.alignY(band,axis).translate(...p),'weldTint');
}

// Two round necks form two D sections sharing a single knife edge, then a
// racetrack section contracts into the round outlet. Pair front cylinders
// across the engine first, then rear cylinders. The last Y joins those pairs.
function junction(add,x0,x1,y,z,splitZ,spread,rIn,rOut) {
  const axis=(x,u,v)=>splitZ?V(x,y+v,z+u):V(x,y+u,z+v);
  const wide=splitZ?2.41:2.64, high=splitZ?1.62:1.96;
  for (const depth of [0,WALL]) {
    const key=depth?'exhaustDark':'heat', edge=depth ? .657 : .61;
    const x=t=>x0+(x1-x0)*t;
    for (const s of [-1,1]) {
      const rows=samples(full?10:6,t=>ring(a=>{
        const u=Math.cos(a), v=Math.sin(a), w=ease(t*.82)+t*t*(1-ease(.82));
        const l=(1-w)*(spread+u*(rIn-depth))+w*Math.max(0,u)*(wide-depth);
        return axis(x(t*edge),s*l,v*(rIn-depth+w*(high-rIn)));
      }));
      const flip=(s<0)!==splitZ;
      add(loft(rows,flip!==!!depth),key);
    }
    const rows=samples(6,t=>ring(a=>{
      const w=ease(t);
      return axis(x(edge+t*(1-edge)),Math.cos(a)*(wide+(rOut-wide)*w-depth),
        Math.sin(a)*(high+(rOut-high)*w-depth));
    }));
    add(loft(rows,splitZ!==!!depth),key);
  }
}

function primary(c,fx) {
  const front=c.n<=2, y=Y+(front?dy:-dy), z=Z+c.b*dz, x=c.b*fx;
  const start=[[x,-8.68,c.z],[x,-9.68,c.z]];
  if (c.b<0) {
    const bend=front?
      [[-24.75,y+5.65,-3.52],[-22.32,y+1.77,-6.22],[-19.61,y,-11.3],[-17.6,y,-17.2],[-15.5,y,-19.95]]:
      [[-24.91,y+8.38,7.6],[-22.5,y+2.88,4.9],[-19.45,y,-.36],[-16.93,y,-8.55],[-14.52,y,-17.6],[-12.85,y,-19.97]];
    return start.concat(bend,[[front?-13.2:-10.65,y,z],[-7.4,y,z],[IN,y,z]]);
  }
  const bend=front?
    [[24.48,y+5.17,-8.54],[21.4,y+.91,-8.84],[16.74,y,-9.53],[7.5,y,-11.18]]:
    [[24.64,y+8.1,2.5],[21.66,y+2.81,.36],[16.4,y,-3.18],[10.6,y,-8.39],[4.5,y,-11.15]];
  // The right runners turn back through 180 degrees ahead of the sump.
  const back=samples(8,t=>[IN-2-3*Math.sin(pi*t),y,z+3+3*Math.cos(pi*t)]);
  return start.concat(bend,[[-1,y,z+6]],back,[[IN,y,z]]);
}

function flanges(add,cs,fx) {
  // One plate per bank with a relieved bridge between the two port pads.
  // Retain the simulation's four studs and register on its existing bores.
  const mid=(cs[0].z+cs[1].z)/2, x=cs[0].b*fx;
  const edge=[[0,-8.06],[.97,-7.91],[1.51,-7.09],[1.86,-5.66],[1.62,-4.55],
    [1.13,-2.35],[1.02,0],[1.13,2.35],[1.62,4.55],[1.86,5.66],[1.51,7.09],[.97,7.91],[0,8.06]];
  const shape=K.loopShape(edge.concat(edge.slice(1,-1).reverse().map(([u,v])=>[-u,v])).map(([u,v])=>[x+u,v-mid]));
  shape.holes.push(K.rrHole(.86,3.41,.40,x,-mid));
  for (const c of cs) {
    shape.holes.push(K.circ(1.026,x,-c.z));
    for (const s of [-1,1]) {
      const z=c.z+s*1.75;
      shape.holes.push(K.circ(.206,x,-z));
      const nut=K.poly(ring(a=>[x+.329*Math.cos(a),-z+.329*Math.sin(a)],6));
      nut.holes.push(K.circ(.158,x,-z));
      add(K.ext(nut,-9.06,-8.76,'y',.024,1,7),'oxidized');
      add(K.lathe([[.16,-8.76],[.42,-8.76],[.42,-8.68],[.16,-8.68]],16).translate(x,0,z),'stain');
      add(K.cyl(.15,.56,12).translate(x,-9.02,z),'oxidized');
    }
    seam(add,[x,-8.68,c.z],V(0,1,0),1.17,.101);
  }
  add(K.ext(shape,-7.94,-7.85,'y',.012,1,18),'gasket');
  add(K.ext(shape,-8.68,-7.94,'y',.065,2,18),'oxidized');
}

// The manifold shield is folded, stamped sheet with two distinct skins,
// short return folds and a rolled edge. Its open back clears the return bends.
function shield(add) {
  const xmin=-12.45, xmax=7.42, sections=full?144:92;
  const profile=[];
  for (const s of [-1,1]) {
    const strip=[[s*3.73,1.40,s,0],[s*3.73,1.05,s,0],[s*3.96,.80,s,0],
      [s*3.96,.20,s,0],[s*3.96,-1.12,s,0],[s*3.96,-2.6,s,0]];
    for (let j=1;j<6;j++) {
      const t=j*pi/12, dy=Math.cos(t), dz=-Math.sin(t);
      strip.push([s*(2.6+1.36*dy),-2.6+1.36*dz,s*dy,dz]);
    }
    if (s<0) {
      profile.push(...strip);
      const facets=full?20:14;
      for (let j=0;j<=facets;j++) profile.push([2.6*(2*j/facets-1),-3.96,0,-1]);
    } else profile.push(...strip.reverse());
  }
  const skin=d=>samples(sections,f=>{
    const x=xmin+(xmax-xmin)*f, taper=1-.28*ease((x-2.5)/5.4);
    return profile.map(([y,z,ny,nz])=>{
      // A die-pressed flat crown, drafted shoulders and round run-outs.
      // The repeated impressions stop before the stiff perimeter swage.
      const edge=Math.min(x-xmin,xmax-x), side=Math.abs(y);
      const wave=x+9.00+.57*y;
      const offset=Math.abs(wave-4.285*Math.round(wave/4.285));
      const ribs=.435*ease((1.10-Math.hypot(offset,Math.max(0,side-1.23)))/.74)
        *ease((edge-.71)/.7);
      const border=.16*Math.exp(-(((edge-.46)/.25)**2));
      const rail=.119*Math.exp(-(((side-2.56)/.21)**2))*ease((edge-.21)/.62);
      const bump=(z<0?ribs+rail:0)+border-d;
      const cut=.62*ease((z+2.9)/3)+.38*ease((side-2.25)/1.37);
      return V(x+cut*(1-2*f),Y+taper*y+ny*bump,Z+taper*z+nz*bump);
    });
  });
  const out=skin(0), inside=skin(.082);
  add(loft(out,false,false),'shield');
  add(loft(inside,true,false),'aluminum');
  for (const k of [0,-1]) {
    add(loft([out.at(k),inside.at(k)],k===0,false),'stain');
    const lip=out.map(row=>row.at(k));
    add(loft([lip,inside.map(row=>row.at(k))],k!==0,false),'stain');
    // Roll the blank back on itself to form a captured edge. The second
    // layer has a short flat return instead of a solid round bead.
    const side=k===0?-1:1, edge=lip.filter((_,i)=>i%3===0||i===lip.length-1);
    const folded=(depth,reach)=>edge.map(p=>V(p.x,p.y-side*depth,p.z+reach));
    const hem=samples(6,t=>folded(.143*(1-Math.cos(pi*t)),.143*Math.sin(pi*t)));
    const back=samples(6,t=>folded(.143+.062*Math.cos(pi*t),.062*Math.sin(pi*t)));
    add(loft([...hem,folded(.286,-.52),folded(.205,-.52),...back],side>0,false),'stain');
    add(K.pipe(out.at(k).map(v=>v.toArray()),.075,34,8),'stain');
  }
  // Mounting tabs sit on formed bosses that stand off the hot pipe.
  for (const s of [-1,1]) for (const x of [-9.27,1.78]) {
    const z=Z+(x<0?-1.76:0), y=Y+s*3.96;
    add(K.cyl(.57,.56,16).translate(x,y-s*.35,z),'oxidized');
    const tab=K.rrect(1.97,2.40,.44,x,-z);
    tab.holes.push(K.circ(.22,x,-z));
    add(K.ext(tab,y,y+s*.115,'y',.025,1,8),'shield');
    const mount=(g,key)=>add(K.alignY(g,V(0,s,0)).translate(x,y+s*.115,z),key);
    mount(K.cyl(.20,.73,16).translate(0,-.32,0),'bolt');
    mount(K.lathe([[.215,0],[.645,0],[.674,.045],[.617,.091],[.42,.125],[.215,.125],[.215,0]],24),'stain');
    mount(K.hex(.405,.274).rotateY(x*.41+s).translate(0,.243,0),'zinc');
    mount(K.torus(.226,.023,'y',20,6).translate(0,.38,0),'bolt');
  }
  // Small spot welds outside the main press lines.
  for (const x of [-10.84,-6.63,-2.38,1.64]) for (const s of [-1,1])
    add(K.cyl(.103,.058,12,'z').translate(x,Y+s*2.6,Z-4.084),'weld');
}

function catalyst(add) {
  const axial=(p,key)=>add(K.lathe(p,Math.round(48/K.detail),'x').translate(0,Y,Z),key);
  // Fill the narrow edge exposed by sectioning the sheet at the crank-facing
  // plane. These strips sit entirely inside the metal when the can is closed.
  function sectionEdge(profile,inner,key) {
    for (const s of [-1,1]) {
      const rows=profile.map(([r,x])=>[V(x,Y+s*r,Z+.004),V(x,Y+s*inner(r),Z+.004)]);
      add(loft(rows,s<0,false),key);
    }
  }
  // Spun end cones and the lap joints of the outer stainless can.
  const cone=[[PIPE,9.65],[2.26,9.91,1],[2.49,10.20,1],[3.78,11.14,1],[4.16,11.31,1],
    [4.29,11.53],[4.29,11.91]];
  for (const exit of [false,true]) {
    const profile=exit?cone.map(([r,x,s])=>[r,30.4-x,s]).reverse():cone;
    axial(profile,'heat');
    axial(profile.map(([r,x,s])=>[r-WALL,x,s]).reverse(),'exhaustDark');
    sectionEdge(profile,r=>r-WALL,'stain');
    // The rolled thickness at both sensor necks also closes the visible
    // circular cut faces, irrespective of the viewer's tessellation level.
    const neck=exit?20.75:9.65;
    axial([[PIPE-WALL,neck],[PIPE,neck]],'stain');
  }
  const jacket=[[4.29,11.86],[4.45,11.94],[4.49,12.05],[4.49,12.41],[4.405,12.51],[4.405,17.89],
    [4.49,17.99],[4.49,18.35],[4.45,18.46],[4.29,18.54]];
  axial(jacket,'stain');
  sectionEdge(jacket,()=>4.13,'stain');
  axial([[4.13,18.54],[4.13,11.86]],'exhaustDark');
  for (const x of [11.90,18.50]) seam(add,[x,Y,Z],V(1,0,0),4.35,.119);
  for (const x of [12.65,17.75])
    add(K.torus(4.40,.028,'x',52,6).translate(x,Y,Z),'weld');
  // Open square passages through the monolith. Coarsened cell pitch for
  // visibility through the outlet, keeping even the centre passage open.
  axial([[3.93,11.94],[4.13,11.94],[4.13,18.46],[3.93,18.46],[3.93,11.94]],'carbon');
  sectionEdge([[4.13,11.94],[4.13,18.46]],()=>3.93,'carbon');
  // Retaining lips stay visible at both ends of the cutaway.
  for (const x of [11.94,18.46]) {
    axial([[3.83,x-.046],[4.13,x-.046],[4.13,x+.046],[3.83,x+.046],[3.83,x-.046]],'anodized');
  }
  const cells=full?34:22;
  for (let i=0;i<cells;i++) {
    const t=7.86*((i+.5)/cells-.5), l=2*Math.sqrt(3.94**2-t*t);
    add(K.box(6.42,.037,l).translate(15.2,Y+t,Z),'substrate');
    add(K.box(6.42,l,.037).translate(15.2,Y,Z+t),'substrate');
  }
  // Flat ticket welded to the front of the can.
  const tag=K.rrect(3.51,1.3,.18,15.2,Y);
  add(K.ext(tag,Z-4.475,Z-4.34,'z',.027,1,7),'aluminum');
  for (const x of [13.67,16.73]) add(K.cyl(.11,.047,12,'z').translate(x,Y,Z-4.48),'weld');
}

// Perforated double-wall nose around the ceramic element. The two rows of
// intake slots are offset so the gas reaches the element through a baffle.
function probe(place,spin,front) {
  const n=front?24:32;
  const p=(r,h,j)=>V(r*Math.cos(tau*j/n),h,r*Math.sin(tau*j/n));
  const heights=[1.17,1.24,1.46,1.59,1.81,1.95];
  const slot=(i,j)=>(i===1&&j%4===0)||(i===3&&j%4===2);
  const layers=[.384,.313].map((r,i)=>{
    const rows=heights.map(h=>ring((a,j)=>p(r,h,j),n));
    place(loft(rows,!i,true,slot),i?'exhaustDark':'stain');
    return rows;
  });
  for (const i of [1,3]) for (let j=0;j<n;j++) if(slot(i,j)) {
    const hole=layers.map(rows=>[rows[i][j],rows[i+1][j],rows[i+1][j+1],rows[i][j+1]]);
    place(loft(hole),'stain');
  }
  spin([[.103,1.037],[.24,1.037],[.336,1.084,1],[.384,1.17],[.313,1.17],
    [.23,1.107],[.103,1.107],[.103,1.037]],'stain');
  spin([[0,1.16],[.126,1.16],[.187,1.25],[.187,1.98],[0,1.98]],'ceramic');
  spin([[0,1.946],[.384,1.946],[.535,2],[.535,2.8],[0,2.8]],'stain');
}

function harness(add,points) {
  const line=K.curve(points), length=line.getLength();
  add(K.pipe(points,.217,50,12),'loom');
  // Woven overbraid on the hot end of each pigtail. Winding follows a
  // parallel-transport frame so the crossing strands stay on the sheath.
  const turns=Math.round(length*(full?1.7:1.25)), n=turns*9;
  const frame=line.computeFrenetFrames(n,false), centres=line.getSpacedPoints(n);
  for (const s of [-1,1]) {
    const strand=centres.map((p,i)=>{
      const phi=s*tau*turns*i/n, r=.217+.009*s*Math.cos(2*phi);
      return p.clone().addScaledVector(frame.normals[i],r*Math.cos(phi))
        .addScaledVector(frame.binormals[i],r*Math.sin(phi)).toArray();
    });
    add(K.pipe(strand,.024,Math.round(n/K.detail),6),'satinPlastic');
  }
  for (const f of [.189,.774]) {
    const cuff=K.lathe([[.20,-.34],[.258,-.34],[.27,-.28],[.27,.28],[.258,.34],
      [.20,.34],[.20,-.34]],14);
    add(K.alignY(cuff,line.getTangentAt(f)).translate(...line.getPointAt(f).toArray()),'rubber');
  }
}

function sensors(add) {
  // The front A/F probe and downstream oxygen probe straddle the substrate.
  // Each threaded boss opens through the neck, with its tip in the gas stream.
  const a=-pi/4, dir=V(0,Math.cos(a),Math.sin(a));
  for (const front of [true,false]) {
    const lo=front?OUT:20.75, hi=front?9.65:22.80, x=(lo+hi)/2;
    for (const d of [0,WALL]) {
      const rows=[lo,x-.54,x+.54,hi].map(v=>ring(phi=>
        V(v,Y+(PIPE-d)*Math.cos(phi+a),Z+(PIPE-d)*Math.sin(phi+a)),48));
      add(loft(rows,!!d,true,(i,j)=>i===1&&(j<2||j>=46)),d?'exhaustDark':'heat');
    }
    const pt=t=>[x,Y+dir.y*t,Z+dir.z*t];
    const place=(g,key,t=0)=>add(K.alignY(g,dir).translate(...pt(t)),key);
    const spin=(profile,key)=>place(K.lathe(profile,24),key);
    spin([[.555,1.922],[.755,1.922],[.91,2.19],[.91,2.68],[.83,2.77],[.555,2.77],[.555,1.922]],'oxidized');
    seam(add,pt(2.185),dir,.90,.10);
    probe(place,spin,front);
    spin([[.53,2.76],[.87,2.76],[.917,2.8],[.917,2.865],[.86,2.90],[.53,2.90]],'copper');
    place(K.hex(.885,.6),'zinc',3.19);
    spin([[0,3.49],[.675,3.49],[.61,3.67],[.61,4.88],[.532,5.09],[.532,5.54],
      [.47,5.62],[.37,5.62],[.37,5.48],[0,5.48]],'stain');
    place(K.cyl(.366,.22,18),'ceramic',5.60);
    for (const a of [3.81,4.65,5.29])
      place(K.torus(a>5?.53:.608,.047,'y',20,6),'zinc',a);
    const boot=[[0,5.7],[.389,5.7],[.401,5.83]];
    for(let i=0;i<4;i++){
      const r=.376-.021*i, h=5.87+.155*i;
      boot.push([r-.055,h],[r,h+.045],[r,h+.108]);
    }
    spin([...boot,[.286,6.5],[0,6.5]],'rubber');
    const e=front?21.45:23.37;
    const tail=[e,-6.65,-19.84], lead=front?
      [[10.25,Y+6.9,-24.4],[14.12,-11.85,-23.49],[18.77,-8.45,-22.52],[e,-6.65,-21.5]]:
      [[22.47,Y+6.91,-24.38],[23.78,-11.65,-23.91],[23.82,-7.76,-22.62],[e,-6.65,-21.5]];
    harness(add,[pt(6.42),pt(7.22),...lead,tail]);
    add(K.cyl(.315,.86,16,'z').translate(e,-6.65,-19.98),'rubber');
    for (let j=0;j<3;j++) add(K.torus(.31,.049,'z',14,6).translate(e,-6.65,-20.25+j*.17),'satinPlastic');
    add(K.rbox(1.50,1.38,2.28,.16).translate(e,-6.65,-18.64),front?'plugGrey':'satinPlastic');
    add(K.rbox(1.67,1.54,.24,.09).translate(e,-6.65,-18.83),'rubber');
    add(K.cbox(.65,.29,1.02,.08).translate(e,-7.41,-18.47),front?'redBoot':'plugGrey');
    for(const s of [-1,1]) {
      add(K.cbox(.164,.206,1.35,.035).translate(e+s*.462,-7.384,-18.42),'satinPlastic');
      add(K.cbox(.25,.49,.19,.04).translate(e+s*.449,-6.65,-19.818),'rubber');
    }
  }
  const bracket=K.rrect(5.74,1.28,.28,22.41,-6.85);
  add(K.ext(bracket,-17.55,-17.32,'z',.056,1,8),'anodized');
  for (const x of [20.10,24.72]) {
    add(K.torus(.42,.061,'z',20,6).translate(x,-6.65,-17.578),'galvanized');
    add(K.boltGeo(.28,.18).rotateX(-pi/2).translate(x,-6.65,-17.55),'zinc');
  }
}

// Modelled outlet stay. The lower fastener goes through the welded ear.
// A dogleg clears the timing cover and returns onto the underside of the
// right head. The upper slot allows a small amount of thermal travel.
function outletStay(add,x,y) {
  const half=.87, z=-12.87, top=-7.20;
  const leg=new T.Shape();
  leg.moveTo(x-half,y+3.84); leg.lineTo(x-half,y);
  leg.absarc(x,y,half,Math.PI,2*Math.PI,false);
  leg.lineTo(x+half,y+3.84); leg.closePath();
  leg.holes.push(K.circ(.402,x,y));
  add(K.ext(leg,-15.02,-14.74,'z',0,1,12),'anodized');
  // Constant 2.8 mm stock, two radiused offset bends and a right-angle foot.
  const profile=new T.Shape();
  profile.moveTo(15.02,y+3.84); profile.lineTo(15.02,-12.6);
  profile.quadraticCurveTo(15.02,-12.31,14.85,-12.06);
  profile.lineTo(14.23,-11.12); profile.quadraticCurveTo(14.08,-10.90,14.08,-10.61);
  profile.lineTo(14.08,-7.73); profile.quadraticCurveTo(14.08,top,13.55,top);
  profile.lineTo(13.55,top-.28); profile.quadraticCurveTo(13.80,top-.28,13.80,-7.73);
  profile.lineTo(13.80,-10.61); profile.quadraticCurveTo(13.80,-10.98,14.00,-11.27);
  profile.lineTo(14.62,-12.21); profile.quadraticCurveTo(14.74,-12.39,14.74,-12.60);
  profile.lineTo(14.74,y+3.84); profile.closePath();
  add(K.ext(profile,x-half,x+half,'x',0,1,10),'anodized');
  const foot=new T.Shape();
  foot.moveTo(x-half,13.55); foot.lineTo(x-half,12.51);
  foot.quadraticCurveTo(x-half,12.06,x-.42,12.06);
  foot.lineTo(x+.42,12.06); foot.quadraticCurveTo(x+half,12.06,x+half,12.51);
  foot.lineTo(x+half,13.55); foot.closePath();
  foot.holes.push(K.rrHole(.75,.96,.36,x,-z));
  add(K.ext(foot,top-.28,top,'y',0,1,12),'anodized');
  // Stiffening swage runs up the outer face, following both bends.
  const rib=[[x,y+1.2,-14.88],[x,y+1.54,-15.00],[x,-12.71,-15.00],
    [x,-12.11,-14.85],[x,-11.12,-14.21],[x,-10.62,-14.06],
    [x,-8.55,-14.06],[x,-8.21,-13.94]];
  add(K.pipe(rib,.14,32,9),'anodized');
  add(K.cyl(.342,1.63,18,'z').translate(x,y,-14.36),'bolt');
  add(K.boltGeo(.545,.38).rotateX(-pi/2).translate(x,y,-15.02),'galvanized');
  add(K.cyl(.712,.09,24,'z').translate(x,y,-14.385),'stain');
  add(K.hex(.57,.46,'z').translate(x,y,-14.11),'oxidized');
  for (let i=0;i<3;i++) add(K.torus(.343,.030,'z',18,5).translate(x,y,-13.82+i*.096),'zinc');
  add(K.cyl(.323,.42,18).translate(x,top-.21,z),'bolt');
  add(K.boltGeo(.54,.38).rotateX(pi).translate(x,top-.28,z),'galvanized');
}

function outlet(add) {
  // Turn aft and terminate at the three-ear flange to the second converter.
  const x=26.65, z=-12.23;
  const bend=samples(8,t=>[22.8+3.85*Math.sin(t*pi/2),Y,Z+3.85*(1-Math.cos(t*pi/2))]);
  const pts=bend.concat([[x,Y,z-.84],[x,Y,z]]);
  tube(add,pts,()=>PIPE,V(0,0,1),V(1,0,0));
  seam(add,pts[0],V(1,0,0),PIPE,.11);
  const holes=ring(phi=>[x+3.28*Math.cos(phi+.24),Y+3.28*Math.sin(phi+.24)],3);
  const outline=K.wrap([{x,y:Y,r:2.68},...holes.map(([x,y])=>({x,y,r:.91}))],80);
  const plate=K.loopShape(outline.pts,[K.circ(PIPE-WALL,x,Y),...holes.map(([x,y])=>K.circ(.446,x,y))]);
  add(K.ext(plate,z,z+.78,'z',.071,2,20),'oxidized');
  add(K.ext(plate,z+.78,z+.84,'z',0,1,20),'mach');
  add(K.torus(2.35,.056,'z',42,8).translate(x,Y,z+.842),'gasket');
  for (const [u,v] of holes) {
    add(K.cyl(.37,2.30,16,'z').translate(u,v,z+1.02),'zinc');
    add(K.boltGeo(.586,.37).rotateX(-pi/2).translate(u,v,z),'bolt');
    for (let j=0;j<6;j++) add(K.torus(.376,.027,'z',14,4).translate(u,v,z+1.62+j*.09),'oxidized');
  }
  seam(add,[x,Y,z],V(0,0,1),PIPE,.129);
  // Folded support eye welded to the outboard shoulder of the outlet.
  const eye=K.wrap([{x:28.24,y:Y+4.20,r:.82},{x:28.34,y:Y+1.55,r:.37},
    {x:26.75,y:Y+2.13,r:.38}],40);
  const lug=K.loopShape(eye.pts,[K.circ(.415,28.24,Y+4.20)]);
  add(K.ext(lug,-14.74,-14.43,'z',.043,1,12),'oxidized');
  add(K.pipe([[26.64,Y+2.26,-14.43],[27.61,Y+2.04,-14.43],[28.32,Y+1.51,-14.43]],.091,16,7),'weld');
  outletStay(add,28.24,Y+4.20);
  return pts.concat([[x,Y,z+.84]]);
}

function build({A,CY,DECK,part,hb,mark}) {
  const exhaust=(id,name,spec,desc)=>part(id,'exh',2,name,[0,-14,0],spec,desc,{veil:true});
  const pipes=exhaust('headers','Exhaust manifold','Four runners · two paired flanges',
    'Each cylinder sends its exhaust pulse down a separate runner. The right pair bends back ahead of the oil pan. Follow the different distances to the shared collector to see why the pulses arrive at different times.');
  const cat=exhaust('coll','Collector and front catalyst','Two merges · two sensors',
    'Four runners feed a ceramic honeycomb through two stages of merging. The upstream air–fuel sensor measures the mixture. The downstream oxygen sensor helps monitor the catalyst. The three-bolt outlet continues towards the second converter.');
  const cover=exhaust('heatShields','Crossover heat shield','Stamped sheet · four fixings',
    'A pressed cover sits off the hot tubes. The air gap limits heat transfer and diagonal ribs stiffen the sheet. Remove it to inspect how the pipes join.');
  const add=hb(cat,0), fx=DECK+4.6;
  for (const b of [1,-1]) flanges(hb(pipes,b),CY.filter(c=>c.b===b),fx);
  for (const s of [-1,1]) {
    junction(add,IN,MID,Y+s*dy,Z,true,dz,R,1.62);
    seam(add,[MID,Y+s*dy,Z],V(1,0,0),1.62,.078);
  }
  junction(add,MID,OUT,Y,Z,false,dy,1.62,PIPE);
  seam(add,[OUT,Y,Z],V(1,0,0),PIPE,.093);
  shield(hb(cover,0));
  catalyst(add); sensors(add);
  // A section through the can and mat keeps the cell walls intact. Use the
  // same three planes for rendering and pointer selection.
  A.catalyst={
    center:V(15.2,Y,Z),
    shell:k=>['heat','stain','weld','weldTint','exhaustDark','aluminum','carbon'].includes(k)||k.startsWith('mark'),
    cut:[new T.Plane(V(-1,0,0),9.65),new T.Plane(V(1,0,0),-20.75),new T.Plane(V(0,0,1),-Z)]
  };
  mark(cat,cat.h[0],'FCA46',2.51,.68,[15.2,Y,Z-4.483],[0,0,-1],0,'exhaustDark');
  const tail=outlet(add);
  A.headerLengths={};
  for (const c of CY) {
    const a=hb(pipes,c.b), pts=primary(c,fx), s=c.n<=2?1:-1;
    const cv=tube(a,pts,d=>1.186+(R-1.186)*ease((d-1)/3.6),V(1,0,0));
    const t=c.b>0 ? .405 : .528, p=cv.getPointAt(t), axis=cv.getTangentAt(t);
    seam(a,p.toArray(),axis,R,.084);
    seam(a,pts.at(-1),V(1,0,0),R,.076);
    // The streamline stays inside its own half until the knife edge ends.
    const path=[[c.b*fx,-7.85,c.z],...pts,[-1,Y+s*dy,Z+c.b*1.51],
      [.60,Y+s*dy,Z+c.b*.98],[MID,Y+s*dy,Z],[3.74,Y+s*1.52,Z],
      [5.54,Y+s*1.06,Z],[OUT,Y,Z]];
    A.headerLengths[c.n]=K.curve(path).getLength()/100;
    A.paths.ex[c.n]=path.concat([[9.65,Y,Z],[15.2,Y,Z],[20.75,Y,Z]],tail);
  }
}
window.FBExhaust={build};
})();
