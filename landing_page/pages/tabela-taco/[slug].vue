<template>
    <div class="landing-page taco-page">
        <SiteHeader />

        <main>
            <section class="taco-hero">
                <div class="container">
                    <nav class="breadcrumb" aria-label="Breadcrumb">
                        <a href="/">MacroWeek</a> <span>/</span> <a href="/tabela-taco">Tabela TACO</a> <span>/</span> <span>{{ food.name }}</span>
                    </nav>
                    <h1>{{ food.name }}: calorias e tabela nutricional</h1>
                    <p class="taco-lead">
                        <strong>100 g de {{ lowerFirst(food.name) }}</strong> têm <strong>{{ fmt(food.kcal, 0) }} kcal</strong>,
                        {{ fmt(food.p) }} g de proteína, {{ fmt(food.c) }} g de carboidratos e {{ fmt(food.f) }} g de gorduras,
                        segundo a Tabela TACO.
                    </p>
                    <p class="food-cat">{{ category }}</p>
                </div>
            </section>

            <section class="taco-section">
                <div class="container food-grid">
                    <div class="food-main">
                        <div class="food-cards">
                            <div class="food-card kcal"><span>Calorias</span><strong>{{ fmt(food.kcal, 0) }}</strong><small>kcal / 100 g</small></div>
                            <div class="food-card"><span>Proteína</span><strong>{{ fmt(food.p) }}</strong><small>g / 100 g</small></div>
                            <div class="food-card"><span>Carboidrato</span><strong>{{ fmt(food.c) }}</strong><small>g / 100 g</small></div>
                            <div class="food-card"><span>Gordura</span><strong>{{ fmt(food.f) }}</strong><small>g / 100 g</small></div>
                        </div>

                        <div v-if="split" class="split-bar" role="img" :aria-label="`Calorias: ${split.p}% proteína, ${split.c}% carboidrato, ${split.f}% gordura`">
                            <span class="sp p" :style="{ width: split.p + '%' }"></span>
                            <span class="sp c" :style="{ width: split.c + '%' }"></span>
                            <span class="sp f" :style="{ width: split.f + '%' }"></span>
                        </div>
                        <p v-if="split" class="split-legend">
                            <span><i class="dot p"></i> Proteína {{ split.p }}%</span>
                            <span><i class="dot c"></i> Carboidrato {{ split.c }}%</span>
                            <span><i class="dot f"></i> Gordura {{ split.f }}%</span>
                            <em>do total de calorias</em>
                        </p>

                        <h2>Calorias e macros por porção</h2>
                        <div class="table-wrap">
                            <table class="plain-table">
                                <thead>
                                    <tr><th scope="col">Porção</th><th scope="col" class="num">kcal</th><th scope="col" class="num">Proteína</th><th scope="col" class="num">Carboidrato</th><th scope="col" class="num">Gordura</th></tr>
                                </thead>
                                <tbody>
                                    <tr v-for="g in PORTIONS" :key="g">
                                        <th scope="row">{{ g }} g</th>
                                        <td class="num kcal">{{ fmt(perPortion(food.kcal, g), 0) }}</td>
                                        <td class="num">{{ fmt(perPortion(food.p, g)) }} g</td>
                                        <td class="num">{{ fmt(perPortion(food.c, g)) }} g</td>
                                        <td class="num">{{ fmt(perPortion(food.f, g)) }} g</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>

                        <h2>Tabela nutricional completa (por 100 g)</h2>
                        <div class="table-wrap">
                            <table class="plain-table">
                                <tbody>
                                    <tr v-for="row in nutrients" :key="row.label">
                                        <th scope="row">{{ row.label }}</th>
                                        <td class="num">{{ fmt(row.value, row.digits ?? 1) }} {{ row.unit }}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                        <p class="muted">Valores médios da TACO 4ª edição (NEPA/UNICAMP). Podem variar entre marcas e modos de preparo.</p>

                        <h2>Perguntas frequentes</h2>
                        <div class="faq-list">
                            <details v-for="item in faqs" :key="item.q" class="faq-item">
                                <summary>{{ item.q }}</summary>
                                <p>{{ item.a }}</p>
                            </details>
                        </div>
                    </div>

                    <aside class="food-side">
                        <div class="card cta-card">
                            <h3>Registre {{ lowerFirst(food.name) }} em segundos</h3>
                            <p>No MacroWeek a base TACO já vem pronta. Some as calorias do dia e veja o saldo da semana.</p>
                            <a :href="`${appUrl}/register`" class="btn primary full">Começar grátis</a>
                        </div>

                        <div v-if="related.length" class="card related">
                            <h3>Outros preparos e variações</h3>
                            <ul>
                                <li v-for="item in related" :key="item.id">
                                    <a :href="`/tabela-taco/${item.slug}`">{{ item.name }}</a>
                                    <span>{{ fmt(item.kcal, 0) }} kcal</span>
                                </li>
                            </ul>
                        </div>

                        <div class="card related">
                            <h3>Mais em {{ category }}</h3>
                            <ul>
                                <li v-for="item in sameCategory" :key="item.id">
                                    <a :href="`/tabela-taco/${item.slug}`">{{ item.name }}</a>
                                    <span>{{ fmt(item.kcal, 0) }} kcal</span>
                                </li>
                            </ul>
                            <a href="/tabela-taco" class="more">Ver a tabela completa →</a>
                        </div>
                    </aside>
                </div>
            </section>
        </main>

        <SiteFooter />
    </div>
