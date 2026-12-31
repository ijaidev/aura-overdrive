'use strict';
const path = require('node:path');
const base = path.join(__dirname, '..', 'assets', 'music');
const rows = require(path.join(base, 'catalog.json'));
const tags = ['epic','aggressive','dark','playful','futuristic','chaotic',
              'athletic','cinematic','eerie','racing','retro','triumphant'];
const catalog = rows.map(({id,title,note,bpm,tags}) => ({
  id,title,note,bpm,tags,file:path.join(base,id+'.flac')
}));

// Per-track 10 ms envelope of positive log-RMS changes across four frequency bands.
// Normalize for each track's attack density so busy hi-hats don't win every cut.
const features = rows.map(({accents,energy}) => {
  const pulse = Buffer.from(accents,'base64');
  const average = pulse.reduce((a,b)=>a+b,0) / pulse.length;
  return {pulse,average,energy};
});
const times = a => [...new Set((a||[]).map(Number).filter(x=>x>0 && x<15))];
const bell = x => Math.exp(-0.5*x*x);

function rank(plan={}) {
  const moods = [...new Set((plan.tags||[]).map(t=>t.trim().toLowerCase()))];
  const unknown = moods.filter(t=>!tags.includes(t));
  if (unknown.length) throw new Error('Unknown musical tags '+unknown.join(', ')+'. Choose from '+tags.join(', '));
  const hits = times(plan.hits);
  const cuts = times((plan.shots||[]).map(s=>s.end)).filter(t=>!hits.includes(t));
  const target = Number(plan.bpm);
  const tempo = Number.isFinite(target) && target>0;
  return catalog.map((track,i)=>{
    const {pulse,average,energy} = features[i];
    const step = 60/track.bpm;
    function sync(time) {
      const phase = Math.abs(time/step-Math.round(time/step));
      const grid = Math.max(bell(phase*step/.038),.58*bell((.5-phase)*step/.028));
      const hit = pulse[Math.round(time*100)%pulse.length];
      const attack = hit>average ? .4+.6*(hit-average)/(255-average) : .4*hit/average;
      return .55*attack+.45*grid;
    }
    const alignment = stamps => stamps.reduce((sum,t)=>sum+sync(t),0)/stamps.length;
    const components = [[8,energy]];
    if (moods.length) {
      // Earlier tags describe the recording's dominant qualities.
      const fit = moods.reduce((s,t)=>{
        const index = track.tags.indexOf(t);
        return s+(index<0 ? 0 : 1-.13*index);
      },0)/moods.length;
      components.push([57,fit]);
    }
    if (tempo) components.push([23,bell((track.bpm-target)/7)]);
    if (hits.length) components.push([cuts.length ? 18 : 26,alignment(hits)]);
    if (cuts.length) components.push([hits.length ? 8 : 26,alignment(cuts)]);
    const sum = components.reduce((s,[w,v])=>s+w*v,0);
    const score = Math.round(10000*sum/components.reduce((s,[w])=>s+w,0))/100;
    return {...track,score};
  }).sort((a,b)=>b.score-a.score || a.id.localeCompare(b.id));
}

module.exports = {rank,catalog,tags};
