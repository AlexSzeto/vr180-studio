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
import { ToggleSwitch } from '../custom-ui/io/toggle-switch.mjs'
import { CollapsiblePanel } from '../custom-ui/layout/collapsible-panel.mjs'
import { VideoPlayer } from '../custom-ui/media/video-player.mjs'
import {
  Caption,
  H3,
  HorizontalLayout,
  VerticalLayout,
} from '../custom-ui/themed-base.mjs'
import {
  TRIM_STEP,
  centerTrim,
  fixedTrim,
  middleTrim,
  slideTrim,
  trimLimit,
  usedSeconds,
  withTrim,
} from './edit-clips.mjs'

/**
 * @param {Object} props
 * @param {Object} props.row - see `toRows`
 * @param {string} props.previewUrl
 * @param {number} props.previewsMade - changes whenever another preview is
 *   ready, so a preview that was not there yet is asked for again
 * @param {number} props.trimToMiddleSec - length of the default trim
 * @param {(row: Object) => void} props.onChange
 */
export function ClipEditor({
  row,
  previewUrl,
  previewsMade,
  trimToMiddleSec,
  onChange,
}) {
  const videoRef = useRef(null)
  // How many previews existed when this one failed to load; try again once
  // that number changes.
  const [failedAt, setFailedAt] = useState(null)
  const waiting = failedAt === previewsMade
  const [fixedLength, setFixedLength] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)

  if (row.missing || !row.duration)
    return html`<${Caption}
      >This clip's file is missing or unreadable, so it cannot be used.<//
    >`

  const limit = trimLimit(row.duration)
  const end = row.end ?? limit
  const seek = (seconds) => {
    if (videoRef.current) videoRef.current.currentTime = seconds
  }
  const trim = (range) =>
    onChange(fixedLength ? slideTrim(row, range) : withTrim(row, range))
  /** Apply a whole new trim and show where it starts. */
  const place = (changed) => {
    seek(changed.start)
    onChange(changed)
  }
  const toggleFixedLength = (on) => {
    setFixedLength(on)
    if (on) onChange(fixedTrim(row, trimToMiddleSec))
  }
  const annotate = (change) =>
    onChange({ ...row, annotations: { ...row.annotations, ...change } })
  const now = () => videoRef.current?.currentTime ?? 0

  const details = html`
    <${VerticalLayout} gap="medium">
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
        <${HorizontalLayout}
          gap="small"
          alignItems="center"
          style=${{ flexWrap: 'wrap' }}
        >
          <${Button}
            size="small"
            disabled=${waiting}
            onClick=${() =>
              trim({ start: fixedLength ? now() : Math.min(now(), end) })}
            >Trim Start to Playhead<//
          >
          <${Button}
            size="small"
            disabled=${waiting}
            onClick=${() =>
              trim({ end: fixedLength ? now() : Math.max(now(), row.start) })}
            >Trim End to Playhead<//
          >
          <${Button}
            size="small"
            title=${`Keep the middle ${trimToMiddleSec} seconds`}
            onClick=${() => place(middleTrim(row, trimToMiddleSec))}
            >Reset to Default Trim<//
          >
          <${Button} size="small" onClick=${() => place(centerTrim(row))}
            >Center Trim<//
          >
          <${ToggleSwitch}
            size="small"
            label="Use Fixed Length"
            checked=${fixedLength}
            onChange=${(e) => toggleFixedLength(e.target.checked)}
          />
        <//>
        <${RangeSlider}
          label=${`Trim (currently ${Math.round(usedSeconds(row) * 10) / 10} seconds)`}
          widthScale="full"
          minAllowed=${0}
          maxAllowed=${limit}
          snap=${TRIM_STEP}
          min=${row.start}
          max=${end}
          onChange=${({ min, max }) => {
            // The slider repeats its value on release; that moves nothing.
            if (min !== row.start) seek(min)
            else if (max !== end) seek(max)
            else return
            trim({ start: min, end: max })
          }}
        />
      <//>
      <${CollapsiblePanel}
        header=${html`<${H3}>Additional Details<//>`}
        expanded=${detailsOpen}
        onExpand=${() => setDetailsOpen(!detailsOpen)}
        content=${detailsOpen && details}
      />
    <//>
  `
}
