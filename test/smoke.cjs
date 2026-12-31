'use strict';

const assert = require('node:assert/strict');
const { catalog, rank, tags } = require('../skills/aura-overdrive/scripts/music.cjs');
const { dims, timeline, probe } = require('../skills/aura-overdrive/scripts/picture.cjs');
const { mix, checkSound } = require('../skills/aura-overdrive/scripts/sound.cjs');

assert.deepEqual(dims('9:16', 720), [720, 1280]);
assert.deepEqual(dims('16:9', 1080), [1920, 1080]);
assert.deepEqual(dims('4:5', 720), [720, 900]);
assert.throws(() => dims('0:1', 720), /positive/i);

const edit = (...shots) => timeline({ shots: shots.map(s => ({ src: 'clip.mp4', ...s })) }, __dirname);
const shots = edit({ beats: 1 }, { beats: 2 });
const bounds = cuts => cuts.map(s => [s.start, s.end]);
assert.deepEqual(bounds(shots), [[0, 5], [5, 15]]);
assert.deepEqual(bounds(edit({ end: 5 }, { end: 15 })), bounds(shots));
assert.throws(() => edit({ beats: 1 }, { end: 15 }), /beats/i);
assert.throws(() => edit({ end: 14 }), /15 seconds/);
assert.throws(() => edit({ end: 5 }, { end: 5 }, { end: 15 }), /one frame/);

const ids = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
const ranked = rank({ tags: ['racing', 'chaotic'], bpm: 176, hits: [1.5, 10], shots });
assert.deepEqual(ranked.map(t => t.id).sort(), ids);
assert.equal(ranked[0].id, '10');
assert.throws(() => rank({ tags: ['unknown'] }), /unknown/i);
for (const [i, track] of ranked.entries()) {
  assert.ok(track.score >= 0 && track.score <= (ranked[i - 1]?.score ?? 100), track.id);
}

for (const track of catalog) {
  assert.ok(track.title && track.bpm > 0 && track.tags.length && track.tags.every(t => tags.includes(t)), track.id);
  const [audio] = probe(track.file).streams;
  assert.deepEqual([audio.codec_name, +audio.sample_rate, audio.channels, +audio.duration],
    ['flac', 48000, 2, 15], track.id);
  // No output paths: decode and mix the entire recording in memory.
  const wave = mix({}, track);
  assert.ok(wave.includes(1) && wave.every(x => x >= 0 && x <= 1), track.id);
}

const sfx = ['ding', 'impact', 'whoosh', 'click', 'zap'].map((kind, i) => ({ kind, at: i * 2 }));
const wet = mix({ sfx, duck: [[0, 15, 0]] }, catalog[0]);
for (const { kind, at } of sfx) {
  const start = Math.floor(at * wet.length / 15);
  assert.ok(wet.slice(start, start + 6).some(v => v > 0), kind + ' is silent');
}
assert.equal(wet.at(-1), 0, 'Music should be muted after the effects');
assert.throws(() => checkSound({ sfx: [{ kind: 'ding', at: 15 }] }), /timeline/);
console.log('Passed dimensions, timeline, ranking, 12 tracks and 5 effects.');
