<template>
    <div class="landing-page">
        <header class="header">
            <div class="container header-content">
                <a href="#top" class="logo"><img src="~/assets/logo_hor_white.webp" alt="MacroWeek" class="logo-img" width="123" height="38" /></a>
                <nav class="nav">
                    <a href="#concept">Conceito</a>
                    <a href="#ia">Claude e ChatGPT</a>
                    <a href="#recursos">Recursos</a>
                    <a href="#faq">Dúvidas</a>
                    <a :href="appUrl" class="btn small ghost">Entrar</a>
                    <a :href="`${appUrl}/register`" class="btn small primary">Criar conta</a>
                </nav>
            </div>
        </header>

        <!-- Hero -->
        <section id="top" class="hero">
            <div class="hero-glow" aria-hidden="true"></div>
            <div class="container hero-grid">
                <div class="hero-copy">
                    <a href="#ia" class="pill"><Sparkles :size="14" class="ico" aria-hidden="true" /> Novo: registre pelo Claude e pelo ChatGPT <ArrowRight :size="14" class="ico" aria-hidden="true" /></a>
                    <h1 class="hero-title">
                        <span class="line">Tenha o corpo que você quer.</span>
                        <span class="line gradient-text">Sem a culpa de um dia ruim.</span>
                    </h1>
                    <p class="hero-lead">
                        O diário alimentar brasileiro para contar calorias e macros pelo seu <strong>saldo semanal</strong>.
                        Exagerou no churrasco? A meta do resto da semana se ajusta. Registre digitando,
                        escaneando ou mandando a <strong>foto do prato</strong> para a sua IA.
                    </p>
                    <div class="hero-ctas">
                        <a :href="`${appUrl}/register`" class="btn primary big">Começar grátis <ArrowRight :size="18" class="ico" aria-hidden="true" /></a>
                        <a href="#ia" class="btn secondary big">Ver a IA em ação</a>
                    </div>
                    <ul class="hero-points">
                        <li><CreditCard :size="14" class="ico" aria-hidden="true" /> Sem cartão</li>
                        <li><Zap :size="14" class="ico" aria-hidden="true" /> Pronto em 30 segundos</li>
                        <li><Database :size="14" class="ico" aria-hidden="true" /> Base TACO brasileira</li>
                    </ul>
                </div>

                <div class="hero-visual">
                    <div class="hero-photo-wrap">
                        <img src="~/assets/eating.webp" alt="Casal fitness com marmita e sanduíche, exemplo de refeição registrada no MacroWeek" class="hero-photo" width="1000" height="863" fetchpriority="high" decoding="async" />
                    </div>
                    <div class="float-card fc-balance">
                        <div class="fc-title">Saldo da semana</div>
                        <div class="fc-big">+1.320 <small>kcal</small></div>
                        <div class="fc-bar"><span style="width: 68%"></span></div>
                        <div class="fc-sub">Ajustado: -50 kcal/dia até domingo</div>
                    </div>
                    <div class="float-card fc-chat">
                        <div class="fc-row"><Camera :size="14" class="ico" aria-hidden="true" /> Foto do almoço</div>
                        <div class="fc-big small">~640 kcal <small>(520–780)</small></div>
                        <div class="fc-sub"><CircleCheck :size="12" class="ico" aria-hidden="true" /> Aguardando seu "sim"</div>
                    </div>
                </div>
            </div>
        </section>

        <!-- Faixa de provas -->
        <section class="strip">
            <div class="container strip-grid">
                <div><strong>Semana</strong><span>é a unidade da sua meta</span></div>
                <div><strong>TACO</strong><span>e outras bases brasileiras</span></div>
                <div><strong>Claude · ChatGPT</strong><span>conectados ao seu diário</span></div>
                <div><strong>R$ 0</strong><span>sem cartão para começar</span></div>
            </div>
        </section>

        <!-- Problema -->
        <section class="section">
            <div class="container">
                <div class="section-header">
                    <span class="eyebrow">O PROBLEMA</span>
                    <h2>Por que você desiste na 2ª semana?</h2>
                    <p>Não é falta de disciplina. É a ferramenta errada.</p>
                </div>
                <div class="grid-3">
                    <div class="card">
                        <div class="card-ico"><Frown :size="22" aria-hidden="true" /></div>
                        <h3>O tédio de registrar</h3>
                        <p>Digitar "100 g de arroz" todo dia cansa. Apps lentos matam a constância.</p>
                    </div>
                    <div class="card">
                        <div class="card-ico"><TrendingDown :size="22" aria-hidden="true" /></div>
                        <h3>A culpa do "dia do lixo"</h3>
                        <p>Comeu uma pizza e o app ficou vermelho? Você chuta o balde e desiste.</p>
                    </div>
                    <div class="card">
                        <div class="card-ico"><Bot :size="22" aria-hidden="true" /></div>
                        <h3>Meta fixa e burra</h3>
                        <p>Sua vida muda ao longo da semana. Uma meta diária única é uma armadilha para falhar.</p>
                    </div>
                </div>
            </div>
        </section>

        <!-- Conceito -->
        <section id="concept" class="section alt">
            <div class="container">
                <div class="split">
                    <div class="split-text">
                        <span class="eyebrow">A LÓGICA DO MACROWEEK</span>
                        <h2>Meta de calorias semanal,<br />não diária.</h2>
                        <ul class="feature-list">
                            <li><span class="fl-ico"><RefreshCw :size="18" aria-hidden="true" /></span><div><strong>A vida não é linear</strong><p>Tem dia de mais fome, tem dia de festa. Tudo bem.</p></div></li>
                            <li><span class="fl-ico"><Scale :size="18" aria-hidden="true" /></span><div><strong>Compensação automática</strong><p>Comeu mais hoje? O excesso é diluído nos próximos dias, de leve.</p></div></li>
                            <li><span class="fl-ico"><Target :size="18" aria-hidden="true" /></span><div><strong>Foco no longo prazo</strong><p>O número que importa é a média da semana.</p></div></li>
                        </ul>
                        <blockquote class="quote">"Um dia ruim não estraga seu shape. Uma semana ruim, talvez."</blockquote>
                    </div>

                    <div class="split-visual">
                        <div class="photo-card">
                            <img src="~/assets/eating_without_fear.webp" alt="Casal comendo hambúrguer e chocolate sem culpa, graças ao saldo semanal" width="1000" height="868" loading="lazy" decoding="async" />
                        </div>
                        <div class="float-card fc-week">
                            <div class="fc-head"><span>Seu saldo semanal</span><span class="tag ok">No foco</span></div>
                            <div class="week-chart" role="img" aria-label="Segunda acima da meta, demais dias ajustados">
                                <div class="wk over"><i style="height: 100%"></i><span>S</span></div>
                                <div class="wk"><i style="height: 72%"></i><span>T</span></div>
                                <div class="wk"><i style="height: 76%"></i><span>Q</span></div>
                                <div class="wk"><i style="height: 80%"></i><span>Q</span></div>
                                <div class="wk"><i style="height: 80%"></i><span>S</span></div>
                                <div class="wk future"><i style="height: 80%"></i><span>S</span></div>
                                <div class="wk future"><i style="height: 80%"></i><span>D</span></div>
                            </div>
                            <div class="fc-note"><TriangleAlert :size="13" class="ico" aria-hidden="true" /> Passou 200 kcal na segunda. <strong>Ajustamos -50 kcal/dia.</strong></div>
                        </div>
                    </div>
                </div>
            </div>
        </section>

        <!-- Constância -->
        <section class="section">
            <div class="container">
                <div class="banner">
                    <div class="banner-photo"><img src="~/assets/drinkwater.webp" alt="Casal sorrindo, constância na dieta sem perfeição" width="1000" height="863" loading="lazy" decoding="async" /></div>
                    <div class="banner-text">
                        <span class="eyebrow">CONSTÂNCIA &gt; PERFEIÇÃO</span>
                        <h2>Pare de recomeçar do zero.</h2>
                        <p>A maioria desiste porque tenta ser perfeita. O MacroWeek deixa você ser <strong>humano</strong>: errou, o app recalcula; bebeu, o app ajusta. O importante é não parar.</p>
                        <a :href="`${appUrl}/register`" class="btn primary">Quero constância <ArrowRight :size="16" class="ico" aria-hidden="true" /></a>
                    </div>
                </div>
            </div>
        </section>

        <!-- IA -->
        <section id="ia" class="section alt">
            <div class="container">
                <div class="section-header">
                    <span class="eyebrow">NOVO · CLAUDE E CHATGPT</span>
                    <h2>Diário alimentar com IA: Claude e ChatGPT</h2>
                    <p>Conecte o MacroWeek ao Claude ou ao ChatGPT e registre como quem manda mensagem para um amigo.</p>
                </div>
                <div class="split">
                    <div class="chat-mock" aria-label="Exemplo de conversa">
                        <div class="chat-top"><span class="dot"></span><span class="dot"></span><span class="dot"></span><em>Conversa com a sua IA</em></div>
                        <div class="chat-bubble user"><Camera :size="14" class="ico" aria-hidden="true" /> [foto do almoço] Registra pra mim?</div>
                        <div class="chat-bubble bot">Vi arroz, feijão, frango grelhado e salada. O azeite na salada foi muito? O prato parece ter ~26 cm.</div>
                        <div class="chat-bubble user">Um fio só. Foi o almoço de hoje.</div>
                        <div class="chat-bubble bot">
                            <strong>Rascunho do almoço: ~640 kcal</strong> (faixa 520–780). Os números vêm da tabela TACO, não do meu palpite.
                            Saldo da semana depois: <strong>+1.320 kcal</strong>. Posso registrar?
                        </div>
                        <div class="chat-bubble user">Pode.</div>
                        <div class="chat-note"><ShieldCheck :size="14" class="ico" aria-hidden="true" /> Nada entra no diário sem o seu "sim".</div>
                    </div>
                    <div class="split-text">
                        <ol class="mini-steps">
                            <li><Link2 :size="16" class="ico" aria-hidden="true" /> Conecte</li>
                            <li><Send :size="16" class="ico" aria-hidden="true" /> Converse ou envie a foto</li>
                            <li><CircleCheck :size="16" class="ico" aria-hidden="true" /> Confirme</li>
                        </ol>
                        <ul class="feature-list">
                            <li><span class="fl-ico"><Camera :size="18" aria-hidden="true" /></span><div><strong>Foto do prato</strong><p>A IA identifica os alimentos e estima as porções. Calorias e macros vêm do banco de alimentos, com faixa de erro. A foto fica com a sua IA, nunca vem para nós.</p></div></li>
                            <li><span class="fl-ico"><MessageCircle :size="18" aria-hidden="true" /></span><div><strong>Conversa natural</strong><p>"Comi 2 ovos mexidos e um café com leite." Ela pergunta o que faltou e monta o rascunho.</p></div></li>
                            <li><span class="fl-ico"><PartyPopper :size="18" aria-hidden="true" /></span><div><strong>Churrasco no sábado?</strong><p>Peça para planejar: ela reserva calorias, ou compensa o que já passou.</p></div></li>
                            <li><span class="fl-ico"><Plug :size="18" aria-hidden="true" /></span><div><strong>Grátis em todos os planos</strong><p>O custo da IA é da sua assinatura do Claude ou do ChatGPT. Desconecte quando quiser.</p></div></li>
                        </ul>
                        <a :href="`${appUrl}/register`" class="btn primary">Criar conta e conectar</a>
                    </div>
                </div>
            </div>
        </section>

        <!-- Recursos -->
        <section id="recursos" class="section">
            <div class="container">
                <div class="section-header">
                    <span class="eyebrow">RECURSOS</span>
                    <h2>Contador de calorias e macros que mantém a semana no trilho</h2>
                    <p>Menos digitação, mais consistência.</p>
                </div>
                <div class="bento">
                    <div class="card wide">
                        <div class="card-ico"><ScanBarcode :size="22" aria-hidden="true" /></div>
                        <h3>Código de barras e rótulo</h3>
                        <p>Escaneie o produto ou fotografe o rótulo nutricional. Os valores entram prontos, sem digitar nada.</p>
                    </div>
                    <div class="card">
                        <div class="card-ico"><BookmarkCheck :size="22" aria-hidden="true" /></div>
                        <h3>Refeições salvas</h3>
                        <p>Seu café da manhã de sempre vira um toque. Copie também um dia inteiro.</p>
                    </div>
                    <div class="card">
                        <div class="card-ico"><Wine :size="22" aria-hidden="true" /></div>
                        <h3>Álcool entra na conta</h3>
                        <p>Cerveja, vinho e drinks contam 7 kcal por grama de álcool.</p>
                    </div>
                    <div class="card wide">
                        <div class="card-ico"><Sparkles :size="22" aria-hidden="true" /></div>
                        <h3>Análise da semana</h3>
                        <p>Ao fechar a semana, um resumo mostra onde você foi bem e o que ajustar na próxima.</p>
                    </div>
                    <div class="card">
                        <div class="card-ico"><Scale :size="22" aria-hidden="true" /></div>
                        <h3>Peso e meta segura</h3>
                        <p>Acompanhe seu peso. A meta nunca desce abaixo de um piso de segurança.</p>
                    </div>
                    <div class="card wide">
                        <div class="card-ico"><ShieldCheck :size="22" aria-hidden="true" /></div>
                        <h3>Seus dados são seus</h3>
                        <p>Exporte tudo ou exclua sua conta quando quiser. Sem anúncios e sem venda de dados.</p>
                    </div>
                </div>
            </div>
        </section>

        <!-- Como funciona -->
        <section class="section alt">
            <div class="container">
                <div class="section-header">
                    <span class="eyebrow">COMO FUNCIONA</span>
                    <h2>Como funciona o controle de calorias semanal</h2>
                </div>
                <div class="steps">
                    <div class="step"><div class="step-num">1</div><h4>Defina sua meta</h4><p>Cutting, bulking ou manutenção. A calculadora de TMB e GET te dá o alvo semanal.</p></div>
                    <div class="step"><div class="step-num">2</div><h4>Registre em segundos</h4><p>Digite, escaneie, copie um dia anterior ou converse com o Claude ou o ChatGPT, até com foto do prato.</p></div>
                    <div class="step"><div class="step-num">3</div><h4>Siga o saldo</h4><p>Mantenha o saldo semanal verde. Se errar um dia, siga a nova sugestão do app.</p></div>
                </div>
            </div>
        </section>

        <!-- Checklist + CTA -->
        <section class="section">
            <div class="container">
                <div class="trust">
                    <div>
                        <h3>O que você ganha nos primeiros 2 minutos</h3>
                        <ul class="check-grid">
                            <li><Check :size="16" class="ico" aria-hidden="true" /> Cálculo de TMB e GET</li>
                            <li><Check :size="16" class="ico" aria-hidden="true" /> Macros (prot, carb, gord)</li>
                            <li><Check :size="16" class="ico" aria-hidden="true" /> Registro ilimitado</li>
                            <li><Check :size="16" class="ico" aria-hidden="true" /> Conexão com Claude e ChatGPT</li>
                            <li><Check :size="16" class="ico" aria-hidden="true" /> Base TACO brasileira</li>
                            <li><Check :size="16" class="ico" aria-hidden="true" /> Zero cartão de crédito</li>
                        </ul>
                    </div>
                    <a :href="`${appUrl}/register`" class="btn primary big">Começar agora <ArrowRight :size="18" class="ico" aria-hidden="true" /></a>
                </div>
            </div>
        </section>

        <!-- FAQ -->
        <section id="faq" class="section alt">
            <div class="container faq-grid">
                <div class="faq-intro">
                    <span class="eyebrow">DÚVIDAS</span>
                    <h2>Perguntas frequentes</h2>
                    <p>Tirando suas dúvidas antes de começar.</p>
                </div>
                <div class="faq-list">
                    <details v-for="item in faqs" :key="item.q" class="faq-item">
                        <summary>{{ item.q }}</summary>
                        <p>{{ item.a }}</p>
                    </details>
                </div>
            </div>
        </section>

        <!-- Footer -->
        <footer class="footer-cta">
            <div class="container">
                <div class="final-card">
                    <h2>Pare de começar do zero<br />toda segunda-feira.</h2>
                    <p>Assuma o controle do seu saldo semanal hoje.</p>
                    <a :href="`${appUrl}/register`" class="btn primary huge">Criar minha conta grátis</a>
                </div>
                <p class="footer-copy">&copy; 2026 MacroWeek. Feito para quem treina.</p>
                <p class="footer-legal">
                    <a :href="`${appUrl}/termos`">Termos de Uso</a> ·
                    <a :href="`${appUrl}/privacidade`">Política de Privacidade</a>
                </p>
            </div>
        </footer>
    </div>
