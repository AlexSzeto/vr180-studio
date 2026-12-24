# Server API

Errors answer `{ error, details }`; `details` lists text lines or schema errors.

| Method | Path                                        | Response                                                                                                                            |
| ------ | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/status`                                   | `{ ok, uptime, ffprobe, ffmpeg }`: health, and whether the video tools are on PATH                                                  |
| GET    | `/api/events?channels=a,b`                  | The one server-sent event stream per browser; frames are `{ channel, event, data }`                                                 |
| POST   | `/api/events/:connectionId/channels`        | `{ add?, remove?, resend? }` changes an open stream's channels                                                                      |
| GET    | `/api/jobs`                                 | Running jobs                                                                                                                        |
| GET    | `/api/jobs/:id`                             | One job, running or recently finished                                                                                               |
| POST   | `/api/jobs/:id/cancel`                      | 202; the `cancelled` event follows once the job has cleaned up                                                                      |
| GET    | `/api/fs/list?path=<abs>`                   | `{ path, parent, folders, files }` with probe data per video, and `conversion: 'qoocam'` on camera raws; no `path` lists the drives |
| GET    | `/api/qoocam`                               | `{ available, reason }`: whether QooCam raws can be converted                                                                       |
| GET    | `/api/projects`                             | Registry entries with `folderExists` and `clipCount`                                                                                |
| GET    | `/api/projects/:id`                         | The project file plus `folder` and, per clip, `missing` and live `probe`                                                            |
| POST   | `/api/projects/import`                      | Body `{ files, name }`; 202 `{ jobId }`, 400 naming rejected files, 409 while one is running                                        |
| PUT    | `/api/projects/:id/edit`                    | Body `{ clips: [{ clipId, keep, start, end, annotations? }] }`, every clip once in playing order; 400 names bad trims               |
| POST   | `/api/projects/:id/previews`                | 202 `{ jobId }` making missing previews, or `{ jobId: null }`                                                                       |
| GET    | `/api/projects/:id/clips/:clipId/preview`   | The preview video, with range support; 404 until made                                                                               |
| POST   | `/api/projects/:id/render`                  | Renders the saved edit; 202 `{ jobId }`, 400 when no clip is kept or one is missing, 409 while a render runs                        |
| GET    | `/api/projects/:id/outputs/:outputId/video` | A finished video, with range support                                                                                                |

## Job events

A job publishes on the channel `progress:<jobId>`:

| Event         | Data                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `progress`    | `{ taskId, progress: { currentStep, currentValue, maxValue, percentage }, remainingSeconds? }` |
| `complete`    | `{ taskId, result }`                                                                           |
| `error-event` | `{ taskId, error: { message } }`                                                               |
| `cancelled`   | `{ taskId }`                                                                                   |

A client that subscribes late is sent the last event.
