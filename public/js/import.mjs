// Import page — pick VR180 clips and name the project.
import { html } from 'htm/preact'
import { useState } from 'preact/hooks'
import { AppShell, mountPage } from './app-ui/app-shell.mjs'
import { FileBrowser } from './app-ui/file-browser.mjs'
import { Panel } from './custom-ui/layout/panel.mjs'
import { Button } from './custom-ui/io/button.mjs'
import { Input } from './custom-ui/io/input.mjs'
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

export function ImportPage() {
  const [startPath] = useState(readLastFolder)
  const [selected, setSelected] = useState([])
  const [name, setName] = useState('')
  const totalSize = selected.reduce((sum, file) => sum + file.size, 0)

  return html`
    <${AppShell} title="Import clips">
      <${FileBrowser}
        selected=${selected}
        onSelectedChange=${setSelected}
        startPath=${startPath}
        onPathChange=${rememberFolder}
      />
      <${Panel} padding="large">
        <${VerticalLayout} gap="medium">
          <${Caption}>
            ${
              selected.length === 0
                ? 'Tick the clips to import. They are copied; the originals stay where they are.'
                : `${selected.length} selected · ${formatFileSize(totalSize)} to copy`
            }
          <//>
          <${HorizontalLayout} gap="medium">
            <${Input}
              label="Project name"
              widthScale="wide"
              value=${name}
              onInput=${(e) => setName(e.target.value)}
            />
            <${Button}
              icon="download"
              color="primary"
              disabled=${selected.length === 0 || !name.trim()}
              >Import<//
            >
          <//>
        <//>
      <//>
    <//>
  `
}

mountPage(ImportPage)
