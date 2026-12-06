<template>
    <div class="landing-page post-page">
        <SiteHeader />

        <main>
            <div v-if="isPreview" class="preview-banner" role="status">
                Pré-visualização do rascunho: esta página não é pública nem indexada.
            </div>

            <article class="container post-container">
                <nav class="breadcrumb" aria-label="Breadcrumb">
                    <a href="/">MacroWeek</a> <span>/</span> <a href="/blog">Blog</a> <span>/</span> <span>{{ post.title }}</span>
                </nav>

                <header class="post-header">
                    <span class="post-cat">{{ categoryLabel(post.category) }}</span>
                    <h1>{{ post.title }}</h1>
                    <p class="post-lead">{{ post.description }}</p>
                    <p class="post-meta">
                        <time :datetime="post.publishedAt || post.createdAt">{{ formatDate(post.publishedAt || post.createdAt) }}</time>
                        <span v-if="updated"> · Atualizado em <time :datetime="post.contentUpdatedAt">{{ formatDate(post.contentUpdatedAt) }}</time></span>
                        <span> · {{ post.readingMinutes }} min de leitura</span>
                    </p>
                </header>

                <figure v-if="post.image" class="post-cover">
                    <img
                        :src="mediaUrl(post.image, '1200.webp')"
                        :srcset="`${mediaUrl(post.image, '480.webp')} 480w, ${mediaUrl(post.image, '800.webp')} 800w, ${mediaUrl(post.image, '1200.webp')} 1200w`"
                        sizes="(max-width: 800px) 100vw, 800px"
                        :alt="post.image.alt"
                        width="1200"
                        height="630"
                        fetchpriority="high"
                        decoding="async"
                    />
                    <figcaption>{{ AI_IMAGE_NOTICE }}</figcaption>
                </figure>

                <nav v-if="toc.length >= 3" class="toc" aria-label="Neste artigo">
                    <strong>Neste artigo</strong>
                    <ol>
                        <li v-for="item in toc" :key="item.id"><a :href="`#${item.id}`">{{ item.text }}</a></li>
                    </ol>
                </nav>

                <div class="prose" v-html="html"></div>

                <section v-if="post.faq?.length" class="post-faq" aria-labelledby="faq-title">
                    <h2 id="faq-title">Perguntas frequentes</h2>
                    <div class="faq-list">
                        <details v-for="item in post.faq" :key="item.q" class="faq-item">
                            <summary>{{ item.q }}</summary>
                            <p>{{ item.a }}</p>
                        </details>
                    </div>
                </section>

                <aside class="post-cta card">
                    <h3>Gostou? Coloque em prática no MacroWeek</h3>
                    <p>Meta semanal com compensação automática, base brasileira de alimentos e registro por texto, foto ou pelo Claude e ChatGPT. Grátis, sem cartão.</p>
                    <a :href="`${appUrl}/register`" class="btn primary">Criar minha conta grátis</a>
                    <p class="post-tools">Veja também: <a href="/calculadora-tmb-get">calculadora de TMB e GET</a> · <a href="/tabela-taco">Tabela TACO online</a></p>
                </aside>
            </article>

            <section v-if="related.length" class="related-section">
                <div class="container">
                    <h2>Continue lendo</h2>
                    <div class="blog-grid">
                        <article v-for="item in related" :key="item.slug" class="card post-card">
                            <a v-if="item.image" :href="`/blog/${item.slug}`" class="post-thumb" tabindex="-1" aria-hidden="true">
                                <img :src="mediaUrl(item.image, '480.webp')" :alt="item.image.alt" width="480" height="252" loading="lazy" decoding="async" />
                                <span class="ai-tag" :title="AI_IMAGE_NOTICE">IA</span>
                            </a>
                            <span class="post-cat">{{ categoryLabel(item.category) }}</span>
                            <h3><a :href="`/blog/${item.slug}`">{{ item.title }}</a></h3>
                            <p>{{ item.description }}</p>
                        </article>
                    </div>
                </div>
            </section>
        </main>

        <SiteFooter />
    </div>
</template>

<script setup>
import { computed } from 'vue'
import { createError, useFetch, useHead, useRoute, useRuntimeConfig, useSeoMeta } from '#imports'
import { AI_IMAGE_NOTICE, categoryLabel, formatDate, mediaUrl } from '~/utils/blog'
import { renderMarkdown } from '~/utils/markdown'

