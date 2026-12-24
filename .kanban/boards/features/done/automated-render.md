---
version: 1
id: 'automated-render'
boardId: 'features'
status: 'done'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T01:22:49.000Z'
modified: '2026-12-24T02:44:13.517Z'
completedAt: '2026-12-24T02:44:13.000Z'
labels: ['story']
attachments: []
order: 'a0VVV'
metadata:
  feature: 'quick-editor'
---

# Automated Render

## Goal

Confirming the edit starts a job that produces the finished YouTube-ready VR180 MP4 with no further input, and the user watches its progress in the app until the output file is ready.

## Tasks

### Phase 1 — Render pipeline

- [x] Complete initial implementation
  - Add `render: { crossfadeSec: 1, fadeOutSec: 1, vignetteMask: "" }` to `server/config.default.json` and the config schema, with migration `scripts/migrate/config/2-to-3.mjs` and `currentVersion: 3`.
  - Add `server/features/render/timeline.mjs`: `planTimeline(clips, { fps, crossfadeSec, fadeOutSec })` returns, in whole frames, the segments (bodies and transitions), the crossfade lengths and the total. Tests assert that segment frames add up to the total, that a crossfade shrinks to half of a short clip, and that one clip gives one segment with a fade-out.
  - Add `server/features/render/spatial-metadata.mjs`: `injectVr180(file)` writes the `st3d` (left-right) and `sv3d` (equirectangular, half-sphere crop) boxes into the video sample entry, in place. Tests build a small MP4 structure and assert every parent box size and the inserted bytes, and that a file whose `moov` precedes `mdat` is refused.
  - Add `server/features/render/render-job.mjs`: encode each segment, build the crossfaded audio track, join them without re-encoding, inject metadata, then probe the result and fail unless it is VR180 with the planned length. Work files go in `<project folder>/.render/<jobId>` and are always deleted.
  - Add `POST /api/projects/:id/render` (202 `{ jobId }`; 400 when no clip is kept or a kept file is missing; 409 while a render runs) and `GET /api/projects/:id/outputs/:outputId/video`. A finished video is appended to `project.outputs`.

### Phase 2 — Confirm and follow the render

- [x] Complete initial implementation
  - On the project page add **Confirm and render**, which saves the edit and starts the job; the progress banner can cancel it, and reloading the page picks up a running render.
  - List finished videos (name, length, date) with a button that opens each one.
  - Verify end to end in the browser with the two converted sample clips, and check the output with `ffprobe`: VR180 metadata, resolution, exact frame count, evenly spaced timestamps, audio length.
  - Create `docs/features/render.md`; update `docs/server.md` and `docs/architecture.md`.

## Implementation Details

### Decisions (groomed autonomously 2026-12-23 at the user's request)

- **Render in segments, then join.** Each clip body and each crossfade is encoded on its own with identical settings and no B-frames, then joined by stream copy. One filter graph over a whole project would hold an 8K decoder open per clip; segments keep at most two open, and give exact progress.
- **Everything is planned in whole frames** at the first kept clip's frame rate, so segments meet without a repeated or skipped frame.
- **HEVC at the highest bitrate among the kept clips**, keeping the old tool's "match the source" rule. NVENC when it works, else `libx265`. Measured on the user's PC: 150 frames of 7680×3840 in 4.3 s, about 35 fps.
- **Output size is the largest kept clip's**; smaller clips are scaled to it. Colour is written as standard-range BT.709.
- **Metadata is written by our own code, not by Google's Python tool.** It is about 100 bytes in two boxes; porting that removes a Python dependency. FFmpeg writes `moov` last, so the boxes can be added in place without moving any media data.
- **The vignette is an optional, camera-specific mask.** `render.vignetteMask` is a path to a transparent PNG laid over the frame; empty means none. The user's mask hides the QooCam's lens edges and would be wrong for another camera. The old command's bitrate problem came from not setting one.
- **Finished videos go to `<project folder>/output/<date> <name>.mp4`**, numbered when the name exists. Nothing is ever overwritten.

### Terms

- **Body:** the part of a clip outside any crossfade. **Transition:** the overlap of two neighbouring clips.
