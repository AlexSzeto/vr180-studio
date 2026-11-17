---
version: 1
id: 'edit-confirm-screen'
boardId: 'features'
status: 'planned'
priority: 'high'
assignee: null
dueDate: null
created: '2026-11-17T01:22:49.000Z'
modified: '2026-11-17T01:32:38.427Z'
completedAt: null
labels: ['story']
attachments: []
order: 'a0VV'
metadata:
  feature: 'quick-editor'
---

# Edit & Confirm Screen

## Goal

One screen where the user previews converted clips, keeps or drops each one, reorders them, sets each clip's trim range, and optionally annotates clips, then confirms the edit. This is the second and last manual step.

## Notes

- Replaces the old `video_details.csv` table editing (Keep / Start / End).
- Optional annotation fields carried over from the old CSV: Description, Motion, Family, Notes. Never required.
- Preview shows the side-by-side equirect video as-is; flat projection preview is a later rollout.
- Confirm hands off directly to `automated-render`.
