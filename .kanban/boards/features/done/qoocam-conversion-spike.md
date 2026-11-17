---
version: 1
id: 'qoocam-conversion-spike'
boardId: 'features'
status: 'done'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T03:31:01.000Z'
modified: '2026-11-17T06:08:39.812Z'
completedAt: '2026-11-17T06:08:39.000Z'
labels: ['story']
attachments: []
order: 'a0'
metadata:
  feature: 'quick-editor'
---

# QooCam Conversion Spike

## Goal

Prove or rule out fully automated QooCam conversion by driving QooCam Studio through native Windows UI Automation (UIA3). The spike ends with a written verdict and, if it succeeds, one real Q360 raw clip converted end to end with no hands-on steps. `qoocam-auto-convert` is then scoped from facts. If the spike fails, conversion stays manual.

## Tasks

### Phase 1 — UIA3 visibility check

- [x] Complete initial implementation
  - Scaffold `tools/qoocam-driver/` as a .NET 8 console app (`qoocam-driver.csproj`, `Program.cs`) that references the `FlaUI.UIA3` NuGet package. Add `tools/qoocam-driver/bin/` and `tools/qoocam-driver/obj/` to `.gitignore`. Verify: `dotnet build tools/qoocam-driver` exits 0.
  - Add a `dump` command (`dotnet run --project tools/qoocam-driver -- dump [--out <file>]`). It attaches to the running `QooCamStudio.exe` (by process name, through FlaUI `Application.Attach`) and writes the main window's full UIA3 tree as JSON. Each node records control type, Name, AutomationId, ClassName, the supported patterns (Invoke, Value, RangeValue, Toggle, SelectionItem, ExpandCollapse) with their current values where readable, the bounding rectangle, and its children. If QooCam isn't running, print a clear error and exit with code 2.
  - Run `dump` with QooCam open on each relevant panel in turn: Stabilization, Media Processing, Stitching Mode, Color (with Adjustment expanded), the import UI, the export dialog, and the menu showing 2D / 3D Switch. Save each dump to `scratch/qoocam-uia/<panel>.json`. `scratch/` is gitignored.
  - Add a **Reachability** table to this card's Implementation Details. Give one row per required control (see "Required controls"), with columns: found yes/no, how it is identified (Name or AutomationId path), its pattern, and whether its value can be read and set.
  - **Early exit:** if any required control can't be reached and set through UIA3, skip Phase 2 and go straight to Phase 3 with a "stay manual" verdict.

### Phase 2 — End-to-end proof-of-concept

- [x] Switch to the project-file route: the app writes the QooCam project (`<uuid>.kdproj` plus `renderconfig/<clip>.json`) with every setting, and UIA only opens the project and starts the export. First map each required setting to its `renderconfig` key by diffing the file after the user changes settings in QooCam. The tasks below still apply, with import and settings done through files instead of UIA.
- [x] Complete initial implementation
  - Add a `convert` command to `tools/qoocam-driver/Program.cs`: `convert <inputFile> <outputDir> --settings <settings.json>`. In order, it:
    1. Attaches to `QooCamStudio.exe`, or launches `C:\Program Files (x86)\QooCamStudio\QooCamStudio.exe` and waits for its main window.
    2. Checks that the app is in **180 3D Normal** mode. If not, it emits `{"event":"error","code":"wrong-mode",...}` and exits with code 3, and never switches the mode itself.
    3. Imports `<inputFile>`.
    4. Applies every setting from the settings JSON (see "Settings file").
    5. Starts the export to `<outputDir>`.
    6. Follows progress, then detects the finished output file and exits 0.
  - Report everything as JSON lines on stdout, one object per line: `{"event":"step","name":"import"}`, `{"event":"progress","frame":N,"total":M}`, `{"event":"done","output":"<path>"}`, and `{"event":"error","code":"...","message":"..."}`. Diagnostics go to stderr. Any step that fails emits `error` and exits non-zero (1 for an unexpected exception).
  - Progress source: tail the newest `%APPDATA%\QooCamStudio\log\QooCamStudio\<date>\Client-*.log` for `WriterWorker ... Job finished: <frame>` lines, against the clip's frame count from `ffprobe`. If the Phase 1 dumps show a readable progress element in the UI, prefer it and record why.
  - Output detection: the export finishes when the log's encode queue drains and a new `.mp4` in `<outputDir>` stops growing (the same size over two checks 2 s apart).
  - Write `scratch/qoocam-uia/settings.json` with the believed current settings (see "Settings file") and run `convert` on `F:\VR180 Raws\Source\Q360_20250907_155637_000001.MP4` (28.8 s) into `scratch/qoocam-uia/out/`. Verify:
    - The run exits 0 and its `progress` events climb to `total`.
    - `ffprobe` shows a side-by-side frame with a 2:1 width-to-height ratio and a duration within 0.2 s of the source.
    - The file plays.
    - In QooCam, each setting shows the value from the settings JSON.

