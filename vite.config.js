import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * GitHub Pages serves the app from a sub-path (https://user.github.io/<repo>/).
 * GITHUB_REPOSITORY is set automatically inside GitHub Actions, so the base path
 * is derived from it. BASE_PATH can override it (e.g. for a user site).
 */
const repoName = process.env.GITHUB_REPOSITORY?.split('/')[1]
const base = process.env.BASE_PATH ?? (repoName ? `/${repoName}/` : '/')

export default defineConfig({
  base,
  // The provided art/audio assets live in ./assets and are served from the site root.
  publicDir: 'assets',
  build: {
    target: 'es2020',
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 900,
  },
  plugins: [
    // The OGG masters in assets/ogg are sources for the MP3 versions and are not
    // part of the published site; drop them from the build output.
    {
      name: 'cosmic-drop-source-audio',
      apply: 'build',
      closeBundle() {
        rmSync(resolve(process.cwd(), 'dist/ogg'), { recursive: true, force: true })
      },
    },
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'icons/*.ico', 'icons/site.webmanifest'],
      manifest: {
        name: 'COSMIC CHESS',
        short_name: 'COSMIC CHESS',
        description: 'Space-themed chess against the Betafish engine. Fully offline.',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'any',
        background_color: '#05060f',
        theme_color: '#05060f',
        icons: [
          { src: 'icons/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/android-chrome-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
        ],
      },
      workbox: {
        // Everything needed to boot the game offline. Music is cached on first play
        // (see runtimeCaching) so the first visit stays lightweight.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,wav,webmanifest}'],
        globIgnores: ['**/icons/site.webmanifest'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          // Background music is streamed from the external asset CDN and cached
          // on first play only (never precached with the offline app shell).
          {
            urlPattern: ({ url }) => url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('/music/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'cosmic-music',
              expiration: { maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 30 },
              rangeRequests: true,
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.includes('/images/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'cosmic-images' },
          },
        ],
      },
    }),
  ],
})
