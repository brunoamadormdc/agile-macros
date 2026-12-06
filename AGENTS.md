# AGENTS.md — MacroWeek

## Objetivo e mapa do monorepo

MacroWeek é um diário alimentar brasileiro orientado por **saldo semanal**: o
consumo de cada dia é visto dentro da meta da semana, não como uma meta diária
isolada. O produto tem três aplicações independentes:

```text
landing_page/  Site institucional e aquisição (Nuxt)
       │ links para o app
       ▼
web/           Aplicação autenticada / SPA PWA (Vue 3 + Vite + Pinia)
       │ HTTP + Bearer JWT
       ▼
server/        API REST e regras de negócio (Express + MongoDB)
       ├── OpenAI: extração de refeições e análise semanal
       ├── Stripe: assinatura Plus e webhook
       └── SMTP: recuperação de senha
```

Não trate `landing_page/` como parte da SPA nem mova páginas entre `web/` e
`landing_page/` sem uma decisão explícita de produto. O `package.json` da raiz
é um workspace apenas de `server` e `web`; a landing mantém instalação e lock
file próprios.

## Onde trabalhar

| Área | Responsabilidade | Pontos de entrada |
| --- | --- | --- |
| `landing_page/` | Marketing, proposta de valor e CTAs para o app | `app.vue`, `nuxt.config.ts` |
| `web/` | Experiência do usuário autenticado, navegação e estado local | `src/main.js`, `src/router/index.js`, `src/stores/`, `src/services/api.js` |
| `server/` | API, autenticação, diário, metas, IA, pagamentos e persistência | `src/server.js`, `src/app.js`, `src/routes/index.js` |
| `server/src/models/` | Modelos Mongo/Mongoose | `User`, `DiaryEntry`, `UserSettings`, `FoodItem`, `FoodPreset`, `WeeklyReview`, `Lead` |
| `server/src/utils/` | Cálculos, datas, validação, e-mail e presets iniciais | não duplicar essas regras no cliente |

Há nomes legados como `app_counter` e `Agile Macros` em pacotes, PWA e alguns
textos. O nome público atual é **MacroWeek**. Não faça uma troca global de
nomenclatura incidental: ela pode envolver domínios, banco, imagens e produto.

## Fluxos que precisam continuar íntegros

1. Cadastro/login emite JWT de 7 dias. A SPA o guarda em `localStorage` como
   `auth_token` e o interceptor Axios o envia como `Authorization: Bearer`.
2. Todas as rotas após `router.use(requireAuth)` exigem autenticação. Dados de
   diário, metas e presets sempre pertencem a `req.user.id`.
3. Um `DiaryEntry` é único por `userId + date` (`YYYY-MM-DD`), e seus `totals`
   devem ser recalculados com `calcTotals()` depois de qualquer alteração em
   `items`. Nunca confie em totais recebidos do cliente.
4. A semana começa na segunda e termina no domingo. Use as funções de
   `server/src/utils/dates.js`; não recalcule essa regra com `Date` de maneira
   ad-hoc por causa de fusos horários.
5. Metas são **semanais** no backend. `fixed_kcal` armazena kcal semanal;
   `daily_macros` recebe macros diários e persiste seus equivalentes semanais.
6. Registro por IA aceita texto e/ou imagem, consome crédito (exceto Plus),
   aplica limite por IP e cota diária, e só então cria itens `source: "ai"`.
   A análise semanal exige ao menos três itens em cada dia da semana e salva uma
   análise por usuário/semana.
7. Stripe deve alterar plano/créditos exclusivamente por webhooks assinados;
   mantenha `/webhook` com `express.raw()` antes de `express.json()`.
8. O assistente de registro (`server/src/assistant/`) é um agente com
   ferramentas: os números vêm do banco de alimentos (`search_food`), nunca do
   palpite do modelo. Ele só propõe um `AssistantDraft`; o diário só muda quando
   o usuário confirma (`POST /api/assistant/drafts/:id/confirm`), e `confirm_draft`
   não é exposto ao agente do app. As ferramentas em `assistant/tools.js` são a
   fonte única de regras para qualquer canal (chat do app, MCP futuro). Cota de
   `ASSISTANT_MESSAGES_PER_DAY` por usuário vale só para o chat do app (o MCP, em
   que o modelo é do cliente, não consome cota). Conversas expiram em 30 dias e
   não vão para analytics.
