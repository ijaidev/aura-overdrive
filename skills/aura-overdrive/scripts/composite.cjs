'use strict';
// One continuous shot. Keep the recurrent state out of the next shot.
const fs = require('node:fs');
const path = require('node:path');
const {spawn, execFileSync} = require('node:child_process');
const {once} = require('node:events');
const {createHash, randomUUID} = require('node:crypto');

const check = (ok, msg) => { if (!ok) throw Error(msg); };
const clamp = (x, hi=1) => Math.min(hi, Math.max(0,x));
const frame = (x,y,w) => y*w+x;
const even = x => Math.max(2, 2*Math.round(x/2));
const between = (v,a,b) => Number.isFinite(v) && v>=a && v<=b;
const pair = a => Array.isArray(a) && a.length===2 && a.every(x=>between(x,0,1));

function info(file) {
  const data = execFileSync('ffprobe',['-v','error','-select_streams','v:0',
    '-show_entries','stream=width,height,sample_aspect_ratio,avg_frame_rate,duration:stream_side_data=rotation',
    '-of','json',file],{windowsHide:true});
  const st = JSON.parse(data).streams[0];
  check(st,'No video stream: '+file);
  const [p,q] = (st.sample_aspect_ratio||'1:1').split(':').map(Number);
  let w=st.width, h=st.height, sar=p&&q?p/q:1;
  if (st.side_data_list?.some(s=>Math.abs(s.rotation)%180===90)) {
    [w,h]=[h,w]; sar=1/sar;
  }
  const [a,b] = st.avg_frame_rate.split('/').map(Number);
  return {w,h,sar, fps:a/b||30, duration:Number(st.duration)};
}

// Pull exactly one frame from each pipe before advancing the model or encoder.
async function* frames(pipe, bytes) {
  let data=Buffer.allocUnsafe(bytes), n=0;
  for await (const chunk of pipe) {
    let at=0;
    while(at<chunk.length) {
      const take=Math.min(chunk.length-at, bytes-n);
      chunk.copy(data,n,at,at+take); n+=take; at+=take;
      if(n===bytes){ yield data; data=Buffer.allocUnsafe(bytes); n=0; }
    }
  }
  check(!n,'Truncated raw frame');
}

function matteOver(bg, rgb, prediction, rect, light, rim) {
  const {w,h,W,left,top,bounds}=rect, N=w*h, a=prediction.pha.data, f=prediction.fgr.data;
  const step=Math.max(2,Math.round(h*.005));
  for(let y=0;y<h;y++) {
    const up=Math.min(y,step)*w, down=Math.min(h-1-y,step)*w;
    const prev=y? w:0, next=y<h-1?w:0;
    if(y<bounds[1]||y>=bounds[3])continue;
    for(let x=0,i=y*w;x<w;x++,i++) {
      if(a[i]<.008||x<bounds[0]||x>=bounds[2])continue;
      const near=(a[i-(x>0?1:0)]+a[i+(x<w-1?1:0)]+a[i-prev]+a[i+next])*.25;
      let alpha=clamp((.75*a[i]+.25*near-.034)/.926);
      alpha*=alpha*(3-2*alpha);
      const outer=(a[i-Math.min(x,step)]+a[i+Math.min(w-1-x,step)]+a[i-up]+a[i+down])*.25;
      const edge=clamp((alpha-outer)*2.3);
      const spill=clamp(1.2*(1-alpha)+.46*edge);
      const j=3*frame(left+x,top+y,W);
      for(let ch=0;ch<3;ch++) {
        const raw=rgb[3*i+ch];
        const subject=raw+(255*clamp(f[i+N*ch])-raw)*spill;
        const plate=bg[j+ch], wrap=rim*edge*(light[ch]*.53+plate*.47);
        const lit=subject+wrap*(1-subject/255);
        bg[j+ch]=clamp(plate+alpha*(lit-plate)+.5,255);
      }
    }
  }
}

