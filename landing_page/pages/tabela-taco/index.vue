<template>
    <div class="landing-page taco-page">
        <SiteHeader />

        <main>
            <section class="taco-hero">
                <div class="container">
                    <nav class="breadcrumb" aria-label="Breadcrumb">
                        <a href="/">MacroWeek</a> <span>/</span> <span>Tabela TACO</span>
                    </nav>
                    <h1>Tabela TACO online: calorias e macros de {{ foods.length }} alimentos</h1>
                    <p class="taco-lead">
                        Consulte a <strong>Tabela Brasileira de Composição de Alimentos (TACO)</strong>: calorias, proteínas,
                        carboidratos e gorduras de arroz, feijão, frutas, carnes, pães e mais, com valores por 100 g.
                        Busque pelo nome ou filtre por categoria. Grátis e sem cadastro.
                    </p>
                </div>
            </section>

            <section class="taco-section">
                <div class="container">
                    <div class="taco-controls">
                        <label class="grow">Buscar alimento
                            <input v-model="query" type="search" placeholder="ex.: arroz, frango, banana" autocomplete="off" />
                        </label>
                        <label>Categoria
                            <select v-model="category">
                                <option :value="-1">Todas ({{ foods.length }})</option>
                                <option v-for="(name, i) in categories" :key="name" :value="i">{{ name }} ({{ counts[i] }})</option>
                            </select>
                        </label>
                        <label>Ordenar por
                            <select v-model="sort">
                                <option value="name">Nome (A–Z)</option>
                                <option value="kcal-asc">Menos calorias</option>
                                <option value="kcal-desc">Mais calorias</option>
                                <option value="p-desc">Mais proteína</option>
                                <option value="c-asc">Menos carboidrato</option>
                                <option value="f-asc">Menos gordura</option>
                            </select>
                        </label>
                    </div>
                    <p class="taco-count" aria-live="polite">{{ list.length }} alimento{{ list.length === 1 ? '' : 's' }} · valores por 100 g</p>

                    <div class="table-wrap taco-table-wrap">
                        <table class="taco-table">
                            <thead>
                                <tr>
                                    <th scope="col">Alimento</th>
                                    <th scope="col" class="num">kcal</th>
                                    <th scope="col" class="num">Proteína (g)</th>
                                    <th scope="col" class="num">Carboidrato (g)</th>
                                    <th scope="col" class="num">Gordura (g)</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr v-for="food in list" :key="food.id">
                                    <th scope="row">
                                        <a :href="`/tabela-taco/${food.slug}`">{{ food.name }}</a>
                                        <span class="cat">{{ categoryOf(food) }}</span>
                                    </th>
                                    <td class="num kcal">{{ fmt(food.kcal, 0) }}</td>
                                    <td class="num">{{ fmt(food.p) }}</td>
                                    <td class="num">{{ fmt(food.c) }}</td>
                                    <td class="num">{{ fmt(food.f) }}</td>
                                </tr>
                                <tr v-if="!list.length"><td colspan="5" class="empty">Nenhum alimento encontrado. Tente outro nome.</td></tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>

            <section class="taco-section alt-bg">
                <div class="container article">
                    <h2>O que é a Tabela TACO?</h2>
                    <p>
                        A <strong>TACO</strong> (Tabela Brasileira de Composição de Alimentos) é a referência oficial no país
                        para saber o que há nos alimentos que o brasileiro realmente come. Foi elaborada pelo NEPA
                        (Núcleo de Estudos e Pesquisas em Alimentação) da Unicamp, a partir de análises laboratoriais de
                        alimentos consumidos no Brasil. A 4ª edição, revisada e ampliada, traz {{ total }} alimentos
                        com energia, macronutrientes, fibras, minerais e vitaminas.
                    </p>

                    <h2>Como ler a tabela</h2>
                    <ul>
                        <li>Todos os valores são para <strong>100 g do alimento</strong>, no estado indicado (cru, cozido, grelhado, assado etc.). Arroz cozido e arroz cru têm valores muito diferentes porque o cozido absorve água.</li>
                        <li><strong>kcal</strong> é a energia do alimento. Proteínas e carboidratos rendem cerca de 4 kcal por grama e as gorduras, 9 kcal por grama.</li>
                        <li>Para saber quanto uma porção tem, multiplique pelos gramas e divida por 100. Em cada página de alimento já calculamos porções de 30 g a 200 g.</li>
                        <li>Os valores são médias de amostras e variam entre marcas, safras e modos de preparo. Use como referência, não como medida exata.</li>
                    </ul>

                    <h2>Fonte dos dados</h2>
                    <p>
                        Os valores reproduzem a TACO 4ª edição revisada e ampliada (NEPA/UNICAMP, 2011). Alimentos sem valor
                        de energia ou de algum macronutriente na publicação original ("NA" ou traços) ficam fora da lista.
                        O acesso estruturado aos dados vem do projeto aberto
                        <a href="https://github.com/brolesi/taco" rel="noopener">brolesi/taco</a> (licença MIT).
                    </p>

                    <h2>Perguntas frequentes</h2>
                    <div class="faq-list">
                        <details v-for="item in faqs" :key="item.q" class="faq-item">
                            <summary>{{ item.q }}</summary>
                            <p>{{ item.a }}</p>
                        </details>
                    </div>
                </div>
            </section>
        </main>

        <SiteFooter>
            <div class="final-card">
                <h2>Registre o que você come sem digitar tudo.</h2>
                <p>No MacroWeek a base TACO já vem pronta, e o saldo semanal ajusta sua meta.</p>
                <a :href="`${appUrl}/register`" class="btn primary huge">Criar minha conta grátis</a>
            </div>
        </SiteFooter>
    </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useHead, useRuntimeConfig, useSeoMeta } from '#imports'
