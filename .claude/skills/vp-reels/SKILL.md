---
name: vp-reels
description: Make a Vodiy Print Reels/target video (1080x1920) with voice, captions, music and sound effects — either the clean product ad style or the «editor screen» montage style the owner liked (before/after sketch, one big word per beat, timeline, cursors). Use whenever the owner asks for a «video», «rolik», «reels», «montaj» or a target ad.
---

# Vodiy Print Reels

## Rules learned from the owner
- Show the **text first** (table: scene | voice | on-screen words), build after «maqul».
- Voice: ElevenLabs `eleven_v4`, voice `BvU4zSojYIQElGEUzxTw` (Pahlavon aka). One take.
- Ad CTA: «Pastdagi havola orqali nomeringizni qoldiring, managerlarimiz sizga aloqaga chiqishadi!»
- Slogan: «Biz bosamiz — siz bosib ketasiz». Logo: dark-green/lime VP.
- The product must match what the shop really sells — ask for a photo or video
  when unsure (the «podnomer» is a full acrylic plate with the brand NAME on it,
  in place of the car number; not a frame under the number).
- AI photos/video: look at frames for errors before sending (garbled badges,
  floating objects, wrong machine handling) and say they are AI («AI» label in ads).
- AI never draws logos or text: generate blank products, composite the logo
  yourself (multiply blend; wrap round cylinders; track slow camera moves).

## Pipeline (no video editor needed)
1. Work folder in the scratchpad: `video.html` with `window.setT(t)` that draws
   the frame at time t; photos beside it; fonts Inter.
2. Voice from ElevenLabs → the status call returns **word timings**; key every
   caption, cut and effect to them (out time = word time + 0.2 s).
   Download from the `fallback_download_url` (storage.googleapis.com).
3. Stills first: `DUR=20 node frames.cjs 0 1 1.0,5.0,12.0` → look → fix.
4. All frames, 4 in parallel: `for i in 0 1 2 3; do DUR=20 node frames.cjs $i 4 & done; wait` (needs `out/`).
5. Sound: `python3 mix.py vod/vo.mp3 music.mp4 20 mix.wav 'whoosh@3.5,ding@6.1,boom@14'`.
6. Encode: `ffmpeg -framerate 24 -i out/%04d.jpg -i mix.wav -c:v libx264 -crf 18 -pix_fmt yuv420p -af loudnorm=I=-14:TP=-1.5 -c:a aac -b:a 192k -movflags +faststart -shortest reel.mp4`.
7. Check a contact sheet (`fps=1,tile`) before sending. Say you could not listen.

## Style A — clean product ad
Real-looking product on a green backdrop, logo prints onto it with a shine
wipe or drop + ding, slow push-in, captions above the product (white italic
900, key words in a white skewed box), ~20 s, end card with CTA and arrow.
First frame must already show text (thumbnail).

## Style B — «editor screen» montage (`template.html`)
Studied from a reference reel the owner sent on 2027-01-02. What makes it work:
- the video sits **inside a live editing screen**: starry night + hills behind,
  a viewer's comment as the hook with our reply, a prompt/files row, a checklist
  that ticks as the story goes, two named cursors drifting, a timeline whose
  playhead follows the clip;
- a tilted **«OLDIN» card** (pencil sketch of the same frame) beside the
  colour **«KEYIN»** video;
- **one huge condensed word per beat** (~1 s), with small lead-in words above,
  colours yellow / white / orange;
- each scene starts as a sketch, then a **torn-paper wipe** into colour; scene
  changes alternate **glitch slices** and **motion swipe**; constant push-in;
- last: a «Izohga yozing: WORD» card that types itself, then a fade to the
  account handle. About 24 s.

Copy `template.html` → `video.html`, `inter.woff2` from `../vp-deck/fonts/inter-latin-wght-normal.woff2`,
fill `CONFIG` (comment, checklist, scenes, words from the voice timings, CTA).
Take the style only: our own photos, words, names and handle — never the
reference author's characters or brand. For a paid ad, replace «Izohga yozing»
with the lead-form CTA.
