'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const base=['-nostdin','-v','error','-y','-filter_threads','2','-threads','3'];
function call(bin,args,opts={}){
  const p=spawnSync(bin,args,{windowsHide:true,maxBuffer:16*1024*1024,...opts});
  if(p.error)throw new Error(bin+' '+p.error.message);
  if(p.status!==0)throw new Error(bin+' '+String(p.stderr||'').trim().slice(-1000));
  return String(p.stdout||'').trim()
}
function ff(...args){return call('ffmpeg',[...base,...args])}
function probe(file){
  return JSON.parse(call('ffprobe',['-v','error','-show_entries','format=duration:stream=width,height,codec_type,codec_name,nb_frames,avg_frame_rate,duration,channels,sample_rate','-of','json',file]));
}
function check(yes,msg){if(!yes)throw new Error(msg)}
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
function dims(ratio,size){
  let pair=String(ratio).trim().match(/^(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)$/);
  check(pair,'Set ratio as W:H, e.g. 9:16, 16:9 or 4:5.');
  const k=Number(pair[1])/Number(pair[2]);
  check(Number.isFinite(k)&&k>0,'Ratio must be positive.');
  const long=2*Math.round(size*Math.max(k,1/k)/2);
  check(long<=16384,'Long edge exceeds 16384 px. Choose a smaller short edge.');
  return k<1?[size,long]:[long,size];
}
const fxTypes=['hit','rush','whip','glitch','clean','still'];
function timeline(plan,dir){
  const shots=plan.shots;
  check(Array.isArray(shots)&&shots.length,'Add shots[] with src and end or beats.');
  const byBeat=shots[0].beats!==undefined;
  let total=0;
  for(const s of shots){
    check(s&&(byBeat?num(s.beats,.01,1000)&&s.end==null:num(s.end,0,15)&&s.beats==null),
      'Use positive beats on every shot OR cumulative end seconds on every shot.');
    if(byBeat)total+=s.beats;
  }
  let pos=0,previous=0;
  return shots.map((s,i)=>{
    let end=byBeat?15*(pos+=s.beats)/total:s.end;
    if(i===shots.length-1){check(Math.abs(15-end)<.0001,'Last end must equal 15 seconds.'); end=15}
    const start=previous;previous=end;
    const tag='Shot '+(i+1)+' ';
    const fx=s.fx??'hit';
    check(fxTypes.includes(fx),tag+'fx must be '+fxTypes.join(', '));
    check(end>start&&Math.round(end*24)>Math.round(start*24),tag+'needs at least one frame at 24 fps.');
    check(typeof s.src==='string'&&s.src.trim(),tag+'requires src.');
    const src=path.resolve(dir,s.src),offset=s.in??0,speed=s.speed??1;
    check(num(offset,0,1e6)&&num(speed,.01,100),tag+'in or speed out of range.');
    const focus=s.focus??[.5,.5],to=s.to??focus;
    for(const v of [focus,to])check(Array.isArray(v)&&v.length===2&&v.every(x=>num(x,0,1)),tag+'focus/to must be normalized [x,y].');
    const zoom=s.zoom??({hit:[1.02,1.13],rush:[1.02,1.37],glitch:[1.22,1.04],whip:[1.15,1.06],clean:[1,1],still:[1,1]})[fx];
    check(Array.isArray(zoom)&&zoom.length===2&&zoom.every(z=>num(z,1,8)),tag+'zoom must be [start,end] in 1..8.');
    check(s.loop==null||typeof s.loop==='boolean',tag+'loop must be boolean.');
    return {...s,src,fx,focus,to,zoom,start,end,speed,in:offset};
  });
}
function preflight(shots){
  const seen=new Map();
  for(const [i,s] of shots.entries()){
    check(fs.existsSync(s.src)&&fs.statSync(s.src).isFile(),'Missing shot '+(i+1)+': '+s.src);
    if(!seen.has(s.src))seen.set(s.src,probe(s.src));
    const info=seen.get(s.src),v=info.streams.find(o=>o.codec_type==='video');
    check(v&&v.width&&v.height,'No video or image stream in '+s.src);
    s.image=/\.(png|jpe?g|bmp|tiff?|webp|avif)$/i.test(s.src);
    const duration=Number(v.duration||info.format?.duration);
    if(!s.image&&Number.isFinite(duration)){
      check(s.in<duration,'Shot '+(i+1)+' starts after source ends.');
      const needed=(s.end-s.start)*s.speed;
      check(s.loop||duration-s.in+.055*Math.max(s.speed,1)>=needed,
        'Shot '+(i+1)+' needs '+needed.toFixed(3)+'s of source, has '+(duration-s.in).toFixed(3)+'s. Adjust in, speed, cut or loop.');
    }
  }
}
function filters(s,i,frames,w,h,fps,bpm){
  const mode=s.fx,clean=mode==='clean'||mode==='still',sign=i%2?1:-1;
  const u='(on/'+Math.max(1,frames-1)+')',t='(on/'+fps+')',b=60/bpm;
  const fade='exp(-18*'+t+')',tail='exp(-27*('+frames+'/ '+fps+'-'+t+'))';
  const interp=(a,c)=>a===c?String(a):'('+a+'+('+c+'-'+a+')*'+u+'*'+u+'*(3-2*'+u+'))';
  let z=interp(...s.zoom),dx='0',dy='0';
  if(!clean){
    const phase=((s.start+.0001)%b).toFixed(6);
    const pump='exp(-24*mod('+t+'+'+phase+','+b+'))';
    z+='+0.022*'+pump+'+0.022';
    if(mode==='rush')z+='+0.10*'+tail;
    else if(mode==='whip')z+='+0.19*'+fade+'+0.085*'+tail;
    else z+='+0.104*'+fade+'+0.054*'+tail;
    dx=(mode==='whip'?sign*.085:sign*.016)+'*'+fade+'+0.005*sin('+t+'*69)*'+pump;
    dy='0.009*sin('+t+'*88)*'+fade+'+0.003*cos('+t+'*71)*'+pump;
  }
  // Crop to aspect first, and track remaining motion inside the zoom window.
  const x=interp(s.focus[0],s.to[0]),y=interp(s.focus[1],s.to[1]);
  const cropU=u.replaceAll('on','n');
  const clock=s.image?['loop=loop=-1:size=1:start=0','settb=1/'+fps,'setpts=N']:
    ['setpts=(PTS-STARTPTS)/'+s.speed,'fps=fps='+fps+':start_time=0:round=near'];
  const vf=[...clock,
    'tpad=stop_mode=clone:stop_duration=0.18','trim=end_frame='+frames,
    "crop=w='trunc(min(iw,ih*"+w+'/'+h+"/sar)/2)*2':h='trunc(min(ih,iw*"+h+'/'+w+"*sar)/2)*2':x='clip(iw*"+x.replaceAll(u,cropU)+"-ow/2,0,iw-ow)':y='clip(ih*"+y.replaceAll(u,cropU)+"-oh/2,0,ih-oh)'",
    'setsar=1','scale='+w+':'+h+':flags=lanczos:out_color_matrix=bt709:out_range=tv','format=yuv420p'];
  if(!clean||s.zoom.some(q=>q>1)){
    const zx='(0.5+('+x+'-0.5)*0.65)',zy='(0.5+('+y+'-0.5)*0.65)';
    vf.push("zoompan=z='"+z+"':x='clip((iw-iw/zoom)*"+zx+"+iw*("+dx+"),0,iw-iw/zoom)':y='clip((ih-ih/zoom)*"+zy+"+ih*("+dy+"),0,ih-ih/zoom)':d=1:fps="+fps+':s='+w+'x'+h);
  }
  if(!clean){
    const px=Math.max(1,Math.round(Math.min(w,h)/720*(mode==='glitch'?10:mode==='whip'?5:2)));
    vf.push("eq=contrast=1.078:saturation=1.19:brightness='-0.007+0.089*exp(-35*t)':eval=frame",
      'unsharp=5:5:0.44:3:3:0',
      'rgbashift=rh='+(px*sign)+':bh='+(-px*sign)+":enable='lt(t,"+(mode==='glitch'?.104:.047)+")'");
    if(mode==='glitch')vf.push("hue=s=0.12:enable='between(t,0.046,0.098)'");
  }
  vf.push('format=yuv420p','setsar=1','setpts=N/('+fps+'*TB)');
  return vf.join(',');
}
const color=['-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-color_range','tv'];
function render({shots,dir,w,h,fps,bpm,draft}){
  const stream=path.join(dir,'picture.h264');
  const fd=fs.openSync(stream,'w');
  try{
    for(const [i,s] of shots.entries()){
      const n=Math.round(s.end*fps)-Math.round(s.start*fps);
      check(n>0,'Shot '+(i+1)+' collapses to zero frames at this FPS.');
      const inp=s.image?[]:
        [...(s.loop?['-stream_loop','-1']:[]),'-ss',String(s.in)];
      const graph=filters(s,i,n,w,h,fps,bpm);
      const args=[...base,...inp,'-i',s.src,'-map','0:v:0','-an','-sn','-dn','-vf',graph,
        '-frames:v',String(n),'-r',String(fps),'-c:v','libx264','-preset',draft?'veryfast':'fast',
        '-crf',draft?'21':'16','-bf','0','-g',String(2*fps),'-threads','5','-pix_fmt','yuv420p',...color,
        '-progress','pipe:2','-f','h264','pipe:1'];
      const p=spawnSync('ffmpeg',args,{stdio:['ignore',fd,'pipe'],windowsHide:true});
      const log=String(p.stderr||''),done=Number([...log.matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1]);
      if(p.error||p.status!==0||done!==n)throw new Error('Shot '+(i+1)+' '+path.basename(s.src)+' expected '+n+' frames, got '+(done||0)+'. '+(p.error||log.slice(-720)));
    }
  }finally{fs.closeSync(fd)}
  return stream;
}
function mux(stream,wav,out,fps){
  ff('-r',String(fps),'-f','h264','-i',stream,'-i',wav,'-map','0:v:0','-map','1:a:0',
    '-c:v','copy','-c:a','aac','-b:a','256k','-ar','48000','-ac','2','-video_track_timescale',String(fps*1000),
    '-movflags','+faststart',out);
}
function verify(file,w,h,fps){
  const p=probe(file),v=p.streams.find(s=>s.codec_type==='video'),a=p.streams.find(s=>s.codec_type==='audio');
  check(v&&v.width===w&&v.height===h&&Number(v.nb_frames)===15*fps&&v.codec_name==='h264'&&Math.abs(v.duration-15)<.002,
    'Invalid video export '+JSON.stringify(v));
  check(a&&a.channels===2&&a.codec_name==='aac'&&Math.abs(a.duration-15)<.025,'Invalid audio export '+JSON.stringify(a));
  ff('-xerror','-i',file,'-map','0:v','-map','0:a','-f','null','-');
}
function sheet(file,out,w,h,fps,shots){
  const times=[0,...shots.flatMap(s=>[s.start+.045,(s.start+s.end)/2]),15-1/fps];
  const frames=[...new Set(times.map(t=>Math.min(15*fps-1,Math.floor(t*fps))))].sort((a,b)=>a-b);
  const cols=w>=h?4:6;
  const width=w>=h?300:178,height=Math.min(360,Math.round(h/w*width/2)*2);
  const filter="select='"+frames.map(n=>'eq(n,'+n+')').join('+')+"',scale="+width+':'+height+':force_original_aspect_ratio=decrease,pad='+width+':'+height+':(ow-iw)/2:(oh-ih)/2,tile='+cols+'x'+Math.ceil(frames.length/cols)+':padding=2';
  ff('-i',file,'-an','-vf',filter,'-frames:v','1','-q:v','2',out);
}
module.exports={ff,probe,check,num,dims,timeline,preflight,render,mux,verify,sheet};