- [x] Clean up after each conversion: once the export finishes (and also when a later step fails), `convert` deletes the QooCam project folder it created, so QooCam's project list does not grow with every conversion. It only deletes a folder whose name is this run's project id and which sits directly under the projects root.

### Phase 3 — Verdict

- [x] Complete initial implementation
  - Write `docs/research/qoocam-conversion-spike.md` with these sections:
    - **Verdict:** "automatable" or "stay manual", in one paragraph.
    - **Reachability:** the table from Phase 1.
    - **How each step is automated:** the control path and pattern used for import, each setting, export and the mode check.
    - **Progress and output detection:** what worked.
    - **Operational limits:** whether it needs an unlocked desktop session, whether the QooCam window must be visible or focused, whether it takes over the mouse or keyboard, and how long the test clip took.
    - **Fragility:** what a QooCam update would break, and how a failure surfaces.
    - **Next steps for `qoocam-auto-convert`.**
    - If the verdict is "stay manual", the doc records what blocked it and covers only the sections that apply.
  - Append the verdict and its key facts to `## Notes` in `.kanban/boards/features/planned/qoocam-auto-convert.md`. Replace the "Depends on `qoocam-conversion-spike`" bullet with a pointer to `docs/research/qoocam-conversion-spike.md`.
  - Review and update affected living docs: `docs/architecture.md` (add the `tools/` folder and the pattern of spawning external helper processes, if the verdict is "automatable"), `.claude/rules/server.md` (under "Starting child processes", note that .NET helpers in `tools/` are spawned through `server/core/child-process.mjs` like any other process, if the verdict is "automatable").

## Implementation Details

### Decisions from grooming (2026-11-16)

- **Only native UIA3 is spiked.** If it fails, conversion stays manual: the user converts in QooCam and imports the converted files. Vision-guided screen driving (screenshots plus window-relative clicks) and the Gyroflow plus ffmpeg `remap` route are deliberately **not** pursued.
- **Success bar: end-to-end on one clip.** The run covers mode check, import, every required setting, export, progress and output detection. If any required step can't be automated, the verdict is "stay manual". Partial automation doesn't count.
- **QooCam conversion is optional by design.** The app is camera-independent, so automated QooCam conversion is an add-on for Q360 raws, never a required step.
- **Driver technology:** a .NET 8 console helper using FlaUI (MIT, a UIA3 wrapper). Node has no maintained UIA library, and PowerShell can't late-bind `IUIAutomation`. The helper is intended to grow into `qoocam-auto-convert`'s runtime, spawned by the server through `server/core/child-process.mjs`.
- **Out of scope:** adding these settings to `config.json` and its schema or migration, any app UI, and switching QooCam's 2D / 3D mode. All of these belong to `qoocam-auto-convert`.
- **No Vitest coverage.** The helper is .NET and needs a live QooCam, so verification is the real conversion run plus `ffprobe`.

### Required controls

Every one of these must be reachable and settable for an "automatable" verdict:

| Control                        | Values                                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Import media                   | Add a file by path. A standard Windows file dialog counts if UIA3 can drive it.                          |
| Stabilization                  | Anti-shake on/off                                                                                        |
| Media Processing → Convergence | Integer −50…50                                                                                           |
| Stitching Mode                 | Lens Protector / Normal                                                                                  |
| Color on/off                   | Toggle. Adjustment only applies when it is on.                                                           |
| Color adjustment sliders       | Temp, Tint, Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Vibrance, Saturation, each −100…100 |
| Export                         | Start export; set or read the output folder                                                              |
| 2D / 3D mode indicator         | Read only: must show "180 3D Normal" (Menu → 2D / 3D Switch)                                             |

Readable-only settings (a value that can be read but not set) count as unreachable.

### Reachability (Phase 1 result, 2026-11-16)

