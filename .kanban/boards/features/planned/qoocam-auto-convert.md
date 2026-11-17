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

- QooCam Studio (`C:\Program Files (x86)\QooCamStudio`) has no CLI; only GUI batch export was found. Today this is `F:\VR180 Raws\QooCam Adjust.ahk`, an AutoHotkey macro that clicks screen coordinates, with `refined.txt` holding what look like per-clip calibration strings.
- **First task is a feasibility spike** on scripting the QooCam window reliably (UI Automation instead of coordinates). If that is too brittle, fall back to our own fisheye-to-equirect conversion (ffmpeg v360 plus calibration), which is recorded as deferred on the feature card.
- Conversion runs through the job/progress infrastructure built in `automated-render`, or whichever story lands first builds it.