</template>

<script setup>
import { onMounted, useHead, useRuntimeConfig, useSeoMeta } from '#imports'
import heroImage from '~/assets/eating.webp'
import { Sparkles, Zap, TriangleAlert, Frown, TrendingDown, Bot, RefreshCw, Scale, Target, Check, Camera, MessageCircle, PartyPopper, Plug, ShieldCheck, ScanBarcode, BookmarkCheck, Wine, ArrowRight, Database, CreditCard, Link2, Send, CircleCheck } from '@lucide/vue'

const { public: { appUrl, apiUrl, siteUrl } } = useRuntimeConfig()

// Analytics mínimo: uma visita por carregamento e cliques nos CTAs do app.
// O id anônimo segue para o app em ?aid= para ligar a visita ao cadastro.
const ANON_KEY = 'anon_id'

function getAnonId() {
    let id = localStorage.getItem(ANON_KEY)
    if (!id || !/^[\w-]{8,64}$/.test(id)) {
        id = crypto.randomUUID()
        localStorage.setItem(ANON_KEY, id)
    }
    return id
}

function sendEvent(name, props) {
    if (!apiUrl) return
    fetch(`${apiUrl}/api/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, anonId: getAnonId(), props }),
        keepalive: true,
    }).catch(() => {})
}

function referrerHost() {
    try {
        const host = new URL(document.referrer).hostname
        return host === location.hostname ? undefined : host
    } catch {
        return undefined
    }
}

onMounted(() => {
    const params = new URLSearchParams(location.search)
    sendEvent('landing_view', {
        path: location.pathname,
        referrer: referrerHost(),
        utm_source: params.get('utm_source') || undefined,
        utm_medium: params.get('utm_medium') || undefined,
        utm_campaign: params.get('utm_campaign') || undefined,
    })

    document.addEventListener('click', (event) => {
        const link = event.target.closest?.('a[href]')
        if (!link || !link.href.startsWith(appUrl)) return
        const target = new URL(link.href)
        target.searchParams.set('aid', getAnonId())
        link.href = target.toString()
        sendEvent('landing_cta_click', {
            cta: (link.textContent || '').trim().slice(0, 60),
        })
    })
})

const faqs = [
    { q: 'Preciso pesar minha comida?', a: 'Para ter resultado máximo, sim. Você também pode registrar medidas caseiras, como colheres e xícaras.' },
    { q: 'E se eu comer besteira (dia do lixo)?', a: 'Registre a besteira. O app mostra quanto isso impactou seu saldo semanal e sugere como compensar (ex.: 50 kcal a menos por dia).' },
    { q: 'Como conecto ao Claude ou ao ChatGPT?', a: 'Crie sua conta, abra "Conexões" no app e siga o passo a passo para adicionar o MacroWeek como conector. Você autoriza no app e pode revogar quando quiser.' },
    { q: 'A IA acerta as calorias da foto?', a: 'Estimar porção por foto erra de 20% a 40%, então mostramos uma faixa, não um número exato. Os valores de cada alimento vêm da tabela TACO e de outras bases, e nada é gravado sem a sua confirmação.' },
    { q: 'Minhas fotos ficam salvas?', a: 'Não. A foto fica com o Claude ou o ChatGPT. O MacroWeek recebe só a lista de alimentos e as porções.' },
    { q: 'Funciona para cutting e bulking?', a: 'Sim. Você define o objetivo e o app ajusta a matemática do saldo semanal para garantir déficit ou superávit.' },
    { q: 'Tem alimentos brasileiros?', a: 'Sim! Usamos a tabela TACO e outros bancos BR. Arroz, feijão, pão francês, cuscuz... tudo nativo.' },
    { q: 'Posso sair e levar meus dados?', a: 'Hoje o app é gratuito. Se quiser sair, você baixa seus dados ou exclui a conta na página "Conta" do app, sem ligar pra ninguém.' },
]

const title = 'Diário alimentar com saldo semanal e IA | MacroWeek'
const description = 'Diário alimentar brasileiro com meta semanal: exagerou hoje, a semana se ajusta. Registre por texto, foto do prato ou pelo Claude e ChatGPT. Grátis.'
const ogImage = `${siteUrl}/og-image.jpg`

const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'Organization',
            '@id': `${siteUrl}/#org`,
            name: 'MacroWeek',
            url: siteUrl,
            logo: `${siteUrl}/og-image.jpg`,
        },
        {
            '@type': 'WebSite',
            '@id': `${siteUrl}/#site`,
            url: siteUrl,
            name: 'MacroWeek',
            inLanguage: 'pt-BR',
            publisher: { '@id': `${siteUrl}/#org` },
        },
        {
            '@type': 'WebApplication',
            name: 'MacroWeek',
            url: siteUrl,
            description,
            applicationCategory: 'HealthApplication',
            operatingSystem: 'Web, Android, iOS (PWA)',
            inLanguage: 'pt-BR',
            image: ogImage,
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'BRL' },
            publisher: { '@id': `${siteUrl}/#org` },
        },
        {
            '@type': 'FAQPage',
            mainEntity: faqs.map((f) => ({
                '@type': 'Question',
                name: f.q,
                acceptedAnswer: { '@type': 'Answer', text: f.a },
            })),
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
    ogUrl: siteUrl,
    ogTitle: 'MacroWeek: diário alimentar com saldo semanal, no Claude e no ChatGPT',
    ogDescription: 'Registre refeições por texto, código de barras ou foto do prato. Os números vêm do banco de alimentos brasileiro e você confirma antes de gravar.',
    ogImage,
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogImageAlt: 'MacroWeek: diário alimentar com saldo semanal',
    twitterCard: 'summary_large_image',
    twitterTitle: title,
    twitterDescription: description,
    twitterImage: ogImage,
})

