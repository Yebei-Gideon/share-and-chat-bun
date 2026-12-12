// nuxt.config.ts
import { env } from 'std-env';

const siteUrl = env.NUXT_PUBLIC_SITE_URL || 'https://share-and-chat.onrender.com';
const siteTitle = 'CipherShare - Direct P2P End-to-End Encrypted Chat & File Sharing';
const siteDescription = 'Zero-storage, browser-to-browser AES-256-GCM encrypted chat and direct file/folder transfers over WebRTC. No cloud uploads, no accounts, instant private rooms.';

export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint',
    '@nuxt/ui',
    '@vueuse/nuxt/module',
  ],

  ssr: false,

  devtools: {
    enabled: true,
  },

  app: {
    head: {
      htmlAttrs: {
        lang: 'en',
      },
      title: siteTitle,
      titleTemplate: '%s | CipherShare',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: siteDescription },
        { name: 'application-name', content: 'CipherShare' },
        { name: 'apple-mobile-web-app-title', content: 'CipherShare' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'robots', content: 'index, follow' },
        { name: 'theme-color', content: '#ffffff' },
        { name: 'msapplication-TileColor', content: '#ffffff' },
        { name: 'msapplication-TileImage', content: '/icons/favicon-144x144.png' },
        { name: 'msapplication-config', content: '/icons/browserconfig.xml' },

        // Open Graph
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: 'CipherShare' },
        { property: 'og:title', content: siteTitle },
        { property: 'og:description', content: siteDescription },
        { property: 'og:url', content: siteUrl },
        { property: 'og:image', content: `${siteUrl}/icons/favicon-512x512.png` },
        { property: 'og:image:width', content: '512' },
        { property: 'og:image:height', content: '512' },
        { property: 'og:image:alt', content: 'CipherShare - Direct P2P E2EE File & Chat' },

        // Twitter Card
        { name: 'twitter:card', content: 'summary' },
        { name: 'twitter:title', content: siteTitle },
        { name: 'twitter:description', content: siteDescription },
        { name: 'twitter:image', content: `${siteUrl}/icons/favicon-512x512.png` },
      ],
      link: [
        { rel: 'canonical', href: siteUrl },
        { rel: 'apple-touch-icon', sizes: '57x57', href: '/icons/favicon-57x57.png' },
        { rel: 'apple-touch-icon', sizes: '60x60', href: '/icons/favicon-60x60.png' },
        { rel: 'apple-touch-icon', sizes: '72x72', href: '/icons/favicon-72x72.png' },
        { rel: 'apple-touch-icon', sizes: '76x76', href: '/icons/favicon-76x76.png' },
        { rel: 'apple-touch-icon', sizes: '114x114', href: '/icons/favicon-114x114.png' },
        { rel: 'apple-touch-icon', sizes: '120x120', href: '/icons/favicon-120x120.png' },
        { rel: 'apple-touch-icon', sizes: '144x144', href: '/icons/favicon-144x144.png' },
        { rel: 'apple-touch-icon', sizes: '152x152', href: '/icons/favicon-152x152.png' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/favicon-180x180.png' },
        { rel: 'icon', type: 'image/svg+xml', href: '/icons/favicon.svg' },
        {
          rel: 'icon',
          type: 'image/png',
          sizes: '16x16',
          href: '/icons/favicon-16x16.png',
        },
        {
          rel: 'icon',
          type: 'image/png',
          sizes: '32x32',
          href: '/icons/favicon-32x32.png',
        },
        {
          rel: 'icon',
          type: 'image/png',
          sizes: '96x96',
          href: '/icons/favicon-96x96.png',
        },
        {
          rel: 'icon',
          type: 'image/png',
          sizes: '192x192',
          href: '/icons/favicon-192x192.png',
        },
        { rel: 'shortcut icon', type: 'image/x-icon', href: '/icons/favicon.ico' },
        { rel: 'icon', type: 'image/x-icon', href: '/icons/favicon.ico' },
        { rel: 'manifest', href: '/icons/manifest.json' },
      ],
    },
  },

  css: ['~/assets/css/main.css'],

  ui: {
    eslint: {
      rules: {
        'no-unknown-classes': 'error',
        'no-conflicting-classes': 'error',
        'no-palette-colors': 'error',
      },
    },
  },

  runtimeConfig: {
    turnUrls: '',
    turnUsername: '',
    turnCredential: '',
    public: {
      siteUrl,
      signalingUrl: env.NUXT_PUBLIC_SIGNALING_URL || '',
    },
  },

  compatibilityDate: '2026-06-30',

  nitro: {
    preset: 'bun',
    experimental: {
      websocket: true,
    },
  },

  typescript: {
    strict: true,
    typeCheck: true,
  },

  eslint: {
    config: {
      standalone: false,
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs',
      },
    },
  },
});
