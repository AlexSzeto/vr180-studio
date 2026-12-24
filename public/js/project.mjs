// Project page — choose, order and trim the clips of one project.
import { html } from 'htm/preact'
import { useCallback, useEffect, useState } from 'preact/hooks'
import { api, errorLines } from './app-ui/api.mjs'
import { AppShell, mountPage } from './app-ui/app-shell.mjs'
import { ClipEditor } from './app-ui/clip-editor.mjs'
import { toEditBody, toRows, usedSeconds } from './app-ui/edit-clips.mjs'
import { FinishedVideos } from './app-ui/finished-videos.mjs'
import { formatDuration } from './app-ui/format.mjs'
import { formButtonStates, useFormRecord } from './app-ui/forms.mjs'
import { useApi } from './app-ui/use-api.mjs'
import { Button } from './custom-ui/io/button.mjs'
import { Pill } from './custom-ui/io/pill.mjs'
import { DynamicList } from './custom-ui/layout/dynamic-list.mjs'
import { Panel } from './custom-ui/layout/panel.mjs'
import { FormStatusPanel } from './custom-ui/msg/form-status-panel.mjs'
import { useProgress } from './custom-ui/msg/progress-context.mjs'
import { showDialog } from './custom-ui/overlays/dialog.mjs'
import {
  Caption,
  HorizontalEdgesLayout,
  HorizontalLayout,
  VerticalLayout,
} from './custom-ui/themed-base.mjs'
import { getQueryParam } from './custom-ui/util.mjs'

/** Ask for missing previews; counts up as each one becomes ready. */
function usePreviews(projectUrl) {
  const progress = useProgress()
  const [made, setMade] = useState(0)
  const [error, setError] = useState(null)
  useEffect(() => {
    api(`${projectUrl}/previews`, { method: 'POST' })
      .then(({ jobId }) => {
        if (!jobId) return
        progress.show(jobId, {
          onProgress: (_percent, { currentValue }) => setMade(currentValue),
          onComplete: () => setMade(Infinity),
          onError: (data) => setError(data.error.message),
          onCancel: () => api(`/api/jobs/${jobId}/cancel`, { method: 'POST' }),
        })
      })
      .catch((err) => setError(err.message))
  }, [projectUrl])
  return { made, error }
}

/** Start and follow a render, including one already running on page load. */
function useRender(project, projectUrl, onFinished) {
  const progress = useProgress()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const follow = (jobId) => {
    setBusy(true)
    progress.show(jobId, {
      onComplete: () => {
        setBusy(false)
        onFinished()
      },
      onError: (data) => {
        setBusy(false)
        setError(data.error.message)
      },
      onCancelled: () => setBusy(false),
      onCancel: () => api(`/api/jobs/${jobId}/cancel`, { method: 'POST' }),
    })
  }

  useEffect(() => {
    api('/api/jobs')
      .then((jobs) => {
        const mine = jobs.find(
          (job) =>
            job.entityType === 'render' && job.context.projectId === project.id,
        )
        if (mine) follow(mine.taskId)
      })
      .catch((err) => setError(err.message))
  }, [project.id])

  const start = async () => {
    setError(null)
    const { jobId } = await api(`${projectUrl}/render`, { method: 'POST' })
    follow(jobId)
  }
  return { busy, error, start }
}

const rowHeader = (row) => html`
  <${HorizontalLayout} gap="small">
    <span>${row.file}</span>
    ${
      row.missing
        ? html`<${Pill} color="danger">missing<//>`
        : html`<${Caption}>
            ${formatDuration(usedSeconds(row), { tenths: true })} of${' '}
            ${formatDuration(row.duration, { tenths: true })}
          <//>`
    }
  <//>
`

function EditForm({ project, projectUrl, onRendered }) {
  const { form, setForm, dirty, markSaved, revert } = useFormRecord(
    toRows(project),
  )
  const [errors, setErrors] = useState([])
  const [saving, setSaving] = useState(false)
  const [flat, setFlat] = useState(true)
  const previews = usePreviews(projectUrl)
  const render = useRender(project, projectUrl, onRendered)
  const { saveEnabled, revertEnabled } = formButtonStates(true, dirty)

  const changeRow = useCallback(
    (changed) =>
      setForm((rows) => rows.map((r) => (r.uid === changed.uid ? changed : r))),
    [setForm],
  )

  const save = async ({ thenRender = false } = {}) => {
    setErrors([])
    setSaving(true)
    try {
      await api(`${projectUrl}/edit`, {
        method: 'PUT',
        body: toEditBody(form),
      })
      markSaved(form)
      if (thenRender) await render.start()
    } catch (error) {
      setErrors(errorLines(error))
    } finally {
      setSaving(false)
    }
  }

  const confirmRevert = async () => {
    const choice = await showDialog(
      'Go back to the last saved edit?',
      'Revert changes',
      ['Revert', 'Cancel'],
    )
    if (choice === 'Revert') revert()
  }

  const kept = form.filter((row) => row.keep)
  const length = kept.reduce((sum, row) => sum + usedSeconds(row), 0)
  const messages = [previews.error, render.error, ...errors].filter(Boolean)

  return html`
    <${DynamicList}
      title="Clips"
      items=${form}
      onChange=${setForm}
      hideAddItem=${true}
      hideDelete=${true}
      showMoveUpDownButtons=${true}
      getTitle=${(row) => row.file}
      getHeaderContent=${rowHeader}
      getEnabled=${(row) => row.keep}
      onToggleEnabled=${(row) => changeRow({ ...row, keep: !row.keep })}
      renderItem=${(row) => html`
        <${ClipEditor}
          row=${row}
          previewUrl=${`${projectUrl}/clips/${row.uid}/preview`}
          previewsMade=${previews.made}
          trimToMiddleSec=${project.trimToMiddleSec}
          flat=${flat}
          onFlatChange=${setFlat}
          onChange=${changeRow}
        />
      `}
    />
    <${Panel} padding="large">
      <${VerticalLayout} gap="medium">
        <${FormStatusPanel} messages=${messages} />
        <${HorizontalEdgesLayout}>
          <${Caption}>
            ${kept.length} of ${form.length} clips kept ·${' '}
            ${formatDuration(length)} before crossfades
          <//>
          <${HorizontalLayout} gap="medium" justifyContent="flex-end">
            <${Button}
              icon="save"
              color="primary"
              loading=${saving}
              disabled=${!saveEnabled}
              onClick=${() => save()}
              >Save<//
            >
            <${Button}
              icon="undo"
              disabled=${!revertEnabled || saving}
              onClick=${confirmRevert}
              >Revert<//
            >
            <${Button}
              icon="film"
              color="primary"
              loading=${render.busy}
              disabled=${saving || !kept.length}
              onClick=${() => save({ thenRender: true })}
              >Confirm and render<//
            >
          <//>
        <//>
      <//>
    <//>
  `
}

function ProjectPage() {
  const projectUrl = `/api/projects/${getQueryParam('id')}`
  const { data: project, error, reload } = useApi(projectUrl)

  return html`
    <${AppShell} title=${project?.name ?? 'Project'}>
      <${FormStatusPanel} messages=${error ? [error] : []} />
      ${
        project &&
        html`
          <${Caption}>${project.date} · ${project.folder}<//>
          <${EditForm}
            project=${project}
            projectUrl=${projectUrl}
            onRendered=${reload}
          />
          <${FinishedVideos}
            outputs=${project.outputs}
            projectUrl=${projectUrl}
          />
        `
      }
    <//>
  `
}

mountPage(ProjectPage)
