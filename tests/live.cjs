// Optional browser acceptance run after node build.cjs --pages.
// Uses Playwright Chromium and only local files. Each layout has the same 20 gates.
'use strict';
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {chromium}=require('playwright');
const url=pathToFileURL(path.join(__dirname,'../dist/index.html')).href;
async function exercise(browser,width,height){
  const mobile=width<=900,tag=width+'x'+height;
  const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,
    reducedMotion:'no-preference',colorScheme:'dark'});
  page.setDefaultTimeout(14000);
  const errors=[],carRequests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',request=>{
    if(/impreza/i.test(request.url()))carRequests.push(request.url());
  });
  let passed=0,gate='';
  const check=async(name,test)=>{
    gate=name;
    await test();
    passed++;
  };
  const wait=f=>page.waitForFunction(f);
  const read=f=>page.evaluate(f);
  async function noMobileCar(){
    assert.equal(await page.locator('#car, #carBody, #carPlume').count(),0);
    assert.deepEqual(carRequests,[],'Mobile loaded the desktop car asset');
  }
  const click=id=>mobile?page.tap('#'+id):page.click('#'+id);
  const touch=mobile?await page.context().newCDPSession(page):null;
  async function hold(id){
    const target=page.locator('#'+id);
    await target.scrollIntoViewIfNeeded();
    const b=await target.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
    if(mobile)await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    else{await page.mouse.move(x,y);await page.mouse.down()}
  }
  async function release(cancel=false){
    if(mobile)await touch.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
    else await page.mouse.up();
  }
  try{
    // Sample the graph without touching the output gain or the user's volume.
    await page.addInitScript(()=>{
      const create=AudioContext.prototype.createGain;
      AudioContext.prototype.createGain=function(){
        const gain=create.call(this),meter=this.createAnalyser();
        meter.fftSize=2048;gain.connect(meter);
        const data=new Float32Array(meter.fftSize);
        window.audible=()=>{
          meter.getFloatTimeDomainData(data);
          return this.state==='running'&&data.some(s=>Math.abs(s)>.0001);
        };
        return gain;
      };
      window.slide=value=>{
        const slider=document.getElementById('tear');
        slider.value=value;slider.dispatchEvent(new Event('input',{bubbles:true}));
      };
    });
    await check('cold start from the main starter',async()=>{
      await page.goto(url);
      await page.waitForFunction(()=>window.__fb?.framesDrawn>0,null,{timeout:45000});
      await hold('start');await wait(()=>__fb.S.st==='run'&&__fb.S.rpm>500);await release();
    });
    await check('open while running',async()=>{
      const before=await read(()=>__fb.S.angle);
      await click('explode');await wait(()=>__fb.e>=7.99);
      assert(await read(()=>__fb.S.mode==='free'&&__fb.S.burn&&__fb.S.st==='run'&&__fb.S.angle)>before);
    });
    await check('exploded engine audio',()=>wait(()=>audible()));
    await check('controls fit and can be hit',async()=>{
      await page.locator('#stage').scrollIntoViewIfNeeded();
      assert(await read(()=>{
        const rect=id=>document.getElementById(id).getBoundingClientRect(),s=rect('stage');
        return ['liveRev','liveStart','liveSlow'].every(id=>{
          const r=rect(id);
          return r.height>=44&&r.width>=44&&r.x>=s.x&&r.right<=s.right&&r.bottom<=s.bottom&&
            document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id===id;
        })&&document.body.scrollWidth<=innerWidth;
      }));
    });
    await check(mobile?'no vehicle DOM or image requests':'visible Impreza and light mist on dark background',async()=>{
      if(mobile)return noMobileCar();
      await wait(()=>document.querySelector('#car img').naturalWidth===1080&&!document.querySelector('#car').hidden);
      await wait(()=>document.querySelector('#carPlume').width===216);
      const pixels=await read(()=>{
        const c=document.querySelector('#carPlume'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        let bright=0;
        for(let i=0;i<d.length;i+=4)if(d[i+3]>30&&d[i]>170)bright++;
        return bright;
      });
      assert(pixels>100,'Too little visible mist ('+pixels+' pixels)');
    });
    await check('connected piston and crank motion',async()=>{
      const pin=await read(()=>__fb.M.A.pistons[1][0].instanceMatrix.array[12]);
      await page.waitForFunction(x=>Math.abs(__fb.M.A.pistons[1][0].instanceMatrix.array[12]-x)>1,pin);
      assert(await read(()=>{
        const {A,P}=__fb.M;
        return A.crank.rotation.z===A.fly.rotation.z&&['pistons','rods','fly'].every(id=>
          P[id].g.visible&&P[id].h[1].position.x===0&&P[id].g.position.z===0);
      }));
    });
    await check('timed valves at full teardown',()=>wait(()=>{
      const {P,A}=__fb.M;
      return P.valR.g.visible&&P.valL.g.visible&&A.valves[1].items.some(v=>v.lift>.3)
        &&Math.abs(A.crank.rotation.z-2*A.sprk[0].rotation.z)<1e-6;
    }));
    await check('rev to 3500 rpm and above',async()=>{
      await hold('liveRev');
      await wait(()=>__fb.S.thr===1&&__fb.S.rpm>3500&&document.querySelector('#liveRPM').textContent===document.querySelector('#vRpm').textContent);
    });
    await check(mobile?'engine mount responds under throttle':'body reacts under throttle',async()=>{
      const poses=await page.evaluate(async mobile=>{
        const el=document.querySelector('#carBody'),poses=new Set();
        for(let i=0;i<10;i++){
          await new Promise(requestAnimationFrame);
          if(mobile)poses.add(__fb.M.ENG.rotation.z);
          else if(el.style.transform)poses.add(el.style.transform);
        }
        return poses.size;
      },mobile);
      assert(poses>=2);
    });
    await check('release or touch cancellation restores idle',async()=>{
      await release(true);await wait(()=>__fb.S.thr===0&&__fb.S.rpm<2300&&__fb.S.st==='run');
    });
    await check('slow view keeps real-time sound and 40 to 1 shaft ratio',async()=>{
      await click('liveSlow');await wait(()=>document.querySelector('#slow').checked&&audible());
      const ratio=await read(async()=>{
        const tick=()=>new Promise(requestAnimationFrame),angle=()=>__fb.M.A.crank.rotation.z*180/Math.PI;
        await tick();const start=angle(),actual=__fb.S.angle;
        for(let i=0;i<6;i++)await tick();
        return (__fb.S.angle-actual)/(angle()-start);
      });
      assert(Math.abs(ratio-40)<2,'ratio '+ratio);
    });
    await check('ignition order and combustion light',async()=>{
      await wait(()=>__fb.M.ENG.children.some(c=>c.isSprite&&c.visible&&c.material.opacity>.05));
      const vals=await read(async()=>{
        const order=[],end=performance.now()+4500;
        while(order.length<5&&performance.now()<end){
          await new Promise(requestAnimationFrame);
          const n=document.querySelector('#liveOrder .firing')?.textContent;
          if(n&&n!==order.at(-1))order.push(n);
        }
        return order.join('');
      });
      assert(vals.length===5&&'132413241324'.includes(vals),vals);
      await click('liveSlow');
      // Let the renderer return to the real-time crank angle before testing pause.
      await page.waitForFunction(n=>!document.querySelector('#slow').checked&&__fb.framesDrawn>n,
        await read(()=>__fb.framesDrawn));
    });
    await check(mobile?'pause freezes shaft then resumes':'pause freezes shaft and car then resumes',async()=>{
      await page.keyboard.press('p');
      const snapshot=()=>[__fb.S.angle,__fb.M.A.crank.rotation.z,document.querySelector('#carBody')?.style.transform];
      const pose=await read(snapshot);await page.waitForTimeout(200);assert.deepEqual(await read(snapshot),pose);
      await page.keyboard.press('p');await page.waitForFunction(a=>__fb.S.angle>a,pose[0]);
    });
    await check('scrub back and forth with the pedal held',async()=>{
      await page.keyboard.down('w');
      for(const k of [4.25,1,6,8]){
        await page.evaluate(v=>slide(v),k);
        await page.waitForFunction(v=>__fb.e===v&&__fb.S.thr===1&&__fb.S.st==='run'&&audible(),k);
      }
      await page.keyboard.up('w');
    });
    await check(mobile?'stop at full teardown and lock throttle':'stop at full teardown and clear exhaust',async()=>{
      await click('liveStart');
      await wait(()=>__fb.S.rpm===0&&__fb.e===8&&!document.querySelector('#liveStart').disabled);
      if(mobile){
        assert(await read(()=>__fb.S.st==='off'&&__fb.S.thr===0&&document.querySelector('#liveRev').disabled));
        return noMobileCar();
      }
      assert(await read(()=>{
        const c=document.querySelector('#carPlume');
        return __fb.S.st==='off'&&!document.querySelector('#carBody').style.transform&&
          !c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v);
      }));
    });
    await check('restart fully exploded',async()=>{
      await hold('liveStart');await wait(()=>__fb.S.st==='run'&&__fb.e===8&&audible());await release();
    });
    await check('dyno load with teardown open',async()=>{
      await click('dyno');await hold('liveRev');await wait(()=>__fb.S.mode==='dyno'&&__fb.S.brakeNm>20&&__fb.e===8);await release();
    });
    await check('Service locks ignition and supports hand rotation',async()=>{
      await click('service');await wait(()=>__fb.S.st==='off'&&document.querySelector('#start').disabled&&document.querySelector('#liveBar').hidden);
      const angle=await read(()=>__fb.S.angle);await click('handNext');
      assert(Math.abs(await read(()=>__fb.S.angle)-angle-15)<.01);
    });
    await check('Drive enforces clutch interlock',async()=>{
      await click('drive');
      await read(()=>{
        const clutch=document.querySelector('#driveClutch');
        clutch.value=0;clutch.dispatchEvent(new Event('input',{bubbles:true}));
      });
      await wait(()=>__fb.S.drive.clutchPedal<.1);
      await hold('liveStart');await page.waitForTimeout(200);
      assert(await read(()=>__fb.S.mode==='drive'&&__fb.S.st==='off'&&__fb.e===8));await release();
    });
    await check('reassemble while running without stuck rev or script errors',async()=>{
      await click('free');await hold('liveStart');await wait(()=>__fb.S.st==='run');await release();
      await hold('liveRev');await wait(()=>__fb.S.thr===1);
      await read(()=>slide(0));await release();
      await wait(()=>__fb.S.thr===0&&__fb.e===0&&__fb.S.st==='run'&&document.querySelector('#liveBar').hidden);
      if(mobile)await noMobileCar();
      assert.deepEqual(errors,[]);
    });
  }catch(error){
    console.error(tag,gate,error.message,errors,await read(()=>window.__fb&&
      [__fb.e,__fb.S.mode,__fb.S.st,__fb.S.rpm,__fb.S.thr]).catch(()=>null));
    process.exitCode=1;
  }finally{
    console.log(tag,passed+'/20',passed*5+'%');
    await page.close();
  }
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--enable-unsafe-swiftshader','--disable-background-networking']});
  try{for(const [w,h] of [[1366,820],[390,844],[320,568],[820,1180]])await exercise(browser,w,h)}
  finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
