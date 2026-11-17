---
version: 1
id: 'import-raw-clips'
boardId: 'features'
status: 'planned'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T01:22:49.000Z'
modified: '2026-11-17T01:32:38.321Z'
completedAt: null
labels: ['story']
attachments: []
order: 'a0'
metadata:
  feature: 'quick-editor'
---

# Import Raw Clips

## Goal

The user picks raw QooCam Q360 files, and the app creates a project from them: it is named and dated from the clip timestamps, and each clip is listed with its length and capture time. This is the first of the feature's two manual steps.

## Notes

- Replaces the old manual setup: `settings.txt` root folder, `YYYY-MM-DD Name` folders, `sort.py`, the rename step and `video_details.csv` generation.
- Raw files are about 300 MB each (`F:\VR180 Raws\Source\Q360_YYYYMMDD_HHMMSS_*.MP4`). Decide in grooming whether to reference them in place or copy them in.
- Open: how to pick files from the browser on a local server (a server-side folder browser or an upload).
- **Camera independence (decided 2026-11-16, grooming `qoocam-conversion-spike`):** the app is meant to work with any camera, so QooCam conversion is optional. Import should accept files that are already VR180 side-by-side equirectangular from any source. Raw Q360 files are a special case, routed to conversion only when `qoocam-auto-convert` is available. If the spike fails, they are converted by hand in QooCam first. The card's title and goal (currently "raw" only) need regrooming to match.
