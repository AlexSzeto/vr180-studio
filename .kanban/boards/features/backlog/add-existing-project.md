---
version: 1
id: 'add-existing-project'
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

# Add an Existing Project Folder

## Goal

The user points the file browser at a project folder the app doesn't know about (made on another machine, or removed from the app earlier) and registers it, so it appears in the projects list.

## Notes

- Descoped from `import-vr180-clips` while grooming it (2026-11-16) to keep the `quick-editor` rollout focused on an end-to-end workflow.
- Only folders that already contain a `project.json`: validate it, migrate it if it's an older version, and add it to the registry `projects-data.json`. Adopting legacy old-tool folders without a `project.json` is a separate idea.