QooCam must run **unelevated**. The first instance had been started as administrator, and Windows' User Interface Privilege Isolation (UIPI) hid its whole tree from the non-elevated probe. Unelevated, Qt exposes widget object names as AutomationIds (for example `MainWindow.container.SettingBarClass.content.stabButton`).

| Control                                                              | Found           | Identified by                                                                                 | Pattern / method                                                          | Settable                                                             |
| -------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| New Project                                                          | yes             | `ProjectWidget…newProjectWidget.newProjectBtn` (Group, rect reported 0×0)                     | Invoke had no visible effect; a located click then opened the editor      | unclear: confirm in Phase 2                                          |
| Import button                                                        | yes             | `…ImportWidget.ImportEmptyCell.importButton` (Button)                                         | Invoke opens the Windows "Select a file" dialog                           | yes                                                                  |
| File dialog → File name / Open                                       | yes             | Edit `1148`, Button `1`                                                                       | Value plus Invoke                                                         | **unreliable**: imported `…150551…` instead of the path that was set |
| Panel buttons (stab / mediaProc / stit / color)                      | yes             | `…SettingBarClass.content.<x>Button` (CheckBox)                                               | Toggle changes state but doesn't open the panel; a located click opens it | yes, via click                                                       |
| Stabilization, Convergence, Stitching Mode, Color toggle and sliders | **no**          | Rows of `myWidget::AttribList` in `…stackedWidget.page{Stab,MediaProc,Stit,Color}.listWidget` | Unnamed `ListItem`s with **no children**; the row widgets aren't exposed  | **no**                                                               |
| 2D / 3D mode                                                         | partly          | Editor radio `'VR180'` (toggle=On) next to `'Reframe'`                                        | Toggle, read only                                                         | read only (enough for a check)                                       |
| Export                                                               | yes, not tested | `…mainwindowTitleBarContainer.expBtn` / `expListBtn`                                          | not tested                                                                | Phase 2                                                              |

Outcome: under UIA alone, the early exit applies. **The user chose to extend the spike to the project-file route** (2026-11-16).

### Project-file route

