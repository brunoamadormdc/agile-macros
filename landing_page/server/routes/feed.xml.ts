// RSS do blog (últimos 30 artigos).
const SITE = (process.env.NUXT_PUBLIC_SITE_URL || 'https://macroweek.com.br').replace(/\/$/, '')
const esc = (text: string) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export default defineCachedEventHandler(
  async (event) => {
    let posts: { slug: string; title: string; description: string; publishedAt: string; category: string }[] = []
    try {
      posts = (await blogApi<{ posts: typeof posts }>(event, '/posts?limit=30')).posts
    } catch {
      // feed vazio se a API estiver fora
    }
    const items = posts
      .map(
        (p) =>
          `    <item>\n      <title>${esc(p.title)}</title>\n      <link>${SITE}/blog/${p.slug}</link>\n      <guid isPermaLink="true">${SITE}/blog/${p.slug}</guid>\n      <pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>\n      <category>${esc(p.category)}</category>\n      <description>${esc(p.description)}</description>\n    </item>`,
      )
      .join('\n')
    setResponseHeader(event, 'Content-Type', 'application/rss+xml; charset=utf-8')
    return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>Blog do MacroWeek</title>\n    <link>${SITE}/blog</link>\n    <description>Calorias, macros e metas semanais, sem culpa.</description>\n    <language>pt-BR</language>\n    <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml" />\n${items}\n  </channel>\n</rss>\n`
  },
  { maxAge: 300, swr: true },
)
