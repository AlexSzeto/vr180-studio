# Projects and import

A project is a dated folder of VR180 clips (the **clip pool**) plus the videos made from them.

## User flow

1. **Import** (`/import`): browse drives and folders, tick VR180 side-by-side clips (picks are kept while moving between folders), type a project name, press **Import**. Files that are not VR180 are listed but disabled, with the reason.
2. A progress banner follows the copy; its trash button cancels it. A cancelled or failed import deletes the new folder and registers nothing. Source files are never changed.
3. The project page (`/project?id=<id>`) opens when the copy finishes. The home page lists every project, newest first.

## Import job

`POST /api/projects/import` re-checks every file, then runs one `import` job at a time (`server/features/projects/import-job.mjs`):

- The project date comes from the earliest clip: the timestamp in its file name, else `creation_time`, else the modified time. The name wins because QooCam writes local time into `creation_time` but labels it UTC.
- The folder is `<libraryRoot>/<YYYY-MM-DD> <name>`, numbered ` (2)`, ` (3)` when it exists. `libraryRoot` is set in `server/config.json`; empty means `Videos/VR180 Studio` in the user's home folder.
- Jobs are kept in memory. A server restart during a copy drops the job and leaves its partial folder.

## Data

`<project folder>/project.json` (schema `server/resource/schemas/project.schema.json`) travels with the footage:

```json
{
  "version": 1,
  "id": "<uuid>",
  "name": "Egyptian Building",
  "date": "2025-09-07",
  "createdAt": "2026-11-17T06:40:00.000Z",
  "clips": [
    { "id": "<uuid>", "file": "clip.mp4", "sourcePath": "E:/DCIM/clip.mp4" }
  ],
  "outputs": []
}
```

`file` is relative to the folder; `sourcePath` is informational. Length, resolution, fps and codec are never stored: they are probed whenever the project is read (`server/features/media/probe.mjs`, cached by size and modified time).

`server/database/projects-data.json` is only the registry of known folders: `{ version, projects: [{ id, name, date, folder, createdAt }] }`.
