---
version: 1
id: 'import-vr180-clips'
boardId: 'features'
status: 'done'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T01:20:00.000Z'
modified: '2026-12-24T02:31:14.796Z'
completedAt: '2026-12-24T02:31:14.000Z'
labels: ['story']
attachments: []
order: 'a0V'
metadata:
  feature: 'quick-editor'
---

# Import VR180 Clips

## Goal

The user browses the file system (a hard drive, an SD card, or a camera mounted as a drive), ticks VR180 side-by-side clips from any camera, and names the project. The app copies the clips into a new `YYYY-MM-DD Name` folder under the library root, together with a self-contained `project.json`, showing live progress while it copies. It then opens the project, listing each clip's length, resolution and frame rate. This is the first of the feature's two manual steps.

## Tasks

### Phase 1 — Job and SSE progress infrastructure

- [x] Complete initial implementation
  - Port AnyTale's channel-based server-sent events (SSE) endpoint: copy `F:\AnyTale\server\features\events\router.mjs` (+ `router.test.mjs`) to `server/features/events/` and `F:\AnyTale\server\core\event-channels.mjs` to `server/core/`, plus any schema it loads from AnyTale's `server/resource/` into `server/resource/schemas/`. Strip AnyTale-specific channels and features, keeping only the generic connection, channel-join and publish mechanism plus a `progress:<jobId>` channel family. Mount the router in `server/server.mjs`. Verify: `curl -N http://localhost:3180/api/events` (or the ported path) holds the connection open and receives a keep-alive.
  - Port the client side: copy `F:\AnyTale\public\js\app-ui\event-hub.mjs` and `sse-manager.mjs` (+ their `.test.mjs` files) to `public/js/app-ui/`, removing AnyTale-specific event names. This resolves the dangling import in `public/js/custom-ui/msg/progress-context.mjs` (`../../app-ui/sse-manager.mjs`). Do **not** edit `progress-context.mjs` beyond what its existing import needs (custom-ui is frozen against rework). Verify: `npx vitest run` has no unresolved-import failure for `progress-context.mjs`.
  - Add a jobs domain `server/features/jobs/` (`service.mjs`, `router.mjs`, co-located tests). `createJobService({ publish })` returns `create({ type, title }) → job`, `progress(jobId, { step, current, total, bytesDone, bytesTotal })`, `complete(jobId, result)`, `fail(jobId, error)`, `cancel(jobId)`, `isCancelled(jobId)` and `listActive()`. Each change publishes on `progress:<jobId>` the event names `sse-manager.mjs` expects (progress / complete / error / cancelled). Jobs are in memory only. Router: `GET /api/jobs` lists active jobs; `POST /api/jobs/:id/cancel` requests cancellation. Tests assert the published event sequence for complete, fail and cancel, and that `listActive()` drops finished jobs.

### Phase 2 — File browser with VR180 checks

