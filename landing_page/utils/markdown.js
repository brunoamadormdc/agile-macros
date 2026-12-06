// Markdown dos artigos do blog -> HTML. Seguro por construção: html:false (qualquer HTML vira
// texto), links javascript:/data: são recusados pelo markdown-it, e links externos recebem rel.
import MarkdownIt from 'markdown-it'

const md = new MarkdownIt({ html: false, linkify: true, typographer: false, breaks: false })

const slugify = (text) =>
    text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'secao'

// Links externos: abrem sem vazar o referrer e sem repassar reputação de SEO por padrão.
const defaultLink = md.renderer.rules.link_open || ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options))
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const href = tokens[idx].attrGet('href') || ''
    if (/^https?:\/\//i.test(href) && !/^https:\/\/(www\.|app\.)?macroweek\.com\.br/i.test(href)) {
        tokens[idx].attrSet('rel', 'noopener nofollow')
        tokens[idx].attrSet('target', '_blank')
    }
    return defaultLink(tokens, idx, options, env, self)
}

export function renderMarkdown(source) {
    const env = {}
    const tokens = md.parse(source || '', env)
    const toc = []
    const used = new Set()
    for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i]
        if (token.type !== 'heading_open') continue
        const level = Number(token.tag.slice(1))
        if (level > 3) continue
        const text = tokens[i + 1]?.content || ''
        let id = slugify(text)
        for (let n = 2; used.has(id); n += 1) id = `${slugify(text)}-${n}`
        used.add(id)
        token.attrSet('id', id)
        if (level === 2) toc.push({ id, text })
    }
    return { html: md.renderer.render(tokens, md.options, env), toc }
}
