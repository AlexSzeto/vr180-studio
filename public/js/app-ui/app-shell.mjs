/**
 * The frame every page shares: theming, providers and the navigation bar.
 *
 * @module app-ui/app-shell
 */
import { render } from 'preact'
import { html } from 'htm/preact'
import { useEffect, useState } from 'preact/hooks'
import { Page } from '../custom-ui/layout/page.mjs'
import {
  H1,
  HorizontalEdgesLayout,
  HorizontalLayout,
  VerticalLayout,
} from '../custom-ui/themed-base.mjs'
import { currentTheme } from '../custom-ui/theme.mjs'
import { Button } from '../custom-ui/io/button.mjs'
import { ToastProvider } from '../custom-ui/msg/toast.mjs'
import { TooltipProvider } from '../custom-ui/overlays/tooltip.mjs'
import { ProgressProvider } from '../custom-ui/msg/progress-context.mjs'

/** Every finished page a user can open directly. Register new pages here. */
const NAV_ITEMS = [
  { href: '/', label: 'Projects', icon: 'folder' },
  { href: '/import', label: 'Import', icon: 'plus' },
]

export const goTo = (href) => window.location.assign(href)

/**
 * @param {Object} props
 * @param {string} props.title - page heading
 * @param {preact.ComponentChildren} props.children
 */
export function AppShell({ title, children }) {
  const [, setTheme] = useState(currentTheme.value)
  useEffect(() => currentTheme.subscribe(setTheme), [])

  return html`
    <${ToastProvider}>
      <${TooltipProvider}>
        <${ProgressProvider}>
          <${Page}>
            <${VerticalLayout} gap="large">
              <${HorizontalEdgesLayout}>
                <${H1}>${title}<//>
                <nav>
                  <${HorizontalLayout} gap="medium">
                    ${NAV_ITEMS.map(
                      (item) => html`
                        <${Button}
                          key=${item.href}
                          icon=${item.icon}
                          color=${
                            window.location.pathname === item.href
                              ? 'primary'
                              : 'transparent'
                          }
                          onClick=${() => goTo(item.href)}
                          >${item.label}<//
                        >
                      `,
                    )}
                  <//>
                </nav>
              <//>
              ${children}
            <//>
          <//>
        <//>
      <//>
    <//>
  `
}

/** Render a page component into `#app`. */
export function mountPage(component) {
  render(html`<${component} />`, document.getElementById('app'))
}
