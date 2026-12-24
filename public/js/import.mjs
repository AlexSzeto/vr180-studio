// Import page — pick VR180 clips and name the project.
import { html } from 'htm/preact'
import { useState } from 'preact/hooks'
import { api, errorLines } from './app-ui/api.mjs'
import { AppShell, goTo, mountPage } from './app-ui/app-shell.mjs'
import { FileBrowser } from './app-ui/file-browser.mjs'
import { Panel } from './custom-ui/layout/panel.mjs'
import { Button } from './custom-ui/io/button.mjs'
import { Input } from './custom-ui/io/input.mjs'
import { FormStatusPanel } from './custom-ui/msg/form-status-panel.mjs'
import { useProgress } from './custom-ui/msg/progress-context.mjs'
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

/** Name the project and start the import job. Needs the shell's providers. */
function ImportForm({ selected, busy, onBusyChange }) {
  const progress = useProgress()
  const [name, setName] = useState('')
  const [errors, setErrors] = useState([])
  const totalSize = selected.reduce((sum, file) => sum + file.size, 0)

  const submit = async () => {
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
      <//>
    <//>
  `
}

function ImportPage() {
  const [startPath] = useState(readLastFolder)
  const [selected, setSelected] = useState([])
  const [busy, setBusy] = useState(false)

  return html`
    <${AppShell} title="Import clips">
      <${FileBrowser}
        selected=${selected}
        onSelectedChange=${setSelected}
        startPath=${startPath}
        onPathChange=${rememberFolder}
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
