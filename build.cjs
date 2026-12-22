// Build a portable HTML file or a static site for GitHub Pages. No npm install.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const fontLink='<link rel="stylesheet" href="vendor/fonts.css">';
const externalScript=/<script src="([^"]+)"[ ]*><\/script>/g;
const digest=data=>createHash('sha256').update(data).digest('hex').slice(0,16);
const inlineFont=(_,file)=>{
  const data=fs.readFileSync(path.join(__dirname,'vendor',file));
  return 'url(data:font/woff2;base64,'+data.toString('base64')+')';
};
const styles=read('vendor/fonts.css').replace(/url\(([^)]+)\)/g,inlineFont);
const inlineScript=(_,file)=>'<script>\n'+read(file.split("?")[0]).replace(/<\/script/gi,'<\\/script')+'\n</script>';
function imageSources(template,url){
  return template.replace(/\bsrc="(images\/[\w.-]+\.webp)"/g,(_,file)=>{
    const data=fs.readFileSync(path.join(__dirname,file));
    return 'src="'+url(file,data)+'"';
  });
}
function build(template,filename){
  const bundle=imageSources(template,(_,data)=>'data:image/webp;base64,'+data.toString('base64'))
    .replace(fontLink,()=>'<style>'+styles+'</style>')
    .replace(externalScript,inlineScript)
    .replace('</body>',()=>'<script type="text/plain" id="licenses">\n'+read('vendor/LICENSES.txt')+'\n</script>\n</body>');
  if(/<script src=|<link rel="stylesheet"|src="images\//.test(bundle))throw new Error('External asset in standalone build');
  const out=path.resolve(__dirname,'..',filename);
  fs.writeFileSync(out,bundle);
  console.log('Wrote',out);
}

// A relative URL keeps project sites working under /repository-name/. Split
// three.js from the application so a simulator edit can reuse cached libraries.
function pages(){
  const files=new Map();
  function asset(name,data){
    const {name:stem,ext}=path.parse(name);
    const src='assets/'+stem+'.'+digest(data)+ext;
    files.set(src,Buffer.from(data));
    return src;
  }
  const css=read('vendor/fonts.css').replace(/url\(([^)]+)\)/g,(_,file)=>{
    const src=asset(file,fs.readFileSync(path.join(__dirname,'vendor',file)));
    return 'url('+src+')';
  });
  const scripts=[];
  const template=imageSources(read('index.html'),asset).replace(externalScript,(_,src)=>{
    scripts.push(src.split('?')[0]);
    return '';
  });
  const start='<script>window.FBStart();</script>';
  const library=scripts.shift();
  if(!library?.startsWith('vendor/three')||!scripts.length||!template.includes(start)||!template.includes(fontLink)){
    throw new Error('Check the script order and font link in index.html');
  }
  const three=asset('three.js',read(library));
  const app=asset('fb20.js',scripts.map(read).join('\n;\n')+'\n;window.FBStart();\n');
  // Both requests start in the head. defer preserves execution order and lets
  // the page render while these files download. Keep font-display:swap.
  const html=template.replace(start,'').replace(fontLink,()=>[
    '<style>'+css+'</style>',
    '<script defer src="'+three+'"></script>',
    '<script defer src="'+app+'"></script>',
    '<link rel="license" href="LICENSES.txt">'
  ].join('\n'));
  files.set('index.html',Buffer.from(html));
  // Separate, opt-in device test. The simulator never fetches the harness.
  files.set('motion.html',Buffer.from(read('tests/motion.html')));
  files.set('LICENSES.txt',Buffer.from(read('vendor/LICENSES.txt')));
  return files;
}
function writePages(folder='dist'){
  const dir=path.join(__dirname,folder),files=pages();
  const assets=path.join(dir,'assets');
  fs.mkdirSync(assets,{recursive:true});
  if(folder==='docs')fs.writeFileSync(path.join(dir,'.nojekyll'),'');
  for(const [file,data] of files)fs.writeFileSync(path.join(dir,file),data);
  // Clean up only our superseded, unedited bundles on a local rebuild.
  const stems=new Set([...files.keys()].map(file=>file.replace(/\.[a-f0-9]{16}\./,'.')));
  for(const entry of fs.readdirSync(assets,{withFileTypes:true})){
    const match=/\.([a-f0-9]{16})\./.exec(entry.name);
    if(!match||!entry.isFile()||files.has('assets/'+entry.name))continue;
    if(!stems.has('assets/'+entry.name.replace(match[0],'.')))continue;
    const src=path.join(assets,entry.name);
    if(digest(fs.readFileSync(src))===match[1])fs.unlinkSync(src);
  }
  console.log('Wrote',files.size,'files to',dir);
}
module.exports=build;
module.exports.pages=pages;
if(require.main===module){
  if(process.argv.length===2)build(read('index.html'),'FB20-Phase-5.5.html');
  else if(process.argv.length===3&&process.argv[2]==='--pages')writePages();
  else if(process.argv.length===3&&process.argv[2]==='--docs')writePages('docs');
  else throw new Error('Usage: node build.cjs [--pages|--docs]');
}