</template>

<script setup>
import { computed } from 'vue'
import { createError, useHead, useRoute, useRuntimeConfig, useSeoMeta } from '#imports'
import { categoryOf, fmt, foodBySlug, foods, lowerFirst, macroSplit, perPortion } from '~/utils/taco'

const PORTIONS = [30, 50, 100, 150, 200]

const { public: { appUrl, siteUrl } } = useRuntimeConfig()
useLandingAnalytics()

const food = foodBySlug(useRoute().params.slug)
if (!food) throw createError({ statusCode: 404, statusMessage: 'Alimento não encontrado', fatal: true })

const category = categoryOf(food)
const split = macroSplit(food)
const lc = lowerFirst(food.name)

const nutrients = [
    { label: 'Energia', value: food.kcal, unit: 'kcal', digits: 0 },
    { label: 'Proteína', value: food.p, unit: 'g' },
    { label: 'Carboidrato', value: food.c, unit: 'g' },
    { label: 'Gordura (lipídeos)', value: food.f, unit: 'g' },
    { label: 'Fibra alimentar', value: food.fiber, unit: 'g' },
    { label: 'Colesterol', value: food.chol, unit: 'mg', digits: 0 },
    { label: 'Sódio', value: food.na, unit: 'mg', digits: 0 },
    { label: 'Potássio', value: food.k, unit: 'mg', digits: 0 },
    { label: 'Cálcio', value: food.ca, unit: 'mg', digits: 0 },
    { label: 'Magnésio', value: food.mg, unit: 'mg', digits: 0 },
    { label: 'Ferro', value: food.fe, unit: 'mg' },
    { label: 'Zinco', value: food.zn, unit: 'mg' },
    { label: 'Vitamina C', value: food.vc, unit: 'mg' },
].filter((row) => row.value != null)

const related = computed(() => foods.filter((item) => item.base === food.base && item.id !== food.id).slice(0, 12))
const sameCategory = computed(() => {
    const peers = foods.filter((item) => item.cat === food.cat && item.id !== food.id)
    const start = peers.findIndex((item) => item.id > food.id)
    return [...peers.slice(Math.max(start, 0)), ...peers].slice(0, 8)
})

const faqs = [
    { q: `Quantas calorias tem ${lc}?`, a: `Segundo a Tabela TACO, 100 g de ${lc} têm ${fmt(food.kcal, 0)} kcal. Em 50 g são ${fmt(perPortion(food.kcal, 50), 0)} kcal, em 150 g são ${fmt(perPortion(food.kcal, 150), 0)} kcal e em 200 g são ${fmt(perPortion(food.kcal, 200), 0)} kcal.` },
    { q: `Quais são os macros de ${lc}?`, a: `Em 100 g há ${fmt(food.p)} g de proteína, ${fmt(food.c)} g de carboidratos e ${fmt(food.f)} g de gorduras.${split ? ` As calorias vêm ${split.p}% de proteína, ${split.c}% de carboidrato e ${split.f}% de gordura.` : ''}` },
    { q: 'De onde vêm esses valores?', a: 'Da Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição revisada e ampliada, do NEPA/Unicamp. São médias de análises de laboratório e podem variar entre marcas e modos de preparo.' },
    { q: 'Como contar esse alimento no meu diário?', a: 'Pese a porção no mesmo estado do nome (cru, cozido, grelhado etc.) e multiplique os valores por 100 g pela quantidade em gramas dividida por 100. No MacroWeek a conta é feita por você.' },
]

const url = `${siteUrl}/tabela-taco/${food.slug}`
const shortTitle = `${food.name}: calorias e macros (TACO)`
const title = shortTitle.length <= 48 ? `${shortTitle} | MacroWeek` : shortTitle.length <= 60 ? shortTitle : `${food.name}: calorias e macros`
const description = `100 g de ${lc} têm ${fmt(food.kcal, 0)} kcal, ${fmt(food.p)} g de proteína, ${fmt(food.c)} g de carboidratos e ${fmt(food.f)} g de gorduras. Tabela nutricional completa da TACO.`