QooCam stores projects under `G:\OneDrive\Personal\kandao\qoocamstudio\<project-uuid>\` (a sample is copied in `scratch/qoocam-uia/kdp-sample/`):

- `<project-uuid>.kdproj` is the JSON manifest: `projectName`, `createTime` / `lastModifyTime`, `defaultItem`, `iconPath` (a thumbnail `.jpg`), and `vecItemData[]` holding `{displayName, uuid, vecFilePath: [[path]]}` per clip.
- `renderconfig/<clip-uuid>.json` holds the clip's render settings. Candidate keys: `stab_mode`, `use_visual_stab`, `parallax_adjust` (convergence?), `lens_cover_mode` / `use_lens_mask` / `use_shell_optimization` (Lens Protector?), `color_correction_on`, `use_color_adjust`, `color_adjust_params` (12 numbers, while the UI shows 10 sliders), `cur_LUT`, `stereo_mode` (2), `proj_mode` (3), `start_frm_idx` / `end_frm_idx`, `dst_width` / `dst_height`, and `rig_fn` (the calibration XML path).
- **Settings mapping (2026-11-16)**, from a diff after the user changed settings in QooCam. QooCam **autosaves** `renderconfig` immediately on each change.

  | Setting (UI)                     | Key                                | Values                                                                                                                                                                                                                 |
  | -------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Stabilization                    | `stab_mode` + `gravity_correction` | Off = `0` + `true`; Anti-shake = `1` + `false`. Always write both; toggling Stabilization alone flips both                                                                                                             |
  | Media Processing → Convergence   | `parallax_adjust`                  | integer, the same as the UI (−50…50)                                                                                                                                                                                   |
  | Stitching Mode                   | `lens_cover_mode`                  | 0 = Normal, 2 = Lens Protector (1 unknown)                                                                                                                                                                             |
  | Lens Color Aberration Correction | `color_correction_on`              | boolean                                                                                                                                                                                                                |
  | Color adjustments enabled        | `use_color_adjust`                 | boolean                                                                                                                                                                                                                |
  | Color sliders                    | `color_adjust_params[12]`          | the same integers as the UI (−100…100). Index map: 1 Exposure, 2 Contrast, 3 Temp, 4 Tint, 5 Highlights, 6 Shadows, 7 Whites, 8 Blacks, 10 Vibrance, 11 Saturation. Slots 0 and 9 are unused by the UI; keep them at 0 |
  | White Noise Reduction            | `noise_reduction_level`            | 0 = Off, 2 = Medium (1 / 3 presumably Low / High)                                                                                                                                                                      |
  | Wind Noise Reduction             | `wind_noise_reduction`             | boolean                                                                                                                                                                                                                |

  Not settings: `use_lens_mask` and `use_shell_optimization` didn't change.

- **External writes are honored (verified 2026-11-16).** With the project closed (QooCam back on its project list, process still running), the following was written into `renderconfig/<clip>.json`:
  - `stab_mode` 1 and `gravity_correction` false
  - `parallax_adjust` −3
  - `lens_cover_mode` 2
  - `color_correction_on` true and `use_color_adjust` true
  - `color_adjust_params` `[0,0,-10,-10,0,-10,0,0,0,0,0,0]`
  - noise reduction off

  On reopening the project, the user confirmed the UI showed exactly these values: Anti-shake, Convergence −3, Lens Protector, aberration correction on, Temp / Contrast / Highlights −10 with everything else 0, and both noise reductions off. Invoking `…mainwindowTitleBarContainer.closeBtn` in the editor closes the project and returns to the project list, without quitting QooCam.

- **Export works through UIA (verified 2026-11-16).** `…mainwindowTitleBarContainer.expBtn` (Invoke) opens `MainWindow.OutputSettingDialog` ("Export Settings"), whose controls are all exposed:
  - `resolutionSettingCell.resolutionComboBox`: default `7680x3840`; also 5760x2880, 3840x1920, 2880x1440, 1920x960, Custom
  - `formatWidget.formatComboBox`: `MP4(H264)`, `MP4(H265)` (default), `MOV(ProRes)`, `JPG Sequence`
  - `widget.bitrateComboBox`: High, Standard (default), Low, Custom
  - `fileNameWidget.filenameLineEdit`: Value works
  - `exportPathWidget.comboBoxPath`: Specified Directory, or Same directory as the source material
  - `exportPathWidget.exportPathBtn`: a located click opens the Windows "Please choose export path" picker. Value on Edit `1152` followed by Invoke on Button `1` worked, verified via the `exportPathBtn.container.textLabel` text.
  - `audioWidget.audioComboBox`: Stereo Audio (default), Spatial Audio, Off
  - `bottomContainer.exportBtn` (Invoke) starts the export.

  Test run on `Q360_20250907_150551_000001.MP4`, the clip that was actually imported:
  - Rendered in **22 s** for a 29.6 s clip.
  - Output: HEVC **7680×3840**, 30 fps, 888 frames, 29.60 s (source 29.61 s), about 48 Mb/s, plus AAC audio, 178 MB.

- **Progress and completion come from the log.** `rendertaskdialog.cpp … "start render task:<outputDir>/<name>."` marks the start. `WriterWorker … Job finished: <frame>` lines arrive every 30 frames, out of `end_frm_idx + 1` total. `rendertaskdialog.cpp:onStitchFinished … "<path>. normal finished"` and then `render tasks complete` mark the end. A file-size stability check fired too early (38 MB, mid-render), so use the log's `normal finished` line instead.
- **A project written purely from files works (verified 2026-11-16).** `scratch/qoocam-uia/make-project.mjs` writes `<uuid>/<uuid>.kdproj` (with `iconPath: ""` and **no thumbnail**) plus `renderconfig/<clip-uuid>.json`, cloned from a verified renderconfig with `start_frm_idx 0` and `end_frm_idx = frames - 1`. The files are written while QooCam isn't running, because it scans projects only at startup (`projectmanager.cpp:parseLocalExistProj`). After relaunch the project list showed it, the project opened on `Q360_20250907_155637_000001.MP4`, and the export produced 863 frames, 28.77 s (source 28.78 s), 7680×3840 HEVC, in about 21 s. Bitrate "Standard" gave about 120 Mb/s here against about 48 Mb/s on `…150551`, so it seems to track the content.
- **Operational facts learned on the way:**
  - **Opening a project needs a located double-click** on its tile (`…existProjectWidget.listWidget` child _n_). Invoke and a single click do nothing. Tiles are unnamed; the newest project was child 0.
  - **Located clicks need QooCam in the foreground.** A click lands on whatever window is on top; one test click went to the Claude app window. The helper calls `SetForeground()` before each click, which **steals focus**. The helper also has to be per-monitor DPI aware (`SetProcessDpiAwarenessContext(-4)`), because the window can sit on a secondary monitor with different scaling.
  - **An "Export Completed" `KdMessageBox`** (`…messgeBoxBtnContainer.messgeBox_okBtn`) appears after every export and must be dismissed.
  - **Quitting QooCam can crash it** (access violation `c0000005` on shutdown, with a dump in `%APPDATA%\QooCamStudio\dmp`). It then relaunches into a `CrashFeedbackWidget` that offers to **send a report to Kandao**; close it with `…titleBarContainer.closeBtn` and never press `btnSend`. The automation should keep QooCam running and switch projects with the editor's close button, which returns to the project list. The catch: a new project only appears after a restart.
  - QooCam pings and posts usage telemetry to `api.kandaovr.com` on launch.
- Still open: whether QooCam reads edited files on project open; whether the app can create a whole project itself or should only edit one QooCam created; whether the thumbnail is required; and how export is started.

### Settings file

The JSON shape passed to `convert --settings`. `qoocam-auto-convert` will later mirror it in `config.json`:

```json
{
  "stabilization": "anti-shake",
  "convergence": -1,
  "stitchingMode": "lens-protector",
  "color": {
    "enabled": true,
    "temp": -10,
    "tint": 0,
    "exposure": 0,
    "contrast": -10,
    "highlights": -10,
    "shadows": 0,
    "whites": 0,
    "blacks": 0,
    "vibrance": 0,
    "saturation": 0
  }
}
```

`stabilization` is `"anti-shake"` or `"off"`, and `stitchingMode` is `"lens-protector"` or `"normal"`. These are the values the user believes are current. The original convergence value was lost, and about −1 compensates for an imprecise calibration.

### Terms

- **UIA3:** the native COM-based Windows UI Automation API (`IUIAutomation`), as opposed to the older managed `System.Windows.Automation` client (UIA2).
- **Pattern:** a UIA capability an element exposes, such as Invoke (click), Value or RangeValue (read or set a number or text), Toggle, SelectionItem (pick an option) or ExpandCollapse (menus and combo boxes).
- **180 3D Normal mode:** the app-wide QooCam mode, set through Menu → 2D / 3D Switch and followed by a restart, that this version needs for VR180 output. It is already set on this machine. The helper checks it but never changes it.
- **Side-by-side equirectangular:** the VR180 output format, with left- and right-eye 180° equirectangular images placed next to each other (a 2:1 frame).

### Findings before grooming (2026-11-16)

- **QooCam Studio:** `C:\Program Files (x86)\QooCamStudio\QooCamStudio.exe`, a Qt 5.15.2 Widgets app (window class `Qt5152QWindowIcon`). No CLI flags were found in the binary. `config\config.json` has `"vr180": true`.
- **Managed UIA probe**, with QooCam open and no clicks: `System.Windows.Automation` sees the top-level window (Win32 framework) but **0 descendants**, in both the control and raw views. Qt's UIA provider is compiled in (`platforms/qwindows.dll` contains `QWindowsUiaMainProvider`), so UIA3 may still see the widget tree. That is Phase 1's question. `inspect.exe` from the Windows SDK (`C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64\`) is a useful manual cross-check.
- **Logs:** `%APPDATA%\QooCamStudio\log\QooCamStudio\<date>\Client-*.log` record imported paths (`importwidget.cpp ... import medias: QVector("F:/...MP4")`) and encode progress (`WriterWorker:process ... Job finished: <frame>, Encode job queue size: <n>`).
- **Lens calibration:** `%APPDATA%\QooCamStudio\calibration\QU9302606690\QU9302606690_refined.xml`. This is only relevant if a non-QooCam route is ever reconsidered.
- **Raw source:** `F:\VR180 Raws\Source\Q360_YYYYMMDD_HHMMSS_000001.MP4`, about 147 Mb/s and about 300 MB per clip.
- **Legacy macro** (`F:\VR180 Raws\QooCam Adjust.ahk`): screen-coordinate clicks for the old QooCam version's advanced settings, which no longer exist. It is superseded by "Required controls" above.
- **Environment:** .NET SDK 8.0.428, Python 3.13 (no pywinauto), Node 24.18.
- **Ruled out:** reverse-engineering QooCam's internal DLLs (MNN / ceres / Torch `c10`).
