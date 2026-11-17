---
version: 1
id: 'automated-render'
boardId: 'features'
status: 'planned'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T01:22:49.000Z'
modified: '2026-11-17T01:32:38.478Z'
completedAt: null
labels: ['story']
attachments: []
order: 'a0VVV'
metadata:
  feature: 'quick-editor'
---

# Automated Render

## Goal

Confirming the edit starts a job that produces the finished YouTube-ready VR180 MP4 with no further input, and the user watches its progress in the app until the output file is ready.

## Notes

- Pipeline from the old tool: trim kept segments while keeping the source bitrate (`trim_from_csv.py`), join with 1s crossfades and a fade-out at the end (`combine_with_crossfade.py`, moviepy, which will become ffmpeg), overlay the vignette mask (`F:\VR180 Raws\Converted\command.txt` plus `vignette_mask.png`, with a bitrate note that "still needs fixing"), and inject spatial metadata left-right/equirectangular (`inject_spatial_data.py` via Google spatial-media, which is Python; decide in grooming whether to port it or shell out).
- Builds the job queue and SSE progress that `public/js/custom-ui/msg/progress-context.mjs` expects (it imports the missing `app-ui/sse-manager.mjs`).
- All ffmpeg calls go through `server/core/child-process.mjs`.
