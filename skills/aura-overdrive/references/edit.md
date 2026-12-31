# Edit contract

Node 18+, FFmpeg and ffprobe on PATH (libx264, AAC, libmp3lame). No npm install for the standard engine. Invoke the absolute skill script from the project workspace. Write UTF-8 JSON under a dedicated work directory. Keep plan, media and its `.aura` state together.

```sh
node <skill>/scripts/aura.cjs tracks
node <skill>/scripts/aura.cjs rank work/cut/plan.json
node <skill>/scripts/aura.cjs preview work/cut/plan.json --out outputs
node <skill>/scripts/aura.cjs open work/cut/plan.json
# After the user's final request
node <skill>/scripts/aura.cjs final work/cut/plan.json --track 07 --size 1080 --fps 30 --out outputs
```

**Fit.** First rank with title, ratio, 2–3 tags from `tracks`, any fixed `hits` (seconds) and optional target `bpm`. Fit combines mood, energy, tempo, transient and beat alignment. Audition leading `assets/music/ID.flac` files. Set guide BPM, add shots, rerank against cuts. The first result scores the draft. Pin a requested library ID via `"track":"07"`. For original or supplied audio use `"music":{"src":"song.wav","title":"Name","bpm":150,"in":0}` instead (ID 13, ≥15 s available).

**Plan.** Paths resolve from JSON. Example illustrates fields. Adapt shot count to the action.

```json
{
  "title":"Rush", "ratio":"9:16", "tags":["aggressive","racing"], "bpm":160,
  "hits":[3,9.75], "duck":[[9,9.73,0]],
  "sfx":[{"at":9.10,"kind":"click"},{"at":9.75,"kind":"impact","gain":0.6}],
  "shots":[
    {"src":"start.mp4","in":0.5,"beats":4,"focus":[0.56,0.40],"fx":"hit"},
    {"src":"wide.mp4","beats":4,"speed":1.5,"fx":"whip"},
    {"src":"action.mp4","beats":8,"focus":[0.3,0.45],"to":[0.7,0.5],"fx":"rush"},
    {"src":"close.mp4","beats":8,"zoom":[1.25,1.02],"fx":"hit"},
    {"src":"pause.png","beats":2,"fx":"clean"},
    {"src":"reveal.mp4","beats":6,"fx":"glitch"},
    {"src":"end.mp4","beats":8,"fx":"rush"}
  ]
}
```

- Use one timing system. Per-shot `beats` normalize to 15 s. Sum to BPM / 4 (38 at 152 BPM, 40 at 160, 44 at 176) to lock the grid. Alternatively set cumulative `end` in seconds through 15. Each shot must occupy ≥1 draft frame. Split a speed ramp into contiguous trims.
- `src` is local video or still. `in` defaults to 0 seconds. Needed footage = output span × `speed` (default 1). `loop:true` only for deliberate repeats. `focus` and optional `to` are normalized source crop centers. `zoom` is [start,end] ≥1. `fx` selects hit (default), rush, whip, glitch or clean. Use clean for existing VFX or a dry reaction.
- Source audio is muted. `duck` entries [start,end,music gain 0–1] apply equally to all songs. Optional `sfx` events take `at` in seconds and `kind` (ding, zap, click, impact, whoosh) or `src` for a local cue with optional `in`. Gain is linear. Align a whoosh about 0.3 s ahead of the cut.
- Preview reports MP4, self-contained HTML, contact sheet and ranked IDs. Preserve the plan path in the project. `open` launches the local HTML. Switching tracks keeps picture timing fixed. For re-sync, copy the plan, set the new guide, retime cuts, effects and ducks to its accents, then preview for approval.
- Use the approved ID for export. `--size` is the even short edge in pixels, `--fps` an integer. Re-preview for changed timing, source media or effects. Rebuild the picture from sources at export resolution.