const route = useRoute()
const { public: { appUrl, siteUrl } } = useRuntimeConfig()
useLandingAnalytics()

const slug = String(route.params.slug)
const previewToken = typeof route.query.preview === 'string' ? route.query.preview : ''
const isPreview = Boolean(previewToken)

const { data, error } = isPreview
    ? await useFetch(`/api/blog/preview/${slug}`, { query: { token: previewToken }, key: `preview-${slug}` })
    : await useFetch(`/api/blog/post/${slug}`, { key: `post-${slug}` })

if (error.value || !data.value?.post) throw createError({ statusCode: 404, statusMessage: 'Artigo não encontrado', fatal: true })

const post = data.value.post
const related = data.value.related || []
const { html, toc } = renderMarkdown(post.bodyMarkdown)
const updated = computed(() => post.contentUpdatedAt && post.publishedAt && new Date(post.contentUpdatedAt) - new Date(post.publishedAt) > 24 * 3600 * 1000)

const url = `${siteUrl}/blog/${post.slug}`
const cover = post.image
    ? { og: `${siteUrl}${mediaUrl(post.image, 'og.jpg')}`, wide: `${siteUrl}${mediaUrl(post.image, '1200.webp')}`, alt: post.image.alt }
    : null
const shareImage = cover ? cover.og : `${siteUrl}/og-image.jpg`
const title = post.title.length <= 48 ? `${post.title} | MacroWeek` : post.title

const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'Article',
            headline: post.title,
            description: post.description,
            inLanguage: 'pt-BR',
            datePublished: post.publishedAt || post.createdAt,
            dateModified: post.contentUpdatedAt || post.publishedAt,
            mainEntityOfPage: { '@type': 'WebPage', '@id': url },
            image: cover ? [cover.og, cover.wide] : [`${siteUrl}/og-image.jpg`],
            keywords: (post.keywords || []).join(', '),
            wordCount: post.wordCount,
            articleSection: categoryLabel(post.category),
            author: { '@type': 'Organization', name: 'Equipe MacroWeek', url: siteUrl },
            publisher: { '@type': 'Organization', name: 'MacroWeek', url: siteUrl, logo: { '@type': 'ImageObject', url: `${siteUrl}/og-image.jpg` } },
        },
        {
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'MacroWeek', item: `${siteUrl}/` },
                { '@type': 'ListItem', position: 2, name: 'Blog', item: `${siteUrl}/blog` },
                { '@type': 'ListItem', position: 3, name: post.title, item: url },
            ],
        },
        ...(post.faq?.length
            ? [{ '@type': 'FAQPage', mainEntity: post.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }]
            : []),
    ],
}

useSeoMeta({
    title,
    description: post.description,
    robots: isPreview ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1',
    themeColor: '#0f172a',
    ogType: 'article',
    ogSiteName: 'MacroWeek',
    ogLocale: 'pt_BR',
    ogUrl: url,
    ogTitle: post.title,
    ogDescription: post.description,
    ogImage: shareImage,
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogImageAlt: cover?.alt,
    articlePublishedTime: post.publishedAt || undefined,
    articleModifiedTime: post.contentUpdatedAt || undefined,
    twitterCard: 'summary_large_image',
    twitterTitle: post.title,
    twitterDescription: post.description,
    twitterImage: shareImage,
})
useHead({
    htmlAttrs: { lang: 'pt-BR' },
    link: [{ rel: 'canonical', href: url }],
    script: [{ type: 'application/ld+json', innerHTML: JSON.stringify(jsonLd) }],
})
</script>