- [x] Complete initial implementation
  - Add a media-probe module `server/features/media/probe.mjs` that runs `ffprobe -v error -show_entries format=duration:format_tags=creation_time:stream=codec_type,codec_name,width,height,r_frame_rate:stream_side_data -of json <file>` through `execFile` from `server/core/child-process.mjs` (never `child_process` directly). It returns `{ durationSec, width, height, fps, codec, creationTime, vr180: { ok: true } | { ok: false, reason } }` and caches results in memory keyed by `path + size + mtimeMs`. Tests use a mocked `execFile` with the fixture outputs in Implementation Details and assert: a QooCam export → `vr180.ok === true`; a raw Q360 → reason `no stereo/spherical metadata`; a 360 file (equirectangular with zero bounds) → reason `360 video, not VR180`; a mono equirectangular file → reason `not side-by-side stereo`.
  - Report `ffprobe` availability on `GET /status` (`ffprobe: true | false`), checked once at startup.
  - Add a file-system domain `server/features/fs/` (`router.mjs`, `service.mjs`, tests). `GET /api/fs/list?path=<abs>`: with no `path`, it returns the available drive letters on Windows (`C:\` … `Z:\` that exist). With a path, it returns `{ path, parent, folders: [{ name, path }], files: [{ name, path, size, probe }] }` for `.mp4` and `.mov` files (case-insensitive), sorted by name, with `probe` from `probe.mjs`. A missing or unreadable path returns `400 { error }`. Hidden and system folders are skipped. Tests use a temporary directory tree.
  - Add the picker `public/js/app-ui/file-browser.mjs`, a component with props `{ selected, onSelectedChange, startPath }`. It shows breadcrumbs (drive → folders), a folder list (click to enter), and a file list with a checkbox, name, size, length and resolution. A file with `probe.vr180.ok === false` is disabled and shows its reason. Selections persist while navigating, so clips can come from several folders. Build it from custom-ui `Panel`, `Button`, `Checkbox` and the layout primitives, following `public/js/custom-ui/COMPOSITION.md` (default `medium` size).
  - Add the page `public/import.html` + `public/js/import.mjs`. It holds the file browser, a selected-count summary, a required **Project name** input, and an **Import** button (disabled until at least one clip is ticked and the name is non-empty). The last browsed folder is remembered in `localStorage` (wrapped in try/catch) and used as `startPath`. Verify: browsing `F:\VR180 Raws\Source` shows the `Q360_*.MP4` raws as disabled with "no stereo/spherical metadata", and `F:\VR180 Studio\scratch\qoocam-uia\out` shows the `_qoocam.mp4` files as selectable.

### Phase 3 — Import job and project creation

- [x] Complete initial implementation
  - Config: add `libraryRoot` (string, default `""`) to `server/config.default.json` and `server/resource/schemas/config.schema.json`. Add `scripts/migrate/config/1-to-2.mjs`, which fills `libraryRoot` from `config.default.json` when it is absent (an idempotent guard on `=== undefined`), and bump `config` to `currentVersion: 2` in `server/core/data-versions.mjs`. An empty `libraryRoot` resolves to `path.join(os.homedir(), 'Videos', 'VR180 Studio')`, in a helper `resolveLibraryRoot(config)` in `server/core/paths.mjs`. After the migration lands, back up `server/config.json` to `scratch/` and set its `libraryRoot` to `F:\VR180 Workspace`.
  - Add a projects data domain: register `projects` in `DATA_DOMAINS` (`currentVersion: 1`, file `server/database/projects-data.json`), add `server/resource/schemas/projects.schema.json` (registry) and `server/resource/schemas/project.schema.json` (per-folder file), and create `server/features/projects/` (`repository.mjs`, `service.mjs`, `router.mjs`, `sanitizer.mjs`, tests). The repository's single write function stamps `version: getCurrentVersion('projects')`. A missing registry file is treated as `{ version: 1, projects: [] }`.
  - Per-folder project file: `service.mjs` exposes `readProjectFile(folder)` and `writeProjectFile(folder, data)`. Writes stamp `version: PROJECT_FILE_VERSION` (1, exported from `service.mjs`). Reads run any `scripts/migrate/project/<N>-to-<M>.mjs` scripts (none yet; create `scripts/migrate/project/.gitkeep`) after first copying the file to `<folder>/project.json.bak`.
  - `POST /api/projects/import` with body `{ files: string[], name: string }`: validate the body (400 with details), re-probe every file and reject the request with 400 listing any file that isn't VR180 or no longer exists, then start an `import` job and return `202 { jobId }`. The job:
    1. Computes the project date (`YYYY-MM-DD`, local time) from the earliest clip: the `YYYYMMDD_HHMMSS` timestamp in its file name when there is one, else `creationTime`, else the file's modified time. The name comes first because QooCam writes local time into `creation_time` but labels it UTC.
    2. Sanitizes the name (strips `<>:"/\|?*` and trailing dots and spaces).
    3. Creates `<libraryRoot>/<date> <name>/`, appending ` (2)`, ` (3)`, … if the folder exists.
    4. Copies each file with streams, publishing `progress` with the step `copying <file>`, `current/total` files and `bytesDone/bytesTotal`. A file-name clash within the import gets a ` (2)` suffix.
    5. Writes `project.json` and registers the project in `projects-data.json`.
    6. Completes with `{ projectId }`.

    On cancel or failure it deletes the copied files and the new folder, registers nothing, and fails or cancels the job. One import job runs at a time: a second request returns `409`. Tests use a temporary library root and fixture files with a mocked probe, and assert the folder name, the copied files, the `project.json` content, the registry entry, and the cleanup on cancel.

  - `GET /api/projects` returns the registry entries, each with `folderExists` and `clipCount` (read from `project.json` when the folder exists). `GET /api/projects/:id` returns the project file plus, per clip, live `probe` data from `probe.mjs` (`null` with `missing: true` when the clip file is gone).

### Phase 4 — Projects list and project page

- [x] Complete initial implementation
  - Home page (`public/index.html` / `public/js/app.mjs`): replace the scaffold caption with a **Projects** list (name, date, clip count, and a "folder missing" badge when `folderExists` is false) and an **Import clips** button linking to `/import`. With no projects, show an empty state pointing to Import.
  - Project page `public/project.html` + `public/js/project.mjs` (`/project?id=<id>`): the project name and date, the folder path, and a clip table (file name, length, resolution, fps, codec) using the live probe data. A missing clip shows a "missing" marker.
  - Import page progress: on `202`, wrap the page in `ProgressProvider` and call `show(jobId, { onComplete })` from `public/js/custom-ui/msg/progress-context.mjs` to display the banner. `onComplete` navigates to `/project?id=<projectId>`. A **Cancel** action calls `POST /api/jobs/:id/cancel`. Verify by importing the two `_qoocam.mp4` files from `F:\VR180 Studio\scratch\qoocam-uia\out` into a test project: the banner climbs, the project page opens, and the folder `F:\VR180 Workspace\2025-09-07 <name>\` holds both clips plus `project.json`. Then remove that test folder and its registry entry by hand.
  - Create `docs/features/projects.md` documenting the user flow (browse → tick → name → import → project page), the endpoints, the job events, and the `project.json` and registry data shapes.
  - Review and update affected living docs:
    - `docs/server.md`: add `/api/events`, `/api/jobs`, `/api/fs/list`, `/api/projects`, `/api/projects/:id`, `/api/projects/import`, and the `ffprobe` field on `/status`.
    - `docs/architecture.md`: the new feature domains (events, jobs, fs, media, projects), the per-folder `project.json` with its migrate-on-open path, and the `projects` data domain.
    - `.claude/rules/server.md`: under "Flat-file per domain", add the deliberate exception that a project's `project.json` lives in its own folder and is migrated when opened via `scripts/migrate/project/`, while the registry `projects-data.json` follows the normal rule.
    - `.claude/rules/client.md`: note `app-ui/file-browser.mjs` and the SSE client modules if the rule lists app-ui building blocks.

## Implementation Details

### Decisions from grooming (2026-11-16)

- **Import is VR180-only and camera-independent.** It accepts only files whose metadata says VR180 side-by-side, and rejects everything else (raw Q360 files, 360 video, flat video) with a reason. QooCam conversion is a separate stage that runs **before** import (`qoocam-auto-convert`), so projects never know about QooCam. Until that stage exists, raws are exported from QooCam by hand.
- **Picker: a server-side file browser.** The browser can't reveal file paths, and clips run to several GB, so the server lists the file system and the page browses it. This also lets the user import straight from a camera or SD card mounted as a drive letter. **Cameras that connect only over MTP** (shown under "This PC" without a drive letter) aren't readable by Node `fs`, and are out of scope; use a card reader.
- **Import copies** the selected clips into the project folder and never modifies or deletes the source. This replaces the old copy-to-disk-then-reorganize routine.
- **Project folders:** `<libraryRoot>/YYYY-MM-DD Name/`, the convention of the existing workspace (`F:\VR180 Workspace`, 47 old projects). The date comes from the earliest clip, and the name is typed by the user.
- **Project data lives with the project:** a `project.json` inside each folder, part of the package of resources that travels with it. This is a deliberate exception to `server.md`'s one-file-per-domain rule. The server's `projects-data.json` is only a registry of the project folders it knows about.
- **A project is a clip pool with many outputs.** Several final videos can remix the same pool, replacing the old practice of splitting projects. This story creates the pool and an empty `outputs: []`; `edit-confirm-screen` defines outputs.
- **File attributes are derived on the fly**, never stored: size, duration, resolution, fps and codec come from probing the file whenever it's needed, because source files may be edited by hand between loads. Capture-time fields are left out for now. When output arrangement needs them, a `project.json` migration will add them.
- **This story builds the shared job and SSE progress infrastructure** that `qoocam-auto-convert` and `automated-render` will reuse.
- **Descoped to separate backlog stories** (not part of `quick-editor`): adding clips to an existing project, adding an existing project folder to the app, and removing a project from the app without deleting it. Adopting legacy old-tool folders (no `project.json`) is also out of scope.

### Data shapes

`<project folder>/project.json`:

```json
{
  "version": 1,
  "id": "<uuid>",
  "name": "Egyptian Building",
  "date": "2025-09-07",
  "createdAt": "2026-11-17T06:40:00.000Z",
  "clips": [
    {
      "id": "<uuid>",
      "file": "Q360_20250907_155518_000001_qoocam.mp4",
      "sourcePath": "F:/VR180 Studio/scratch/qoocam-uia/out/Q360_20250907_155518_000001_qoocam.mp4"
    }
  ],
  "outputs": []
}
```

- `file` is relative to the project folder.
- `sourcePath` records where the clip was imported from. It is informational only and never read back as a dependency.

`server/database/projects-data.json` (the registry):

```json
{
  "version": 1,
  "projects": [
    {
      "id": "<uuid>",
      "name": "Egyptian Building",
      "date": "2025-09-07",
      "folder": "F:\\VR180 Workspace\\2025-09-07 Egyptian Building",
      "createdAt": "…"
    }
  ]
}
```

### VR180 check (from `ffprobe` stream side data)

A file is VR180 side-by-side when its video stream has **both**:

- `side_data_type: "Stereo 3D"` with `type: "side by side"`; otherwise the reason is `not side-by-side stereo`.
- `side_data_type: "Spherical Mapping"` with `projection` containing `equirectangular` and non-zero `bound_left` and `bound_right` (the VR180 half-sphere crop). Zero bounds give the reason `360 video, not VR180`.

With no side data at all, the reason is `no stereo/spherical metadata`.

Fixtures, observed 2026-11-16:

- **QooCam export** `…_qoocam.mp4`: hevc 7680×3840, `Stereo 3D` side by side, `Spherical Mapping` tiled equirectangular with bounds left 3840 / right 3839, and `format.tags.creation_time 2025-09-07T15:55:18Z`.
- **2023 clip** `F:\VR180 Workspace\2023-01-07 Mammoth\*.mp4`: h264 4112×2056, the same two side-data entries (bounds 2057 / 2055).
- **Raw Q360** `F:\VR180 Raws\Source\Q360_*.MP4`: hevc 3840×7680 (two fisheyes stacked), no side data, no `creation_time`.

### Terms

- **VR180 side-by-side (SBS):** left- and right-eye 180° equirectangular images placed next to each other in one frame, tagged with the spatial-media metadata above. It is the format YouTube VR180 expects.
- **Library root:** the configured folder (`config.libraryRoot`) under which new project folders are created.
- **Registry:** `server/database/projects-data.json`, the list of project folders the app manages.
- **Job:** a long-running server operation with an id, published progress, and a complete, fail or cancel outcome.
- **Clip pool:** all clips imported into a project; outputs pick from it.

### Migration interface (config 1 → 2)

```js
// scripts/migrate/config/1-to-2.mjs
export const fromVersion = 1
export const toVersion = 2

/**
 * @param {Object} data - Parsed JSON data (do not set data.version — the migrator handles that)
 * @returns {Object} The migrated data object
 */
export function migrate(data) {
  if (data.libraryRoot === undefined)
    data.libraryRoot = defaults.libraryRoot ?? '' // read from config.default.json
  return data
}
```

### Other assumptions

- Copied files keep their names; a clash within one import gets a ` (2)` suffix.
- Jobs are in memory. A server restart during a copy drops the job, leaves its partial folder, and logs it through `log('projects', 'warn', …)`.
- `ffprobe` must be on PATH; `/status` reports whether it is.
- The UI uses the default `medium` control size throughout.
