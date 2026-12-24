---
description: when working on the client facing (i.e. /public) side of the website
---

## Frontend Architecture

- **File Naming Conventions**: All source files should be lowercase with dashes (e.g., `workflow-editor.mjs`, `node-input-selector.mjs`).
- **Framework & Libraries**: Always use `preact` + `htm/preact` for dynamic components.
- **Theme Usage**: All pages must utilize the `Page` component and initiate theming via `currentTheme.subscribe` to ensure consistent theming across the app.
- **Component Strategy**:
  - **Functional Components (Preferred)**: Use functional components with hooks (`useState`, `useEffect`, `useCallback`) for most UI elements. This aligns with modern Preact patterns seen in `App.mjs`.
  - **Class Components (Allowed)**: Use `Component` from `preact` for complex stateful logic or when lifecycle methods (`componentDidMount`, `componentWillUnmount`) offer cleaner abstraction than hooks (e.g., `ProgressBanner.mjs`).
  - **Existing Components First — mandatory check before any `styled()` call.** Before writing any `styled('div')`, `styled('section')`, or other layout-only wrapper, verify that none of the components below cover the need. A single-use `styled()` that could have been replaced by combining existing primitives is always wrong.

    **Layout & typography — `custom-ui/themed-base.mjs`**

    | Component               | Use when…                                                                                                                                                                                                                                                             |
    | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `VerticalLayout`        | Stacking children in a column with a themed gap (`gap="none\|tiny\|small\|medium\|large"`); `justifyContent="flex-end"` bottom-aligns children; supports `overflow` prop                                                                                              |
    | `HorizontalLayout`      | Placing children in a row with a themed gap (`gap="none\|tiny\|small\|medium\|large"`); configurable `alignItems` and `justifyContent` (`flex-end` right-aligns); `fitContent` keeps children at their natural width instead of flex-compressing them to fill the row |
    | `HorizontalEdgesLayout` | Two children pushed to opposite edges (title left / action right); use for sub-section headers and toolbar rows                                                                                                                                                       |
    | `H1`                    | Main page title (2 rem, bold)                                                                                                                                                                                                                                         |
    | `H2`                    | Section heading (1.2 rem, bold)                                                                                                                                                                                                                                       |
    | `H3`                    | Subsection or component heading (1 rem, medium weight, secondary color)                                                                                                                                                                                               |
    | `Label`                 | Form field or section label text                                                                                                                                                                                                                                      |
    | `RowTitle`              | Title for a title + control row (title left, controls right in a `HorizontalEdgesLayout`); `size` matches the row's controls so it has their exact height, `variant="title\|text"`, `as="h2"` keeps heading semantics; a status Pill beside it goes one size down     |

    **Content containers — `custom-ui/layout/panel.mjs`**

    | Component | Use when…                                                                                                                              |
    | --------- | -------------------------------------------------------------------------------------------------------------------------------------- |
    | `Panel`   | Any padded content box; `variant="default\|elevated\|outlined\|glass"`, `padding="tiny\|small\|medium\|large"`, optional `color` theme |

    **Text block rendering — `custom-ui/layout/markdown/markdown.mjs`**

    | Component  | Use when…                                                                                                                                                                                                                                                                                             |
    | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `Markdown` | Rendering any multi-line block of user- or model-authored text; `content`, `color`, `fontSize`, and `renderers` (shallow-merged over `defaultRenderers`, so overriding one token arm inherits the rest). It owns whitespace preservation — never wrap it in a `styled()` with `white-space: pre-wrap` |

    **IO components — `custom-ui/io/`**
    Never create a custom input, button, or control. Use: `Button` (`size="tiny|small|medium|large"`, default `medium`; `variant="default|chip"` is appearance only; icon-only / text / icon + text is inferred from `icon` and children), `Input` (supports `buttonProps` for an inline icon action button), `Textarea`, `Select` (fully custom portal dropdown; supports `buttonProps`), `MultiSelect` (options as `{ label, value, tooltip? }[]`; supports `buttonProps`) — both keyboard-operable through `useListboxKeyboard` (`io/use-listbox-keyboard.mjs`: native-`<select>`-style type-ahead and arrows, but a closed field only opens, never changes value), which any new list-style dropdown reuses rather than hand-rolling keys, `Checkbox`, `Slider`, `RangeSlider`, `DiscreteSlider`, `ToggleSwitch`, `Pill` (variants: static, dismiss, interactive icon, template toggle, whole-pill select; `variant="filled|outlined"`; `onClick`/`value` for clickable body; clicking a `{{slot}}` token with `options` opens a `PillSelectPanel` of them and a pick fires `onTemplateChange`; `selectOptions` (strings or `{ value, label?, color? }`) + `onSelect(value)` make a body click open a `PillSelectPanel` instead, with `value` as the current choice — never a click-to-cycle; `outlined` variant keeps shell neutral while slot tokens still render in the assigned `color`; `color` also accepts a raw `{ text, background, border }` token object; a `{{slot}}` in string children with **no** `options` renders as a static, non-interactive translucent inner token), `PillSelectPanel` (`io/pill-select-panel.mjs`; stateless anchored popup listing a pill's choices as option rows — `Select`'s popover rows at the source pill's control size, neutral until hovered or pressed (then its colour's `hover`/`active` token), the current value drawn like the rest — host passes `anchorRect` or `null`, plus `options`, `value`, `size`, `color`, `onSelect`, `onClose`; closes on a pick, Escape, or outside mousedown; `Pill` renders it for you, so use it directly only for pills built outside Preact), `ContentEditablePillInput` (contenteditable div with inline pills + autocomplete dropdown; a pill whose value is not in `suggestions` gets a warning-triangle "unknown" indicator, on by default and turned off per field with `flagUnknown=${false}` (also on `ChipAutocompleteInput`), and values already present as pills are never offered in the dropdown; supports `onPillClick` for pill-body click; `getPillTooltip` (show tooltip on hover; returning null dismisses any visible tooltip rather than being a no-op, since container-bound `mouseleave` does not fire on pill→pill moves) and `buttonProps` for an overlay icon button), `useAutocomplete` + `AutocompleteDropdown` (hook + stateless component pair from `io/use-autocomplete.mjs` and `io/autocomplete-dropdown.mjs`; compose onto any input — including plain `<textarea>` or `<input>` — to add a filtered suggestion dropdown without pulling in `ContentEditablePillInput`; hook returns stable refs safe to call from `useEffect([])` closures), `AutocompleteInput` (`io/autocomplete-input.mjs`; a themed `Input` with `useAutocomplete`/`AutocompleteDropdown` already composed in, plus an optional browse-all search modal — stays a plain controlled free-text field and never converts the value into a pill, unlike `ChipAutocompleteInput`), `useInputValidation` + `ValidationMessage` (hook + shared renderer pair from `io/use-input-validation.mjs` and `io/validation-message.mjs`).

    **Width goes through the `widthScale` prop.** Every IO control that sizes horizontally takes `widthScale` (`compact | normal | wide | full`), independent of `size` — pick it by how long the value is, never by `size`. `auto` (fit content) is valid **only on content-bearing controls** — `Button`, `Pill`, `Select`, `MultiSelect`, `Checkbox`, `ToggleSwitch`; elsewhere it warns and falls back to the control's default. Widths and per-control defaults: `public/js/custom-ui/COMPOSITION.md`'s "Width scale".

    **Field validation goes through the `validation` prop.** All ten field components above (`Input`, `Textarea`, `Select`, `MultiSelect`, `Checkbox`, `Slider`, `RangeSlider`, `DiscreteSlider`, `ToggleSwitch`, `ContentEditablePillInput`) accept `validation={{ status, message }}`, where `status` is `'idle' | 'validating' | 'valid' | 'warning' | 'invalid'`. Never re-invent a per-form error line or hand-roll a debounce: `useInputValidation({ validate, debounceMs = 600, validatingMessage })` owns the debounce, the in-flight `validating` state, and stale-result discarding, and returns a `validation` object to hand straight to the component. `idle` renders nothing, `validating` keeps the neutral border, and a `valid` result with an empty message renders nothing — positive confirmation is opt-in. The former `error` prop on `Input`/`Textarea`/`Select` no longer exists. See `docs/components.md`'s "Field validation" section.

    **Status indicators are pills, never plain colored text.** Any element whose only job is to report a state — running/stopped, connected/disconnected, queued/generating/failed, enabled/disabled, valid/invalid — renders as a `Pill` from `custom-ui/io/pill.mjs` containing the state word. Never a `Label`, `span`, or heading tinted with a theme color instead. Colored text alone reads as emphasis rather than as a discrete state, and gives the reader no boundary between "the status is running" and "the word running happens to be green"; the pill's shell supplies that boundary and keeps every status in the app the same shape regardless of which page it appears on. This rule is about status _readouts_; it does not apply to a control the user operates to change the state (that stays a `Button` or `ToggleSwitch`), nor to field-level validation, which goes through the `validation` prop described above.

    **Status text is lowercase, and the color comes from one of three buckets.** Write the state word in lowercase — "running", "stopped", "waiting" — never Title Case, so a status reads as a machine-reported value rather than as a label or a heading. Nearly every state an indicator can report sorts into one of three buckets, and the bucket picks the color; do not reach past this set for a fourth:

    | Bucket                   | Colour             | Example states                                                       |
    | ------------------------ | ------------------ | -------------------------------------------------------------------- |
    | Broken / error / stopped | `danger` (red)     | `stopped`, `failed`, `crashed`, `disconnected`, `missing`, `invalid` |
    | Running / success        | `success` (green)  | `running`, `ready`, `connected`, `installed`, `complete`, `valid`    |
    | Waiting / unknown        | `warning` (yellow) | `waiting`, `queued`, `starting`, `pending`, `checking`, `unknown`    |

    Note that a **stopped** process is `danger`, not `secondary` — an inactive-but-fine state is not a fourth bucket, because from the reader's point of view a thing that should be running and is not is a problem to act on. Reach for `variant="outlined"` when a filled pill would compete with the content beside it. **A marker that is not a success/failure/wait outcome is not a status and takes `primary`** — "playing" on the current track, "current" on the selected item, "default" on the preferred option: playing music has no success or failure state, so green would imply a result that does not exist. Reserve the three buckets for states a reader might need to act on or that report a health outcome. If a genuine state truly does not fit any of the three buckets, say so and agree a mapping before inventing one.

    **AI-generated content carries a `generated` marker.** When a record that is normally authored by a person is saved entirely by AI with no human review (a generated background track, say), the record carries `generated: boolean` (default `false`). Only the generating path sets it, and the record's manual-save routes always store `false`, so a person's save is what clears it. Wherever the record is listed or edited, it shows a lowercase `primary` **generated** `Pill` (a marker, not a status bucket). A new generated path adopts the same field name and pill rather than inventing a variant.

    **Icon names come from `ICON_MAP`, not from Material Symbols.** Every `icon`/`prefix`/`suffix`/`name` prop on a `custom-ui` component takes a key of `ICON_MAP` in `public/js/custom-ui/layout/icon.mjs`, which `Icon` translates to a Material Symbol name internally. Entries mapped to `null` in `ICON_MAP` explicitly fall back to the Boxicon icon set (rendered wrapped in a sizing span). Consult that map before choosing a name. An unmapped key renders an empty placeholder (width/height matching `size`) — `Icon` falls through the `if (!materialName)` branch — so a guessed Material Symbol name fails silently rather than erroring. If no suitable key exists, say so and propose adding the mapping; never pass a raw Material Symbol name through and assume it resolves.

    **Control size scale.** `Button`, `Input`, `Textarea`, `Select`, `MultiSelect`, `ContentEditablePillInput`, and `AutocompleteInput` share one `size` prop (`tiny | small | medium | large`, default `medium`), so controls side by side at the same `size` line up. Controls placed _beside_ each other use the same size; a button embedded _inside_ a field renders one size down (the nesting rule, below). Change size only uniformly across a UI segment. Spacing follows the **pairing rule**: controls of size S sit at `gap=S`; distinct groups and Panel `padding` around them go one step up (`oneSizeUp(size)` in `custom-ui/theme.mjs`); pill clusters use `gap="tiny"`. `heightScale` is removed — use `size="small"` where `heightScale="compact"` was used. **Consult `public/js/custom-ui/COMPOSITION.md` before composing a new form, row, or toolbar** — it holds the full scales and recipes for the common combinations.

    **Secondary controls share the same `size` prop.** `Checkbox`, `ToggleSwitch`, `Slider`, `RangeSlider`, `DiscreteSlider`, and `Pill` take `size` too. Checkbox/ToggleSwitch scale their indicator and inline label but do not reserve the row height; sliders keep their stacked layout and line up by width, not height. **`Pill` defaults to `tiny`**, the one exception to the `medium` default — pass the neighbours' `size` to line a pill up beside other controls. Pills drawn _inside_ a field (ContentEditablePillInput, TagInput) follow a separate **pill nesting rule**: two sizes down, clamped at tiny (`pillSizeInField(size)`), handed to custom renderers as `renderPill(value, { pillSize })`. See `COMPOSITION.md`'s "Secondary controls".

    **`buttonProps` pattern** — consistent inline icon button overlay used by `Input`, `Select`, `MultiSelect`, `ContentEditablePillInput`, and `Textarea`:

    ```js
    buttonProps: {
      icon: string,          // icon name
      color?: string,        // button color theme
      disabled?: boolean,    // merged with component's own disabled via OR
      onClick: () => void,
      title?: string,        // native tooltip text
      tooltip?: string,      // TooltipContext tooltip; shows even while disabled
      loading?: boolean,     // shows spinner
    }
    ```

    The embedded button renders **one size down** from its field (`oneSizeDown(size)`: large→medium, medium→small, small→tiny; a `tiny` field's button stays `tiny` — the known exception, it does not fit). Geometry is derived, never hardcoded — `getEmbeddedButtonLayout(theme, size, count)` in `custom-ui/theme.mjs` computes the inset and the field's right padding (formula in `COMPOSITION.md`'s "Control size scale").

    For `Input`: button is absolutely positioned at the top-right inset; input gains the derived right-padding automatically.
    For `Select`/`MultiSelect`: button sits left of the value text inside the trigger, vertically centred with the same inset from the left edge; `e.stopPropagation()` prevents dropdown toggle.
    For `ContentEditablePillInput`: primary button sits at the top-right inset; secondary button (`secondaryButtonProps`) is stacked one `buttonHeight + gap` below it in the same column. Editor gains the derived right-padding automatically, and its min-height grows to fit both buttons.
    For `Textarea`: `buttonProps` may be an array, rendered as a horizontal row at the top-right inset (measured against the step height, so the row stays in the first line).

    **Message components — `custom-ui/msg/`**

    | Component                    | Use when…                                                                                                                                                                                                                                                                   |
    | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `FormStatusPanel`            | Reporting a **form-wide** (non-field) error or status — props `{ messages, status }`; one message renders as a `Label`, two or more as a list; renders `null` when `messages` is empty or `status` is `'idle'`. Field-level errors go through the `validation` prop instead |
    | `ProgressBanner`             | Top-of-page progress for a long-running task                                                                                                                                                                                                                                |
    | `ToastProvider` / `useToast` | Transient success/error/info notifications                                                                                                                                                                                                                                  |

    **Media viewer — `custom-ui/media/transition-viewer.mjs`**

    | Component          | Use when…                                                                                                                                                                                                     |
    | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `TransitionViewer` | Displaying a visual element that changes over time and needs a smooth fade transition; accepts any Preact VNode via `viewerRef.current.transitionTo(vnode)`; size is controlled by the caller via props/style |

    **Seek bar — `custom-ui/media/seek-bar.mjs`**

    | Component | Use when…                                                                                                                                                                                                                                                                                                          |
    | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
    | `SeekBar` | Any click-or-drag timeline for audio or video; props: `progress` (0–1), `onSeek(fraction)` (once on release), `disabled`. Never hand-roll a progress track with a click handler — `AudioPlayer`, `VideoPlayer` and the BGM bar share this one (`AudioPlayer`'s `loop` prop repeats a clip with no visible control) |

    **Video player — `custom-ui/media/video-player.mjs`**

    | Component     | Use when…                                                                                                                                                                                                                                                             |
    | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `VideoPlayer` | Rendering play/pause + progress controls for a `<video>` element owned by the caller; props: `videoRef` (ref to the raw `<video>` DOM node), `videoUrl` (string, for source-change detection), `showLoop` (default `true`; hides the "play looped" button when false) |

  - **New component placement.** When a new UI component is genuinely needed (cannot be composed from existing primitives):
    - Reusable across pages or projects → `custom-ui/`; add a usage example to `test.html` and a render entry to `test.vitest.mjs`.
    - Page- or feature-specific → `app-ui/`.
  - **Custom UI Component Documentation**: Every new custom UI component added to `public/js/custom-ui/` must include usage examples in `public/js/custom-ui/test.html` to demonstrate its API and typical use cases.
- **App building blocks** in `public/js/app-ui/`: `app-shell.mjs` (page frame), `api.mjs` (JSON calls that throw the server's message), `use-api.mjs` (load on mount), `data-table.mjs`, `file-browser.mjs` (clip picker), `format.mjs`, and `sse-manager.mjs` over `event-hub.mjs` (job progress; use it through `useProgress().show(jobId, …)`).
- **File Structure**:
  - **Reusable Components**: Place generic, reusable UI components in `public/js/custom-ui/` (e.g., `io/`, `layout/`, `msg/`).
  - **App-Specific Logic**: Place application-specific components and logic in `public/js/app-ui/`.
  - **Utility Functions**: Generic utilities go in `public/js/custom-ui/util.mjs`.

### The custom-ui library is shared, and frozen against rework

- `public/js/custom-ui/` is shared-library code mirrored from a central repository — it is not owned by this project.
- `lib-sync.mjs` must never be run in either direction, because both `push` and `pull` are destructive mirrors:
  - `push` overwrites the central repository with local content and deletes files present upstream but absent locally (propagating local prunes outward to all other library consumers).
  - `pull` overwrites the local directory with upstream content and deletes local files absent upstream (silently reverting local edits to `custom-ui/`).
- The `pull` and `push` npm scripts were removed for exactly this reason; their absence is deliberate, not an oversight.
- Unused components under `custom-ui/` are normal for a shared library and must **never** be treated as cleanup targets. Components are added to and removed from `custom-ui/` only through the future library system, never by editing this repo.
- A future library system will supply the proper way to reset and re-sync the folder.
- **Additive changes are permitted.** The hard dependency on `custom-ui/` as a live mirror has been removed, so new components and new props may be added. A future re-share reconciles the differences, which stays tractable only while changes are **additive** — reworking the behaviour of an existing component is still out of bounds, as is deleting anything. `lib-sync.mjs` remains untouched in both directions regardless.

- **Navigation Registration**: A finished page must be reachable from the app's navigation in the same task that creates it. The navigation shell is `AppShell` in `public/js/app-ui/app-shell.mjs`, which every page wraps itself in (it supplies theming, toasts, tooltips and progress banners) and mounts with `mountPage`. Register a page by adding it to `NAV_ITEMS` there; a page that only makes sense for one record, such as `/project?id=`, is reached from its list instead. Never ship a finished page with no way to reach it.
  - **A page still in development must NOT be registered.** Some pages are built over several stories before they're usable. Such a page stays reachable only by its URL until it reaches the completeness its feature defines; registering it is part of the task that reaches that point.
  - Pages are static HTML in `public/`, served with `extensions: ['html']` and a 301 from `/x.html` to `/x`, so a new page needs **no route added to `server.mjs`** — create `public/<name>.html` plus its entry `public/js/<name>.mjs`.

## Component Implementation Standards

- **State Management**:
  - Use `useState` or `useReducer` for local component state.
  - For global state or complex logic shared across components (like theme), use the subscription pattern (e.g., `currentTheme.subscribe`).
- **Styling Integration**:
  - Always use `styled` from `goober-setup.mjs` (which configures `goober` with `h` from Preact) unless a specific feature cannot support it and there are no reasonable workarounds.
  - Do **not** import `styled` directly from `goober`.
- **DOM Refs and Goober Styled Components**:
  - Attaching a `ref` to a `styled()` component (e.g., `<${StyledDiv} ref=${myRef}>`) yields the **Preact component instance**, not the underlying DOM node. Calling DOM methods like `getBoundingClientRect()`, `focus()`, or `select()` on such a ref will throw a runtime error.
  - **Avoid `createRef` and direct DOM measurement wherever possible** — prefer event-driven alternatives (e.g., `e.currentTarget.getBoundingClientRect()` in event handlers, native `<input>` elements that expose DOM APIs natively).
  - When a ref to a raw DOM node is absolutely necessary (e.g., for canvas or scroll APIs), attach the ref to a **plain HTML element** (`<div>`, `<canvas>`, `<input>`) rather than a styled wrapper, even if that means adding a minimal unstyled element whose sole purpose is to be the ref target.
- **Props & API**:
  - Destructure props with default values in the function signature (functional) or `render()` method (class).
  - Forward DOM-compatible props using `...rest`.
  - Document public props with JSDoc, including examples for non-trivial usage.

## Styling & Theming

- **Naming Conventions**:
  - All source files should be lowercase with dashes (e.g., `workflow-editor.mjs`, `node-input-selector.mjs`).
  - Use PascalCase for styled components (e.g., `StyledButton`).
  - Always attach a readable class name for debugging: `StyledButton.className = 'styled-button';`.
- **Theme Usage**:
  - Import `currentTheme` from `custom-ui/theme.mjs`.
  - **Never hardcode generic values**. Use theme tokens for:
    - Colors (`theme.colors.primary.background`, `theme.colors.text.secondary`)
    - Spacing (`theme.spacing.medium.padding`)
    - Borders (`theme.border.radius.medium`, `theme.border.width`)
    - Typography (`theme.typography.fontSize`)
  - If a token is missing, add it to `theme.mjs` rather than hardcoding.
- **CSS-in-JS**:
  - Keep styles local to the component file whenever possible.
  - Avoid generic class names like `.container` or `.wrapper` in global CSS; scope them within the styled component.

## Shared client/server code

Code that must run in both the browser and the server — today only the logger at `public/js/shared/logger.mjs` — lives in `public/js/shared/`. It is one copy of the code, run in two places.

- A shared module imports **only** from within `public/js/shared/`, by relative path — never from `custom-ui/`, `app-ui/`, `server/`, or a bare package specifier. Shared code logs through `public/js/shared/logger.mjs` (`custom-ui/logger.mjs` is a re-export of it for client code).
- It must not touch browser-only APIs (`window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `EventSource`, `fetch`) or Node-only APIs (`fs`, `path`, `process`). Anything that needs one stays in the client or server module that wraps the shared code.
- The server imports shared modules by relative path (e.g. `../../../public/js/shared/logger.mjs`).

## Logging

All client-side logging goes through `public/js/custom-ui/logger.mjs`:

```js
import { log } from './logger.mjs' // adjust path as needed

log('source', 'info', 'message')
log('source', 'warn', 'message')
log('source', 'error', 'message')
```

- `info` messages pass through a `HIDE_LOG_SOURCES` denylist.
- `warn` and `error` messages always emit.
- Output format is `[source] message`.
- Do not call `console.log`, `console.warn`, or `console.error` directly. Use the `log()` function with a stable source name.

## Save/Revert Pattern (settings and persistent records)

Use `useFormRecord` from `app-ui/forms.mjs` (create it with the first form that needs it) to manage dirty state. Derive button enable states via `formButtonStates(recorded, dirty)`. On save: call the API → `markSaved(newData)`. On revert: confirm via `showDialog` → reset form state to `savedData`. Config-style forms that always exist set `recorded = true` always and omit delete.

### Form action button row

Every Save/Revert/Delete row follows the same order, icon, and color:

| Button        | Icon    | Color                                      | Order           |
| ------------- | ------- | ------------------------------------------ | --------------- |
| Save / Create | `save`  | `primary`                                  | 1st             |
| Revert        | `undo`  | `secondary` (or omit — `Button`'s default) | 2nd             |
| Delete        | `trash` | `danger`                                   | 3rd (rightmost) |

Both Delete and Revert require a `showDialog` confirmation before acting (e.g. `['Delete', 'Cancel']`, `['Revert', 'Cancel']`). Save does not require confirmation.

There are two layout sub-patterns, depending on whether the form is a top-level entity editor or an item inside a `DynamicList`:

- **Pattern A — top-level entity form**: `HorizontalEdgesLayout` with a left-aligned **"Clear"** button (`color="danger" icon="x"`) whenever the form content can be cleared, and a right-aligned `HorizontalLayout gap="small"` containing Save/Revert/Delete. The left button must always be labeled "Clear" — entity-specific labels are not the convention.
- **Pattern B — DynamicList item form**: no left-side button; a right-aligned `HorizontalLayout gap="small" justifyContent="flex-end"` containing Save/Revert/Delete. An unsaved new item is discarded by closing/removing its DynamicList card (wired via the list's `onDelete` callback), not via a dedicated Cancel button. Revert stays disabled for the entire lifetime of a new/unrecorded item since there is no saved baseline to revert to (`formButtonStates` returns `revertEnabled: recorded && dirty`, and `recorded` is false for a new item).

**Form-wide errors go in a `FormStatusPanel` immediately above the button row**, in both Pattern A and Pattern B. The panel owns no margin or positioning — it is just another child of the form's `VerticalLayout`, spaced by that layout's gap — and it returns `null` when `messages` is empty, so render it unconditionally rather than wrapping it in a ternary:

```js
<${VerticalLayout} gap="medium">
  ...form fields...
  <${FormStatusPanel} messages=${formErrors} />
  <${HorizontalLayout} gap="medium" justifyContent="flex-end">
    ...Save / Revert / Delete...
  </${HorizontalLayout}>
</${VerticalLayout}>
```

Never hand-roll a `Panel variant="outlined" color="danger"` for this.

Size selection: the default `size="medium"` for page-level/top-of-page single-form contexts (a config tab, a page-level editor). `size="small"` for forms nested inside a multi-section editor or rendered as a DynamicList item.

### DynamicList identity-based keying

`DynamicList` (`custom-ui/layout/dynamic-list.mjs`) keys each rendered row by `item.uid ?? item._localId ?? item.id ?? index`, not raw array position. This matters for any `renderItem` component that seeds local edit state from props via `useState` — that initializer only runs once, on mount. If rows were keyed by index, reordering the list (drag, add, delete-from-middle, or a Load-select that reorders/prepends items) would make Preact reuse a slot's existing component instance for a _different_ item, silently carrying stale unsaved-edit state onto the wrong record. Always give new/unsaved items a stable `_localId` (e.g. `String(Date.now())`) so this keying works correctly for them too.

The `id` fallback assumes `id` is an immutable identity. Where `id` is instead a **user-editable field** — each keystroke would change the row key, remounting the row and collapsing its card. Such callers pass `getItemKey` (`(item, index) => key`, defaulting to the identity rule above) to key by something stable; `(_item, index) => index` is safe when the row form is fully controlled and holds no local state.

**Expansion is the list's job.** `DynamicList` holds open and pinned state by row key: at most one unpinned row is open, every pinned row is open, and pinning or unpinning only affects its own row. A new row opens and scrolls into view with no caller wiring: the list's add button records its slot, and any other create or clone is inferred as exactly one new row key whose item is unsaved (`_localId`, no `uid`). So a caller's create or clone gives its one new item a `_localId`; a Load of saved records or a multi-row hydration does not open anything. Rows keep the same key during a drag, and the dragged row stays mounted but hidden, so a reorder keeps expansion and form state.

**A row survives its first save on its own.** Creating a record swaps the row's `{ _localId }` item for the server's `{ uid }` record in place, which changes its identity key. `DynamicList` (`useStableRowKeys`) carries the old row key over on exactly that transition: same slot, the previous item was unsaved and its key is gone, and the new item has a `uid` the list has never held. The row stays mounted, so the card stays open and its form keeps its state. A save handler just replaces the item with the saved record (`prev.map((r) => (sameRow(r) ? saved : r))`). It needs no `_localId` carry-over and no `getItemKey` workaround for this, as long as it replaces in place rather than removing and appending.

## Testing

- **Custom UI components**: Every new component added to `public/js/custom-ui/` must have a render entry added to `public/js/custom-ui/test.vitest.mjs`. The entry should render the component with minimal props and assert no `console.error` calls.
- **No tautological assertions**: never assert that an element has a class (or attribute) you just selected it by — `querySelector('.reading-panel')` followed by `expect(el.classList.contains('reading-panel'))` proves nothing. Assert behaviour or content instead: the text it renders, the callback a click fires, the state that changes.
- **Passing definition**: At phase boundaries, "passing" means `npx vitest run` (full suite) exits 0 — not just `--changed`. All tests, including pre-existing ones, must be green before a phase is considered complete.