function flare(image, keys, t, rect, color) {
  if(!keys.length)return;
  let k=1;
  while(k<keys.length && keys[k][0]<t)k++;
  const a=keys[k-1], b=keys[Math.min(k,keys.length-1)];
  const u=clamp((t-a[0])/(b[0]-a[0]||1));
  const [,x1,y1,x2,y2,g]=a.map((x,i)=>x+(b[i]-x)*u);
  if(g<=.001)return;
  const {W,H,sw,sh,ox,oy}=rect;
  const radius=Math.max(1.2,Math.hypot((x2-x1)*sw,(y2-y1)*sh)*.167);
  for (const [nx,ny] of [[x1,y1],[x2,y2]]) {
    const cx=nx*sw+ox, cy=ny*sh+oy;
    if(cx<0||cx>W||cy<0||cy>H)continue;
    const xmin=Math.max(0,Math.floor(cx-radius*23)), xmax=Math.min(W,Math.ceil(cx+radius*23));
    for(let y=Math.max(0,Math.floor(cy-radius*7));y<Math.min(H,cy+radius*7);y++) {
      const dy=(y-cy)/radius;
      for(let x=xmin;x<xmax;x++) {
        const dx=(x-cx)/radius, r=Math.hypot(dx,dy);
        const core=Math.exp(-dx*dx*.77-dy*dy*3.3);
        const glow=.59*Math.exp(-r*.69)+.53*Math.exp(-Math.abs(dx)*.16-Math.abs(dy)*8);
        const p=3*frame(x,y,W);
        for(let c=0;c<3;c++) {
          const intensity=g*((core*1.8+glow)*color[c]/255+.5*core);
          image[p+c]=Math.round(255-(255-image[p+c])*Math.exp(-intensity));
        }
      }
    }
  }
}

