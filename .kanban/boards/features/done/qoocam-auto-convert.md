---
version: 1
id: 'qoocam-auto-convert'
boardId: 'features'
status: 'done'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T01:22:49.000Z'
modified: '2026-12-24T05:14:52.237Z'
completedAt: '2026-12-24T05:14:52.000Z'
labels: ['story']
attachments: []
order: 'a0VVVV'
metadata:
  feature: 'quick-editor'
---

# QooCam Auto-Convert

## Goal

Raw QooCam clips can be picked on the import page like any other clip. Importing converts them to side-by-side VR180 through QooCam Studio with no hands-on steps, shows each clip's progress, and puts only the converted clips in the project.

## Tasks

### Phase 1 — Conversion on the server

- [x] Complete initial implementation
  - `tools/qoocam-driver/Convert.cs`: replace the hardcoded executable path and projects root with required `--exe <path>` and `--projects-root <dir>` arguments. Add the npm script `build:qoocam-driver`.
  - Add `qoocam: { exePath, projectsRoot, calibrationFile, settings }` to `server/config.default.json` and the config schema, with migration `scripts/migrate/config/3-to-4.mjs` and `currentVersion: 4`.
  - Add `server/resource/qoocam/renderconfig.template.json`: the spike's template without its two machine-specific paths (`rig_fn`, `cur_LUT`), which are filled in per run.
  - Add `server/features/qoocam/service.mjs`: `status()` answers `{ available, reason }`; `convert({ input, outputDir, onProgress })` runs the driver, turns its JSON lines into progress, and resolves with the output path or rejects with the driver's message. Add `GET /api/qoocam`.
  - Add `isQoocamRaw(name, probe)` to `server/features/media/probe.mjs`; `GET /api/fs/list` marks such files `conversion: 'qoocam'`.
  - The import job converts raws into the new project folder and copies the rest. An import with raws is refused with the reason when conversion is unavailable.
  - Tests use a fake driver process: progress and output, a driver error, a driver that dies silently, each unavailable reason, and an import mixing a raw and a converted clip.
- [x] Accept QooCam's shortened export folder label
  - A long project folder failed with `folder-not-set`, because QooCam shows it as `…/2026-05-16 Some lo…`. `tools/qoocam-driver/ExportFolderLabel.cs` compares a shortened label only up to the ellipsis, and `SetExportFolder` in `Convert.cs` waits up to 5 s for a match.
- [x] Wait for QooCam's controls instead of reading them once
  - The third clip of a real import failed with `wrong-mode` although QooCam was in 180 3D mode: `tools/qoocam-driver/Convert.cs` read the mode button before the editor had finished drawing. The mode check and every control lookup now wait (`Need`), and `wrong-mode` names what the button showed.
- [x] Click QooCam even when another window is in front
  - Windows refused to bring QooCam to the front while another app was in use, so the double-click on the project landed on that app (`open-timeout`). `tools/qoocam-driver/SafeClick.cs` pins QooCam on top for each click and clicks only if the window under the point is QooCam's; otherwise the driver fails with `window-covered`. The project double-click is repeated up to three times.
- [x] Let a typed date win over the camera's
  - A project name starting with a real `YYYY-MM-DD` and a space sets the project date, and the rest is the name (`splitTypedDate` in `server/features/projects/import-job.mjs`). A date with no name is refused. Tests cover both, and dates that do not exist.

### Phase 2 — Picking raws on the import page

- [x] Complete initial implementation
  - `FileBrowser` lets raws be ticked when conversion is available and marks them with a **raw** pill; otherwise they stay disabled with the reason.
  - Before an import with raws starts, a dialog says that QooCam will take over the mouse and that the PC must be left alone, with an estimate of how long.
  - Create `docs/features/qoocam.md`; update `docs/features/projects.md`, `docs/server.md` and `docs/architecture.md`.
- [x] Stack folders in full-width rows and cap the browser at 600px
  - `public/js/app-ui/file-browser.mjs`: folders are rows like the files; the list scrolls inside the panel while the path stays in view.
- [x] Show input hints for both ways to date a project
  - `public/js/import.mjs`: one example without a date and one with, under the project name.

### Phase 3 — Live run

- [x] Import a raw Q360 clip through the app with the real QooCam Studio, and render a video from it
  - Needs the user's go-ahead: QooCam takes over the mouse and focus, and a temporary project is written to and deleted from its projects folder.
  - Result 2026-12-23: 14 raws imported in one job in just under 6 minutes, each with its raw's frame count, sound and VR180 metadata; then rendered to one 215.9 s video.

## Implementation Details

### Decisions (groomed autonomously 2026-12-23 at the user's request)

- **Conversion is part of the import**, not a separate stage. It keeps the flow at two hands-on steps, and still only VR180 files are ever recorded in a project. Clips from other cameras never touch QooCam.
- **One QooCam run per clip.** That is what the spike verified, at about 12 s of overhead per clip. A project holding several clips was never tested.
- **Cancelling takes effect after the current clip.** Killing the driver midway would leave QooCam exporting and its temporary project behind.
- **QooCam's export options are not set by the app.** The driver sets only the file name and folder, so resolution, format, bitrate and audio are whatever QooCam used last. Every converted file is probed, and the import fails if it is not VR180.
- **Machine-specific paths stay out of the repo.** The calibration file is found in `%APPDATA%/QooCamStudio/calibration` when there is exactly one; with several, `calibrationFile` must name it. The LUT is `Luts/ShadowBoost.cube` beside it.
- **A shortened folder label is not full proof of the folder.** QooCam's log line for the finished export names the full output path, and the driver also checks that the file exists there.
- **Conversion is off until `projectsRoot` is set**, because QooCam's projects folder is chosen by the user.

### Terms

- **Raw:** a `Q360_*.MP4` straight from the camera, 3840×7680, two unstitched fisheye pictures, no VR180 metadata.
- **Driver:** `tools/qoocam-driver`, the .NET helper that operates QooCam Studio. See `docs/research/qoocam-conversion-spike.md`.