9. O MCP (`server/src/mcp/`) expõe essas mesmas ferramentas em `POST /mcp`
   (Streamable HTTP sem sessão) para Claude e ChatGPT, liberado para todos os
   planos: o modelo e o custo de IA são do cliente, nenhuma ferramenta chama um
   modelo nosso. A autenticação é OAuth 2.1 próprio (`mcp/oauth.js`): registro
   dinâmico de clientes públicos, PKCE S256 obrigatório, tokens opacos guardados
   como hash (access 1 h, refresh 30 dias com rotação) e revogação imediata em
   `/connections`. O consentimento acontece na SPA (`/connect`). Metadados em
   `/.well-known/*`; `mcp/` e `/oauth` ficam montados antes do CORS restrito e
   do `xss-clean` em `app.js`. Se adicionar ferramenta, ela vale também para o MCP.
   Onboarding pelo MCP (`assistant/account.js`, `assistant/guide.js`): `get_account`,
   `plan_target` (cálculo da calculadora, espelho de `web/src/utils/tdee.js` em
   `utils/targetPlan.js`; mantenha as duas em sincronia), `set_target` (só grava com
   `confirm: true`; recusa meta abaixo do piso de segurança, menores de 18 anos e
   perda de peso com IMC < 18,5), peso (`log_weight`, `get_weight_history`,
   `delete_weight`, `set_weight_goal`), gordura corporal opcional por foto (`log_body_fat`,
   `get_body_fat_history`, `delete_body_fat`; a foto nunca vai ao servidor, só o percentual)
   e `get_guide` (orientação passo a passo,
   dinâmica pelo estado da conta). Repetição e produtos: `copy_days` (rascunho, usa
   `createCopyDraft` em `drafts.js`), `recent_foods` e `lookup_barcode`. Rascunhos aceitam `update_items` e `remove_items` por `item_id` (id persistente `iid` dos itens do diário), `confirm_draft` é idempotente e reverte em falha, `undo_draft` desfaz o último confirmado; detalhes em `server/src/mcp/README.md`. Refeições salvas (`models/SavedMeal.js`, `assistant/mealTools.js`): `list_meals`, `save_meal`, `update_meal`, `delete_meal` e `log_meal` (esta gera rascunho via `createMealDraft`). Consentimento OAuth: o pedido fica ligado ao navegador por cookie e clientes fora de `mcp/clients.js` (`KNOWN_HOSTS`) são "não verificados". Cabeçalhos do app/site: `scripts/nginx/` e `scripts/check-headers.sh`. Proteções P1 (detalhe em `server/src/mcp/README.md`): ações sensíveis do MCP em dois passos com `confirm_token`; alimentos de usuários só visíveis aos demais após aprovação (`visibleFoodFilter`, `utils/foodCatalog.js`); limites de domínio em `utils/validators.js`; JWT com `tokenVersion`; `/api/account` (exportar/excluir). Semana/eventos (detalhe no README do MCP): rascunhos trazem `week_balance_before/after`; `plan_compensation` (`assistant/compensation.js`) corta itens já registrados e cria um rascunho; `plan_treat`/`plan_event_meal` valem para semana atual ou futura; `alcohol_g` é opcional e soma 7 kcal/g. Foto de prato: `create_photo_draft` (`assistant/photoDraft.js`); a imagem fica com o modelo do cliente e nunca vai ao servidor, os números vêm do banco e os itens levam `photoEstimate`. Ao criar
   ferramenta MCP, atualize os tópicos de `guide.js`. Cadastro/login, pagamento e conexões continuam só na SPA.
   Alimento ausente da base: o modelo do cliente chama `propose_food` (macros por
   100 g + medidas caseiras + origem); o servidor valida (`checkMacros`, nome sem
   dado pessoal, sem duplicata, 100/dia por usuário) e cria um `FoodItem`
   `source: "ai_mcp"`, `review: "pending"`, visível a todos com o selo "estimado
   pela IA" e sempre depois dos verificados na busca. O `/admin` aprova (selo
   some), rejeita (sai da busca; não pode ser reproposto) e lista as buscas sem
   resultado do MCP (`food_search_miss`).

