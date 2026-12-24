/**
 * FileBrowser — picks VR180 clips from the server's file system.
 *
 * Selections are kept by the caller, so they survive moving between folders.
 *
 * @module app-ui/file-browser
 */
import { html } from 'htm/preact'
import { useCallback, useEffect, useState } from 'preact/hooks'
import { Panel } from '../custom-ui/layout/panel.mjs'
import { Button } from '../custom-ui/io/button.mjs'
import { Checkbox } from '../custom-ui/io/checkbox.mjs'
import { Pill } from '../custom-ui/io/pill.mjs'
import { FormStatusPanel } from '../custom-ui/msg/form-status-panel.mjs'
import {
  Caption,
  HorizontalEdgesLayout,
  HorizontalLayout,
  VerticalLayout,
} from '../custom-ui/themed-base.mjs'
import { formatFileSize } from '../custom-ui/util.mjs'
import { api } from './api.mjs'
import { formatDuration, formatResolution } from './format.mjs'

/** The list scrolls inside the panel; the path above it stays in view. */
const PANEL_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  boxSizing: 'border-box',
  maxHeight: '600px',
}

/** Full-width buttons grow and centre by default; a row does neither. */
const FOLDER_ROW_STYLE = { flex: 'none', textAlign: 'left' }

/** `F:\a\b` → `F:\`, `a`, `b`, each with the path it opens. */
export function breadcrumbs(folder) {
  if (!folder) return []
  const separator = folder.includes('\\') ? '\\' : '/'
  const [root, ...parts] = folder.split(separator)
  const crumbs = [{ name: `${root}${separator}`, path: `${root}${separator}` }]
  let current = root
  for (const part of parts.filter(Boolean)) {
    current += separator + part
    crumbs.push({ name: part, path: current })
  }
  return crumbs
}

/**
 * Why a file cannot be picked, or null when it can.
 *
 * @param {Object} file
 * @param {string|null} rawsReason - why camera raws cannot be converted now
 */
export function rejectReason(file, rawsReason) {
  if (file.conversion) return rawsReason ? 'needs conversion' : null
  return file.probe?.vr180?.ok ? null : (file.probe?.vr180?.reason ?? 'unknown')
}

/**
 * @param {Object} props
 * @param {Array<{ name: string, path: string, size: number }>} props.selected
 * @param {(selected: Object[]) => void} props.onSelectedChange
 * @param {string} [props.startPath] - folder opened first; drives when empty
 * @param {string|null} [props.rawsReason] - why camera raws cannot be converted;
 *   null lets them be picked
 * @param {(path: string) => void} [props.onPathChange] - told of each folder opened
 */
export function FileBrowser({
  selected,
  onSelectedChange,
  startPath = '',
  onPathChange,
  rawsReason = null,
}) {
  const [listing, setListing] = useState({ path: null, folders: [], files: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const open = useCallback(async (folder) => {
    setLoading(true)
    setError(null)
    try {
      const query = folder ? `?path=${encodeURIComponent(folder)}` : ''
      const next = await api(`/api/fs/list${query}`)
      setListing(next)
      onPathChange?.(next.path ?? '')
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // A remembered folder may be gone (an ejected card): fall back to drives.
    open(startPath).then((ok) => !ok && startPath && open(''))
  }, [])

  const isSelected = (file) => selected.some((s) => s.path === file.path)
  const setPicked = (files, picked) => {
    const paths = new Set(files.map((f) => f.path))
    const others = selected.filter((s) => !paths.has(s.path))
    onSelectedChange(picked ? [...others, ...files] : others)
  }
  const usable = listing.files.filter((file) => !rejectReason(file, rawsReason))
  const allPicked = usable.length > 0 && usable.every(isSelected)

  return html`
    <${Panel} padding="large" style=${PANEL_STYLE}>
      <${VerticalLayout} gap="large" style=${{ minHeight: 0 }}>
        <${HorizontalLayout}
          gap="small"
          alignItems="center"
          style=${{ flexWrap: 'wrap' }}
        >
          <${Button} size="small" icon="home" onClick=${() => open('')}
            >Drives<//
          >
          ${breadcrumbs(listing.path).map(
            (crumb) => html`
              <${Button}
                key=${crumb.path}
                size="small"
                color="transparent"
                onClick=${() => open(crumb.path)}
                >${crumb.name}<//
              >
            `,
          )}
        <//>
        <${FormStatusPanel} messages=${error ? [error] : []} />
        ${loading && html`<${Caption}>Reading folder…<//>`}
        ${
          !loading &&
          html`
            <${VerticalLayout}
              gap="small"
              overflow="auto"
              data-testid="listing"
            >
              ${
                listing.folders.length > 0 &&
                html`
                  <${VerticalLayout} gap="tiny">
                    ${listing.folders.map(
                      (folder) => html`
                        <${Button}
                          key=${folder.path}
                          size="small"
                          icon="folder"
                          color="transparent"
                          widthScale="full"
                          style=${FOLDER_ROW_STYLE}
                          onClick=${() => open(folder.path)}
                          >${folder.name}<//
                        >
                      `,
                    )}
                  <//>
                `
              }
              ${
                usable.length > 1 &&
                html`
                  <${Checkbox}
                    label=${`Select all ${usable.length} usable clips here`}
                    checked=${allPicked}
                    onChange=${() => setPicked(usable, !allPicked)}
                  />
                `
              }
              ${
                rawsReason &&
                listing.files.some((file) => file.conversion) &&
                html`<${Caption}
                  >Camera raws cannot be converted: ${rawsReason}<//
                >`
              }
              ${listing.files.map((file) => {
                const reason = rejectReason(file, rawsReason)
                return html`
                  <${HorizontalEdgesLayout} key=${file.path}>
                    <${Checkbox}
                      label=${file.name}
                      checked=${isSelected(file)}
                      disabled=${Boolean(reason)}
                      onChange=${() => setPicked([file], !isSelected(file))}
                    />
                    <${HorizontalLayout} gap="small" fitContent>
                      ${file.conversion && html`<${Pill} color="primary">raw<//>`}
                      <${Caption} style=${{ whiteSpace: 'nowrap' }}>
                        ${
                          reason ??
                          [
                            formatDuration(file.probe.durationSec),
                            formatResolution(file.probe),
                            formatFileSize(file.size),
                          ].join(' · ')
                        }
                      <//>
                    <//>
                  <//>
                `
              })}
              ${
                listing.path &&
                listing.files.length === 0 &&
                html`<${Caption}>No videos in this folder.<//>`
              }
            <//>
          `
        }
      <//>
    <//>
  `
}
