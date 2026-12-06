<template>
    <div class="landing-page calc-page">
        <SiteHeader />

        <main>
            <section class="calc-hero">
                <div class="container">
                    <nav class="breadcrumb" aria-label="Breadcrumb">
                        <a href="/">MacroWeek</a> <span>/</span> <span>Calculadora de TMB e GET</span>
                    </nav>
                    <h1>Calculadora de TMB e GET</h1>
                    <p class="calc-lead">
                        Descubra quantas calorias seu corpo gasta por dia (<strong>TMB</strong> e <strong>GET</strong>) e uma
                        meta de calorias e macros para <strong>perder peso, manter ou ganhar massa</strong>. Grátis, sem cadastro.
                    </p>
                </div>
            </section>

            <section class="calc-section">
                <div class="container calc-grid">
                    <form class="calc-form card" @submit.prevent>
                        <h2>Seus dados</h2>

                        <fieldset class="seg">
                            <legend>Sexo</legend>
                            <label><input v-model="form.gender" type="radio" value="male" /> Masculino</label>
                            <label><input v-model="form.gender" type="radio" value="female" /> Feminino</label>
                        </fieldset>

                        <div class="row3">
                            <label>Idade
                                <input v-model.number="form.age" type="number" inputmode="numeric" min="18" max="100" />
                                <small>anos</small>
                            </label>
                            <label>Peso
                                <input v-model.number="form.weight" type="number" inputmode="decimal" min="30" max="300" step="0.1" />
                                <small>kg</small>
                            </label>
                            <label>Altura
                                <input v-model.number="form.height" type="number" inputmode="numeric" min="120" max="230" />
                                <small>cm</small>
                            </label>
                        </div>

                        <label>Nível de atividade
                            <select v-model.number="form.activity">
                                <option v-for="level in ACTIVITY_LEVELS" :key="level.value" :value="level.value">
                                    {{ level.label }} (×{{ level.value }}): {{ level.hint }}
                                </option>
                            </select>
                        </label>

                        <label>Objetivo
                            <select v-model="form.goal">
                                <option v-for="(goal, key) in GOALS" :key="key" :value="key">{{ goal.label }}</option>
                            </select>
                        </label>

                        <label>Tipo de dieta
                            <select v-model="form.diet">
                                <option v-for="(item, key) in DIETS" :key="key" :value="key">{{ item.label }}: {{ item.hint }}</option>
                            </select>
                        </label>

                        <label v-if="paces.length">Ritmo
                            <select v-model="form.pace">
                                <option v-for="pace in paces" :key="pace.value" :value="pace.value">{{ pace.label }}: {{ pace.hint }}</option>
                            </select>
                        </label>

                        <label>Gordura corporal (opcional)
                            <input v-model.number="form.bodyFat" type="number" inputmode="decimal" min="3" max="60" step="0.5" placeholder="ex.: 18" />
                            <small>% — com ela usamos Katch-McArdle, mais fiel para quem treina</small>
                        </label>
                    </form>

                    <div class="calc-result card" aria-live="polite">
                        <h2>Seu resultado</h2>
                        <p v-if="underage" class="warn">
                            Esta calculadora é para maiores de 18 anos. Para crianças e adolescentes, a necessidade de
                            calorias deve ser definida por pediatra ou nutricionista.
                        </p>
                        <p v-else-if="!plan" class="muted">Preencha idade, peso e altura para ver o resultado.</p>
                        <template v-else>
                            <div class="stats">
                                <div class="stat">
                                    <span class="stat-label">TMB (taxa metabólica basal)</span>
                                    <strong>{{ fmt(plan.bmr) }} <small>kcal/dia</small></strong>
                                </div>
                                <div class="stat">
                                    <span class="stat-label">GET (gasto energético total)</span>
                                    <strong>{{ fmt(plan.maintenance) }} <small>kcal/dia</small></strong>
                                </div>
                                <div class="stat highlight">
                                    <span class="stat-label">Meta diária para {{ goalLabel }}</span>
                                    <strong>{{ fmt(plan.target) }} <small>kcal/dia</small></strong>
                                    <span v-if="plan.adjustmentPct" class="stat-sub">{{ plan.adjustmentPct > 0 ? '+' : '' }}{{ plan.adjustmentPct }}% sobre o GET</span>
                                </div>
                            </div>

                            <div class="macros">
                                <div><strong>{{ dietPlan.macros.protein_g }} g</strong><span>proteína · {{ dietPlan.split.p }}%</span></div>
                                <div><strong>{{ dietPlan.macros.carbs_g }} g</strong><span>carboidratos · {{ dietPlan.split.c }}%</span></div>
                                <div><strong>{{ dietPlan.macros.fat_g }} g</strong><span>gorduras · {{ dietPlan.split.f }}%</span></div>
                            </div>
                            <p class="method">Dieta {{ DIETS[form.diet].label.toLowerCase() }}: a meta de calorias é a mesma, muda só como ela se divide.</p>
                            <p v-for="note in dietPlan.notes" :key="note" class="note">{{ note }}</p>

                            <p v-for="note in plan.notes" :key="note" class="note">{{ note }}</p>
                            <p class="method">Fórmula usada: {{ plan.method === 'katch' ? 'Katch-McArdle (com gordura corporal)' : 'Mifflin-St Jeor' }}.</p>

                            <div class="week-box">
                                <Target :size="18" class="ico" aria-hidden="true" />
                                <div>
                                    <strong>Meta semanal: {{ fmt(plan.target * 7) }} kcal</strong>
                                    <p>No MacroWeek você olha para a semana, não para o dia: se hoje passar, o resto da semana se ajusta.</p>
                                </div>
                            </div>
                            <a :href="`${appUrl}/register`" class="btn primary big full">Usar essa meta no MacroWeek <ArrowRight :size="18" class="ico" aria-hidden="true" /></a>
                        </template>
                        <p class="disclaimer">Estimativa de ponto de partida, não substitui avaliação de nutricionista ou médico.</p>
                    </div>
                </div>
            </section>

            <section class="calc-section alt-bg">
                <div class="container article">
                    <h2>O que é TMB (taxa metabólica basal)?</h2>
                    <p>
                        A <strong>TMB</strong> é a quantidade de energia que seu corpo gasta em repouso total só para
                        se manter vivo: respirar, bombear o sangue, manter a temperatura e as funções do cérebro e dos órgãos.
                        Na prática, é o que você gastaria deitado o dia inteiro. Ela costuma representar de 60% a 70% do gasto
                        diário e depende de peso, altura, idade, sexo e, principalmente, da quantidade de massa magra.
                    </p>

                    <h2>O que é GET (gasto energético total)?</h2>
                    <p>
                        O <strong>GET</strong> é a TMB somada ao que você gasta se movimentando, treinando e digerindo os
                        alimentos. É o número de calorias que mantém seu peso estável, também chamado de calorias de
                        <em>manutenção</em>. Aqui ele é calculado como <strong>GET = TMB × fator de atividade</strong>.
                    </p>

                    <h3>Fatores de atividade</h3>
                    <div class="table-wrap">
                        <table>
                            <thead><tr><th>Nível</th><th>Fator</th><th>Quando escolher</th></tr></thead>
                            <tbody>
                                <tr v-for="level in ACTIVITY_LEVELS" :key="level.value">
                                    <td>{{ level.label }}</td><td>×{{ level.value }}</td><td>{{ level.hint }}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <h2>Fórmulas usadas</h2>
                    <ul>
                        <li>
                            <strong>Mifflin-St Jeor</strong> (padrão, só com peso, altura e idade):
                            homens: <code>10 × peso + 6,25 × altura − 5 × idade + 5</code>;
                            mulheres: <code>10 × peso + 6,25 × altura − 5 × idade − 161</code>
                            (peso em kg, altura em cm).
                        </li>
                        <li>
                            <strong>Katch-McArdle</strong> (quando você informa a gordura corporal):
                            <code>370 + 21,6 × massa magra (kg)</code>. Considera a composição corporal e erra menos em quem
                            tem pouca gordura ou muita massa muscular.
                        </li>
                    </ul>

                    <h2>Tipos de dieta e distribuição de macros</h2>
                    <p>
                        A meta de calorias define se você emagrece, mantém ou ganha peso. O tipo de dieta só muda <strong>como essas
                        calorias se dividem</strong> entre carboidrato, gordura e proteína. Na maioria das dietas a proteína fica fixa, calculada pelo seu
                        peso (ou pela massa magra, se você informar a gordura corporal); na high protein ela sobe.
                    </p>
                    <div class="table-wrap">
                        <table>
                            <thead><tr><th>Dieta</th><th>Carboidrato</th><th>Gordura</th><th>Para quem faz sentido</th></tr></thead>
                            <tbody>
                                <tr><td>Balanceada</td><td>~40–50%</td><td>~25–30%</td><td>A mais flexível e fácil de manter; boa para a maioria das pessoas.</td></tr>
                                <tr><td>Low carb</td><td>~25%</td><td>~50%</td><td>Quem se sente melhor com menos carboidrato e mais saciedade.</td></tr>
                                <tr><td>Cetogênica</td><td>até 30 g/dia</td><td>~70% ou mais</td><td>Restritiva: só com acompanhamento de nutricionista ou médico.</td></tr>
                                <tr><td>High carb</td><td>60% ou mais</td><td>~20%</td><td>Quem treina muito e tolera bem carboidrato.</td></tr>
                                <tr><td>High protein</td><td>~45–50%</td><td>~25%</td><td>Quem quer ganhar ou preservar massa, ou sente mais saciedade com proteína (proteína em torno de 2,4 g/kg).</td></tr>
                            </tbody>
                        </table>
                    </div>
                    <p>
                        Os percentuais mostrados no resultado vêm do cálculo para os seus dados e podem variar um pouco dessa tabela.
                        Para emagrecer ou ganhar massa, o que mais pesa é manter as calorias na meta e a proteína adequada: a melhor
                        dieta é a que você consegue seguir por meses.
                    </p>

                    <h2>Como usar o resultado</h2>
                    <p>
                        Para <strong>perder peso</strong>, coma um pouco abaixo do GET (aqui, de 10% a 20% de déficit).
                        Para <strong>ganhar massa</strong>, um pouco acima (de 5% a 10%). Para <strong>manter</strong>, fique no GET.
                        Os macros sugeridos priorizam a proteína e dividem o resto entre carboidrato e gordura conforme o tipo de dieta escolhido (na balanceada, mantêm um mínimo de gordura e completam com carboidratos).
                        O número é um ponto de partida: compare a média semanal de calorias com a variação do seu peso nas
                        próximas semanas e ajuste. É exatamente isso que o MacroWeek faz por você, olhando o <strong>saldo da semana</strong>.
                    </p>
                    <p class="muted">
                        Por segurança, a meta nunca fica abaixo de 1.200 kcal/dia (mulheres) ou 1.500 kcal/dia (homens).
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
                <h2>Transforme esse número em uma meta semanal.</h2>
                <p>Registre por texto, foto ou pelo Claude e ChatGPT e acompanhe o saldo da semana.</p>
                <a :href="`${appUrl}/register`" class="btn primary huge">Criar minha conta grátis</a>
            </div>
        </SiteFooter>
    </div>
