# QooCam Conversion Spike — Findings

Spike card: `qoocam-conversion-spike` (feature `quick-editor`), run 2026-11-16 against QooCam Studio 3.3.0.18 (Qt 5.15.2) on Windows 11.

## Verdict

**Automatable, by the project-file route rather than by UI Automation alone.** QooCam's per-clip conversion settings live in plain JSON that QooCam reads back when a project opens, so the app can write a complete project (clip list plus settings) itself. UI Automation (UIA3) is only needed to open that project and drive the Export Settings dialog, and both of those are exposed. The proof-of-concept `tools/qoocam-driver convert` converted a raw Q360 clip end to end with no hands-on steps (see [Proof-of-concept run](#proof-of-concept-run)).

Driving the settings panels through UIA alone is **not** possible: their controls aren't exposed (see [Reachability](#reachability)). That route was the original spike scope; the project-file route was added during the spike with the user's go-ahead.

## Reachability

QooCam must run **unelevated**. An instance started "as administrator" hides its whole tree from a normal process (Windows' User Interface Privilege Isolation). Unelevated, Qt exposes widget object names as AutomationIds.

| Control                                                             | Reachable       | How                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project list → open a project                                       | yes, via mouse  | Double-click located on `ProjectWidget…existProjectWidget.listWidget` child _n_ (tiles are unnamed; the newest is child 0). Invoke and a single click do nothing.                                                                                                                                                                                                                                                              |
| New Project / Import dialog                                         | yes, unreliable | `…ImportEmptyCell.importButton` (Invoke) opens the Windows file dialog, but setting its File name through Value **imported a different clip**. Not used: the project-file route writes the clip list directly.                                                                                                                                                                                                                 |
| Settings panels (Stabilization, Media Processing, Stitching, Color) | **no**          | The panel buttons open with a located click, but each panel is a `myWidget::AttribList` of unnamed rows **with no children**, so no slider, choice or value box is reachable.                                                                                                                                                                                                                                                  |
| VR180 mode check                                                    | yes, read only  | A `RadioButton` whose child `Text` is `VR180` has toggle state On in 180 3D mode.                                                                                                                                                                                                                                                                                                                                              |
| Export Settings dialog                                              | yes             | `…mainwindowTitleBarContainer.expBtn` (Invoke) opens `MainWindow.OutputSettingDialog`. Resolution, format, bitrate and audio combo boxes; `fileNameWidget.filenameLineEdit` (Value); `exportPathWidget.exportPathBtn` (located click) opens a Windows folder picker, where Value on Edit `1152` plus Invoke on Button `1` works and reads back from `exportPathBtn.container.textLabel`; `bottomContainer.exportBtn` (Invoke). |
| Export Completed box                                                | yes             | `KdMessageBox…messgeBox_okBtn` (Invoke). It appears after every export.                                                                                                                                                                                                                                                                                                                                                        |
| Close project                                                       | yes             | `…mainwindowTitleBarContainer.closeBtn` (Invoke) in the editor returns to the project list without quitting.                                                                                                                                                                                                                                                                                                                   |

## How each step is automated

1. **Write the project** while QooCam is **not running**. It scans `<projects-root>\` (its project root on this machine) only at startup.
   - `<project-uuid>/<project-uuid>.kdproj`: the manifest, holding `projectName`, timestamps, `defaultItem`, `iconPath: ""` (no thumbnail is needed), and `vecItemData[]` with one `{displayName, uuid, vecFilePath: [[path]]}` per clip, using forward-slash paths.
   - `<project-uuid>/renderconfig/<clip-uuid>.json`: the clip's settings. It is cloned from a known-good renderconfig, with `start_frm_idx 0` and `end_frm_idx = frames − 1` (frames from `ffprobe`), and the settings below applied.
2. **Launch** `QooCamStudio.exe` and wait for the `ProjectWidget` window.
3. **Open** the project: double-click tile 0 and wait for `MainWindow`, up to three times.
4. **Verify**: the first `ImportWidget.fileListWidget` item's name must equal the clip's file name, and the VR180 radio must be On. The radio is drawn after the clip list, so it gets up to 20 s. Otherwise exit with `wrong-project` or `wrong-mode`.
5. **Export**: Invoke `expBtn`, set the file name, set the folder through the picker (reading it back to check; QooCam shortens a long path with an ellipsis), then Invoke `exportBtn`.
6. **Follow** QooCam's log until it reports the render finished (see below), dismiss the Export Completed box, and close the project.
7. **Delete the project folder** this run created, so QooCam's project list doesn't grow with every conversion. This also happens when a later step fails: the helper first closes the project in QooCam, because it autosaves into the folder. Only a folder named after this run's project id, directly under the projects root, is ever deleted. A running QooCam keeps showing the tile until its next restart, which every `convert` run begins with. Events: `delete-project` step, then `project-deleted` (or a `warning` with code `cleanup-failed`).

### Settings → renderconfig keys

Verified by diffing the file after changing each setting in the UI, and by writing values externally and confirming the UI showed them.

| Setting                                           | Key(s)                             | Values                                                                                                                                                         |
| ------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stabilization                                     | `stab_mode` + `gravity_correction` | Off = `0` + `true`; Anti-shake = `1` + `false` (always written together)                                                                                       |
| Convergence                                       | `parallax_adjust`                  | integer −50…50, the same as the UI                                                                                                                             |
| Stitching Mode                                    | `lens_cover_mode`                  | 0 = Normal, 2 = Lens Protector                                                                                                                                 |
| Lens Color Aberration Correction                  | `color_correction_on`              | boolean                                                                                                                                                        |
| Color adjustments enabled                         | `use_color_adjust`                 | boolean                                                                                                                                                        |
| Color sliders (−100…100, same integers as the UI) | `color_adjust_params[12]`          | index 1 Exposure, 2 Contrast, 3 Temp, 4 Tint, 5 Highlights, 6 Shadows, 7 Whites, 8 Blacks, 10 Vibrance, 11 Saturation; slots 0 and 9 aren't in the UI (keep 0) |
| White Noise Reduction                             | `noise_reduction_level`            | 0 Off, 2 Medium (1 / 3 presumed Low / High, not verified)                                                                                                      |
| Wind Noise Reduction                              | `wind_noise_reduction`             | boolean                                                                                                                                                        |

Other keys in the clip file (calibration path `rig_fn`, LUT path `cur_LUT`, `stereo_mode`, `proj_mode`, output size and more) are carried over from the template unchanged.

## Progress and output detection

QooCam writes `%APPDATA%\QooCamStudio\log\QooCamStudio\<date>\Client-<time>.log`, with a new file per launch:

- Start: `rendertaskdialog.cpp … "start render task:<dir>/<name>."`
- Progress: `WriterWorker … Job finished: <frame>`, every 30 frames, out of `end_frm_idx + 1`.
- End: `rendertaskdialog.cpp:onStitchFinished … "<dir>/<name>. normal finished"`, then `render tasks complete`.

A "file stopped growing" check fired too early (at 38 MB of 178 MB) and is not used.

## Proof-of-concept run

`dotnet run --project tools/qoocam-driver -- convert <clip> <outDir> --settings settings.json --template renderconfig.template.json` on `F:\VR180 Raws\Source\Q360_20250907_155637_000001.MP4` (28.78 s, 863 frames):

- Exit 0 in **33.7 s** overall, including the QooCam restart. The render itself takes about 21 s.
- Events: `quit-qoocam`, `write-project`, `project`, `launch`, `open-project`, `verify-project`, `export`, 30 `progress` events (0 → 863 of 863), `close-project`, and `done`. (This first run came before the cleanup step existed.)
- With cleanup: `Q360_20250907_155518_000001` (679 frames) finished in 37.3 s and deleted its project before `done`. A deliberately failing re-run of `155637` (`output-exists`, raised after the project was open) closed and deleted its project before reporting the error. The project root ended both runs unchanged.
- The user confirmed playback of the outputs looks correct.
- Output `…_qoocam.mp4`: HEVC 7680×3840 side-by-side, 30 fps, 863 frames, 28.77 s, plus AAC audio, 434 MB (bitrate "Standard", about 120 Mb/s on this clip).
- The written renderconfig matched the settings file exactly. An earlier external write (convergence −3, Temp / Contrast / Highlights −10, and so on) was confirmed by the user in QooCam's UI.

## Operational limits

- **Interactive, unlocked desktop session.** The helper uses located mouse clicks for the project tile and the folder picker, so the server and helper must run in the logged-in user's session (PM2 started by the user, not as a Windows service), and **unelevated** like QooCam.
- **It takes over the mouse and focus.** Windows refuses to bring QooCam to the front while another app is in use, so for each click the helper pins QooCam on top (`SafeClick.cs`) and clicks only when the window under the point is QooCam's; otherwise it fails with `window-covered`. The user shouldn't work on the PC during a conversion; one 29 s clip takes about 35 s.
- **Per-monitor DPI awareness** is required (`SetProcessDpiAwarenessContext(-4)`), because QooCam may sit on a monitor with different scaling.
- **A restart per batch.** New projects only appear after a QooCam restart. Batch all clips of an import into one project, or one restart, instead of restarting per clip.
- **Quitting can crash QooCam** (access violation `c0000005` on shutdown). It then relaunches into a `CrashFeedbackWidget` that offers to send a report to Kandao. The helper closes it with `…titleBarContainer.closeBtn` and must **never** press `btnSend`.
- QooCam posts usage telemetry to `api.kandaovr.com` on every launch; this happens with or without the automation.
- **App mode.** QooCam must already be in 180 3D Normal mode (Menu → 2D / 3D Switch, then a restart). The helper only checks it.

## Fragility

A QooCam update can break:

- **Object names**: a renamed widget surfaces as a `WaitFor` timeout naming the step, for example `export-dialog-timeout`.
- **renderconfig keys and enum values**: wrong values would render silently with different settings. Mitigation: keep the template from the installed version, and re-run the settings diff after each QooCam update.
- **Project scanning** (folder layout, `.kdproj` schema): this surfaces as `no-project-tile` or `wrong-project`.
- **The project root** (`qoocam.projectsRoot`) appears to be user-chosen and must be configurable.

Every step emits a JSON `error` event with a stable `code` and exits non-zero, so the server can show which step failed.

## Next steps for `qoocam-auto-convert`

- Expose the settings table above in `config.json` with a schema and migration. The defaults are the user's believed values: Anti-shake, Convergence −1, Lens Protector, aberration correction on, color on with Temp / Contrast / Highlights −10. The export options are resolution (default 7680×3840), format (default MP4 H.265), bitrate (default Standard) and audio (default Stereo).
- **Batch conversion:** write one QooCam project per import with every raw clip in `vecItemData`. Verify that export handles a multi-clip project (Export vs **Add** to the render queue). That wasn't tested here.
- Ship a renderconfig template that isn't tied to this user's paths, or derive `rig_fn` and `cur_LUT` from the installed QooCam.
- Spawn `tools/qoocam-driver` through `server/core/child-process.mjs` and stream its JSON lines into the job/progress infrastructure planned in `automated-render`.
- The helper currently hardcodes the QooCam executable path and project root; make both configurable.
