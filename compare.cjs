// Optional offline, local comparison. Images supplied in top, front, oblique order.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const build=require('./build.cjs');
const {refs,coordinates,register,project}=require('./tests/photos.cjs');
(async()=>{
  if(process.argv.length!==5)throw new Error('Usage: node compare.cjs top.png front.png oblique.png');
  const model=await FBModel.build();
  model.ENG.updateMatrixWorld(true);
  const p=coordinates(model);
  const data=refs.map((ref,i)=>{
    const pose=register(ref,p);
    const checks=Object.entries(ref.check).map(([id,photo])=>{
      if(!p[id])throw Error('Missing point '+id);
      const mesh=project(p[id],pose);
      const error=100*Math.hypot(mesh[0]-photo[0],mesh[1]-photo[1])/ref.width;
      return {id,photo,mesh,error};
    });
    const image=fs.readFileSync(process.argv[i+2]);
    if(image.toString('ascii',1,4)!=='PNG'||image.readUInt32BE(16)!==1000||image.readUInt32BE(20)!==pose[7]*2)
      throw new Error('Use the original '+ref.name+' PNG with the measured frame size.');
    return {pose,checks,width:ref.width,image:'data:image/png;base64,'+image.toString('base64')};
  });
  const html=fs.readFileSync(path.join(__dirname,'compare.html'),'utf8');
  build(html.replace('/*REFERENCE_DATA*/null',()=>JSON.stringify(data)),'FB20-Phase-5.5-comparison.html');
})().catch(err=>{console.error(err);process.exitCode=1});
