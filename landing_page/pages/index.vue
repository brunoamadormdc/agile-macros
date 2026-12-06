<template>
    <div class="landing-page">
        <SiteHeader />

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
        <SiteFooter>
            <div class="final-card">
                <h2>Pare de começar do zero<br />toda segunda-feira.</h2>
                <p>Assuma o controle do seu saldo semanal hoje.</p>
                <a :href="`${appUrl}/register`" class="btn primary huge">Criar minha conta grátis</a>
            </div>
        </SiteFooter>
    </div>
</template>

<script setup>
import { useHead, useRuntimeConfig, useSeoMeta } from '#imports'
import heroImage from '~/assets/eating.webp'
import { Sparkles, Zap, TriangleAlert, Frown, TrendingDown, Bot, RefreshCw, Scale, Target, Check, Camera, MessageCircle, PartyPopper, Plug, ShieldCheck, ScanBarcode, BookmarkCheck, Wine, ArrowRight, Database, CreditCard, Link2, Send, CircleCheck } from '@lucide/vue'

const { public: { appUrl, siteUrl } } = useRuntimeConfig()

useLandingAnalytics()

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
