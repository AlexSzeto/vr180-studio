/**
 * The body of one clip's row on the edit screen: preview, trim, annotations.
 *
 * @module app-ui/clip-editor
 */
import { html } from 'htm/preact'
import { useRef, useState } from 'preact/hooks'
import { Button } from '../custom-ui/io/button.mjs'
import { Checkbox } from '../custom-ui/io/checkbox.mjs'
import { Input } from '../custom-ui/io/input.mjs'
import { RangeSlider } from '../custom-ui/io/range-slider.mjs'
import { Textarea } from '../custom-ui/io/textarea.mjs'
import { VideoPlayer } from '../custom-ui/media/video-player.mjs'
import {
  Caption,
  HorizontalLayout,
  Label,
  VerticalLayout,
} from '../custom-ui/themed-base.mjs'
import { TRIM_STEP, trimLimit, withTrim } from './edit-clips.mjs'

/**
 * @param {Object} props
 * @param {Object} props.row - see `toRows`
 * @param {string} props.previewUrl
 * @param {number} props.previewsMade - changes whenever another preview is
 *   ready, so a preview that was not there yet is asked for again
 * @param {(row: Object) => void} props.onChange
 */
export function ClipEditor({ row, previewUrl, previewsMade, onChange }) {
  const videoRef = useRef(null)
  // How many previews existed when this one failed to load; try again once
  // that number changes.
  const [failedAt, setFailedAt] = useState(null)
  const waiting = failedAt === previewsMade

  if (row.missing || !row.duration)
    return html`<${Caption}
      >This clip's file is missing or unreadable, so it cannot be used.<//
    >`

  const limit = trimLimit(row.duration)
  const end = row.end ?? limit
  const seek = (seconds) => {
    if (videoRef.current) videoRef.current.currentTime = seconds
  }
  const trim = (range) => onChange(withTrim(row, range))
  const annotate = (change) =>
    onChange({ ...row, annotations: { ...row.annotations, ...change } })
  const now = () => videoRef.current?.currentTime ?? 0

  return html`
    <${VerticalLayout} gap="medium">
      ${
        waiting
          ? html`<${Caption}
              >The preview is still being made. You can already set the trim.<//
            >`
          : html`
              <video
                ref=${videoRef}
                src=${previewUrl}
                preload="metadata"
                playsinline
                style=${{ width: '100%', maxHeight: '50vh' }}
                onLoadedMetadata=${() => seek(row.start)}
                onError=${() => setFailedAt(previewsMade)}
              />
              <${VideoPlayer}
                videoRef=${videoRef}
                videoUrl=${previewUrl}
                showLoop=${false}
              />
            `
      }
      <${VerticalLayout} gap="small">
        <${Label}>Trim (seconds)<//>
        <${RangeSlider}
          widthScale="full"
          minAllowed=${0}
          maxAllowed=${limit}
          snap=${TRIM_STEP}
          min=${row.start}
          max=${end}
          onChange=${({ min, max }) => {
            seek(min === row.start ? max : min)
            trim({ start: min, end: max })
          }}
        />
        <${HorizontalLayout} gap="small">
          <${Button}
            size="small"
            disabled=${waiting}
            onClick=${() => trim({ start: Math.min(now(), end) })}
            >Start here<//
          >
          <${Button}
            size="small"
            disabled=${waiting}
            onClick=${() => trim({ end: Math.max(now(), row.start) })}
            >End here<//
          >
        <//>
      <//>
      <${HorizontalLayout} gap="medium" alignItems="flex-end">
        <${Input}
          label="Description"
          widthScale="full"
          value=${row.annotations.description}
          onInput=${(e) => annotate({ description: e.target.value })}
        />
        <${Input}
          label="Motion"
          widthScale="wide"
          value=${row.annotations.motion}
          onInput=${(e) => annotate({ motion: e.target.value })}
        />
      <//>
      <${Textarea}
        label="Notes"
        widthScale="full"
        value=${row.annotations.notes}
        onInput=${(e) => annotate({ notes: e.target.value })}
      />
      <${Checkbox}
        label="Family is in this clip"
        checked=${row.annotations.family}
        onChange=${(e) => annotate({ family: e.target.checked })}
      />
    <//>
  `
}
