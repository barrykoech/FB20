/* FB20 head casting. One unit is 10 mm. Illustrative port sections and wall
   thicknesses, registered to the bore, valve, plug and manifold hard points. */
(function () {
'use strict';
const T = THREE, K = FBK, PI = Math.PI, tau = 2 * PI;
// FB20 included valve angle 27°, cam spacing 104 mm. The height of the
// chamber roof and the lateral position of the cam carrier are estimates.
const layout=Object.freeze({VA:13.5*PI/180,VHX:22.1476,VY:1.85,VZ:1.6,HX:32.25,CAMY:5.2});
const N = K.detail < .75 ? 16 : 32;
const ring = (n, point) => Array.from({length:n}, (_,j) => point(tau * j / n, j));

// Join matching cross sections without end caps. The valve guide window and
// splitter edges are part of the surface, not patches over a blocked passage.
function loft(rows, closed = true, omit) {
  const g = new T.BufferGeometry(), pos = [], index = [], n = rows[0].length;
  for (let i = 0; i < rows.length; i++) {
    for (const p of rows[i]) pos.push(...p);
    if (!i) continue;
    for (let j = 0; j < n - (closed ? 0 : 1); j++) {
      if (omit && omit(i - 1, j)) continue;
      const a = (i - 1) * n + j, b = (i - 1) * n + (j + 1) % n;
      index.push(a, b, a + n, b, b + n, a + n);
    }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index); g.computeVertexNormals();
  return g;
}

// Upper half of the intake runner's rounded rectangle, or the header circle.
// Traverse across X from the deck side to the cam side. Mirror in Z below.
function flange(s, t) {
  if (s < 0) return [-1.02 * Math.cos(t), 1.02 * Math.sin(t)];
  if (t <= 0 || t >= PI) return [t <= 0 ? -1.1 : 1.1, 0];
  if (Math.abs(t - PI / 2) < 1e-6) return [0, 1.5];
  return [-Math.sign(Math.cos(t)) * .2 - .9 * Math.cos(t), .6 + .9 * Math.sin(t)];
}

function build({a, b, cs, A, DECK, BL, VA, VHX, VY, VZ}) {
  const co = Math.cos(VA), si = Math.sin(VA), fx = DECK + 4.6;
  const X = x => b * x, half = N * 3 / 4;
  A.ports = A.ports || {};
  const bolts = b > 0 ? [-13.675,-2.825,8.025] : [-8.025,2.825,13.675];
  const wall = 6.84, edge = 7.20;
  function deck(w, h, bore) {
    const sh = K.rrect(w, h, 1.05);
    for (const c of cs) {
      sh.holes.push(K.circ(bore,-c.z,0));
      for (const deg of [35,90,145,215,270,325]) {
        const t = deg * PI / 180;
        sh.holes.push(K.circ(.38, -c.z + 5.2 * Math.cos(t), 5.2 * Math.sin(t)));
      }
    }
    for (const z of bolts) for (const s of [1,-1]) sh.holes.push(K.circ(.48,-z,s*5.35));
    return sh;
  }
  // Preserve at least 24 segments around the bore at reduced detail so
  // polygon chords never clip the raised piston crown at top dead centre.
  const minCurve = Math.ceil(12 / K.detail);
  a(K.ext(deck(BL,13.8,4.26),X(DECK),X(DECK+.12),'x',0,1,minCurve),'gasket');
  a(K.ext(deck(BL,14.4,4.20),X(DECK+.12),X(DECK+.29),'x',0,1,Math.max(14,minCurve)),'mach');
  for (const c of cs) {
    a(K.xf(K.torus(4.31,.058,'x',48,6),[X(DECK+.06),0,c.z]),'steel');
    A.ports[c.n] = {in:[],ex:[]};
  }
  // Cast outer walls. Punch the *same* aperture through the flange, pad
  // and exterior wall so the open head can be inspected from either end.
  const start = DECK + .29, end = DECK + 9.62;
  for (const s of [1,-1]) {
    const top = K.rrect(end - start,BL,.43,X((start+end)/2),0);
    for (const c of cs) {
      const hole = () => s > 0 ? K.rrHole(2.24,3.04,.92,X(fx),-c.z) : K.circ(1.04,X(fx),-c.z);
      top.holes.push(hole());
      const boss = K.hole(K.rrect(4.45,5.15,.56,X(fx),-c.z),hole());
      const face = K.hole(K.rrect(3.8,4.62,.5,X(fx),-c.z),hole());
      for (const dz of [-1,1]) {
        const z = c.z + dz * (s>0 ? 1.85 : 1.75);
        face.holes.push(K.circ(.205,X(fx),-z));
        boss.holes.push(K.circ(.205,X(fx),-z));
        top.holes.push(K.circ(.205,X(fx),-z));
        a(K.place(K.rib(5.5,.63,.36,.16),[X(DECK+4.95),s*7.17,c.z+dz*3.3],[0,s,0],[1,0,0]),'cast');
      }
      a(K.ext(boss,s*7.18,s*7.55,'y',.04,1,9),'cast');
      a(K.ext(face,s*7.55,s*7.85,'y',.035,1,10),'mach');
      port(c,s);
    }
    a(K.ext(top,s*wall,s*edge,'y',.06,1,10),'cast');
    a(K.place(K.rib(BL-2.6,.68,.4,.16),[X(DECK+1.95),s*7.17,0],[0,s,0],[0,0,1]),'cast');
    // Shallow tilted carrier floor under the spring seats. Its local X axis
    // is the valve axis. The upper wall leaves the rocker gallery open.
    const floor = K.rrect(BL-1.05,4.54,.24,0,s*.61);
    for (const c of cs) for (const side of [-1,1]) floor.holes.push(K.circ(.495,-c.z-side*VZ,0));
    const tray = K.ext(floor,X(3.24),X(3.35),'x',.01,1,10);
    a(tray.rotateZ(b*s*VA).translate(X(VHX),s*VY,0),'cast');
    // Perimeter webs connect the tray to the cover rail between the ports.
    for (const z of [cs[0].z-3.65, (cs[0].z+cs[1].z)/2,cs[1].z+3.65]) {
      a(K.xf(K.cbox(1.45,1.65,.44,.07),[X(DECK+4.04),s*5.87,z]),'cast');
    }
    const cap = K.rrect(end-start,13.35,.46,X((start+end)/2),0);
    a(K.ext(cap,s*(BL/2-.54),s*BL/2,'z',.05,1,8),'cast');
  }
  for (const z of bolts) for (const s of [1,-1]) {
    const pillar = K.lathe([[.48,0],[.73,0],[.62,2.86],[.73,3.02],[.73,3.22],[.48,3.22],[.48,0]],20,'x');
    if (b < 0) pillar.rotateY(PI);
    a(pillar.translate(X(start),s*5.35,z),'cast');
    a(K.xf(K.hex(.61,.29,'x'),[X(start+3.365),s*5.35,z]),'bolt');
  }
  for (const c of cs) {
    // Open plug well, threaded nose and the transition into the chamber.
    const tube = K.lathe([[.637,1.75],[.86,1.75],[.86,3.2],[1.11,3.35],[1.11,9.46],
      [1.02,9.55],[.922,9.55],[.922,3.38],[.637,3.25],[.637,1.75]],30,'x');
    if (b < 0) tube.rotateY(PI);
    a(tube.translate(X(DECK),0,c.z),'cast');
    for (const s of [1,-1]) chamber(c,s);
  }

  // Pent-roof halves tilted normal to the matching valves. Triangulate in
  // the deck projection with two seat holes and a central half plug hole.
  function chamber(c,s) {
    const roof = y => VHX + (.04 + (VY-y)*si) / co;
    const seatOD = s>0 ? 1.56 : 1.36;
    const arc = (r,n) => Array.from({length:n+1},(_,j)=>[r*Math.cos(PI*j/n),r*Math.sin(PI*j/n)]);
    const outer = arc(4.055,N), spark = arc(.637,N/2);
    const shape = K.poly(outer.concat(spark.slice().reverse()));
    for (const side of [-1,1]) {
      const hole = ring(N,t => [side*VZ+seatOD*Math.cos(t),VY+.04*si+co*seatOD*Math.sin(t)]);
      shape.holes.push(K.poly(hole));
    }
    const g = new T.ShapeGeometry(shape,1), p = g.attributes.position;
    for (let i=0;i<p.count;i++) {
      const y = p.getY(i), z = p.getX(i);
      p.setXYZ(i,X(roof(y)),s*y,c.z+z);
    }
    g.computeVertexNormals(); a(g,'carbon');
    a(loft([
      outer.map(([z,y])=>[X(roof(y)),s*y,c.z+z]),
      arc(4.16,N).map(([z,y])=>[X(DECK+.48),s*y,c.z+z]),
      arc(4.20,N).map(([z,y])=>[X(start),s*y,c.z+z])
    ],false),'cast');
    a(loft([spark.map(([z,y])=>[X(roof(y)),s*y,c.z+z]),
      spark.map(([z,y])=>[X(DECK+1.75),s*y,c.z+z])],false),'mach');
  }

  function port(c,s) {
    const key = s>0 ? 'in' : 'ex', mat = s>0 ? 'portIn' : 'portEx';
    const path = A.ports[c.n][key];
    const R = 1.34, u0 = .64, elbow = PI/2 - VA, rad = s>0 ? .98 : .87;
    const world = (x,y,z) => [X(x),s*y,c.z+z];
    const local = (u,v,z) => world(VHX+u*co-v*si,VY+u*si+v*co,z);
    for (const side of [-1,1]) {
      const z = side * VZ;
      const axial = (profile,material) => {
        // Match the moving valve's lathe facets at both detail settings.
        const g = K.alignY(K.lathe(profile,28),new T.Vector3(b*co,s*si,0));
        a(g.translate(...local(0,0,z)),material);
      };
      const r = s>0 ? 1.50 : 1.25, od = s>0 ? 1.56 : 1.36;
      // Seat insert: relief, contact taper and smaller throat into the bowl.
      axial([[r+.012,.04],[od,.04],[od,.49],[r-.25,.49],[r-.23,.38],
        [r-.12,.26],[r,.12],[r+.012,.04]],'oilSteel');
      axial([[.30,1.86],[.365,1.86],[.45,2.04],[.45,3.98],[.49,4.03],
        [.49,4.11],[.30,4.11],[.30,1.86]],'bronze');
      axial([[.30,3.93],[.555,3.93],[.555,4.21],[.435,4.36],[.30,4.36],[.30,3.93]],'seal');
      axial([[.484,3.16],[.57,3.16],[.57,3.34],[.484,3.34],[.484,3.16]],'mach');

      // Circular throat turns away from the stem, then changes into a D at
      // the knife edge of the splitter. Each half has its own genuine exit.
      const rows = [], polar = (f) => ring(N,t => f(t-PI/4));
      rows.push(polar(t=>local(.49,(r-.25)*Math.cos(t),z+side*(r-.25)*Math.sin(t))));
      for (let i=0;i<=8;i++) {
        const d = elbow*i/8, radius = rad + (r-.30-rad)*Math.max(0,1-i/3);
        rows.push(polar(t => {
          const bend = R-radius*Math.cos(t);
          return local(u0+bend*Math.sin(d),R-bend*Math.cos(d),z+side*radius*Math.sin(t));
        }));
      }
      // Omit an outer window in the elbow, then map its perimeter onto the
      // exact intersection of the curved duct and a straight guide bore.
      const j0=N/2, j1=3*N/4, window=[];
      for(let j=j0;j<j1;j++)window.push(rows[4][j]);
      for(let i=4;i<9;i++)window.push(rows[i][j1]);
      for(let j=j1;j>j0;j--)window.push(rows[9][j]);
      for(let i=9;i>4;i--)window.push(rows[i][j0]);
      const rim=window.map(([x,y,w])=>{
        const v=(s*y-VY)*co-(b*x-VHX)*si, dz=w-c.z-z, k=.48/Math.hypot(v,dz);
        const u=u0+Math.sqrt((R+Math.sqrt(rad*rad-(dz*k)**2))**2-(R-v*k)**2);
        return local(u,v*k,z+dz*k);
      });
      a(loft([window,rim]),mat);
      a(loft([rim,rim.map(([x,y,w])=>local(3.25,(s*y-VY)*co-(b*x-VHX)*si,w-c.z))]),'cast');

      const rx=s>0?.90:.81, rz=s>0?1.98:1.71;
      const split = Array.from({length:N},(_,j)=>{
        if (j<=half) return world(23.59-rx*Math.cos(j*PI/half),5.24,side*rz*Math.sin(j*PI/half));
        return world(23.59+rx*(1-2*(j-half)/(N-half)),5.24,0);
      });
      const oval=polar(t=>world(23.68-rx*Math.cos(t),4.18,side*(1.38+rad*Math.sin(t))));
      rows.push(oval);
      rows.push(oval.map((p,j)=>p.map((v,i)=>.5*(v+split[j][i]))));
      rows.push(split);
      a(loft(rows,true,(i,j)=>i>=4&&i<9&&j>=j0&&j<j1),mat);
      // Two half-perimeters share the crown and floor of the common throat.
      const trunk=[split.slice(0,half+1)];
      for (const [x,y,mix] of [[23.74,5.67,.17],[24.35,6.06,.6],[25.05,6.31,.90],[fx,6.54,1],[fx,7.85,1]]) {
        trunk.push(Array.from({length:half+1},(_,j)=>{
          const t=j*PI/half,[u,v]=flange(s,t);
          return world(x+mix*u-(1-mix)*rx*Math.cos(t),y,side*(mix*v+(1-mix)*rz*Math.sin(t)));
        }));
      }
      a(loft(trunk,false),mat);
      path.push([
        world(fx,7.85,0),world(fx,6.58,side*.32),world(24.35,6.06,side*.57),
        world(23.74,5.67,side*.79),world(23.59,5.24,side*.96),
        world(23.68,4.18,side*1.38),local(u0+R*Math.sin(elbow),R*(1-Math.cos(elbow)),z),
        local(1.38,.55,z),local(.78,.75,z),local(.07,.88,z)
      ]);
    }
  }
}

// A bored cam bridge with an actual annular bearing surface. Both cams share
// the bridge but get separate retaining bolts and polished bearing lands.
function bearing(a,b,hx,cy,z,deck) {
  const x0=deck+8.15, x1=hx+1.68;
  const shape=K.rrect(x1-x0,14.96,.44,b*(x0+x1)/2,0);
  for(const s of [1,-1]) {
    shape.holes.push(K.circ(1.53,b*hx,s*cy));
    const bush=K.lathe([[1.474,-.56],[1.54,-.56],[1.54,.56],[1.474,.56],[1.474,-.56]],32,'z');
    a(bush.translate(b*hx,s*cy,z),'oilSteel');
  }
  shape.holes.push(K.rrHole(2.9,2.04,.66,b*(hx-.52),0));
  a(K.ext(shape,z-.58,z+.58,'z',.05,1,16),'cast');
}
window.FBHeads={layout,build,bearing};
})();