## MCP de publicação do blog (somente administradores)

`POST /mcp/blog` (`server/src/mcp/blog.js`, ferramentas em `server/src/blog/tools.js`) é APARTADO do MCP
do diário: endpoint, ferramentas e instruções próprios, e o token OAuth guarda o `resource` para o qual
foi emitido (`/mcp` ou `/mcp/blog`; um não abre o outro). Só e-mails de `ADMIN_EMAILS` usam (conferido a
cada chamada) e só eles aprovam a conexão na tela `/connect`. O transporte JSON-RPC é comum
(`mcp/transport.js`). O ChatGPT/Claude do administrador escreve; os artigos ficam no MongoDB
(`models/BlogPost.js`, status draft/published, `publishedAt` futuro = agendado, histórico de revisões)
e a landing os lê em `/api/blog` (rotas públicas em `routes/blog.js`; páginas `/blog` e `/blog/[slug]`,
`/sitemap.xml` dinâmico e `/feed.xml` na landing). Criar/editar rascunho grava direto; publicar,
despublicar, reverter e editar artigo no ar têm dois passos com `confirm_token`. `blog/audit.js`
(`seo_audit`) bloqueia a publicação com HTML cru, H1 no corpo, alegação de saúde proibida etc.
Cada artigo tem UMA imagem de capa (`set_post_image`, `models/BlogMedia.js`, `blog/media.js`; `sharp`), sempre gerada por IA, sem pessoas reais nem texto, com aviso fixo na página; imagens no corpo são erro do `seo_audit`. `blog/guide.js` é o guia editorial do modelo: mantenha a seção `product` fiel ao que o MacroWeek faz.
Markdown nunca renderiza HTML (`landing_page/utils/markdown.js`, `html:false`). `lookup_taco` lê
`landing_page/datasets/taco.json`. Env: `PUBLIC_SITE_URL` (links de preview e de artigos) na API;
`NUXT_API_INTERNAL_URL` (padrão `http://127.0.0.1:4000`) na landing. Detalhe em `server/src/mcp/README.md`.

## Analytics e painel admin

- Eventos ficam na coleção `events` (`server/src/models/Event.js`, TTL de 400
  dias; sem IP nem conteúdo do diário). Eventos de negócio (`signup`, `login`,
  `item_added`, `target_set`) são gerados no servidor com `track()`; só
  `landing_view`, `landing_cta_click` e `page_view` entram por `POST /api/events`
  (pública, com allowlist e limite próprio).
- A landing e a SPA identificam o visitante por `anon_id` (header `X-Anon-Id`);
  os CTAs da landing repassam `?aid=` para ligar visita e cadastro.
- `GET /api/admin/overview` (`requireAdmin`) alimenta `/admin` na SPA. Admin é
  quem tem o e-mail em `ADMIN_EMAILS`; a conta precisa já existir, pois não há
  verificação de e-mail no cadastro.
- `server/.env` local aponta para o Mongo de produção: para testar escritas use
  um mongod descartável (`MONGODB_URI` exportado sobrepõe o `.env`).

## Comandos de desenvolvimento e verificação

Pré-requisito: Node.js 18+ e MongoDB acessível. As dependências do backend/web
podem ser instaladas na raiz; a landing deve ser instalada no próprio diretório.

```bash
# backend + SPA (a partir da raiz)
npm install
npm run dev

# processos separados
npm run dev:server
npm run dev:web

# landing page
npm --prefix landing_page install
npm --prefix landing_page run dev

# builds de produção
npm --prefix web run build
npm --prefix landing_page run build

# validação sintática do backend
find server/src -name '*.js' -print0 | xargs -0 -n1 node --check

# avaliação do assistente (chama a OpenAI, ~US$ 0,005 por caso; use Mongo local com alimentos)
MONGODB_URI=mongodb://127.0.0.1:27018/mw_dev npm --prefix server run eval-assistant -- [--limit 20] [--kind complete] [--model gpt-4.1]
# regenerar os casos (referências vêm do banco): npm --prefix server run build-eval-cases

# importar a tabela TACO; requer Mongo configurado
npm --prefix server run import-taco
```

