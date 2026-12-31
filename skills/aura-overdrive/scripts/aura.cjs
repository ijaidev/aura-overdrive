#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process'),{pathToFileURL}=require('node:url');
const {rank,tags,catalog}=require('./music.cjs');
const {mix,checkSound}=require('./sound.cjs');
const pic=require('./picture.cjs'),{check,num}=pic;
const usage=[
  'node aura.cjs tracks',
  'node aura.cjs rank PLAN.json',
  'node aura.cjs preview PLAN.json --out DIR [--open]',
  'node aura.cjs open PLAN.json',
  'node aura.cjs final PLAN.json --track 01 --size 1080 --fps 30 --out DIR',
  'size = short edge in pixels. Paths in PLAN resolve from the plan directory.',
].join('\n');
const load=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
function readOpts(command,args){
  const flags={};
  for(let i=0;i<args.length;i++){
    const key=args[i];
    check((command==='final'?['--track','--size','--fps','--out']:command==='preview'?['--out','--open']:[]).includes(key),'Unexpected argument '+key+'\n'+usage);
    const value=key==='--open'||args[++i];
    check(value&&!(key in flags)&&!String(value).startsWith('--'),'Missing or duplicate '+key);
    flags[key]=value;
  }
  return flags;
}
function openBrowser(file){
  check(typeof file==='string'&&path.extname(file).toLowerCase()==='.html'&&fs.statSync(file,{throwIfNoEntry:false})?.isFile(),'Review HTML missing. Rebuild the preview.');
  const link=pathToFileURL(file).href;
  const [cmd,args]=process.platform==='win32'?['rundll32.exe',['url.dll,FileProtocolHandler',link]]:
    process.platform==='darwin'?['open',[link]]:['xdg-open',[link]];
  const p=spawnSync(cmd,args,{windowsHide:true,stdio:'ignore',timeout:15000});
  if(p.error||p.status!==0)console.error('Open this review in a browser: '+file);
  else console.log('Requested local browser: '+file);
}
function prepare(plan,dir,requireShots){
  if(plan.bpm!=null)check(num(plan.bpm,30,360),'bpm must be a number (30..360).');
  if(plan.hits)check(Array.isArray(plan.hits)&&plan.hits.every(t=>num(t,0,15)),'hits must be seconds in 0..15.');
  if(plan.tags)check(Array.isArray(plan.tags)&&plan.tags.every(t=>typeof t==='string'),'tags must be strings.');
  if(requireShots||plan.shots?.length)plan.shots=pic.timeline(plan,dir);
  if(plan.shots?.length&&!plan.bpm&&plan.shots[0].beats){
    const b=plan.shots.reduce((v,s)=>s.beats+v,0)*4;
    if(b>=100&&b<=200)plan.bpm=b;
  }
  const ordered=rank(plan);
  if(plan.track!=null){
    check(!plan.music,'Select one guide using track or music.');
    const i=ordered.findIndex(t=>t.id===idOf(plan.track));
    check(i>=0,'track must be a library ID from 01 to 12.');
    const [requested]=ordered.splice(i,1);
    ordered.unshift({...requested,score:101});
  }
  if(plan.music){
    const {src,bpm,title}=plan.music;
    check(typeof src==='string'&&src.trim()&&num(bpm,30,360),'music requires src and numeric bpm.');
    const file=path.resolve(dir,src);
    check(fs.statSync(file).isFile(),'Music file missing.');
    ordered.unshift({id:'13',title:title||path.parse(file).name,note:'Project soundtrack',bpm,file,in:plan.music.in??0,score:101});
  }
  return ordered;
}
const idOf=v=>String(v).padStart(2,'0');
const describe=t=>t.id+' '+t.title+' · '+t.bpm+' BPM · '+t.note;
const data=(file,type)=>'data:'+type+';base64,'+fs.readFileSync(file).toString('base64');
function reviewPage(video,plan,tracks,quality,destination){
  const title=plan.title||'Aura Overdrive';
  const model={title,ratio:String(plan.ratio),video:data(video,'video/mp4'),quality,tracks};
  const html=fs.readFileSync(path.join(__dirname,'../assets/review.html'),'utf8');
  const marker='__REVIEW_JSON__';
  check(html.split(marker).length===2,'Review template mismatch.');
  fs.writeFileSync(destination,html.replace(marker,()=>JSON.stringify(model).replaceAll('<','\\u003c')),{flag:'wx'});
}
function version(folder,base,ext){
  let file=path.join(folder,base+ext),i=1;
  while(fs.existsSync(file))file=path.join(folder,base+'-'+(++i)+ext);
  return file;
}
function signature(plan,ordered){
  const h=crypto.createHash('sha256');
  h.update(JSON.stringify(plan));
  const files=new Set([...plan.shots.map(s=>s.src),...(plan.sfx||[]).map(e=>e.src).filter(Boolean),...ordered.filter(t=>t.id==='13').map(t=>t.file)]);
  for(const file of files){
    const s=fs.statSync(file);
    h.update(JSON.stringify([file,s.size,s.mtimeMs]));
  }
  return h.digest('hex');
}
function run(args){
  const [command,planFile,...opts]=args;
  if(!command||command==='--help'||command==='help')return console.log(usage);
  if(command==='tracks'){
    console.log('Tags: '+tags.join(', '));
    return catalog.forEach(t=>console.log(describe(t)+' ['+t.tags.join(', ')+']'));
  }
  check(planFile&&['rank','preview','open','final'].includes(command),usage);
  const flags=readOpts(command,opts);
  const root=path.dirname(path.resolve(planFile));
  const cache=path.join(root,'.aura',path.parse(planFile).name);
  const state=path.join(cache,'review.json');
  if(command==='open'){
    check(fs.existsSync(state),'Run preview first.');return openBrowser(load(state).player);
  }
  const plan=load(planFile);
  const ordered=prepare(plan,root,command!=='rank');
  if(command==='rank'){
    for(const t of ordered)console.log((t.score>100?'user':t.score.toFixed(1))+'\t'+describe(t));
    return;
  }
  if(plan.sfx)for(const e of plan.sfx)if(typeof e?.src==='string'&&e.src)e.src=path.resolve(root,e.src);
  checkSound(plan);
  const draft=command==='preview';
  check(flags['--out'],'Set --out DIR for deliverables.');
  const out=path.resolve(flags['--out']);
  const size=draft?720:Number(flags['--size']),fps=draft?24:Number(flags['--fps']);
  check(Number.isInteger(size)&&size>=144&&size%2===0,'Use --size with an even pixel count (short edge).');
  check(Number.isInteger(fps)&&num(fps,12,120),'Use --fps 12..120, integer.');
  const [w,h]=pic.dims(plan.ratio,size);
  const guide=ordered[0];
  const choice=draft?guide:ordered.find(t=>t.id===idOf(flags['--track']));
  check(choice,'Set --track to the selected two-digit song ID, independent of rank.');
  pic.preflight(plan.shots);
  const stamp=signature(plan,ordered);
  if(!draft){
    check(fs.existsSync(state),'Run preview first.');
    const old=load(state);
    check(old.stamp===stamp&&old.top===guide.id,'Plan, media or guide changed. Refresh the preview before final export.');
  }
  fs.mkdirSync(cache,{recursive:true});
  fs.mkdirSync(out,{recursive:true});
  const name=String(plan.title||'Aura Overdrive').replace(/[<>:"/\\|?*\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,68)||'Aura';
  const label=name+(draft?' - Preview':' - Final')+' - '+choice.id+' - '+size+'p'+fps;
  const temp=fs.mkdtempSync(path.join(cache,'build-'));
  try{
    const wav=path.join(temp,'mix.wav'),video=path.join(temp,'checked.mp4');
    let options=[];
    for(const t of (draft?ordered:[choice])){
      const mp3=draft?path.join(temp,t.id+'.mp3'):null;
      const wave=mix(plan,t,mp3,t.id===choice.id?wav:null);
      if(draft)options.push({id:t.id,title:t.title,note:t.note,bpm:t.bpm,wave,src:data(mp3,'audio/mpeg')});
    }
    // Keep picture timing independent of the auditioned song. Render again from source.
    const stream=pic.render({shots:plan.shots,dir:temp,w,h,fps,bpm:guide.bpm,draft});
    pic.mux(stream,wav,video,fps);
    pic.verify(video,w,h,fps);
    const sheet=version(cache,draft?'preview':'final-'+choice.id,'.jpg');
    pic.sheet(video,sheet,w,h,fps,plan.shots);
    const output=version(out,label,'.mp4');
    fs.copyFileSync(video,output,fs.constants.COPYFILE_EXCL);
    const report={video:output,track:choice.id,title:choice.title,size:[w,h],fps,seconds:15,sheet};
    if(draft){
      report.player=version(out,name+' - Review','.html');
      reviewPage(output,plan,options,size+'p · '+fps+' fps',report.player);
      report.order=ordered.map(t=>t.id);
      fs.writeFileSync(state,JSON.stringify({...report,stamp,top:guide.id},null,2));
    }else{
      fs.writeFileSync(version(cache,'final-'+choice.id,'.json'),JSON.stringify({...report,stamp},null,2));
    }
    console.log(JSON.stringify(report,null,2));
    if(draft&&flags['--open'])openBrowser(report.player);
  }finally{
    for(const name of fs.readdirSync(temp))fs.unlinkSync(path.join(temp,name));
    fs.rmdirSync(temp);
  }
}
try{run(process.argv.slice(2))}catch(e){console.error('Aura: '+e.message);process.exitCode=1}
