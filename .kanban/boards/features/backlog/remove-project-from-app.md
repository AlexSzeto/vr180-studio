---
version: 1
id: 'remove-project-from-app'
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

# Remove a Project from the App

## Goal

The user removes a project from the app's projects list without deleting its folder or footage, so the project can be added back later.

## Notes

- Descoped from `import-vr180-clips` while grooming it (2026-11-16) to keep the `quick-editor` rollout focused on an end-to-end workflow.
- Drops the registry entry in `projects-data.json` only; never touches the folder. Pairs with `add-existing-project` for a round trip.