Portas locais usuais: API `4000`, Vite `5173` e Nuxt `3000`. A SPA usa
`VITE_API_URL` ou, se ausente, `http://localhost:4000`.

Há testes `node:test` só para as partes críticas (confirmação de rascunhos, refeições salvas e
regressões de segurança): `npm --prefix server test`. Eles precisam de um `mongod` local
descartável (`127.0.0.1:27018` por padrão, `MONGODB_URI_TEST` para mudar) e recusam rodar fora
do localhost. Fora disso, execute os builds afetados e faça validação manual do fluxo relevante.
Não faça chamadas reais para OpenAI, SMTP ou Stripe sem autorização explícita.

## Configuração e segredos

O arquivo local é `server/.env` (copie `server/.env.example`); ele nunca deve
ser versionado ou exibido. A fonte de verdade para variáveis é
`server/src/config/env.js` e os usos diretos no controller de pagamento.

```env
# necessários para iniciar normalmente
PORT=4000
MONGODB_URI=mongodb://localhost:27017/app_counter
JWT_SECRET=segredo-longo-e-aleatorio
OPENAI_API_KEY=sk-...

# modo de lançamento gratuito: permite subir sem chave OpenAI e desativa IA/pagamento
FREE_LAUNCH_MODE=true

# opcionais
OPENAI_MODEL=gpt-3.5-turbo
# leitura de rótulo por foto (visão): modelo e cota diária por usuário
OPENAI_LABEL_MODEL=gpt-4.1-mini
LABEL_SCANS_PER_DAY=10
# assistente de registro por conversa: modelo, mensagens/dia por usuário e rodadas de perguntas
# provedor do assistente: qualquer API compatível com chat completions + tools.
# Sem ASSISTANT_API_KEY/ASSISTANT_BASE_URL usa OPENAI_API_KEY e a OpenAI.
# Use chave pay-as-you-go: o "Token Plan" do MiMo proíbe backends de aplicação.
ASSISTANT_API_KEY=
ASSISTANT_BASE_URL=
OPENAI_ASSISTANT_MODEL=gpt-4.1-mini
ASSISTANT_MESSAGES_PER_DAY=30
ASSISTANT_MAX_CLARIFICATIONS=3
# URLs públicas (metadados do OAuth/MCP e tela de consentimento)
PUBLIC_API_URL=https://api.macroweek.com.br
PUBLIC_APP_URL=https://app.macroweek.com.br
PUBLIC_SITE_URL=https://macroweek.com.br
WEEKLY_TARGET_KCAL=14000
CLIENT_URL=http://localhost:5173
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
RATE_LIMIT_MAX=2000
RATE_LIMIT_WINDOW_MS=900000
STRIPE_SECRET_KEY=
STRIPE_PRICE_ID_PLUS=
STRIPE_WEBHOOK_SECRET=

# painel /admin: e-mails de contas já cadastradas, separados por vírgula
ADMIN_EMAILS=
```

`MONGODB_URI` e `JWT_SECRET` são os nomes corretos no código. Não os substitua
por `MONGO_URI` ou `jwt_SECRET`. `CLIENT_URL` é usado pelo Stripe, mas o link
de recuperação de senha ainda está fixo em `http://localhost:5173` dentro de
`server/src/routes/index.js`.

## Convenções de implementação

- Backend é CommonJS; web e landing usam ESM/Vue. Preserve o estilo do pacote
  que estiver editando.
- Valide payloads da API com Zod e `validateOrThrow`; encaminhe falhas ao
  middleware de erro. Mantenha o formato de erro `{ error: { message } }`.
- Proteja novas rotas de dados de usuário com `requireAuth` e filtre consultas
  por `req.user.id`. Rotas públicas devem ser uma escolha deliberada.
- Para alterações de API, atualize `web/src/services/api.js`, os stores/páginas
  consumidores e a validação/contrato no servidor na mesma mudança.
