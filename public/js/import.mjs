// Import page — pick VR180 clips and name the project.
import { html } from 'htm/preact'
import { useState } from 'preact/hooks'
import { api, errorLines } from './app-ui/api.mjs'
import { AppShell, goTo, mountPage } from './app-ui/app-shell.mjs'
import { FileBrowser } from './app-ui/file-browser.mjs'
import { Panel } from './custom-ui/layout/panel.mjs'
import { Button } from './custom-ui/io/button.mjs'
import { Input } from './custom-ui/io/input.mjs'
import { useApi } from './app-ui/use-api.mjs'
import { FormStatusPanel } from './custom-ui/msg/form-status-panel.mjs'
import { useProgress } from './custom-ui/msg/progress-context.mjs'
import { showDialog } from './custom-ui/overlays/dialog.mjs'
import {
  Caption,
  HorizontalLayout,
  VerticalLayout,
} from './custom-ui/themed-base.mjs'
import { formatFileSize } from './custom-ui/util.mjs'

const LAST_FOLDER_KEY = 'import:lastFolder'

// Storage can be unavailable (private windows); the page works without it.
function readLastFolder() {
  try {
    return localStorage.getItem(LAST_FOLDER_KEY) ?? ''
  } catch {
    return ''
  }
}
function rememberFolder(folder) {
  try {
    localStorage.setItem(LAST_FOLDER_KEY, folder)
  } catch {
    // Not remembered; nothing else depends on it.
  }
}

/**
 * Rough conversion time: QooCam renders a little faster than real time, and
 * restarts for every clip.
 */
const RESTART_SEC = 15

/** Ask before QooCam Studio takes over the PC. */
async function confirmConversion(raws) {
  const seconds = raws.reduce(
    (sum, file) => sum + file.probe.durationSec + RESTART_SEC,
    0,
  )
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  const choice = await showDialog(
    `${raws.length === 1 ? 'One clip needs' : `${raws.length} clips need`} converting, which takes about ${minutes} min. ` +
      'QooCam Studio restarts and controls the mouse on the PC running this app: save your work in it, then leave the PC alone until the import finishes.',
    'QooCam Studio will take over',
    ['Start', 'Cancel'],
  )
  return choice === 'Start'
}

/** Name the project and start the import job. Needs the shell's providers. */
function ImportForm({ selected, busy, onBusyChange }) {
  const progress = useProgress()
  const [name, setName] = useState('')
  const [errors, setErrors] = useState([])
  const totalSize = selected.reduce((sum, file) => sum + file.size, 0)

  const raws = selected.filter((file) => file.conversion)

  const submit = async () => {
    if (raws.length && !(await confirmConversion(raws))) return
    setErrors([])
    onBusyChange(true)
    try {
      const { jobId } = await api('/api/projects/import', {
        method: 'POST',
        body: { files: selected.map((file) => file.path), name },
      })
      progress.show(jobId, {
        onComplete: ({ result }) => goTo(`/project?id=${result.projectId}`),
        onError: ({ error }) => {
          setErrors([error.message])
          onBusyChange(false)
        },
        onCancelled: () => onBusyChange(false),
        onCancel: () => api(`/api/jobs/${jobId}/cancel`, { method: 'POST' }),
      })
    } catch (error) {
      setErrors(errorLines(error))
      onBusyChange(false)
    }
  }

  return html`
    <${Panel} padding="large">
      <${VerticalLayout} gap="medium">
        <${Caption}>
          ${
            selected.length === 0
              ? 'Tick the clips to import. They are copied; the originals stay where they are.'
              : `${selected.length} selected · ${formatFileSize(totalSize)} to copy`
          }
        <//>
        <${FormStatusPanel} messages=${errors} />
        <${HorizontalLayout} gap="medium">
          <${Input}
            label="Project name"
            widthScale="wide"
            placeholder="Garden Visit"
            value=${name}
            disabled=${busy}
            onInput=${(e) => setName(e.target.value)}
          />
          <${Button}
            icon="download"
            color="primary"
            loading=${busy}
            disabled=${selected.length === 0 || !name.trim()}
            onClick=${submit}
            >Import<//
          >
        <//>
        <${VerticalLayout} gap="tiny">
          <${Caption}>“Garden Visit” is dated by the camera’s clock.<//>
          <${Caption}
            >“2026-05-16 Garden Visit” uses the date you type, for when the
            camera’s clock was wrong.<//
          >
        <//>
      <//>
    <//>
  `
}

function ImportPage() {
  const [startPath] = useState(readLastFolder)
  const [selected, setSelected] = useState([])
  const [busy, setBusy] = useState(false)
  const { data: qoocam, error } = useApi('/api/qoocam')
  // Until the answer is in, raws cannot be picked.
  const rawsReason = qoocam
    ? qoocam.reason
    : (error ?? 'checking QooCam Studio')

  return html`
    <${AppShell} title="Import clips">
      <${FileBrowser}
        selected=${selected}
        onSelectedChange=${setSelected}
        startPath=${startPath}
        onPathChange=${rememberFolder}
        rawsReason=${rawsReason}
      />
      <${ImportForm}
        selected=${selected}
        busy=${busy}
        onBusyChange=${setBusy}
      />
    <//>
  `
}

mountPage(ImportPage)
