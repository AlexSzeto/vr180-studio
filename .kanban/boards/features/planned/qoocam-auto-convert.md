---
version: 1
id: 'qoocam-auto-convert'
boardId: 'features'
status: 'planned'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T01:22:49.000Z'
modified: '2026-11-17T01:32:38.371Z'
completedAt: null
labels: ['story']
attachments: []
order: 'a0V'
metadata:
  feature: 'quick-editor'
---

# QooCam Auto-Convert

## Goal

Imported raw clips are converted to side-by-side equirectangular VR180 through QooCam Studio with no hands-on steps. Each clip shows its conversion progress until a converted, playable preview appears.

## Notes

- **Spike verdict (2026-11-16): automatable via the project-file route.** Full findings are in `docs/research/qoocam-conversion-spike.md`; regroom this card from it.
  - The app writes the QooCam project itself: a `.kdproj` manifest plus per-clip `renderconfig/<clip>.json` carrying every setting.
  - `tools/qoocam-driver` (.NET 8 + FlaUI) launches QooCam, opens the project, exports, and follows progress in QooCam's log. A proof-of-concept `convert` converted a 28.8 s raw clip end to end in 33.7 s.
  - The settings panels themselves aren't reachable through UI Automation.
- Key constraints carried into grooming:
  - It needs the user's interactive, unlocked, unelevated session, and takes over the mouse and focus during each conversion.
  - New projects only appear after a QooCam restart, so batch a whole import into one project.
  - Quitting QooCam can crash it; never send the crash report.
  - `convert` deletes the QooCam project it created after each run, whether it succeeds or fails, so QooCam's project list stays bounded.
- Settings to expose in config: the table in the research doc (stabilization, convergence, stitching mode, aberration correction, color adjustments, noise reduction, wind noise) plus the export options (resolution, format, bitrate, audio).
- Conversion runs through the job/progress infrastructure built in `automated-render`, or whichever story lands first builds it.
- **Optional, and may run before import (user, 2026-11-16).** Source files can come from any VR180 camera, so this conversion is an optional step for QooCam raws only. Scope stops at VR180: 360 video is not supported. One possible ordering puts this story **before** `import-vr180-clips`: every clip must be side-by-side equirectangular VR180 before it is recorded into a project file or folder, so conversion would be a pre-import stage that turns Q360 raws into VR180 SBS files, which are then imported like any other camera's footage. Settle this ordering when grooming either card.