<style>
.preview-banner { background: #7c2d12; color: #fed7aa; text-align: center; padding: 0.6rem 1rem; font-size: 0.9rem; font-weight: 600; }
.post-container { max-width: 800px; padding-top: 3rem; padding-bottom: 3rem; }
.post-cover { margin: 0 0 2rem; }
.post-cover img { width: 100%; height: auto; aspect-ratio: 1200 / 630; object-fit: cover; border-radius: 16px; border: 1px solid var(--border); display: block; }
.post-cover figcaption { margin-top: 0.6rem; font-size: 0.8rem; color: var(--text-muted); }
.post-thumb { position: relative; display: block; margin: -0.4rem -0.4rem 0.4rem; border-radius: 14px; overflow: hidden; }
.post-thumb img { width: 100%; height: auto; aspect-ratio: 1200 / 630; object-fit: cover; display: block; }
.ai-tag { position: absolute; right: 0.5rem; bottom: 0.5rem; font-size: 0.65rem; font-weight: 700; letter-spacing: 0.05em; padding: 0.1rem 0.4rem; border-radius: 6px; background: rgba(11, 17, 32, 0.8); color: #cbd5e1; border: 1px solid rgba(255, 255, 255, 0.15); }
.post-header h1 { font-size: clamp(1.9rem, 4vw, 2.8rem); font-weight: 800; margin: 0.8rem 0 1rem; }
.post-lead { color: var(--text-muted); font-size: 1.15rem; }
.post-meta { color: var(--text-muted); font-size: 0.85rem; margin: 1rem 0 2rem; }
.toc { border: 1px solid var(--border); border-radius: 14px; background: var(--bg-card); padding: 1.1rem 1.4rem; margin-bottom: 2rem; }
.toc ol { margin: 0.6rem 0 0; padding-left: 1.2rem; display: flex; flex-direction: column; gap: 0.3rem; }
.toc a { color: var(--text-muted); font-size: 0.95rem; }
.toc a:hover { color: var(--primary); }
.prose { font-size: 1.08rem; color: #cbd5e1; }
.prose h2 { font-size: 1.7rem; margin: 2.6rem 0 0.9rem; color: var(--text-main); scroll-margin-top: 90px; }
.prose h3 { font-size: 1.25rem; margin: 1.8rem 0 0.7rem; color: var(--text-main); scroll-margin-top: 90px; }
.prose p { margin: 0 0 1.1rem; }
.prose strong { color: var(--text-main); }
.prose a { color: var(--primary); text-decoration: underline; text-underline-offset: 3px; }
.prose ul, .prose ol { padding-left: 1.4rem; margin: 0 0 1.2rem; display: flex; flex-direction: column; gap: 0.45rem; }
.prose blockquote { margin: 1.5rem 0; padding: 0.4rem 1.1rem; border-left: 3px solid var(--primary); color: var(--text-muted); font-style: italic; }
.prose table { width: 100%; border-collapse: collapse; margin: 1.4rem 0; font-size: 0.97rem; display: block; overflow-x: auto; }
.prose th, .prose td { text-align: left; padding: 0.65rem 0.9rem; border-bottom: 1px solid var(--border); }
.prose th { color: var(--text-main); font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.04em; }
.prose code { background: rgba(255, 255, 255, 0.08); padding: 0.1rem 0.4rem; border-radius: 6px; font-size: 0.9em; }
.prose pre { background: #0b1120; border: 1px solid var(--border); border-radius: 12px; padding: 1rem; overflow-x: auto; }
.prose hr { border: 0; border-top: 1px solid var(--border); margin: 2rem 0; }
.post-faq { margin-top: 3rem; }
.post-faq h2 { font-size: 1.6rem; margin-bottom: 1rem; }
.post-cta { margin-top: 3rem; background: linear-gradient(145deg, var(--bg-card), #1c2a1f); }
.post-cta:hover { transform: none; border-color: var(--border); }
.post-cta h3 { margin-bottom: 0.5rem; }
.post-cta p { margin-bottom: 1.1rem; }
.post-tools { margin: 1.1rem 0 0 !important; font-size: 0.9rem; }
.post-tools a { color: var(--primary); text-decoration: underline; }
.related-section { padding: 1rem 0 5rem; }
.related-section h2 { font-size: 1.6rem; margin-bottom: 1.2rem; }
.related-section .blog-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5rem; }
.related-section .post-card { display: flex; flex-direction: column; gap: 0.6rem; }
.related-section .post-card h3 { font-size: 1.1rem; }
.related-section .post-card p { color: var(--text-muted); font-size: 0.92rem; }
.related-section .post-card a:hover { color: var(--primary); }
.post-cat { align-self: flex-start; display: inline-block; font-size: 0.75rem; color: var(--success); background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.15rem 0.6rem; border-radius: 99px; }
@media (max-width: 900px) { .related-section .blog-grid { grid-template-columns: 1fr; } }
</style>
