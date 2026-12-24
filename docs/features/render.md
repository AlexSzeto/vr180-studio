# Render

**Confirm and render** on the project page saves the edit and starts a `render` job. No further input is needed; the finished video appears under **Finished videos** and in `<project folder>/output/<date> <name>.mp4` (numbered when the name exists, never overwritten). Reloading the page picks the running render up again; the banner's trash button cancels it.

## How a video is made

`server/features/render/render-job.mjs`, one render at a time:

1. **Plan** (`timeline.mjs`) in whole frames at the first kept clip's frame rate: a body per clip and a crossfade between neighbours. A crossfade is at most half of each clip.
2. **Encode** each part to its own file, with identical settings and no B-frames. Only one or two 8K clips are open at a time however long the video is. If a clip ends a frame early, its last frame is held.
3. **Mix** the sound in one pass, crossfaded with the picture. Clips without sound are silent.
4. **Join** the parts and the sound without encoding again.
5. **Mark** the file as VR180 (`spatial-metadata.mjs`): `st3d` and `sv3d` boxes inside the video's sample entry, per Google's Spherical Video V2 RFC. This relies on ffmpeg writing the MP4 index last, so do not add `+faststart` to the join.
6. **Check** that the result is VR180 and has the planned length, then move it to `output/`.

Work files live in `<project folder>/.render/` and are always removed; leftovers of a crash go when the next render starts.

## Output format

- HEVC 8-bit BT.709 (standard range), side-by-side, at the largest kept clip's resolution. `hevc_nvenc` when it works, else `libx265`, which is much slower at 8K.
- The highest bitrate among the kept clips.
- AAC stereo, 48 kHz, 320 kb/s.

## Settings

`render` in `server/config.json`; restart the server after a change:

| Key            | Default | Meaning                                                                                                                                      |
| -------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `crossfadeSec` | 1       | Crossfade between clips; 0 cuts                                                                                                              |
| `fadeOutSec`   | 1       | Fade to black and silence at the end                                                                                                         |
| `vignetteMask` | `""`    | Path of a transparent PNG laid over every frame and stretched to fit. Hides lens edges, so it is specific to one camera; empty means no mask |

## Data

Each finished video is an entry in `project.outputs`: `{ id, file, createdAt, durationSec, clips: [{ clipId, start, end }] }`, recording the trims it was made with.