</template>

<script setup>
import { computed, reactive, watch } from 'vue'
import { useHead, useRuntimeConfig, useSeoMeta } from '#imports'
import { ArrowRight, Target } from '@lucide/vue'
import { ACTIVITY_LEVELS, GOALS, calculatePlan, paceOptions } from '~/utils/tdee'
import { DIETS, applyDiet } from '~/utils/diet'

const { public: { appUrl, siteUrl } } = useRuntimeConfig()
useLandingAnalytics()

const form = reactive({ gender: 'male', age: 30, weight: 75, height: 175, activity: 1.55, goal: 'maintain', pace: 'moderate', diet: 'balanced', bodyFat: null })

const profile = computed(() => ({ ...form, bodyFat: form.bodyFat === '' ? null : form.bodyFat }))
const paces = computed(() => paceOptions(profile.value))
watch(paces, (options) => {
    if (options.length && !options.some((p) => p.value === form.pace)) form.pace = options[0].value
})

const underage = computed(() => Number.isFinite(form.age) && form.age > 0 && form.age < 18)
const plan = computed(() => (underage.value ? null : calculatePlan(profile.value)))
const dietPlan = computed(() => (plan.value ? applyDiet(plan.value, form.weight, form.diet) : null))
const goalLabel = computed(() => (GOALS[form.goal]?.label || '').toLowerCase())
const fmt = (n) => Math.round(n).toLocaleString('pt-BR')

