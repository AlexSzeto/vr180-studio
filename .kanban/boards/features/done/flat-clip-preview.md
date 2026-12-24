---
version: 1
id: 'flat-clip-preview'
boardId: 'features'
status: 'done'
priority: 'medium'
assignee: null
dueDate: null
created: '2026-12-24T05:49:38.000Z'
modified: '2026-12-24T05:53:42.093Z'
completedAt: '2026-12-24T05:53:42.000Z'
labels: ['story']
attachments: []
order: 'a0VVVVVV'
metadata:
  feature: 'quick-editor'
---

# Flat Clip Preview

## Goal

On the edit screen, each clip's preview can be watched as a normal, undistorted 2D picture instead of the side-by-side VR180 frame, so clips can be judged and trimmed by what a viewer would see.

## Tasks

### Phase 1 — Flat view on the edit screen

- [x] Complete initial implementation
  - Add `public/js/app-ui/flat-view.mjs`: `FlatView({ videoRef, onUnavailable })` draws the left eye of the preview as a flat 90° picture with WebGL, following playback and seeking. Dragging turns the view, arrow keys do the same, and a double-click faces ahead again. The pure function `turnView` limits how far it turns.
  - The canvas and its WebGL context exist only while the view is on screen, because every clip's row stays mounted while collapsed and browsers limit live contexts.
  - `public/js/app-ui/clip-editor.mjs`: show `FlatView` over the `<video>` when `flat` is set, with a **Flat 2D view** switch (`onFlatChange`). `public/js/project.mjs` holds the setting for all clips, on at first.
  - Without WebGL the side-by-side picture is shown, with a line saying why.
  - Tests: turning and its limits; the switch; the fallback.
  - Check against ffmpeg's `v360` filter on the same frame, and playback, seeking, trimming and dragging in the browser.
  - Update `docs/features/projects.md` and `docs/architecture.md` if it lists the page's parts.

## Implementation Details

### Decisions (user, 2026-12-23)

- **Drag to look around, flat at first**, with a switch back to side by side.
- **Previews stay 1920×960.** The user chose the softer picture over four times the disk space, so no preview is remade.

### Design

- One eye is the left half of the frame: a half-sphere equirectangular picture, 180° by 180°. For each pixel the shader turns the view direction into longitude and latitude, and looks the colour up there. Directions behind the camera are black.
- The horizontal field of view is 90°. The view turns at most 45° sideways and 60° up or down, where its edge meets the edge of the recording.
- The `<video>` stays in the page behind the canvas, so `VideoPlayer` and the trim controls work on it unchanged.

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
