const appUrl = process.env.NUXT_PUBLIC_APP_URL ||
  (process.env.NODE_ENV === 'production' ? undefined : 'http://localhost:5173')

if (!appUrl) {
  throw new Error('NUXT_PUBLIC_APP_URL must be defined for a production build.')
}

// Base da API para o analytics; vazio desativa a coleta (ex.: build de produção sem a variável).
const apiUrl = process.env.NUXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4000')

const siteUrl = (process.env.NUXT_PUBLIC_SITE_URL || 'https://macroweek.com.br').replace(/\/$/, '')

export default defineNuxtConfig({
  css: ['~/assets/css/site.css'],
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  runtimeConfig: {
    // API do MacroWeek na mesma máquina (SSR do blog); nunca exposta ao navegador.
    apiInternalUrl: process.env.NUXT_API_INTERNAL_URL || 'http://127.0.0.1:4000',
    public: {
      appUrl,
      apiUrl,
      siteUrl
    }
  }
})
