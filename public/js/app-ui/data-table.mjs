import { html } from 'htm/preact'
import { styled } from '../custom-ui/goober-setup.mjs'
import { currentTheme } from '../custom-ui/theme.mjs'

const Table = styled('table')`
  width: 100%;
  border-collapse: collapse;
  text-align: left;

  th,
  td {
    padding: ${() => currentTheme.value.spacing.medium.padding};
    border-bottom: ${() =>
      `${currentTheme.value.border.width} ${currentTheme.value.border.style} ${currentTheme.value.colors.border.primary}`};
  }
  th {
    color: ${() => currentTheme.value.colors.text.secondary};
    font-weight: ${() => currentTheme.value.typography.fontWeight.medium};
  }
`
Table.className = 'data-table'

/**
 * A plain read-only table.
 *
 * @param {Object} props
 * @param {string[]} props.columns - header labels
 * @param {Array<{ key: string, cells: preact.ComponentChildren[] }>} props.rows
 */
export function DataTable({ columns, rows }) {
  return html`
    <${Table}>
      <thead>
        <tr>
          ${columns.map((label) => html`<th key=${label}>${label}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${rows.map(
          ({ key, cells }) => html`
            <tr key=${key}>
              ${cells.map((cell, i) => html`<td key=${i}>${cell}</td>`)}
            </tr>
          `,
        )}
      </tbody>
    <//>
  `
}
