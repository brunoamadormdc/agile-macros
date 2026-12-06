// Sitemap dinâmico: páginas fixas, Tabela TACO e artigos do blog publicados (da API).
import taco from '../../datasets/taco.json'

const SITE = (process.env.NUXT_PUBLIC_SITE_URL || 'https://macroweek.com.br').replace(/\/$/, '')

type Entry = { path: string; lastmod?: string; changefreq: string; priority: string }
const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

export default defineCachedEventHandler(
  async (event) => {
    const day = new Date().toISOString().slice(0, 10)
    const entries: Entry[] = [
      { path: '/', changefreq: 'weekly', priority: '1.0', lastmod: day },
      { path: '/blog', changefreq: 'daily', priority: '0.9', lastmod: day },
      { path: '/calculadora-tmb-get', changefreq: 'monthly', priority: '0.8' },
      { path: '/tabela-taco', changefreq: 'monthly', priority: '0.9' },
      ...(taco as { foods: { slug: string }[] }).foods.map((f) => ({ path: `/tabela-taco/${f.slug}`, changefreq: 'yearly', priority: '0.6' })),
    ]
    try {
      const { posts } = await blogApi<{ posts: { slug: string; lastmod: string }[] }>(event, '/sitemap')
      for (const post of posts) {
        entries.push({ path: `/blog/${post.slug}`, changefreq: 'monthly', priority: '0.8', lastmod: new Date(post.lastmod).toISOString().slice(0, 10) })
      }
    } catch {
      // Sem API, o sitemap segue com as páginas fixas: não derruba a indexação do resto.
    }
    const body = entries
      .map((e) => `  <url>\n    <loc>${esc(SITE + e.path)}</loc>${e.lastmod ? `\n    <lastmod>${e.lastmod}</lastmod>` : ''}\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`)
      .join('\n')
    setResponseHeader(event, 'Content-Type', 'application/xml; charset=utf-8')
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
  },
  { maxAge: 300, swr: true },
)
