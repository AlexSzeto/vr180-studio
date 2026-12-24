---
version: 1
id: 'quick-editor'
boardId: 'features'
status: 'in-progress'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T01:17:05.000Z'
modified: '2026-11-17T01:32:38.269Z'
completedAt: null
labels: ['feature']
attachments: []
order: 'a0'
---

# Quick Editor

## Goal

Turn several VR180 source videos into one YouTube-ready VR180 video with only two hands-on steps. First, the user picks the source files to import. Second, the user adjusts and confirms the edit: which clips go into the final video, their order, and the trimmed segment of each clip. After that confirmation, everything up to the finished output file runs without further input.

## Stories

- [x] `qoocam-conversion-spike.md` — QooCam Conversion Spike
- [x] `import-vr180-clips.md` — Import VR180 Clips
- [x] `automated-render.md` — Automated Render
- [x] `qoocam-auto-convert.md` — QooCam Auto-Convert
- [x] `edit-confirm-screen.md` — Edit & Confirm Screen
- [ ] `flat-clip-preview.md` — Flat Clip Preview

## Tickets

## Notes

- This rescopes and reimplements the original Quick Editor tools. They had a series of semi-manual steps between import and output that should have been automated from the start. Grooming should list those steps and make each one automatic or remove it.
- The two manual steps above are the definition of done for this rollout. If a story adds a third hands-on step, it is out of scope or needs to be automated.
- Later rollouts are out of scope here: AI-generated background tracks, and ComfyUI upscaling and frame interpolation.

### Grooming 2026-11-16

- **The import step starts from raw QooCam Q360 files.** Conversion through QooCam Studio is automated within this rollout (`qoocam-auto-convert`), so the old AutoHotkey macro, `sort.py` and the date-folder filing all go away.
- **The pipeline ends at a finished, metadata-injected MP4 on disk.** YouTube upload is deferred: it needs OAuth and a metadata form, which would add a third manual step.
- **Annotations stay optional.** Description, Motion, Family and Notes carry over from the old CSV onto the confirm screen, but are never required.
- **Deferred:**
  - Split/merge-project actions. Projects are created per import instead.
  - Our own fisheye-to-equirect conversion. This is the fallback if the QooCam scripting spike fails.
  - YouTube upload.
  - The later rollouts: AI background tracks, ComfyUI.
- **Old sources for reference:**
  - `F:\VR180 Quick Editor\vr180-quick-editor`: the Flask editor, trim/combine/inject scripts.
  - `F:\VR180 Raws`: QooCam macro, `sort.py`, vignette command.
  - `F:\VR180 Workspace`: 47 past projects.
- **Camera independence (2026-11-16):** the app should not depend on the camera model. Raw QooCam conversion is optional, and the import step must accept already-converted VR180 files from any camera. Automated conversion is scoped by `qoocam-conversion-spike` (native UI Automation only). If that fails, conversion stays manual.
- **Flat preview brought in (2026-12-23):** at the user's request, `flat-clip-preview` moves from the later rollouts into this one.
