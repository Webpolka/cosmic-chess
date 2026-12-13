import { mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import enDict from './src/i18n/en.js'
import ruDict from './src/i18n/ru.js'

/**
 * GitHub Pages serves the app from a sub-path (https://user.github.io/<repo>/).
 * GITHUB_REPOSITORY is set automatically inside GitHub Actions, so the base path
 * is derived from it. BASE_PATH can override it (e.g. for a user site).
 */
const repoName = process.env.GITHUB_REPOSITORY?.split('/')[1]
const repoOwner = process.env.GITHUB_REPOSITORY?.split('/')[0]
const base = process.env.BASE_PATH ?? (repoName ? `/${repoName}/` : '/')

/* ------------------------------------------------------------------ SEO */
/**
 * Production origin derived from the GitHub repository (same source as the
 * base path above). SITE_ORIGIN can override it for a custom domain.
 * The app is a single-page app with a client-side language switch; for
 * search engines and social previews the build emits static copies with
 * language-specific <head> metadata at /en/ and /ru/ (plus the root copy,
 * which is the x-default English version). Visible body text in those
 * copies is translated from the same dictionaries the UI uses, so no
 * second translation source exists. The runtime language detection
 * (src/i18n/index.js) reads the /en/ or /ru/ path segment first.
 */
const origin =
  process.env.SITE_ORIGIN ??
  (repoOwner && repoName ? `https://${repoOwner.toLowerCase()}.github.io` : 'https://webpolka.github.io')
// Local builds use base '/'; the deployed site lives under /<repo>/. When the
// origin was derived from GITHUB_REPOSITORY the base already contains it.
const siteRoot =
  process.env.SITE_ORIGIN
    ? `${origin}${base.endsWith('/') ? base : `${base}/`}`
    : repoName
      ? `${origin}/${repoName}/`
      : 'https://webpolka.github.io/cosmic-chess/'
const pageUrl = (locale) => (locale ? `${siteRoot}${locale}/` : siteRoot)
const DICTS = { en: enDict, ru: ruDict }

function escAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}
function escText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
}

function seoBlock(locale) {
  const dict = DICTS[locale]
  const title = dict['seo.title']
  const description = dict['seo.description']
  const url = pageUrl(locale)
  const image = `${siteRoot}images/${locale === 'ru' ? 'og-image-ru.png' : 'og-image.png'}`
  const localeTag = locale === 'ru' ? 'ru_RU' : 'en_US'
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${pageUrl('en')}#website`,
        url: pageUrl('en'),
        name: 'COSMIC CHESS',
        inLanguage: ['en', 'ru'],
      },
      {
        '@type': 'WebApplication',
        '@id': `${pageUrl('en')}#app`,
        url: pageUrl('en'),
        name: 'COSMIC CHESS',
        applicationCategory: 'GameApplication',
        operatingSystem: 'Any',
        inLanguage: locale === 'ru' ? 'ru' : 'en',
        description,
        isPartOf: { '@id': `${pageUrl('en')}#website` },
      },
    ],
  }
  return [
    '<!--seo:start-->',
    `<link rel="canonical" href="${url}" />`,
    `<link rel="alternate" hreflang="en" href="${pageUrl('en')}" />`,
    `<link rel="alternate" hreflang="ru" href="${pageUrl('ru')}" />`,
    `<link rel="alternate" hreflang="x-default" href="${pageUrl('')}" />`,
    `<meta property="og:title" content="${escAttr(title)}" />`,
    `<meta property="og:description" content="${escAttr(description)}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:type" content="image/png" />',
    '<meta property="og:site_name" content="COSMIC CHESS" />',
    `<meta property="og:locale" content="${localeTag}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escAttr(title)}" />`,
    `<meta name="twitter:description" content="${escAttr(description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`,
    '<!--seo:end-->',
  ].join('\n    ')
}

/** Translate visible body text from the UI dictionary (no-JS SEO copies). */
function translateBody(html, locale) {
  const dict = DICTS[locale]
  // data-i18n-aria-label / data-i18n-title -> real attributes on the same tag.
  html = html.replace(/<[^>]*data-i18n-aria-label="([^"]+)"[^>]*>/g, (tag, key) =>
    dict[key] ? tag.replace(/aria-label="[^"]*"/, `aria-label="${escAttr(dict[key])}"`) : tag,
  )
  html = html.replace(/<[^>]*data-i18n-title="([^"]+)"[^>]*>/g, (tag, key) =>
    dict[key] ? tag.replace(/title="[^"]*"/, `title="${escAttr(dict[key])}"`) : tag,
  )
  // Plain text nodes of data-i18n elements.
  html = html.replace(/(<[^>]*\bdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/)/g, (m, open, key, _text, close) =>
    dict[key] ? `${open}${escText(dict[key])}${close}` : m,
  )
  return html
}