const faqs = [
    { q: 'Qual a diferença entre TMB e GET?', a: 'A TMB é o que o corpo gasta em repouso total. O GET soma a TMB ao gasto com atividade física, movimento diário e digestão. É o GET que define as calorias para manter, perder ou ganhar peso.' },
    { q: 'Qual fórmula de TMB é mais precisa?', a: 'Para a maioria das pessoas, Mifflin-St Jeor é a mais confiável usando só peso, altura e idade. Se você conhece seu percentual de gordura, Katch-McArdle tende a ser mais fiel, principalmente em quem treina e tem pouca gordura.' },
    { q: 'Quantas calorias devo cortar para emagrecer?', a: 'Um déficit de 10% a 20% sobre o GET costuma ser sustentável. Cortes maiores aumentam o risco de perder massa magra e de desistir. Quem já tem pouca gordura corporal deve usar o déficit mais suave.' },
    { q: 'O resultado da calculadora é exato?', a: 'Não. É uma estimativa de ponto de partida, com margem de erro individual. O ajuste fino vem de comparar a média semanal de calorias com a variação do peso ao longo de 2 a 4 semanas.' },
    { q: 'Qual a melhor dieta: balanceada, low carb, cetogênica, high carb ou high protein?', a: 'Para emagrecer ou ganhar massa, o que decide é o total de calorias e a proteína. O tipo de dieta muda só a divisão entre carboidrato, gordura e proteína, então vale a que você consegue manter por meses. A cetogênica é restritiva e exige acompanhamento de nutricionista ou médico.' },
    { q: 'Por que olhar a meta por semana e não por dia?', a: 'Porque a vida não é linear. Um dia acima da meta é compensado nos outros, e o que importa para o peso é a média da semana. O MacroWeek faz essa conta e ajusta a meta dos dias restantes.' },
    { q: 'Posso usar a calculadora se tenho menos de 18 anos?', a: 'Não. Para crianças e adolescentes, a necessidade de calorias precisa ser definida por pediatra ou nutricionista.' },
]