const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'MacroWeek', item: `${siteUrl}/` },
                { '@type': 'ListItem', position: 2, name: 'Tabela TACO', item: `${siteUrl}/tabela-taco` },
                { '@type': 'ListItem', position: 3, name: food.name, item: url },
            ],
        },
        {
            '@type': 'FAQPage',
            mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
        },
    ],
}

useSeoMeta({
    title,
    description,
    robots: 'index, follow, max-image-preview:large, max-snippet:-1',
    themeColor: '#0f172a',
    ogType: 'article',
    ogSiteName: 'MacroWeek',
    ogLocale: 'pt_BR',
    ogUrl: url,
    ogTitle: title,
    ogDescription: description,
    ogImage: `${siteUrl}/og-image.jpg`,
    ogImageWidth: 1200,
    ogImageHeight: 630,
    twitterCard: 'summary_large_image',
    twitterTitle: title,
    twitterDescription: description,
    twitterImage: `${siteUrl}/og-image.jpg`,
})
useHead({
    htmlAttrs: { lang: 'pt-BR' },
    link: [{ rel: 'canonical', href: url }],
    script: [{ type: 'application/ld+json', innerHTML: JSON.stringify(jsonLd) }],
})
</script>

<style>
.food-cat { margin-top: 0.8rem; display: inline-block; font-size: 0.8rem; color: var(--success); background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.2rem 0.7rem; border-radius: 99px; }
.food-grid { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 2.5rem; align-items: start; }
.food-main h2 { font-size: 1.5rem; margin: 2.4rem 0 0.9rem; }
.food-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.8rem; margin-bottom: 1.2rem; }
.food-card { display: flex; flex-direction: column; padding: 1rem; border-radius: 14px; background: var(--bg-card); border: 1px solid var(--border); }
.food-card span { font-size: 0.78rem; color: var(--text-muted); }
.food-card strong { font-size: 1.9rem; line-height: 1.2; }
.food-card small { font-size: 0.75rem; color: var(--text-muted); }
.food-card.kcal { background: rgba(245, 158, 11, 0.1); border-color: rgba(245, 158, 11, 0.4); }
.food-card.kcal strong { color: var(--primary); }
.split-bar { display: flex; height: 10px; border-radius: 99px; overflow: hidden; background: var(--border); }
.sp.p, .dot.p { background: #60a5fa; }
.sp.c, .dot.c { background: var(--primary); }
.sp.f, .dot.f { background: #f472b6; }
.split-legend { display: flex; flex-wrap: wrap; gap: 0.4rem 1.2rem; margin-top: 0.6rem; font-size: 0.82rem; color: var(--text-muted); }
.split-legend .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 0.3rem; }
.split-legend em { font-style: normal; opacity: 0.8; }
.plain-table { width: 100%; border-collapse: collapse; font-size: 0.97rem; }
.plain-table th, .plain-table td { padding: 0.7rem 0.9rem; border-bottom: 1px solid var(--border); text-align: left; font-weight: 500; }
.plain-table thead th { font-size: 0.78rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; }
.plain-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.plain-table .kcal { color: var(--primary); font-weight: 700; }
.food-main .muted { margin-top: 0.8rem; font-size: 0.82rem; color: var(--text-muted); }
.food-main .faq-list { margin-top: 0.8rem; }
.food-side { display: flex; flex-direction: column; gap: 1.2rem; position: sticky; top: 90px; }
.food-side .card:hover { transform: none; border-color: var(--border); }
.cta-card { background: linear-gradient(145deg, var(--bg-card), #1c2a1f); }
.cta-card h3 { margin-bottom: 0.5rem; }
.cta-card p { margin-bottom: 1.1rem; }
.related ul { list-style: none; padding: 0; margin: 0.8rem 0 0; display: flex; flex-direction: column; gap: 0.1rem; }
.related li { display: flex; justify-content: space-between; gap: 0.8rem; padding: 0.45rem 0; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
.related li a { color: var(--text-main); }
.related li a:hover { color: var(--primary); text-decoration: underline; }
.related li span { color: var(--text-muted); white-space: nowrap; font-size: 0.82rem; }
.related .more { display: inline-block; margin-top: 0.8rem; color: var(--primary); font-weight: 600; font-size: 0.9rem; }
@media (max-width: 960px) {
    .food-grid { grid-template-columns: 1fr; }
    .food-side { position: static; }
}
@media (max-width: 560px) {
    .food-cards { grid-template-columns: repeat(2, 1fr); }
}
</style>
