# QooCam raws

QooCam 3 raws (`Q360_*.MP4`) are two unstitched fisheye pictures and must be converted before they can be edited. When conversion is set up they can be ticked on the import page, marked **raw**, next to clips from any camera. Importing converts them in QooCam Studio and puts only the converted clips in the project. The raws are never changed.

**QooCam Studio is restarted and controls the mouse while it converts**, on the PC the server runs on. The page asks before starting. Leave the PC alone until the import finishes. Cancelling takes effect after the clip being converted.

## Setting up

Conversion is off until all of this is true; the import page names what is missing, and so does `GET /api/qoocam`.

1. Windows, QooCam Studio installed, and at least one clip opened in it once, so it has the camera's calibration.
2. QooCam Studio in 180 3D Normal mode, with the export settings you want: the app sets only the file name and folder, the rest is whatever QooCam used last.
3. The driver built: `npm run build:qoocam-driver` (needs the .NET 8 SDK).
4. `qoocam` in `server/config.json`, then a server restart:

| Key               | Meaning                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| `projectsRoot`    | The folder QooCam Studio keeps its projects in. Empty turns conversion off                                          |
| `exePath`         | `QooCamStudio.exe`                                                                                                  |
| `calibrationFile` | The camera's `*_refined.xml`; needed only when QooCam Studio knows several cameras                                  |
| `settings`        | Stabilization, convergence, stitching mode, aberration correction, noise reduction and color, as in QooCam's panels |

The server must run in your own logged-in session, not as a service and not as administrator.

## How it works

`server/features/qoocam/service.mjs` runs `tools/qoocam-driver` once per clip and turns the JSON lines it prints into job progress. The driver writes a temporary QooCam project, opens and exports it, follows QooCam's log, then deletes that project. The service fills this PC's calibration and LUT paths into `server/resource/qoocam/renderconfig.template.json`, and refuses an export that is not VR180.

One failed clip fails the whole import and removes the new project folder.

What the driver relies on, and what a QooCam update can break: [conversion spike](../research/qoocam-conversion-spike.md).
