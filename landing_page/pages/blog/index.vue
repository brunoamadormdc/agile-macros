<template>
    <div class="landing-page blog-page">
        <SiteHeader />

        <main>
            <section class="blog-hero">
                <div class="container">
                    <nav class="breadcrumb" aria-label="Breadcrumb">
                        <a href="/">MacroWeek</a> <span>/</span> <span>Blog</span>
                    </nav>
                    <h1>Blog do MacroWeek</h1>
                    <p class="blog-lead">
                        Calorias, macros e metas semanais, sem culpa. Guias práticos para quem quer comer melhor e manter a
                        constância, com números da Tabela TACO.
                    </p>
                </div>
            </section>

            <section class="blog-list-section">
                <div class="container">
                    <div v-if="posts.length" class="blog-grid">
                        <article v-for="post in posts" :key="post.slug" class="card post-card">
                            <a v-if="post.image" :href="`/blog/${post.slug}`" class="post-thumb" tabindex="-1" aria-hidden="true">
                                <img :src="mediaUrl(post.image, '480.webp')" :alt="post.image.alt" width="480" height="252" loading="lazy" decoding="async" />
                                <span class="ai-tag" :title="AI_IMAGE_NOTICE">IA</span>
                            </a>
                            <span class="post-cat">{{ label(post.category) }}</span>
                            <h2><a :href="`/blog/${post.slug}`">{{ post.title }}</a></h2>
                            <p>{{ post.description }}</p>
                            <div class="post-meta">
                                <time :datetime="post.publishedAt">{{ date(post.publishedAt) }}</time>
                                <span>· {{ post.readingMinutes }} min de leitura</span>
                            </div>
                        </article>
                    </div>
                    <div v-else class="blog-empty card">
                        <h2>Os primeiros artigos chegam em breve.</h2>
                        <p>Enquanto isso, use a <a href="/calculadora-tmb-get">calculadora de TMB e GET</a> ou consulte a <a href="/tabela-taco">Tabela TACO online</a>.</p>
                    </div>
                </div>
            </section>
        </main>

        <SiteFooter>
            <div class="final-card">
                <h2>Coloque a teoria em prática na semana.</h2>
                <p>Registre por texto, foto ou pelo Claude e ChatGPT e acompanhe o saldo semanal.</p>
                <a :href="`${appUrl}/register`" class="btn primary huge">Criar minha conta grátis</a>
            </div>
        </SiteFooter>
    </div>
</template>

<script setup>
import { computed } from 'vue'
import { useFetch, useHead, useRuntimeConfig, useSeoMeta } from '#imports'
import { AI_IMAGE_NOTICE, categoryLabel as label, formatDate as date, mediaUrl } from '~/utils/blog'

const { public: { appUrl, siteUrl } } = useRuntimeConfig()
useLandingAnalytics()

const { data } = await useFetch('/api/blog/posts', { query: { limit: 60 } })
const posts = computed(() => data.value?.posts || [])

const url = `${siteUrl}/blog`
const title = 'Blog MacroWeek: calorias, macros e meta semanal'
const description = 'Guias práticos sobre calorias, macros, TMB, déficit calórico e planejamento semanal, com números da Tabela TACO e sem promessas milagrosas.'

useSeoMeta({
    title,
    description,
    robots: 'index, follow, max-image-preview:large',
    themeColor: '#0f172a',
    ogType: 'website',
    ogSiteName: 'MacroWeek',
    ogLocale: 'pt_BR',
    ogUrl: url,
    ogTitle: title,
    ogDescription: description,
    ogImage: `${siteUrl}/og-image.jpg`,
    twitterCard: 'summary_large_image',
})
useHead({
    htmlAttrs: { lang: 'pt-BR' },
    link: [
        { rel: 'canonical', href: url },
        { rel: 'alternate', type: 'application/rss+xml', title: 'Blog do MacroWeek', href: `${siteUrl}/feed.xml` },
    ],
    script: [
        {
            type: 'application/ld+json',
            innerHTML: JSON.stringify({
                '@context': 'https://schema.org',
                '@graph': [
                    { '@type': 'Blog', name: 'Blog do MacroWeek', url, inLanguage: 'pt-BR', publisher: { '@type': 'Organization', name: 'MacroWeek', url: siteUrl } },
                    {
                        '@type': 'BreadcrumbList',
                        itemListElement: [
                            { '@type': 'ListItem', position: 1, name: 'MacroWeek', item: `${siteUrl}/` },
                            { '@type': 'ListItem', position: 2, name: 'Blog', item: url },
                        ],
                    },
                ],
            }),
        },
    ],
})
</script>

<style>
.blog-hero { padding: 4rem 0 2rem; }
.blog-hero h1 { font-size: clamp(2rem, 4vw, 3rem); font-weight: 800; margin-bottom: 1rem; }
.blog-lead { color: var(--text-muted); font-size: 1.12rem; max-width: 720px; }
.blog-list-section { padding: 1.5rem 0 5rem; }
.blog-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5rem; }
.post-card { display: flex; flex-direction: column; gap: 0.7rem; }
.post-thumb { position: relative; display: block; margin: -0.4rem -0.4rem 0.4rem; border-radius: 14px; overflow: hidden; }
.post-thumb img { width: 100%; height: auto; aspect-ratio: 1200 / 630; object-fit: cover; display: block; }
.ai-tag { position: absolute; right: 0.5rem; bottom: 0.5rem; font-size: 0.65rem; font-weight: 700; letter-spacing: 0.05em; padding: 0.1rem 0.4rem; border-radius: 6px; background: rgba(11, 17, 32, 0.8); color: #cbd5e1; border: 1px solid rgba(255, 255, 255, 0.15); }
.post-card h2 { font-size: 1.25rem; line-height: 1.3; }
.post-card h2 a:hover { color: var(--primary); }
.post-card p { color: var(--text-muted); font-size: 0.95rem; flex: 1; }
.post-cat { align-self: flex-start; font-size: 0.75rem; color: var(--success); background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.15rem 0.6rem; border-radius: 99px; }
.post-meta { font-size: 0.82rem; color: var(--text-muted); display: flex; gap: 0.4rem; }
.blog-empty { max-width: 640px; }
.blog-empty h2 { font-size: 1.3rem; margin-bottom: 0.6rem; }
.blog-empty p { color: var(--text-muted); }
.blog-empty a { color: var(--primary); text-decoration: underline; }
@media (max-width: 960px) { .blog-grid { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 600px) { .blog-grid { grid-template-columns: 1fr; } }
</style>