useHead({
    htmlAttrs: { lang: 'pt-BR' },
    link: [
        { rel: 'canonical', href: `${siteUrl}/` },
        { rel: 'preload', as: 'image', href: heroImage, type: 'image/webp', fetchpriority: 'high' },
    ],
    script: [{ type: 'application/ld+json', innerHTML: JSON.stringify(jsonLd) }],
})
</script>

<style>
:root {
    --bg: #0b1120;
    --bg-alt: #0f172a;
    --bg-card: #151f33;
    --primary: #f59e0b;
    --primary-hover: #d97706;
    --text-main: #f8fafc;
    --text-muted: #94a3b8;
    --border: #243049;
    --success: #10b981;
    --danger: #ef4444;
    --font-sans: 'Inter', system-ui, sans-serif;
    --radius: 20px;
}

* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 80px; }

body {
    margin: 0;
    font-family: var(--font-sans);
    background: var(--bg);
    color: var(--text-main);
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
}

img { max-width: 100%; display: block; }
a { text-decoration: none; color: inherit; transition: 0.2s; }
h1, h2, h3, h4 { margin: 0; line-height: 1.15; letter-spacing: -0.02em; text-wrap: balance; }
p { margin: 0; text-wrap: pretty; }

.container { max-width: 1180px; margin: 0 auto; padding: 0 1.5rem; }
.ico { display: inline-block; vertical-align: -0.15em; flex-shrink: 0; }

