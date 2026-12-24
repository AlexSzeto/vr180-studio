// Home page — the projects list.
import { html } from 'htm/preact'
import { AppShell, goTo, mountPage } from './app-ui/app-shell.mjs'
import { DataTable } from './app-ui/data-table.mjs'
import { useApi } from './app-ui/use-api.mjs'
import { Panel } from './custom-ui/layout/panel.mjs'
import { Button } from './custom-ui/io/button.mjs'
import { Pill } from './custom-ui/io/pill.mjs'
import { FormStatusPanel } from './custom-ui/msg/form-status-panel.mjs'
import { Caption, VerticalLayout } from './custom-ui/themed-base.mjs'

const projectRow = (project) => ({
  key: project.id,
  cells: [
    project.folderExists
      ? html`<a href=${`/project?id=${project.id}`}>${project.name}</a>`
      : project.name,
    project.date,
    project.folderExists
      ? project.clipCount
      : html`<${Pill} color="danger">folder missing<//>`,
  ],
})

function HomePage() {
  const { data: projects, error } = useApi('/api/projects')
  const newestFirst = [...(projects ?? [])].sort((a, b) =>
    b.date.localeCompare(a.date),
  )

  return html`
    <${AppShell} title="VR180 Studio">
      <${FormStatusPanel} messages=${error ? [error] : []} />
      ${
        projects &&
        html`
          <${Panel} padding="large">
            ${
            newestFirst.length > 0
              ? html`<${DataTable}
                  columns=${['Project', 'Date', 'Clips']}
                  rows=${newestFirst.map(projectRow)}
                />`
              : html`
                  <${VerticalLayout} gap="medium">
                    <${Caption}>No projects yet. Import clips to start one.<//>
                    <div>
                      <${Button}
                        icon="plus"
                        color="primary"
                        onClick=${() => goTo('/import')}
                        >Import clips<//
                      >
                    </div>
                  <//>
                `
          }
          <//>
        `
      }
    <//>
  `
}

mountPage(HomePage)
