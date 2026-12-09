// nuxt.config.ts
export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint',
    '@nuxt/ui',
    '@vueuse/nuxt/module'
  ],

  ssr: false,

  devtools: {
    enabled: true
  },

  css: ['~/assets/css/main.css'],

  ui: {
    eslint: {
      rules: {
        'no-unknown-classes': 'error',
        'no-conflicting-classes': 'error',
        'no-palette-colors': 'error'
      }
    }
  },

  runtimeConfig: {
    turnUrls: '',
    turnUsername: '',
    turnCredential: '',
    public: {
      signalingUrl: process.env.NUXT_PUBLIC_SIGNALING_URL || ''
    }
  },

  compatibilityDate: '2026-06-30',

  nitro: {
    preset: 'bun',
    experimental: {
      websocket: true
    }
  },
  typescript: {
    strict: true,
    typeCheck: true
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  }
})
