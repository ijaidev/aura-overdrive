<p align="center">
  <img src=".github/art/aura-overdrive.webp" width="100%" alt="Aura Overdrive">
</p>

<p align="center">
  <a href="https://buymeacoffee.com/jaidev"><img src=".github/art/coffee.svg" width="264" alt="Buy me a coffee"></a>
</p>

<h3 align="center">One cut. Twelve soundtracks. Fifteen seconds.</h3>
<p align="center">
  A Codex skill for beat-synced phonk edits. Bring footage or just a subject.<br>
  Pick the song against the moving picture before the final render.
</p>
<p align="center">
  <a href="#install"><strong>Install</strong></a> &nbsp; / &nbsp;
  <a href="#first-cut"><strong>First cut</strong></a> &nbsp; / &nbsp;
  <a href="#soundtracks"><strong>Soundtracks</strong></a> &nbsp; / &nbsp;
  <a href="#engine"><strong>Engine</strong></a>
</p>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset=".github/art/still.webp">
  <img src=".github/art/review.webp" width="100%" alt="The offline player switches from Night Sprint to Ghost Signal and Ripsaw while the racing tunnel keeps moving.">
</picture>

## Install

Copy the link to the [Aura Overdrive skill folder](skills/aura-overdrive). Paste it into Codex with this request.

```text
Use $skill-installer to install <paste the skill folder URL here>
```

Or copy [`skills/aura-overdrive`](skills/aura-overdrive) into `~/.codex/skills/`. Start a new Codex session after installing.

The renderer needs **Node.js 18+**, **FFmpeg** and **ffprobe** on your PATH. Use an FFmpeg build with `libx264`, `aac` and `libmp3lame`. The standard render path has zero npm dependencies.

## First cut

> $aura-overdrive Make a night racing edit from these clips. Start on the tachometer. Kill the music for the world's slowest parking maneuver. Bring it back on the tunnel exit.

**Choose the frame.** Pick vertical, horizontal or a custom ratio like 4:5. If you leave it out, the skill asks first. Supply clips, stills or a reference. With a brief alone, the agent can source footage or generate visuals using the tools available in your session.

**Compare the drops.** The top-ranked song scores a 15-second MP4 draft at 24 fps with a 720 px short edge. The agent checks the cut and opens a local HTML player. Switch songs at the same timestamp. Cuts, effects and music dips stay in place.

**Call the render.** Choose a track and quality, hit **Copy request**, then paste it into chat. The agent rebuilds the video from the source media once you ask for the final.

> Render the final with track #07 at 1080p60.

<p align="center">
  <kbd>Space</kbd> Play / pause &nbsp; · &nbsp; <kbd>←</kbd> <kbd>→</kbd> Switch songs &nbsp; · &nbsp; <kbd>0</kbd> <kbd>7</kbd> Pick #07 &nbsp; · &nbsp; <kbd>L</kbd> Loop &nbsp; · &nbsp; <kbd>?</kbd> All keys
</p>

## Soundtracks

![The twelve numbered sleeve designs in the soundtrack library](.github/art/sleeves.webp)

Each song has a permanent ID. **#07 is always String Theory**, even when it ranks first. The player orders songs by mood, tempo, energy and how well their beats and transients land on the cuts. You can also supply a project soundtrack.

<details>
<summary><strong>Browse the 12 tracks</strong> &nbsp; · &nbsp; 48 kHz stereo FLAC</summary>

| ID | Track | BPM | Listen for |
|:--:|:------|----:|:-----------|
| 01 | [Aftershock](skills/aura-overdrive/assets/music/01.flac) | 152 | Soaring chords and a rising fill |
| 02 | [Critical Mass](skills/aura-overdrive/assets/music/02.flac) | 160 | Fast rave synths and a rising siren |
| 03 | [High Voltage](skills/aura-overdrive/assets/music/03.flac) | 160 | A wide jumpstyle hook and pounding kicks |
| 04 | [Ripsaw](skills/aura-overdrive/assets/music/04.flac) | 152 | A screeching horn over grinding bass |
| 05 | [Ghost Signal](skills/aura-overdrive/assets/music/05.flac) | 152 | An eerie whistle and a deep bass pulse |
| 06 | [Night Sprint](skills/aura-overdrive/assets/music/06.flac) | 152 | Rapid cowbell with a short echo |
| 07 | [String Theory](skills/aura-overdrive/assets/music/07.flac) | 160 | Sharp strings and rolling trap hats |
| 08 | [Latch](skills/aura-overdrive/assets/music/08.flac) | 160 | Chopped shouts and metallic clacks |
| 09 | [Air Raid](skills/aura-overdrive/assets/music/09.flac) | 152 | Low brass and a three-hit trumpet reply |
| 10 | [Breakneck](skills/aura-overdrive/assets/music/10.flac) | 176 | Rolling breakbeats and growling bass |
| 11 | [Ricochet](skills/aura-overdrive/assets/music/11.flac) | 160 | Bouncy woodblocks and a playful whistle |
| 12 | [Final Boss](skills/aura-overdrive/assets/music/12.flac) | 176 | Arcade lead and a glitchy solo |

</details>

## Engine

The renderer reads a JSON cut plan. The [plan reference](skills/aura-overdrive/references/edit.md) covers timing, crop tracking, motion, sound effects and export flags. The [optional compositing pass](skills/aura-overdrive/references/composite.md) adds live-action mattes, background replacement and eye lights. It downloads a separate model during setup.

Run these from the repository root to inspect the catalog and check your setup.

```sh
node skills/aura-overdrive/scripts/aura.cjs tracks
node test/smoke.cjs
```

The player works offline and embeds the preview and all audio choices in one HTML file. Anyone who receives it can see the footage. Keep your source files, cut plan and local `.aura` state together for revisions.
