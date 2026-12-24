---
version: 1
id: 'flat-clip-preview'
boardId: 'features'
status: 'planned'
priority: 'medium'
assignee: null
dueDate: null
created: '2026-12-24T05:49:38.000Z'
modified: '2026-12-24T05:49:38.000Z'
completedAt: null
labels: ['story']
attachments: []
order: 'a0'
metadata:
  feature: 'quick-editor'
---

# Flat Clip Preview

## Goal

On the edit screen, each clip's preview can be watched as a normal, undistorted 2D picture instead of the side-by-side VR180 frame, so clips can be judged and trimmed by what a viewer would see.

## Notes

- Was deferred on the feature card as "in-browser spherical-to-flat projection"; the user brought it into this rollout on 2026-12-23.
- Only the preview changes. Renders stay VR180, and trimming, playback and seeking keep working as they do now.

## Research

Researched 2026-12-23 at `e863747`.

- `public/js/app-ui/clip-editor.mjs` shows the preview in a plain `<video>` and drives it through `videoRef`. `VideoPlayer` (`custom-ui/media/video-player.mjs`) only needs that ref, so a drawing of the video's frames can sit in front of it without touching the controls.
- The preview comes from the app's own server, so a WebGL canvas may read its frames.
- No 3D library is in the project, and none is needed: one eye is half of the frame, a half-sphere equirectangular picture, and a flat view is a short fragment shader over a full-canvas rectangle.
- Previews (`server/features/projects/previews.mjs`) are 1920×960 for both eyes, so one eye is 960×960 for 180°. A 90° view uses about 600 pixels of that across, which looks soft at the size of the edit screen. `PREVIEW_WIDTH` sets the size, and `isCurrent` only compares file dates, so previews already made would not be remade after a size change.
- Browsers limit live WebGL contexts (about 16), and every clip's row stays mounted while collapsed, so the drawing must exist only for open rows.

## Open Questions

1. **How the flat view behaves** — a fixed view straight ahead, or one the user can turn by dragging, and whether it is the default or a switch beside the side-by-side picture.
2. **Preview sharpness** — keep 1920×960 previews and accept a soft picture, or make larger ones, which take more time and disk space and need existing previews to be remade.
