/**
 * The videos already rendered from a project, newest first.
 *
 * @module app-ui/finished-videos
 */
import { html } from 'htm/preact'
import { Button } from '../custom-ui/io/button.mjs'
import { Pill } from '../custom-ui/io/pill.mjs'
import { Panel } from '../custom-ui/layout/panel.mjs'
import { H2, VerticalLayout } from '../custom-ui/themed-base.mjs'
import { DataTable } from './data-table.mjs'
import { formatDuration } from './format.mjs'

/**
 * @param {Object} props
 * @param {Object[]} props.outputs - `project.outputs`, oldest first
 * @param {string} props.projectUrl
 */
export function FinishedVideos({ outputs, projectUrl }) {
  if (!outputs.length) return null
  const row = ({ id, file, durationSec, createdAt, missing }) => ({
    key: id,
    cells: [
      file.split('/').pop(),
      formatDuration(durationSec),
      new Date(createdAt).toLocaleString(),
      missing
        ? html`<${Pill} color="danger">missing<//>`
        : html`<${Button}
            size="small"
            icon="play"
            onClick=${() =>
              window.open(`${projectUrl}/outputs/${id}/video`, '_blank')}
            >Open<//
          >`,
    ],
  })
  return html`
    <${Panel} padding="large">
      <${VerticalLayout} gap="medium">
        <${H2}>Finished videos<//>
        <${DataTable}
          columns=${['File', 'Length', 'Made', '']}
          rows=${outputs.toReversed().map(row)}
        />
      <//>
    <//>
  `
}