const url = `${siteUrl}/calculadora-tmb-get`
const title = 'Calculadora de TMB e GET: gasto calórico diário | MacroWeek'
const description = 'Calcule TMB, GET e macros para emagrecer, manter ou ganhar massa. Escolha a dieta: balanceada, low carb, cetogênica, high carb ou high protein. Grátis.'

const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'WebApplication',
            name: 'Calculadora de TMB e GET',
            url,
            description,
            applicationCategory: 'HealthApplication',
            operatingSystem: 'Web',
            inLanguage: 'pt-BR',
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'BRL' },
            publisher: { '@type': 'Organization', name: 'MacroWeek', url: siteUrl },
        },
        {
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'MacroWeek', item: `${siteUrl}/` },
                { '@type': 'ListItem', position: 2, name: 'Calculadora de TMB e GET', item: url },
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
.calc-hero { padding: 4rem 0 2rem; }
.calc-hero h1 { font-size: clamp(2rem, 4vw, 3rem); font-weight: 800; margin-bottom: 1rem; }
.calc-lead { color: var(--text-muted); font-size: 1.15rem; max-width: 720px; }
.calc-lead strong { color: var(--text-main); }
.calc-section { padding: 2rem 0 4.5rem; }
.calc-section.alt-bg { background: var(--bg-alt); border-top: 1px solid rgba(255, 255, 255, 0.04); padding-top: 4rem; }
.calc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; align-items: start; }
.calc-form, .calc-result { display: flex; flex-direction: column; gap: 1.1rem; }
.calc-form:hover, .calc-result:hover { transform: none; border-color: var(--border); }
.calc-form h2, .calc-result h2 { font-size: 1.3rem; }
.calc-form label { display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.9rem; font-weight: 600; }
.calc-form small { font-weight: 400; color: var(--text-muted); font-size: 0.78rem; }
.calc-form input[type='number'], .calc-form select {
    width: 100%; padding: 0.7rem 0.8rem; border-radius: 10px; border: 1px solid var(--border);
    background: var(--bg); color: var(--text-main); font: inherit; font-weight: 500; color-scheme: dark;
}
.calc-form select {
    appearance: none; -webkit-appearance: none; padding-right: 2.2rem;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%2394a3b8' stroke-width='2'/%3E%3C/svg%3E");
    background-repeat: no-repeat; background-position: right 0.9rem center;
}
.calc-form select option { background: #0b1120; color: #f8fafc; }
.calc-form input:focus, .calc-form select:focus { outline: 2px solid var(--primary); outline-offset: 1px; }
.row3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.8rem; }
.seg { display: flex; gap: 0.8rem; border: 0; padding: 0; margin: 0; }
.seg legend { font-size: 0.9rem; font-weight: 600; margin-bottom: 0.4rem; padding: 0; }
.seg label {
    flex-direction: row; align-items: center; gap: 0.5rem; flex: 1; padding: 0.7rem 0.9rem;
    border: 1px solid var(--border); border-radius: 10px; background: var(--bg); cursor: pointer; font-weight: 500;
}
.seg label:has(input:checked) { border-color: var(--primary); background: rgba(245, 158, 11, 0.1); }
.seg input { accent-color: var(--primary); }
.stats { display: grid; gap: 0.8rem; }
.stat { display: flex; flex-direction: column; padding: 0.9rem 1rem; border-radius: 12px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border); }
.stat-label { font-size: 0.78rem; color: var(--text-muted); }
.stat strong { font-size: 1.7rem; line-height: 1.2; }
.stat small { font-size: 0.8rem; font-weight: 500; color: var(--text-muted); }
.stat.highlight { background: rgba(16, 185, 129, 0.1); border-color: rgba(16, 185, 129, 0.4); }
.stat.highlight strong { color: var(--success); }
.stat-sub { font-size: 0.78rem; color: var(--text-muted); }
.macros { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.6rem; }
.macros div { text-align: center; padding: 0.7rem 0.4rem; border-radius: 12px; border: 1px solid var(--border); }
.macros strong { display: block; font-size: 1.2rem; }
.macros span { font-size: 0.78rem; color: var(--text-muted); }
.note { font-size: 0.85rem; color: var(--primary); }
.method, .muted { font-size: 0.82rem; color: var(--text-muted); }
.warn { padding: 0.9rem 1rem; border-radius: 12px; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.4); font-size: 0.92rem; }
.week-box { display: flex; gap: 0.8rem; padding: 1rem; border-radius: 12px; background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.3); }
.week-box .ico { color: var(--primary); margin-top: 0.2rem; }
.week-box p { font-size: 0.85rem; color: var(--text-muted); }
.disclaimer { font-size: 0.78rem; color: var(--text-muted); }
@media (max-width: 860px) {
    .calc-grid { grid-template-columns: 1fr; }
}
@media (max-width: 480px) {
    .row3 { grid-template-columns: 1fr; }
}
</style>
