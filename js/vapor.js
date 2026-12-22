// An illustration of the rear outlet, downstream of the displayed front
// catalyst. The simulator supplies visible condensate and water on the wall.
// No extra animation frame, second WebGL context or network assets.
(function(){
'use strict';
const sat=v=>Math.min(1,Math.max(0,v));
const sq=v=>v*v;
const smooth=v=>{v=sat(v);return v*v*(3-2*v)};
const shine=v=>1/sq(1+v*v);
const center=.85, lip=.258, oval=.62, pitch=.083;

function rng(seed){
  return ()=>{
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
    return (seed>>>0)/4294967296;
  };
}
function bitmap(canvas,w,h,paint){
  const layer=canvas.ownerDocument.createElement('canvas');
  layer.width=w;layer.height=h;
  const ctx=layer.getContext('2d'),image=ctx.createImageData(w,h);
  paint(image.data,w,h);
  ctx.putImageData(image,0,0);
  return layer;
}

// Static, softly lit underbody and brushed tube. Calculate the cylindrical
// reflections once at the size of the inset. Units are fractions of its height.
function steel(data,w,h){
  const rand=rng(3057);
  let i=0;
  for(let row=0;row<h;row++)for(let col=0;col<w;col++){
    const x=(col+.5)/h-center,y=(row+.5)/h-.53;
    const u=x+pitch*y,v=y-pitch*x;
    const grain=(rand()+rand()-1);
    const road=smooth((y-.009)/.29);
    let l=59+10*y-19*road-11*shine((y-.088)*8)+grain*(3+8*road);
    let tint=6,warm=0;
    const bumper=y+.22+.042*u+.22*sq(Math.max(0,x-.12))+.138*shine((x+.035)*2.7);
    if(bumper<0){
      l=13+13*smooth(-bumper*12)+18*shine((bumper+.028)*110)
        +37*shine((bumper+.145)*23)-22*shine((bumper+.089)*95)+grain*7;
      tint=3;
    }
    const shadow=smooth((.54-x)/.63);
    l*=1-.70*shadow;
    const r=Math.sqrt(sq(u/oval)+v*v);
    const radius=lip+Math.min(0,u)*.036;
    if(r<=lip){
      // The deep bore absorbs most incoming light. Light catches the inner
      // wall opposite the eye, then the rolled edge turns back to the body.
      const d=lip-r;
      const n=v/lip;
      if(d<.023){
        const a=d/.023;
        l=74+86*shine((a-.32)*4.7)-25*a+74*shine((n+.52)*3.5)
          +45*shine((n-.71)*9)+grain*35;
        l*=1-.45*shine((n-.23)*4)-.3*shine((n+.86)*9);
        tint=1;warm=6;
      }else{
        const depth=r/(lip-.023);
        const val=depth**5*(.35+.65*sat(u/.12+.32));
        l=5+val*(33+35*shine((n-.42)*6)+grain*12);
        warm=val*4;tint=1+3*val;
      }
    }else if(u<0&&Math.abs(v)<=radius){
      const n=v/radius;
      const edge=u+oval*Math.sqrt(Math.max(0,sq(radius)-v*v));
      const scratch=Math.sin(n*250+u*.83)+.6*Math.sin(n*477-u*7);
      l=60+123*shine((n+.45)*4)+83*shine((n+.53)*21)
        +40*shine((n+.073)*12)-36*shine((n-.21)*4)
        +52*shine((n-.65)*6)+38*shine((n-.85)*24)
        +grain*22+scratch*4;
      l+=55*shine((edge+.035)*122)-30*shine((edge+.051)*185);
      l*=.25+.75*smooth((x+.8)/.5);
      l*=.45+.55*smooth((1-Math.abs(n))*6);
      tint=5;warm=12*shine((n-.59)*3);
    }
    const vignette=1-.31*sat(sq(x/((w/h-center)*1.1))+sq(y*1.44));
    data[i++]=(l+warm-tint*.68)*vignette;
    data[i++]=(l+warm*.47)*vignette;
    data[i++]=(l+tint)*vignette;
    data[i++]=255;
  }
}

// Cache three irregular scattering masks with several scales of detail.
// These are water droplets suspended in air. Cold air alone is invisible.
const TILE=84;
function fog(data,w){
  const rand=rng(5923),noise=new Float32Array(64*64);
  for(let i=0;i<noise.length;i++)noise[i]=rand()-.5;
  function field(x,y){
    const a=x|0,b=y|0,k=a+64*b;
    const tx=smooth(x-a),ty=smooth(y-b);
    return ((1-tx)*noise[k]+tx*noise[k+1])*(1-ty)+
      ((1-tx)*noise[k+64]+tx*noise[k+65])*ty;
  }
  for(let y=0;y<TILE;y++)for(let x=0;x<w;x++){
    const u=(x%TILE+.5)/TILE,v=(y+.5)/TILE;
    const a=x/TILE,b=y/TILE;
    const grain=field(a*3,b*3)+.68*field(a*7,b*7)+.32*field(a*17,b*17);
    const t=sat(1-sq(2*u-1)-sq(2*v-1));
    const i=(x+y*w)*4;
    data[i]=227;data[i+1]=233;data[i+2]=240;
    data[i+3]=255*t*t*sat(.57+1.14*grain);
  }
}

function bead(ctx,x,y,r){
  ctx.fillStyle='rgba(21,28,35,.8)';
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='rgba(200,217,229,.8)';
  ctx.beginPath();ctx.arc(x+.12*r,y+.29*r,r*.64,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='white';
  ctx.beginPath();ctx.arc(x-.32*r,y-.36*r,r*.3,0,Math.PI*2);ctx.fill();
}

function create(canvas){
  const ctx=canvas.getContext('2d',{alpha:false});
  let still=null,masks=null,lastTime=-1,lastWet=-1,lastVapor=-1;
  let phase=0,drop=0,dripped=-1;
  const reduced=!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function clear(){lastTime=-1;lastWet=lastVapor=-1;phase=drop=0;dripped=-1}
  function draw(s){
    const t=s.thermal;
    if(!t||!ctx||!canvas.clientWidth||!canvas.clientHeight)return;
    const scale=Math.min(2,globalThis.devicePixelRatio||1);
    const w=Math.round(canvas.clientWidth*scale),h=Math.round(canvas.clientHeight*scale);
    const wet=sat(t.water),density=s.st==='run'?sat(t.vapor):0;
    const changed=wet!==lastWet||density!==lastVapor;
    const dt=lastTime<0?0:Math.max(0,Math.min(.15,s.time-lastTime));
    const resized=!still||canvas.width!==w||canvas.height!==h;
    if(!resized&&!changed&&(!dt||reduced||(!wet&&!density)))return;
    if(resized){
      canvas.width=w;canvas.height=h;
      still=bitmap(canvas,w,h,steel);
    }
    lastTime=s.time;lastWet=wet;lastVapor=density;
    ctx.globalAlpha=1;
    ctx.drawImage(still,0,0);
    if(!density&&!wet)return;

    // Apparent flow increases with displaced volume and gas expansion.
    // Integrate rather than multiplying by absolute time on throttle changes.
    const flow=sat(Math.sqrt(s.rpm/6500*(.14+.86*s.load)*(t.tail+273.15)/540));
    if(!reduced){
      phase=(phase+dt*(.38+flow*1.45))%1;
      if(wet>.01&&s.st==='run'){
        drop+=dt*.37*wet;
        if(drop>=1){drop-=1;dripped=s.time}
      }else if(!wet){drop=0;dripped=-1}
    }
    if(wet>.01){
      ctx.globalAlpha=Math.sqrt(wet);
      bead(ctx,(center-.097)*h,.727*h,.012*h);
      bead(ctx,(center+.011)*h,.764*h,.009*h);
      bead(ctx,(center+.059)*h,.741*h,.014*h);
      // A bead grows at the lower lip, then falls under gravity.
      bead(ctx,(center-.021)*h,(.779+.017*drop)*h,(.008+drop*.017)*h);
      const fall=s.time-dripped;
      if(fall>=0&&fall<.07)bead(ctx,(center-.021+fall*flow)*h,
        (.799+47*fall*fall)*h,.024*h);
    }
    if(density>.003){
      if(!masks)masks=bitmap(canvas,3*TILE,TILE,fog);
      const span=w/h-center;
      const opacity=Math.sqrt(density)*.31;
      // The widening plume entrains room air and loses momentum. Buoyancy
      // lifts the diluted far end more strongly when the outlet is hot.
      const rise=.17+.21*sat((t.tail-t.ambient)/160);
      for(let i=0;i<27;i++){
        const age=(phase+i/27)%1;
        const d=age*(1.38-.38*age);
        const swirl=Math.sin(12*age+1.7*i);
        const radial=.58+age*(.97+.32*swirl);
        const x=center+d*span;
        const y=.53+.085*d-.05*age-rise*age*age+.094*Math.sin(i*4.7)+.119*swirl*age;
        const size=h*radial;
        ctx.globalAlpha=opacity*smooth(age*25)*(1-age)**1.55*(.86+.25*swirl);
        ctx.drawImage(masks,(i%3)*TILE,0,TILE,TILE,x*h-size*.655,y*h-size*.5,size*1.31,size);
      }
    }
    ctx.globalAlpha=1;
  }
  return {draw,clear};
}

const api={create,mistAtlas:canvas=>bitmap(canvas,3*TILE,TILE,fog)};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else window.FBVapor=api;
})();
