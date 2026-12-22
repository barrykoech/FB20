// Local checks for the deployment artifact. No network access or npm packages.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createHash}=require('node:crypto'),{gzipSync}=require('node:zlib');
const {pages}=require('../build.cjs');
const root=path.join(__dirname,'..');
const files=pages(),html=files.get('index.html').toString();
const base=new URL('https://example.github.io/engine-test/');
const links=[...html.matchAll(/(?:href|src)="([^"]+)"|url\(([^)]+)\)/g)]
  .map(m=>m[1]||m[2]).filter(p=>!p.startsWith('#')&&!p.startsWith('data:'));
for(const link of links){
  const url=new URL(link,base);
  assert.ok(url.href.startsWith(base.href),link+' escapes the project URL');
  assert.ok(files.has(url.pathname.slice(base.pathname.length)),link+' missing');
}
assert.deepEqual(new Set(links.concat('index.html','motion.html')),new Set(files.keys()));
assert.deepEqual(files.get('motion.html'),fs.readFileSync(path.join(root,'tests/motion.html')));
assert.ok(!html.includes('motion.html'),'the simulator must not load the device test');
assert.deepEqual(files.get('LICENSES.txt'),fs.readFileSync(path.join(root,'vendor/LICENSES.txt')));
const [car]=links.filter(src=>/^assets\/impreza\.[a-f0-9]{16}\.webp$/.test(src));
assert.ok(car,'missing vehicle locator image');
const image=files.get(car);
assert.deepEqual(image,fs.readFileSync(path.join(root,'images/impreza.webp')));
assert.equal(image.toString('ascii',0,4),'RIFF');
assert.equal(image.readUInt32LE(4)+8,image.length);
assert.equal(image.toString('ascii',8,12),'WEBP');
const scripts=[...html.matchAll(/<script defer src="([^"]+)"><\/script>/g)].map(m=>m[1]);
assert.equal(scripts.length,2);
assert.match(scripts[0],/^assets\/three\./);
assert.match(scripts[1],/^assets\/fb20\./);
assert.ok(html.indexOf(scripts[1])<html.indexOf('</head>'));
assert.equal(html.match(/font-display:swap/g).length,4);
const app=files.get(scripts[1]).toString();
assert.ok(app.endsWith(';window.FBStart();\n'));
for(const name of ['drivetrain','driver','thermal','instruments','vapor','vehicle','sim','cycle','dsp','sound','model','orbit','dashboard']){
  assert.ok(app.includes(fs.readFileSync(path.join(root,'js',name+'.js'),'utf8')),name+' changed during bundling');
}
// Run the deferred scripts in document order, stopping at the DOM entry point.
const context=vm.createContext({FBK_DETAIL:.55});
context.window=context.self=context;
for(const filename of scripts){
  const code=files.get(filename).toString().replace(/;window\.FBStart\(\);\n$/,'');
  vm.runInContext(code,context,{filename});
}
assert.equal(context.FBK.detail,.55,'small-screen detail setting lost');
for(const name of ['FBDrivetrain','FBDriver','FBThermal','FBInstruments','FBVapor','FBVehicle','FBAudioPacket','FBSim','FBCycle','FBDSP','FBSound','FBModel','FBGeometry','FBDetail','FBPerformance','FBOrbit','FBStart']){
  assert.ok(context[name],name+' missing from Pages');
}
let transfer=0;
for(const [name,data] of files){
  if(name.startsWith('assets/')){
    const hash=createHash('sha256').update(data).digest('hex').slice(0,16);
    assert.ok(name.includes('.'+hash+'.'),'stale hash for '+name);
  }
  if(name.endsWith('.woff2'))assert.equal(data.toString('ascii',0,4),'wOF2');
  // Count the compressed fonts and image in full, and gzip only JS/HTML.
  if(name!=='LICENSES.txt'&&name!=='motion.html')transfer+=/\.(woff2|webp)$/.test(name)?data.length:gzipSync(data).length;
}
assert.ok(transfer<600_000,'exceeded the 600 KB web payload budget');

const active=path.join(root,'.github/workflows/pages.yml');
const workflow=fs.readFileSync(fs.existsSync(active)?active:path.join(root,'examples/pages.yml'),'utf8');
assert.match(workflow,/node build\.cjs --pages\s+node tests\/pages\.cjs --verify-dist/);
assert.match(workflow,/path: dist\s/);
assert.match(workflow,/needs: build\s/);
for(const name of ['checkout','setup-node','configure-pages','upload-pages-artifact','deploy-pages']){
  assert.match(workflow,new RegExp('uses: actions/'+name+'@[a-f0-9]{40}\\s'));
}
for(const folder of ['dist','docs']){
  if(!process.argv.includes('--verify-'+folder))continue;
  const dir=path.join(root,folder);
  if(folder==='docs')assert.equal(fs.statSync(path.join(dir,'.nojekyll')).size,0);
  for(const [name,data] of files)assert.ok(fs.readFileSync(path.join(dir,name)).equals(data),name);
  for(const file of fs.readdirSync(dir,{recursive:true})){
    const info=fs.lstatSync(path.join(dir,file));
    if(info.isDirectory()&&file==='assets')continue;
    if(folder==='docs'&&file==='.nojekyll'&&info.isFile()&&info.nlink===1)continue;
    assert.ok(info.isFile()&&info.nlink===1&&files.has(file.split(path.sep).join('/')),
      'unexpected file in Pages upload: '+file);
  }
}
console.log('Pages passed subpath, asset, source and workflow checks.',
  files.size,'files, estimated initial transfer',transfer,'bytes.');
