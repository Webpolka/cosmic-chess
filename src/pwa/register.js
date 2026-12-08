/**
 * Service worker registration.
 *
 * The worker itself is generated at build time by vite-plugin-pwa (Workbox), so
 * no registration logic is duplicated here. Registration is skipped in `vite dev`
 * because the plugin only emits the SW for production builds.
 */
import { registerSW } from 'virtual:pwa-register'

export function registerServiceWorker({ onNeedRefresh, onOfflineReady } = {}) {
  if (!('serviceWorker' in navigator)) return
  if (import.meta.env.DEV) return

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      onNeedRefresh?.(updateSW)
    },
    onOfflineReady() {
      onOfflineReady?.()
    },
    onRegisteredSW(_url, registration) {
      // Poll for updates while the app stays open.
      if (!registration) return
      setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000)
    },
  })
}
