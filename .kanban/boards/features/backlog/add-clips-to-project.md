---
version: 1
id: 'add-clips-to-project'
boardId: 'features'
status: 'backlog'
priority: 'medium'
assignee: null
dueDate: null
created: '2026-11-17T06:40:23.000Z'
modified: '2026-11-17T06:40:23.000Z'
completedAt: null
labels: ['story']
attachments: []
order: 'a0'
---

# Add Clips to an Existing Project

## Goal

The user adds more VR180 clips to an existing project's clip pool, for example a second card from the same trip, using the same file browser and copy job as import.

## Notes

- Descoped from `import-vr180-clips` while grooming it (2026-11-16) to keep the `quick-editor` rollout focused on an end-to-end workflow.
- Reuses the import pipeline (file browser, VR180 check, copy job, `project.json` update). Skip clips already in the pool (same file name and size) and report them. The project's folder name and date don't change.