- Preserve suporte de PWA da SPA em `web/vite.config.js` e a configuração de
  fallback SPA em `web/nginx-spa.conf`.
- A landing atual é `landing_page/pages/index.vue` (`app.vue` só renderiza `<NuxtPage />`; `error.vue` é o 404 com noindex; SEO em `useSeoMeta`/JSON-LD, `public/sitemap.xml` e `public/og-image.jpg`; páginas em `pages/`, estilos globais em `assets/css/site.css`, `SiteHeader`/`SiteFooter` em `components/`; nova página pública entra também em `public/sitemap.xml`). A tabela `/tabela-taco` e `/tabela-taco/[slug]` (582 alimentos da TACO 4ª ed.) usa `landing_page/datasets/taco.json` e o `public/sitemap.xml`, ambos gerados por `node landing_page/scripts/build-taco-data.mjs` (rede; não edite à mão). A calculadora `/calculadora-tmb-get` usa `landing_page/utils/tdee.js`, cópia de `web/src/utils/tdee.js`, e `utils/diet.js` (tipo de dieta: só do site, o app usa a distribuição balanceada): mantenha as duas (e `server/src/utils/targetPlan.js`) em sincronia. `app_v1.vue` e `app_v2.vue` são
  variações históricas; não edite-as esperando alterar o site publicado.
- As CTAs da landing apontam hoje para `localhost:5173`. Não invente URLs de
  produção: alinhe domínios antes de mudar esses links.

## Execução e deploy

Não há orquestração Docker neste projeto: `docker-compose.yml` foi removido e
nenhum serviço deve ser iniciado com Docker Compose. Execute `server/`, `web/`
e `landing_page/` diretamente pelos comandos Node descritos acima; a
infraestrutura e a configuração de produção são geridas pelo servidor/ambiente
de destino.

Os `Dockerfile`s e a pasta `nginx_conf/` são artefatos legados e não fazem parte
do fluxo atual. Não os atualize nem os use como referência de configuração sem
uma solicitação explícita. Ao configurar produção, defina os domínios e URLs
reais, principalmente `VITE_API_URL` e `CLIENT_URL`.

## Acesso à VPS de produção

A produção roda numa VPS compartilhada com Propostacerta e LicitaFoco
(`161.97.82.106`). O acesso SSH usa o alias `propostacerta-vps` do
`~/.ssh/config` do desenvolvedor (usuário `pcadmin`, chave
`~/.ssh/propostacerta_admin`); chaves e segredos nunca entram no repositório.
O helper `scripts/vps.sh` encapsula as operações:

```bash
scripts/vps.sh check    # alias, SSH e HTTP dos três domínios
scripts/vps.sh status   # commit/branch remoto, pm2, idade do web/dist
scripts/vps.sh logs 100 # logs da API (pm2)
scripts/vps.sh diff     # commits locais que a VPS ainda não tem
scripts/vps.sh deploy [--landing] [--yes]  # pull --ff-only, build da SPA, restart do mw-api (pede confirmação)
```

Layout remoto: código em `/home/projetos/agile-macros` (branch
`dev-launch-free`), processos `mw-api` (porta 4000) e `mw-landing` (3000) no
pm2 do root, SPA estática em `web/dist` servida pelo nginx
(`/etc/nginx/sites-enabled/macroweek.conf`), MongoDB do sistema. O deploy envia
só o que está em `origin/<branch>` (commit e push prévios; alterações locais
não commitadas ficam de fora). Não altere nginx, mongod ou processos de outros
apps da VPS, e não leia nem exiba `server/.env` remoto. `deploy --landing`
também reconstrói e recarrega a landing (`mw-landing`); sem a flag ela não muda.

## Arquivos de referência

- `README.md`: introdução e execução local.
- `PROJECT_HANDOVER.md`: histórico e débitos conhecidos; confirme sempre com o
  código quando houver conflito.
- `DATA_IMPORT_GUIDE.md`: importação da base TACO.
- `DEPLOYMENT_GUIDE.md` e `DOCKER_DEPLOYMENT_GUIDE.md`: documentação que pode
  conter dados anteriores; confrontar com a configuração real antes de usar.
