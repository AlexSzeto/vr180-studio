---
version: 1
id: 'edit-confirm-screen'
boardId: 'features'
status: 'done'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T01:22:49.000Z'
modified: '2026-12-24T05:45:02.693Z'
completedAt: '2026-12-24T05:45:02.000Z'
labels: ['story']
attachments: []
order: 'a0VVVVV'
metadata:
  feature: 'quick-editor'
---

# Edit & Confirm Screen

## Goal

One screen where the user previews converted clips, keeps or drops each one, reorders them, sets each clip's trim range, and optionally annotates clips, then confirms the edit. This is the second and last manual step.

## Tasks

### Phase 1 — Edit data and clip previews on the server

- [x] Complete initial implementation
  - Extend `server/resource/schemas/project.schema.json`: a clip gains `annotations: { description, motion, family, notes }` and the project gains `edit: { clips: [{ clipId, keep, start, end }] }`, all filled with defaults by the sanitizer.
  - Add `server/features/projects/edit.mjs` with pure functions `readEdit(project)` (the saved edit reconciled with the clip pool: unknown clips dropped, new ones appended as kept and untrimmed) and `applyEdit(project, items, durations)` (validates and stores). Tests assert reconciliation, and rejection of a missing or repeated clip, `end` before `start`, a range under 0.5 s, and a range past the clip's end.
  - Add `PUT /api/projects/:id/edit` with body schema `project-edit.schema.json`; `GET /api/projects/:id` returns the reconciled `edit`.
  - Add `server/features/media/ffmpeg.mjs`: `runFfmpeg({ args, signal, onFrame })` (spawned through `server/core/child-process.mjs`, reports encoded frames, rejects with the last stderr lines, killed on abort) and `hasEncoder(name)` (a one-frame test encode).
  - Add `server/features/projects/previews.mjs` and `POST /api/projects/:id/previews`: a `preview` job encodes a 1920-wide H.264 copy of each clip lacking a current one into `<project folder>/.previews/<clipId>.mp4`; answers `{ jobId }`, or `{ jobId: null }` when all are ready. `GET /api/projects/:id/clips/:clipId/preview` streams one with range support.

### Phase 2 — The edit screen

- [x] Complete initial implementation
  - Add `public/js/app-ui/forms.mjs` with `useFormRecord` and `formButtonStates`, per the Save/Revert pattern in `.claude/rules/client.md`, with tests.
  - Add `public/js/app-ui/clip-editor.mjs`: the preview video, a trim `RangeSlider`, **Start here** / **End here** buttons that take the video's current time, and the optional annotation fields.
  - Rework `public/js/project.mjs` into the edit screen: a `DynamicList` of clips with a keep toggle, drag and move buttons, the length of the final video, and Save / Revert. Leaving with unsaved changes warns.
  - Verify in the browser with the two converted sample clips: drop, reorder and trim, save, reload, and see the same edit.
  - Update `docs/features/projects.md` (edit flow, data) and `docs/server.md` (new endpoints).

- [x] Rearrange the trim controls and tuck the annotations away
  - `public/js/app-ui/clip-editor.mjs`: the buttons sit above the trim slider and are named **Trim Start to Playhead** / **Trim End to Playhead**; the slider's label reads `Trim (currently X seconds)`; description, motion, notes and family are in a `CollapsiblePanel` titled **Additional Details**, closed at first.
- [x] Add default, centred and fixed-length trims
  - Config v5 `trimToMiddleSec` (default 10, migration `scripts/migrate/config/4-to-5.mjs`), sent to the page as `trimToMiddleSec` in `GET /api/projects/:id`.
  - **Reset to Default Trim** takes the middle `trimToMiddleSec` seconds (the whole clip when it is shorter), **Center Trim** centres the current length, **Use Fixed Length** makes both ends move together. The rules are pure functions in `public/js/app-ui/edit-clips.mjs`, with tests.
- [x] Keep the preview at the start handle after dragging it
  - The slider repeats its value on release, which `clip-editor.mjs` took for the end moving, so the preview jumped to the trim's end.

## Implementation Details

### Decisions (groomed autonomously 2026-12-23 at the user's request)

- **The project page is the edit screen.** Import opens it directly, so the flow stays at two hands-on steps with no extra click between them.
- **One current edit per project.** `project.edit` is the draft being worked on. Each confirmed render appends a finished video to `project.outputs`, so several videos can still come from one pool.
- **Annotations describe the clip, not the edit**, so they live on the pool clip and survive re-edits.
- **`end: null` means "to the end of the clip"**, so an untrimmed clip needs no probe to be stored.
- **Previews are small copies.** The clips are 7680×3840 HEVC at about 140 Mb/s, which browsers seek badly or not at all. A 1920×960 H.264 copy with a keyframe every 15 frames scrubs smoothly, and encodes at about 140 fps on the user's GPU. The picture stays side-by-side; a flat view is a later rollout.
- **`ProgressBanner`'s `onProgress` gained a second argument** (the whole progress object), an additive change to the shared library, so the page can show each preview as soon as it is ready.
- **The fixed length is not stored; it is the trim's current length.** Moving one end moves the other by the same amount. At the clip's edge the other end stops, so the trim shortens, and the shorter length is what later moves keep. A trim squeezed below 0.5 s grows back to 0.5 s on the next move, or it could collapse to nothing for good.
- **Use Fixed Length is a way of editing, not part of the edit.** It belongs to one clip's row, is not saved, and is off when the page opens.
- **Editing does not wait for previews.** Trims can be typed while previews encode.
- **No version bump for `project.json`.** Version 1 has only ever existed on this unreleased branch, and the sanitizer fills the new fields.

### Terms

- **Keep:** whether a clip is in the final video. Dropped clips stay in the pool.
- **Preview:** the small copy used only by this screen; the render always reads the original clip.