/* Botões */
.btn {
    display: inline-flex; justify-content: center; align-items: center; gap: 0.5rem;
    padding: 0.75rem 1.4rem; border-radius: 12px; font-weight: 600; font-size: 1rem;
    cursor: pointer; border: 1px solid transparent; transition: all 0.2s;
}
.btn.primary { background: var(--primary); color: #1c1203; box-shadow: 0 8px 24px -8px rgba(245, 158, 11, 0.6); }
.btn.primary:hover { background: #fbbf24; transform: translateY(-2px); }
.btn.secondary { background: rgba(255, 255, 255, 0.04); border-color: var(--border); color: var(--text-main); }
.btn.secondary:hover { border-color: #475569; background: rgba(255, 255, 255, 0.08); }
.btn.ghost { color: var(--text-muted); }
.btn.ghost:hover { color: var(--text-main); }
.btn.small { padding: 0.5rem 1rem; font-size: 0.9rem; }
.btn.big { padding: 0.95rem 1.7rem; font-size: 1.05rem; }
.btn.huge { padding: 1.15rem 2.4rem; font-size: 1.2rem; font-weight: 800; }

/* Header */
.header {
    position: sticky; top: 0; z-index: 100; padding: 0.7rem 0;
    background: rgba(11, 17, 32, 0.8); backdrop-filter: blur(14px);
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.header-content { display: flex; justify-content: space-between; align-items: center; }
.logo-img { height: 38px; width: auto; }
.nav { display: flex; gap: 1.4rem; align-items: center; }
.nav a:not(.btn) { color: var(--text-muted); font-size: 0.92rem; font-weight: 500; }
.nav a:not(.btn):hover { color: var(--text-main); }

/* Seções */
.section { padding: 6rem 0; }
.section.alt { background: var(--bg-alt); border-block: 1px solid rgba(255, 255, 255, 0.04); }
.section-header { text-align: center; max-width: 680px; margin: 0 auto 3.5rem; }
.section-header h2 { font-size: 2.6rem; margin-bottom: 0.9rem; }
.section-header p { color: var(--text-muted); font-size: 1.1rem; }
.eyebrow {
    display: inline-block; color: var(--primary); font-weight: 700; font-size: 0.78rem;
    letter-spacing: 0.14em; margin-bottom: 1rem;
}

/* Hero */
.hero { position: relative; padding: 5rem 0 4.5rem; overflow: hidden; }
.hero-glow {
    position: absolute; inset: -20% -10% auto auto; width: 70%; height: 120%;
    background: radial-gradient(closest-side, rgba(245, 158, 11, 0.18), transparent 70%),
        radial-gradient(closest-side at 30% 70%, rgba(16, 185, 129, 0.12), transparent 70%);
    pointer-events: none;
}
.hero-grid { position: relative; display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 3rem; align-items: center; }
.pill {
    display: inline-flex; align-items: center; gap: 0.5rem; padding: 0.4rem 0.9rem;
    border-radius: 99px; font-size: 0.82rem; font-weight: 600; color: var(--success);
    background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3);
    margin-bottom: 1.6rem;
}
.pill:hover { background: rgba(16, 185, 129, 0.18); }
.hero-title { font-size: clamp(2rem, 2.9vw, 2.45rem); font-weight: 800; margin-bottom: 1.4rem; }
.hero-title .line { display: block; }
.gradient-text {
    background: linear-gradient(135deg, #f59e0b 0%, #fcd34d 100%);
    -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
}
.hero-lead { font-size: 1.2rem; color: var(--text-muted); max-width: 560px; margin-bottom: 2rem; }
.hero-lead strong { color: var(--text-main); }
.hero-ctas { display: flex; flex-wrap: wrap; gap: 0.9rem; margin-bottom: 1.6rem; }
.hero-points { list-style: none; display: flex; flex-wrap: wrap; gap: 0.6rem 1.4rem; padding: 0; margin: 0; color: var(--text-muted); font-size: 0.88rem; }
.hero-points li { display: inline-flex; align-items: center; gap: 0.4rem; }
.hero-points .ico { color: var(--success); }

.hero-visual { position: relative; min-height: 520px; display: flex; justify-content: center; align-items: flex-end; }
.hero-photo-wrap {
    position: relative; width: 100%; max-width: 480px; aspect-ratio: 1 / 1.05;
    border-radius: 28px; overflow: hidden; display: flex; align-items: flex-end;
    background: linear-gradient(160deg, #1e293b 0%, #14213a 55%, #3b2a0c 140%);
    border: 1px solid var(--border);
    box-shadow: 0 30px 70px -20px rgba(0, 0, 0, 0.7);
}
.hero-photo { width: 100%; height: auto; object-fit: contain; }

/* Cards flutuantes (glass) */
.float-card {
    position: absolute; z-index: 2; padding: 1rem 1.1rem; border-radius: 16px;
    background: rgba(21, 31, 51, 0.82); backdrop-filter: blur(14px);
    border: 1px solid rgba(255, 255, 255, 0.1);
    box-shadow: 0 20px 40px -12px rgba(0, 0, 0, 0.6);
    animation: float 6s ease-in-out infinite;
}
.fc-title { font-size: 0.75rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.08em; }
.fc-big { font-size: 1.8rem; font-weight: 800; color: var(--success); line-height: 1.2; }
.fc-big.small { font-size: 1.25rem; color: var(--primary); }
.fc-big small { font-size: 0.8rem; font-weight: 500; color: var(--text-muted); }
.fc-bar { height: 6px; background: rgba(255, 255, 255, 0.1); border-radius: 99px; margin: 0.5rem 0; overflow: hidden; }
.fc-bar span { display: block; height: 100%; background: linear-gradient(90deg, var(--success), #34d399); border-radius: 99px; }
.fc-sub { font-size: 0.76rem; color: var(--text-muted); display: flex; gap: 0.35rem; align-items: center; }
.fc-row { font-size: 0.8rem; color: var(--text-muted); display: flex; gap: 0.4rem; align-items: center; margin-bottom: 0.2rem; }
.fc-balance { bottom: 6%; left: -7%; width: 230px; }
.fc-chat { top: 4%; right: -5%; width: 240px; animation-delay: -3s; }

@keyframes float {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-8px); }
}

/* Faixa */
.strip { border-block: 1px solid rgba(255, 255, 255, 0.06); background: rgba(255, 255, 255, 0.02); }
.strip-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1rem; padding-block: 1.8rem; }
.strip-grid div { display: flex; flex-direction: column; text-align: center; }
.strip-grid strong { font-size: 1.15rem; }
.strip-grid span { font-size: 0.82rem; color: var(--text-muted); }

/* Cards */
.grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5rem; }
.card {
    background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 1.8rem; transition: 0.25s;
}
.card:hover { border-color: rgba(245, 158, 11, 0.5); transform: translateY(-3px); }
.card-ico {
    width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center;
    background: rgba(16, 185, 129, 0.12); color: var(--success); margin-bottom: 1.1rem;
}
.card h3 { font-size: 1.15rem; margin-bottom: 0.5rem; }
.card p { color: var(--text-muted); font-size: 0.95rem; }

/* Bento */
.bento { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5rem; }
.bento .card.wide { grid-column: span 2; }
.bento .card.wide:first-child, .bento .card.wide:nth-child(4) {
    background: linear-gradient(145deg, var(--bg-card), #1c2a1f);
}

/* Split */
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 4rem; align-items: center; }
.split-text h2 { font-size: 2.6rem; margin-bottom: 1.6rem; }
.feature-list { list-style: none; padding: 0; margin: 0 0 2rem; display: flex; flex-direction: column; gap: 1.3rem; }
.feature-list li { display: flex; gap: 1rem; }
.feature-list strong { display: block; margin-bottom: 0.15rem; }
.feature-list p { color: var(--text-muted); font-size: 0.95rem; }
.fl-ico {
    flex: none; width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center;
    background: rgba(245, 158, 11, 0.12); color: var(--primary);
}
.quote {
    margin: 2rem 0 0; padding: 0.4rem 0 0.4rem 1.2rem; border-left: 3px solid var(--primary);
    font-style: italic; color: var(--text-muted);
}

.split-visual { position: relative; padding-bottom: 3rem; }
.photo-card {
    border-radius: 28px; overflow: hidden; border: 1px solid var(--border);
    background: linear-gradient(160deg, #1e293b, #14213a 60%, #3b2a0c 150%);
    padding: 1.5rem 1.5rem 0; box-shadow: 0 30px 70px -20px rgba(0, 0, 0, 0.7);
}
.photo-card img { width: 100%; max-height: 460px; object-fit: contain; object-position: bottom; }
.fc-week { left: -2rem; bottom: 0; width: 290px; animation: none; }
.fc-head { display: flex; justify-content: space-between; align-items: center; font-size: 0.85rem; font-weight: 600; margin-bottom: 0.8rem; }
.tag { font-size: 0.7rem; padding: 0.15rem 0.55rem; border-radius: 99px; font-weight: 700; }
.tag.ok { background: rgba(16, 185, 129, 0.15); color: var(--success); }
.week-chart { display: flex; align-items: flex-end; gap: 0.4rem; height: 90px; margin-bottom: 0.8rem; }
.wk { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 0.3rem; }
.wk i { display: block; width: 100%; border-radius: 5px; background: var(--success); }
.wk.over i { background: var(--danger); }
.wk.future i { background: transparent; border: 1px dashed #475569; }
.wk span { font-size: 0.65rem; color: var(--text-muted); }
.wk { height: 100%; }
.wk i { min-height: 4px; }
.fc-note { font-size: 0.78rem; color: var(--text-muted); background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.25); padding: 0.55rem 0.7rem; border-radius: 10px; }
.fc-note strong { color: var(--text-main); }

/* Banner */
.banner {
    display: grid; grid-template-columns: 0.9fr 1.1fr; align-items: center; gap: 2rem;
    border-radius: 32px; border: 1px solid var(--border); overflow: hidden;
    background: radial-gradient(circle at 15% 50%, rgba(245, 158, 11, 0.22), transparent 55%), var(--bg-card);
}
.banner-photo { align-self: end; padding: 2rem 0 0 2rem; }
.banner-photo img { width: 100%; max-height: 440px; object-fit: contain; object-position: bottom; }
.banner-text { padding: 3rem 3rem 3rem 0; }
.banner-text h2 { font-size: 2.4rem; margin-bottom: 1rem; }
.banner-text p { color: var(--text-muted); font-size: 1.05rem; margin-bottom: 1.8rem; }
.banner-text strong { color: var(--text-main); }

/* Chat */
.chat-mock {
    display: flex; flex-direction: column; gap: 0.75rem; background: var(--bg-card);
    border: 1px solid var(--border); border-radius: 24px; padding: 1.2rem 1.5rem 1.5rem;
    box-shadow: 0 30px 70px -20px rgba(0, 0, 0, 0.7);
}
.chat-top { display: flex; align-items: center; gap: 0.4rem; padding-bottom: 0.8rem; border-bottom: 1px solid var(--border); margin-bottom: 0.4rem; }
.chat-top .dot { width: 10px; height: 10px; border-radius: 50%; background: #334155; }
.chat-top em { margin-left: 0.6rem; font-style: normal; font-size: 0.8rem; color: var(--text-muted); }
.chat-bubble { max-width: 88%; padding: 0.7rem 1rem; border-radius: 16px; font-size: 0.92rem; line-height: 1.5; }
.chat-bubble.user { align-self: flex-end; background: var(--primary); color: #1c1203; border-bottom-right-radius: 4px; }
.chat-bubble.bot { align-self: flex-start; background: rgba(255, 255, 255, 0.06); border: 1px solid var(--border); border-bottom-left-radius: 4px; }
.chat-note { align-self: center; font-size: 0.8rem; color: var(--success); margin-top: 0.2rem; }
.mini-steps { list-style: none; display: flex; flex-wrap: wrap; gap: 0.6rem; padding: 0; margin: 0 0 1.8rem; }
.mini-steps li {
    display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.4rem 0.9rem; border-radius: 99px;
    font-size: 0.85rem; font-weight: 600; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border);
}
.mini-steps .ico { color: var(--primary); }

/* Passos */
.steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5rem; position: relative; }
.step { background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius); padding: 2rem; }
.step-num {
    width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; font-weight: 800;
    background: var(--primary); color: #1c1203; margin-bottom: 1.2rem;
}
.step h4 { font-size: 1.2rem; margin-bottom: 0.5rem; }
.step p { color: var(--text-muted); font-size: 0.95rem; }

/* Checklist */
.trust {
    display: flex; justify-content: space-between; align-items: center; gap: 2rem; flex-wrap: wrap;
    padding: 2.5rem 3rem; border-radius: 28px; border: 1px solid var(--border);
    background: linear-gradient(135deg, var(--bg-card), #1a2a24);
}
.trust h3 { font-size: 1.5rem; margin-bottom: 1.2rem; }
.check-grid { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.6rem 2.5rem; }
.check-grid li { color: var(--text-muted); font-size: 0.95rem; }
.check-grid .ico { color: var(--success); margin-right: 0.4rem; }

/* FAQ */
.faq-grid { display: grid; grid-template-columns: 0.8fr 1.2fr; gap: 4rem; align-items: start; }
.faq-intro { position: sticky; top: 100px; }
.faq-intro h2 { font-size: 2.4rem; margin-bottom: 0.8rem; }
.faq-intro p { color: var(--text-muted); }
.faq-list { display: flex; flex-direction: column; gap: 0.8rem; }
.faq-item { background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; overflow: hidden; }
.faq-item[open] { border-color: rgba(245, 158, 11, 0.4); }
.faq-item summary {
    cursor: pointer; padding: 1.1rem 1.4rem; font-weight: 600; list-style: none;
    display: flex; justify-content: space-between; gap: 1rem; align-items: center;
}
.faq-item summary::-webkit-details-marker { display: none; }
.faq-item summary::after { content: '+'; font-size: 1.4rem; color: var(--primary); line-height: 1; }
.faq-item[open] summary::after { content: '–'; }
.faq-item p { padding: 0 1.4rem 1.2rem; color: var(--text-muted); font-size: 0.95rem; }

/* Rodapé */
.footer-cta { padding: 2rem 0 3rem; text-align: center; }
.final-card {
    padding: 4.5rem 2rem; border-radius: 32px; border: 1px solid rgba(245, 158, 11, 0.3);
    background: radial-gradient(circle at 50% 0%, rgba(245, 158, 11, 0.25), transparent 65%), var(--bg-card);
    margin-bottom: 3rem;
}
.final-card h2 { font-size: 2.8rem; margin-bottom: 1rem; }
.final-card p { color: var(--text-muted); font-size: 1.1rem; margin-bottom: 2rem; }
.footer-copy { color: var(--text-muted); font-size: 0.9rem; }
.footer-legal { margin-top: 0.4rem; font-size: 0.82rem; color: var(--text-muted); }
.footer-legal a:hover { color: var(--text-main); text-decoration: underline; }

/* Responsivo */
@media (max-width: 960px) {
    .hero-grid, .split, .banner, .faq-grid { grid-template-columns: 1fr; }
    .hero-grid { gap: 2rem; }
    .hero-title { font-size: 2.8rem; }
    .hero-visual { min-height: 0; padding-bottom: 1rem; }
    .fc-balance { left: 0; top: 4%; }
    .fc-chat { right: 0; }
    .grid-3, .steps { grid-template-columns: 1fr; }
    .bento { grid-template-columns: repeat(2, 1fr); }
    .bento .card:nth-child(5) { grid-column: span 2; }
    .strip-grid { grid-template-columns: repeat(2, 1fr); }
    .split { gap: 2.5rem; }
    .banner-text { padding: 0 2rem 2.5rem; }
    .banner-photo { padding: 2rem 2rem 0; order: 2; }
    .banner-text { order: 1; padding-top: 2.5rem; }
    .faq-intro { position: static; }
    .fc-week { left: 0.5rem; }
    .section { padding: 4rem 0; }
}
@media (max-width: 640px) {
    .nav a:not(.btn) { display: none; }
    .nav .btn.ghost { display: none; }
    .hero-title { font-size: 2.3rem; }
    .section-header h2, .split-text h2, .final-card h2 { font-size: 2rem; }
    .bento { grid-template-columns: 1fr; }
    .bento .card.wide, .bento .card:nth-child(5) { grid-column: auto; }
    .check-grid { grid-template-columns: 1fr; }
    .trust { padding: 2rem 1.5rem; }
    .float-card { animation: none; }
    .fc-balance { width: 190px; }
    .fc-chat { width: 180px; }
}
@media (prefers-reduced-motion: reduce) {
    .float-card { animation: none; }
    html { scroll-behavior: auto; }
}
</style>
