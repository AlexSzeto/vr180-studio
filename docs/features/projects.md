# Projects and import

A project is a dated folder of VR180 clips (the **clip pool**) plus the videos made from them.

## User flow

1. **Import** (`/import`): browse drives and folders, tick VR180 side-by-side clips (picks are kept while moving between folders), type a project name, press **Import**. Files that are not VR180 are listed but disabled, with the reason. QooCam raws can be ticked when conversion is set up ([qoocam.md](qoocam.md)).
2. A progress banner follows the copying and converting; its trash button cancels it. A cancelled or failed import deletes the new folder and registers nothing. Source files are never changed.
3. The project page (`/project?id=<id>`) opens when the copy finishes. The home page lists every project, newest first.

## Editing

The project page is the edit screen. Each clip is a row in playing order:

- The checkbox keeps or drops the clip. Dropped clips stay in the pool.
- The arrows and the drag handle reorder.
- Opening a row shows the preview and the trim slider; the preview jumps to the handle being moved.
- The preview shows the left eye as a flat 90° picture (`public/js/app-ui/flat-view.mjs`, WebGL). Drag it or use the arrow keys to look around, double-click to face ahead. **Flat 2D view** switches every clip between that and the side-by-side picture; it is on whenever the page is loaded. Renders are not affected.
- **Trim Start to Playhead** / **Trim End to Playhead** use the current playback position.
- **Reset to Default Trim** keeps the middle `trimToMiddleSec` seconds (`server/config.json`, default 10), or all of a shorter clip. **Center Trim** moves the current trim to the middle.
- **Use Fixed Length** sets the trim to `trimToMiddleSec` from its start, then moves both ends together. At the edge of the clip the trim shortens, and keeps that shorter length. The switch is not saved.
- **Additional Details** holds optional annotations: description, motion, family, notes.

**Save** stores the edit, **Revert** returns to the last save, and the browser asks before leaving with unsaved changes. A trim must be at least 0.5 s (`server/features/projects/edit.mjs`).

Previews are 1920-wide H.264 copies in `<project folder>/.previews/`, because the 8K HEVC originals barely play or scrub in a browser. Opening the page starts a `preview` job for whatever is missing or older than its clip; the folder can be deleted at any time. Renders never use previews.

## Import job

`POST /api/projects/import` re-checks every file, then runs one `import` job at a time (`server/features/projects/import-job.mjs`):

- A date typed at the start of the project name (`2026-05-16 Garden Visit`) is the project date, and is not part of the name. Use it when the camera's clock was not set.
- Otherwise the date comes from the earliest clip: the timestamp in its file name, else `creation_time`, else the modified time. The name wins because QooCam writes local time into `creation_time` but labels it UTC.
- The folder is `<libraryRoot>/<YYYY-MM-DD> <name>`, numbered ` (2)`, ` (3)` when it exists. `libraryRoot` is set in `server/config.json`; empty means `Videos/VR180 Studio` in the user's home folder.
- Jobs are kept in memory. A server restart during a copy drops the job and leaves its partial folder.

## Data

`<project folder>/project.json` (schema `server/resource/schemas/project.schema.json`) travels with the footage:

```json
{
  "version": 1,
  "id": "<uuid>",
  "name": "Example Project",
  "date": "2025-09-07",
  "createdAt": "2026-11-17T06:40:00.000Z",
  "clips": [
    { "id": "<uuid>", "file": "clip.mp4", "sourcePath": "E:/DCIM/clip.mp4" }
  ],
  "outputs": []
}
```

An edit entry's position is its place in the video, and `end: null` means the clip's end. A clip missing from `edit` counts as kept and untrimmed. `file` is relative to the folder; `sourcePath` is informational. Length, resolution, fps and codec are never stored: they are probed whenever the project is read (`server/features/media/probe.mjs`, cached by size and modified time).

`server/database/projects-data.json` is only the registry of known folders: `{ version, projects: [{ id, name, date, folder, createdAt }] }`.
