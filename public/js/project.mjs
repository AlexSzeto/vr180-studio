// Project page — the clip pool of one project.
import { html } from 'htm/preact'
import { AppShell, mountPage } from './app-ui/app-shell.mjs'
import { DataTable } from './app-ui/data-table.mjs'
import {
  formatDuration,
  formatFps,
  formatResolution,
} from './app-ui/format.mjs'
import { useApi } from './app-ui/use-api.mjs'
import { Panel } from './custom-ui/layout/panel.mjs'
import { Pill } from './custom-ui/io/pill.mjs'
import { FormStatusPanel } from './custom-ui/msg/form-status-panel.mjs'
import { Caption } from './custom-ui/themed-base.mjs'
import { getQueryParam } from './custom-ui/util.mjs'

const clipRow = ({ id, file, missing, probe }) => ({
  key: id,
  cells: missing
    ? [file, html`<${Pill} color="danger">missing<//>`, '–', '–', '–']
    : [
        file,
        formatDuration(probe.durationSec),
        formatResolution(probe),
        formatFps(probe.fps),
        probe.codec ?? '–',
      ],
})

function ProjectPage() {
  const id = getQueryParam('id')
  const { data: project, error } = useApi(`/api/projects/${id}`)

  return html`
    <${AppShell} title=${project?.name ?? 'Project'}>
      <${FormStatusPanel} messages=${error ? [error] : []} />
      ${
        project &&
        html`
          <${Caption}>${project.date} · ${project.folder}<//>
          <${Panel} padding="large">
            <${DataTable}
              columns=${['Clip', 'Length', 'Resolution', 'fps', 'Codec']}
              rows=${project.clips.map(clipRow)}
            />
          <//>
        `
      }
    <//>
  `
}

mountPage(ProjectPage)