async function main(file) {
  check(file,'Usage: node composite.cjs shot.json');
  const cfg=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  const resolve=s=>path.resolve(path.dirname(file),s);
  const src=resolve(cfg.src), plate=resolve(cfg.plate), out=resolve(cfg.out);
  const model=resolve(cfg.model||'rvm.onnx');
  const {w:iw,h:ih,sar,fps:rate,duration:span}=info(src), p=info(plate);
  const {size:[W,H]=[even(iw*sar),even(ih)], fps=rate, start=0, duration=span-start, zoom=1, focus=[.5,.5], keep=[0,0,1,1],
    tint='84ff29', rim=.4, eyes=[], detail=480}=cfg;
  check([W,H].every(n=>Number.isInteger(n)&&between(n,64,8192)&&!(n%2)),'Use even pixel dimensions');
  check(between(fps,1,240)&&between(start,0,1e6)&&between(duration,.001,15),'Check fps, start and duration (max 15 s)');
  check(pair(focus)&&between(zoom,.1,6)&&between(rim,0,2)&&between(detail,96,1536),'Invalid focus, zoom, rim or detail');
  check(Array.isArray(keep)&&keep.length===4&&keep.every(n=>between(n,0,1))&&keep[0]<keep[2]&&keep[1]<keep[3],'Invalid keep rectangle');
  check(/^[0-9a-f]{6}$/i.test(tint),'tint must be 6 hex digits');
  const color=tint.match(/../g).map(s=>parseInt(s,16));
  check(Array.isArray(eyes)&&eyes.every((a,i)=>Array.isArray(a)&&a.length===6&&between(a[0],0,duration+.001)
    &&(!i||eyes[i-1][0]<a[0])&&a.slice(1,5).every(v=>between(v,0,1))&&between(a[5],0,4)),'Invalid eye keys');
  check(out.toLowerCase().endsWith('.mp4')&&!fs.existsSync(out),'Choose a new .mp4 path');
  check(createHash('sha256').update(fs.readFileSync(model)).digest('hex')==='88d4531297118f595bf2fd60f6f566aec2e559393802d1f436c380f0cbbd2828','Expected RVM MobileNetV3 fp32 v1.0.0');
  const ort=require(require.resolve('onnxruntime-node',{paths:[path.dirname(model)]}));
  const sh=even(H*zoom), sw=even(sh*iw*sar/ih), w=Math.min(W,sw), h=Math.min(H,sh);
  const ox=Math.round(W/2-focus[0]*sw), oy=sh<=H?H-sh:Math.round(H/2-focus[1]*sh);
  const left=sw>W?0:clamp(ox,W-sw), top=sh>H?0:clamp(oy,H-sh);
  const x=clamp(-ox,sw-w),y=clamp(-oy,sh-h);
  const bounds=keep.map((v,k)=>k%2?v*sh-y:v*sw-x);
  const rect={W,H,w,h,sw,sh,left,top,ox:left-x,oy:top-y,bounds};
  const count=Math.round(duration*fps), N=w*h;
  check(count>0&&Math.min(w,h)>=32,'Insufficient frame size or duration');
  // Crop upstream of scaling to keep portrait work bounded on landscape masters.
  const crop='crop='+[Math.round(w*iw/sw),Math.round(h*ih/sh),Math.round(x*iw/sw),Math.round(y*ih/sh)].join(':')+':exact=1';
  const cover=Math.max(W/(p.w*p.sar),H/p.h);
  const ff=['-nostdin','-hide_banner','-v','error','-threads','2','-filter_threads','2'];
  const workers=[];
  function launch(args, encoder=false) {
    const child=spawn('ffmpeg',[...ff,...args],{stdio:encoder?['pipe','ignore','inherit']:['ignore','pipe','inherit'],windowsHide:true});
    const item={child,done:new Promise(resolve=>{
      child.on('error',e=>resolve(e.message));
      child.on('close',c=>resolve(c));
    })};
    workers.push(item);
    return child;
  }
  const decode=(f,seek,filter,bytes)=>frames(launch([...(seek?['-ss',String(seek)]:[]),'-i',f,'-an','-sn',
    '-vf','setpts=PTS-STARTPTS,'+filter+',setsar=1,fps='+fps,'-frames:v',String(count),
    '-pix_fmt','rgb24','-f','rawvideo','pipe:1']).stdout,bytes);
  const session=await ort.InferenceSession.create(model,{executionProviders:['cpu'],intraOpNumThreads:4,interOpNumThreads:1});
  const tmp=out+'.'+randomUUID()+'.mp4';
  const ratio=Math.min(1,detail/Math.max(w,h));
  const tensor=new Float32Array(N*3);
  const feed={src:new ort.Tensor('float32',tensor,[1,3,h,w]),downsample_ratio:new ort.Tensor('float32',Float32Array.of(ratio),[1])};
  for(let i=1;i<=4;i++)feed['r'+i+'i']=new ort.Tensor('float32',new Float32Array(1),[1,1,1,1]);
  try {
    const source=decode(src,start,crop+',scale='+w+':'+h+':flags=lanczos',3*N);
    const back=decode(plate,0,'scale='+even(p.w*p.sar*cover)+':'+even(p.h*cover)+':flags=lanczos,crop='+W+':'+H+
      ',tpad=stop_mode=clone:stop_duration='+(duration+1),3*W*H);
    const writer=launch(['-n','-f','rawvideo','-s',W+'x'+H,'-r',String(fps),'-pix_fmt','rgb24','-i','pipe:0','-an',
      '-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-c:v','libx264','-threads','4',
      '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-crf','12','-preset','fast',tmp],true);
    let failed;
    writer.stdin.on('error',e=>{failed=e;});
    for(let i=0;i<count;i++) {
      const [{value:rgb},{value:bg}]=await Promise.all([source.next(),back.next()]);
      check(rgb&&bg,'Insufficient footage at frame '+i);
      for(let j=0;j<N;j++){
        tensor[j]=rgb[3*j]/255;tensor[j+N]=rgb[3*j+1]/255;tensor[j+2*N]=rgb[3*j+2]/255;
      }
      let prediction;
      for(let k=0;k<(i?1:3);k++) {
        prediction=await session.run(feed);
        for(let l=1;l<=4;l++)feed['r'+l+'i']=prediction['r'+l+'o'];
      }
      matteOver(bg,rgb,prediction,rect,color,rim);
      flare(bg,eyes,i/fps,rect,color);
      if(failed)throw failed;
      if(!writer.stdin.write(bg))await once(writer.stdin,'drain');
    }
    writer.stdin.end();
    await Promise.all([source.next(),back.next()]);
    const codes=await Promise.all(workers.map(w=>w.done));
    check(codes.every(c=>c===0),'FFmpeg failure '+codes.join(', '));
    fs.renameSync(tmp,out);
    console.log(JSON.stringify({out,width:W,height:H,fps,frames:count}));
  } finally {
    for(const {child} of workers) {
      child.stdout?.destroy();
      child.stdin?.destroy();
      if(child.exitCode===null)child.kill();
    }
    await Promise.all(workers.map(w=>w.done));
    await session.release();
    fs.rmSync(tmp,{force:true});
  }
}
process.exitCode=1;
main(process.argv[2]).then(()=>{process.exitCode=0;}).catch(e=>{console.error(e.message);});