import { categories, categoryOf, fmt, foods, normalize } from '~/utils/taco'

const { public: { appUrl, siteUrl } } = useRuntimeConfig()
useLandingAnalytics()

const query = ref('')
const category = ref(-1)
const sort = ref('name')
const total = foods.length

const counts = categories.map((_, i) => foods.filter((food) => food.cat === i).length)
const indexed = foods.map((food) => ({ food, text: normalize(`${food.name} ${categories[food.cat]}`) }))

const sorters = {
    name: (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
    'kcal-asc': (a, b) => a.kcal - b.kcal,
    'kcal-desc': (a, b) => b.kcal - a.kcal,
    'p-desc': (a, b) => b.p - a.p,
    'c-asc': (a, b) => a.c - b.c,
    'f-asc': (a, b) => a.f - b.f,
}

const list = computed(() => {
    const terms = normalize(query.value).split(/\s+/).filter(Boolean)
    const rows = indexed
        .filter((row) => (category.value < 0 || row.food.cat === category.value) && terms.every((term) => row.text.includes(term)))
        .map((row) => row.food)
    // A ordem original já é por categoria; só ordenamos quando o usuário escolhe.
    return rows.sort(sorters[sort.value])
})

const faqs = [
    { q: 'O que significa 100 g de alimento na tabela TACO?', a: 'Todos os valores da TACO são calculados para 100 g da parte comestível do alimento, no estado indicado no nome, como cru, cozido ou grelhado. Para outra porção, multiplique pelos gramas e divida por 100.' },
    { q: 'A tabela TACO é confiável?', a: 'Sim. É a tabela oficial brasileira de composição de alimentos, produzida pelo NEPA/Unicamp com análises de laboratório. Os valores são médias e podem variar entre marcas e modos de preparo.' },
    { q: 'Por que arroz cozido tem menos calorias que arroz cru?', a: 'Porque o arroz cozido absorve água, e a água não tem calorias. Em 100 g de arroz cozido há menos arroz do que em 100 g de arroz cru. Por isso é importante registrar o alimento no mesmo estado em que foi pesado.' },
    { q: 'Posso usar a TACO para contar calorias e macros?', a: 'Pode. Procure o alimento, veja os valores por 100 g e ajuste pela quantidade que você comeu. No MacroWeek a base TACO já vem integrada ao diário, e o app soma tudo e mostra o saldo da semana.' },
    { q: 'Os alimentos industrializados estão na TACO?', a: 'Poucos. A TACO traz principalmente alimentos in natura e preparações comuns. Para produtos de marca, use o rótulo nutricional ou o código de barras, que o MacroWeek lê para você.' },
]

const url = `${siteUrl}/tabela-taco`
const title = `Tabela TACO online: calorias e macros de ${total} alimentos | MacroWeek`
const description = `Consulte a Tabela TACO completa: calorias, proteínas, carboidratos e gorduras de ${total} alimentos brasileiros por 100 g. Busque e filtre por categoria. Grátis.`

const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'Dataset',
            name: 'Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição',
            description,
            url,
            inLanguage: 'pt-BR',
            creator: { '@type': 'Organization', name: 'NEPA/UNICAMP' },
            publisher: { '@type': 'Organization', name: 'MacroWeek', url: siteUrl },
            variableMeasured: ['Energia (kcal)', 'Proteína (g)', 'Carboidrato (g)', 'Lipídeos (g)'],
        },
        {
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'MacroWeek', item: `${siteUrl}/` },
                { '@type': 'ListItem', position: 2, name: 'Tabela TACO', item: url },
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
    ogType: 'website',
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
.taco-hero { padding: 4rem 0 1.5rem; }
.taco-hero h1 { font-size: clamp(2rem, 4vw, 2.9rem); font-weight: 800; margin-bottom: 1rem; max-width: 880px; }
.taco-lead { color: var(--text-muted); font-size: 1.12rem; max-width: 760px; }
.taco-lead strong { color: var(--text-main); }
.taco-section { padding: 1.5rem 0 4.5rem; }
.taco-section.alt-bg { background: var(--bg-alt); border-top: 1px solid rgba(255, 255, 255, 0.04); padding-top: 4rem; }
.taco-controls { display: flex; flex-wrap: wrap; gap: 1rem; margin-bottom: 0.8rem; }
.taco-controls label { display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.85rem; font-weight: 600; min-width: 200px; }
.taco-controls .grow { flex: 1 1 280px; }
.taco-controls input, .taco-controls select {
    width: 100%; padding: 0.7rem 0.8rem; border-radius: 10px; border: 1px solid var(--border);
    background: var(--bg); color: var(--text-main); font: inherit; font-weight: 500; color-scheme: dark;
}
.taco-controls select option { background: #0b1120; color: #f8fafc; }
.taco-controls input:focus, .taco-controls select:focus { outline: 2px solid var(--primary); outline-offset: 1px; }
.taco-count { color: var(--text-muted); font-size: 0.85rem; margin-bottom: 0.8rem; }
.taco-table-wrap { max-height: 70vh; overflow: auto; border: 1px solid var(--border); border-radius: 14px; }
.taco-table { width: 100%; border-collapse: collapse; font-size: 0.95rem; }
.taco-table thead th {
    position: sticky; top: 0; background: #111a2e; text-align: left; padding: 0.8rem 1rem;
    font-size: 0.8rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; z-index: 1;
}
.taco-table tbody th, .taco-table td { padding: 0.7rem 1rem; border-top: 1px solid var(--border); text-align: left; font-weight: 500; }
.taco-table tbody tr:hover { background: rgba(255, 255, 255, 0.03); }
.taco-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.taco-table .kcal { color: var(--primary); font-weight: 700; }
.taco-table a { color: var(--text-main); font-weight: 600; }
.taco-table a:hover { color: var(--primary); text-decoration: underline; }
.taco-table .cat { display: block; font-size: 0.75rem; color: var(--text-muted); font-weight: 400; }
.taco-table .empty { text-align: center; color: var(--text-muted); padding: 2rem; }
</style>