function applySeo(html, locale, { root = false } = {}) {
  const dict = DICTS[locale]
  html = html.replace(/<html lang="[^"]*">/, `<html lang="${locale}">`)
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escText(dict['seo.title'])}</title>`)
  // Drop any previous SEO block / description so rebuilds never duplicate.
  html = html.replace(/\s*<!--seo:start-->[\s\S]*?<!--seo:end-->/, '')
  html = html.replace(/\n\s*<meta name="description"[^>]*>/, '')
  const blockLocale = root ? 'en' : locale
  let block = seoBlock(blockLocale)
  if (root) {
    // The root page is the x-default target, so its own canonical/og:url
    // must point at the root URL, not at /en/.
    block = block
      .replace(`<link rel="canonical" href="${pageUrl('en')}" />`, `<link rel="canonical" href="${pageUrl('')}" />`)
      .replace(`<meta property="og:url" content="${pageUrl('en')}" />`, `<meta property="og:url" content="${pageUrl('')}" />`)
  }
  html = html.replace('</head>', `    ${block}\n    <meta name="description" content="${escAttr(DICTS[blockLocale]['seo.description'])}" />\n  </head>`)
  html = translateBody(html, locale)
  if (!root) {
    // Language copies live one level deeper; make relative asset paths absolute to the base.
    html = html.split('="./').join(`="${base.endsWith('/') ? base : `${base}/`}`)
  }
  return html
}

/**
 * Localizes the built index.html (root copy = x-default English) and writes
 * dist/en/index.html + dist/ru/index.html with localized heads and translated
 * visible text. Plugin order matters:
 * - generateBundle (enforce pre, before VitePWA) rewrites the root HTML in
 *   the bundle and adds the two locale copies, so Workbox precaches all three
 *   from the same pass (Vite keeps index.html out of the Rollup bundle it
 *   hands to plugins, so the copies are also written to disk in closeBundle);
 * - closeBundle writes the identical copies to disk for static hosting.
 * No second translation source: everything comes from the UI dictionaries.
 */
function cosmicLocalizedPages() {
  return {
    name: 'cosmic-localized-pages',
    apply: 'build',
    enforce: 'pre',
    generateBundle(_options, bundle) {
      const entry = bundle['index.html']
      if (!entry) return
      const html = entry.source.toString()
      entry.source = applySeo(html, 'en', { root: true })
      for (const locale of ['en', 'ru']) {
        bundle[`${locale}/index.html`] = {
          type: 'asset',
          fileName: `${locale}/index.html`,
          source: applySeo(html, locale),
        }
      }
    },
    closeBundle() {
      const distDir = resolve(process.cwd(), 'dist')
      const rootPath = resolve(distDir, 'index.html')
      let html
      try {
        html = readFileSync(rootPath, 'utf8')
      } catch {
        return
      }
      writeFileSync(rootPath, applySeo(html, 'en', { root: true }))
      for (const locale of ['en', 'ru']) {
        const dir = resolve(distDir, locale)
        mkdirSync(dir, { recursive: true })
        writeFileSync(resolve(dir, 'index.html'), applySeo(html, locale))
      }
    },
  }
}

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
    // Writes the localized copies after VitePWA has generated sw.js, so the
    // copies contain final asset hashes; they are served as static files.
    cosmicLocalizedPages(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'icons/*.ico'],
      manifest: {
        // Stable identity across deploys: Chrome keys the install state to
        // it, so a changed identity can look like a new, uninstalled app.
        id: '/',
        // Game first, brand second: installed apps sort and read by game
        // name on the home screen (Chess — Cosmic, Drafts — Cosmic, ...).
        // The site brand itself stays COSMIC CHESS everywhere else.
        name: 'Chess — Cosmic',
        short_name: 'Chess',
        description: 'Space-themed chess against the Betafish engine. Fully offline.',
        lang: 'en',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'any',
        background_color: '#05060f',
        theme_color: '#05060f',
        icons: [
          { src: 'icons/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/android-chrome-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
        ],
      },
      workbox: {
                // Everything needed to boot the game offline. Music is cached on first play
        // (see runtimeCaching) so the first visit stays lightweight.
        // Offline locale pages: the localized copies above are precached
        // (en/index.html, ru/index.html), and Workbox's PrecacheRoute (with
        // directoryIndex) matches /en/ and /ru/ navigations BEFORE the
        // NavigationRoute below, so each language serves its own shell
        // offline. navigateFallback to the root index.html remains only
        // for other in-scope navigations; the root shell then resolves
        // the stored language (or English) at boot. Manifest, scope,
        // start_url and the precache set are intentionally unchanged.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,wav,webmanifest}'],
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
