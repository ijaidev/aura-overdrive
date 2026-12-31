'use strict';
const path = require('node:path');
const fs = require('node:fs');
const {spawnSync} = require('node:child_process');

const RATE=48000, FRAMES=15*RATE, RAMP=Math.round(.020*RATE);
const builtins=['ding','impact','whoosh','click','zap'];
const index = seconds=>Math.round(seconds*RATE);
const fileOf = cue=>cue.src || path.join(__dirname,'..','assets','fx',cue.kind+'.flac');
const finite = n=>Number.isFinite(n) && n>=0;
const cache = new Map();

function checkSound(plan) {
  for (const name of ['sfx','duck']) {
    if (plan[name]!==undefined && !Array.isArray(plan[name])) throw Error(name+' must be an array');
  }
  for (const [i,cut] of (plan.duck||[]).entries()) {
    if (!Array.isArray(cut) || cut.length!==3 || !cut.every(finite) ||
        index(cut[0])>=index(cut[1]) || cut[1]>15 || cut[2]>1)
      throw Error('duck['+i+'] needs [start, end, level] with 0 <= start < end <= 15 and level 0..1');
  }
  for (const [i,cue] of (plan.sfx||[]).entries()) {
    const fail=msg=>{ throw Error('sfx['+i+'] '+msg); };
    if (!cue || typeof cue!=='object' || Array.isArray(cue)) fail('needs a cue object');
    if ((cue.src!==undefined)===(cue.kind!==undefined)) fail('provide either src or kind');
    if (cue.kind!==undefined && !builtins.includes(cue.kind)) fail('kind must be '+builtins.join(', '));
    if (cue.src!==undefined && (typeof cue.src!=='string'|| !cue.src.trim())) fail('invalid src');
    if (!finite(cue.at) || index(cue.at)>=FRAMES) fail('at must be inside the 15-second timeline');
    for (const k of ['in','gain']) if (cue[k]!==undefined && !finite(cue[k])) fail(k+' must be nonnegative');
    if (!fs.statSync(fileOf(cue),{throwIfNoEntry:false})?.isFile()) fail('file missing: '+fileOf(cue));
  }
}
function ff(args,input) {
  const p=spawnSync('ffmpeg',['-v','error','-nostdin','-xerror',...args],
    {input,maxBuffer:12*1024*1024,windowsHide:true});
  if (p.error) throw p.error;
  if (p.status!==0) throw Error('Audio conversion failed: '+p.stderr.toString().trim().slice(-700));
  return p.stdout;
}
function decode(file,start=0) {
  // Trim after resampling, with one second of preroll on long inputs.
  if (!finite(start)) throw Error('Audio in must be a nonnegative offset in seconds');
  const seek=Math.max(0,Math.floor(start)-1), from=index(start-seek);
  const raw=ff([...(seek ? ['-ss',String(seek)]:[]),'-i',file,'-map','0:a:0','-vn','-af',
    'aresample=48000,atrim=start_sample='+from+':end_sample='+(from+FRAMES),
    '-ar','48000','-ac','2','-f','f32le','pipe:1']);
  return new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
}
function duck(a,cuts) {
  if (!cuts.length) return;
  const gain=new Float64Array(FRAMES).fill(1);
  for(const [start,end,level] of cuts) {
    const lo=index(start),hi=index(end);
    for(let i=Math.max(0,lo-RAMP);i<Math.min(FRAMES,hi+RAMP);i++) {
      const edge=Math.max(0,lo-i,i-hi+1)/RAMP;
      gain[i]=Math.min(gain[i],level+(1-level)*(.5-.5*Math.cos(Math.PI*edge)));
    }
  }
  for(let i=0;i<FRAMES;i++){a[2*i]*=gain[i];a[2*i+1]*=gain[i];}
}
function place(a,cue) {
  const file=fileOf(cue), start=index(cue.at), offset=cue.in||0;
  const key=cue.kind && !offset ? cue.kind:null;
  const x=cache.get(key)||decode(file,offset);
  if (key) cache.set(key,x);
  const count=Math.min(x.length/2,FRAMES-start);
  if (!count) throw Error('No audio after offset '+offset+' in '+file);
  const gain=cue.gain??1;
  for(let i=0;i<count;i++) {
    const fade=cue.src||offset ? Math.min(1,i/48) : 1;
    const g=gain*fade*Math.min(1,(count-1-i)/192);
    a[(start+i)*2]+=x[i*2]*g;
    a[(start+i)*2+1]+=x[i*2+1]*g;
  }
}
// Stereo-linked lookahead. A cue's overshoot only attenuates its own neighborhood.
function limit(a,ceiling) {
  const g=new Float64Array(FRAMES);
  for(let i=0;i<FRAMES;i++){
    const peak=Math.max(Math.abs(a[i*2]),Math.abs(a[i*2+1]));
    if (!Number.isFinite(peak)) throw Error('Nonfinite audio sample, check source and gain');
    g[i]=peak<=ceiling ? 1:ceiling/peak;
  }
  for(let i=FRAMES-2;i>=0;i--) g[i]=Math.min(g[i],g[i+1]+1/(.005*RATE));
  for(let i=0;i<FRAMES;i++) {
    if (i) g[i]=Math.min(g[i],g[i-1]+1/(.070*RATE));
    a[i*2]*=g[i]; a[i*2+1]*=g[i];
  }
}
function waveform(a) {
  const bins=160, block=a.length/bins;
  const rms=Array.from({length:bins},(_,n)=>{
    let power=0;
    for(let i=n*block;i<(n+1)*block;i++)power+=a[i]*a[i];
    return Math.sqrt(power/block);
  });
  const top=Math.max(.0001,...rms);
  return rms.map(r=>+(r/top).toFixed(3));
}
function mix(plan,track,mp3path,wavpath) {
  checkSound(plan);
  const outputs=[mp3path,wavpath].filter(Boolean).map(f=>path.resolve(f));
  const inputs=[track.file,...(plan.sfx||[]).map(fileOf)].map(f=>path.resolve(f));
  if (new Set(outputs).size!==outputs.length || outputs.some(f=>inputs.includes(f)))
    throw Error('Use distinct music, effects, MP3 and WAV paths');
  const a=decode(track.file,track.in);
  if(a.length!==2*FRAMES) throw Error('Need 15.000 seconds of audio after offset '+(track.in||0)+
    ' s in '+track.file+'. Only '+(a.length/(2*RATE)).toFixed(4)+' s available.');
  duck(a,plan.duck||[]);
  for(const cue of plan.sfx||[]) place(a,cue);
  // Keep the level-matched FLAC masters bit-exact whenever no effects are added.
  limit(a,plan.sfx?.length ? .82:1);
  if(outputs.length) {
    const args=['-y','-f','f32le','-ar',String(RATE),'-ac','2','-i','pipe:0'];
    if(wavpath) args.push('-map','0:a','-c:a','pcm_s16le','-f','wav',wavpath);
    if(mp3path) args.push('-map','0:a','-c:a','libmp3lame','-q:a','2','-f','mp3',mp3path);
    ff(args,Buffer.from(a.buffer,a.byteOffset,a.byteLength));
  }
  return waveform(a);
}
module.exports={mix,checkSound};
