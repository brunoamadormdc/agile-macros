# MCP e OAuth

Servidor MCP remoto do MacroWeek, para usar o diário no Claude e no ChatGPT.

```
Claude / ChatGPT ──OAuth 2.1 (PKCE)──► /oauth/* ──► tela /connect na SPA (usuário permite)
        │
        └─ Bearer ──► POST /mcp (JSON-RPC) ──► assistant/tools.js ──► banco de alimentos, diário, rascunhos
```

- **Sem custo de IA.** O modelo é do cliente; as ferramentas só consultam e gravam.
- **Mesmas ferramentas do assistente do app** (`assistant/tools.js`) mais `get_today`.
  `confirm_draft` existe aqui porque quem conversa é o modelo do cliente; a descrição
  e as anotações MCP (`destructiveHint`) pedem confirmação explícita do usuário.
- **OAuth:** `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`,
  `POST /oauth/register`, `GET /oauth/authorize`, `POST /oauth/token`, `POST /oauth/revoke`.
  Clientes públicos, PKCE S256 obrigatório, redirect_uri exata (https ou localhost).
  Tokens opacos em hash; refresh rotativo; revogação vale na hora.
- **Limite técnico:** 60 chamadas por minuto por usuário em `/mcp`.
- **Telemetria:** evento `mcp_call` (ferramenta, cliente, sucesso, ms, `cid`, `code`, `duplicate`), sem conteúdo do diário. Cada chamada tem um correlation id (`X-Request-Id` enviado pelo cliente ou gerado; volta no cabeçalho e em `request_id` nos erros) e uma linha de log JSON (`evt: mcp_call`).

Configuração: `PUBLIC_API_URL` e `PUBLIC_APP_URL` (ver AGENTS.md). Conector a cadastrar:
`<PUBLIC_API_URL>/mcp`.

## Ferramentas

`list_tools` devolve esta lista (com exemplos) para o usuário. Acompanhamento da semana
(`assistant/weekPlan.js`; referência dos cenários: manutenção do perfil, `utils/maintenance.js`):

| Ferramenta | Pergunta que responde |
|---|---|
| `get_day` | Quanto já consumi hoje, por refeição, e quanto falta? |
| `get_week_stats` | Qual minha média na semana (por dia e por refeição) e como estou frente à semana passada? |
| `get_week_projection` | Como termino a semana se continuar igual? (déficit/normo/superávit, ±3%) |
| `plan_week_finish` | O que como para fechar a semana em déficit, normocalórica ou superávit? |

Regras: médias só com dias fechados (hoje só entra após as 20h, fuso de São Paulo); dia passado sem
registro entra pela média; ~7.700 kcal ≈ 1 kg (estimativa). Só no MCP: não estão em `AGENT_TOOLS`.

### Alimento não encontrado

`search_food` sem resultado → o modelo estima por 100 g e chama `propose_food` → recebe um `food_id`
→ `create_draft` usa o id como qualquer alimento (a conta é do servidor). Detalhes e regras de
moderação em AGENTS.md (item 9). Só no MCP: não está em `AGENT_TOOLS`.

### Registrar em outras datas e completar a semana

| Ferramenta | Faz |
|---|---|
| `create_draft` | Itens em qualquer data (passada ou futura), um dia por rascunho. |
| `create_days_draft` | Itens em vários dias de uma vez (até 14 dias), opcionalmente só nos dias vazios. |
| `fill_empty_days` | Lança os mesmos itens em todos os dias da semana que não têm nenhum item (`until_today`, `full_week` ou `future_only`) e mostra o efeito na semana. |

Rascunhos de vários dias guardam a data em cada item; `onlyEmptyDays` faz o `confirm_draft` conferir
de novo cada dia (um dia preenchido entre a proposta e a confirmação é pulado e informado em
`skipped_days`). Só no MCP: não estão em `AGENT_TOOLS`.

### Lixo controlado e imprevistos

| Ferramenta | Faz |
|---|---|
| `plan_treat` | Refeição ou dia "do lixo" sem sair da meta semanal. Em etapas: pergunta refeição ou dia inteiro, qual dia (com a capacidade de cada um), tipo de dia (dentro da média ou dia grande compensado) e gosto; se os próximos dias já estão preenchidos, pergunta qual substituir. Aceita pedidos (`wishes`). Com `create_draft`, `option_id` e `replace_days` gera o rascunho de substituição. |
| `plan_event_meal` | Evento de última hora: quanto dá para comer numa refeição, o que sobra para o resto do dia e a compensação nos outros dias, dicas e ideias leves. Não grava. |

Regras (`assistant/treatPlan.js`): o orçamento é a meta semanal; dias passados e dias futuros preenchidos
(e não substituídos) são fixos; hoje e os dias vazios dividem o saldo (`N = saldo / dias ajustáveis`).
Excesso compensado por igual nos outros dias e nas refeições restantes do dia, sem passar do piso de
segurança (1.200 kcal mulher, 1.500 homem ou perfil desconhecido); o que não couber vira excedente.
Dia do lixo: dentro da média = até +15% da meta do dia; dia grande = 3 tamanhos até o máximo viável,
teto de 4.500 kcal. Refeição: níveis fixos de ≈700, ≈1.000 e ≈1.500 kcal. Sugestões saem de
`assistant/treatCatalog.js` (comidas prazerosas resolvidas no banco, com sanidade de calorias).
Só no MCP: não estão em `AGENT_TOOLS`.

### Onboarding, meta, peso e guia

| Ferramenta | Faz |
|---|---|
| `get_guide` | Orientação passo a passo conforme o estado da conta (sem meta, sem registros, sem peso...). Sem argumentos: jornada, regras de conversa, índice de temas, mapa de ferramentas e próxima ação. `topic=<tema>` ou `all`: passo a passo detalhado. |
| `get_account` | Plano, onboarding, meta, perfil, peso, dias registrados na semana, o que falta e links. |
| `plan_target` | Calculadora em etapas (needs_input até `ready`): objetivo nas palavras da pessoa (`goal_intent`: emagrecer, emagrecer rápido, perder barriga/flancos, ganhar massa, recomposição, manter), pergunta SEMPRE se quer enviar foto para estimar a gordura corporal (`body_fat_choice`: photo, manual ou skip). Devolve 3 ritmos ou manutenção, kcal/dia, kcal/semana, macros, variação estimada e o ritmo recomendado para o objetivo. Bloqueia menores de 18 anos e perda de peso com IMC < 18,5. Não grava. |
| `set_target` | Prévia sem `confirm`; grava com `confirm: true`. Por perfil (recalculado no servidor) ou manual (`weekly_kcal`/`daily_macros`). Piso de segurança 1.200/1.500 kcal/dia. Conclui o onboarding. |
| `log_weight`, `get_weight_history`, `delete_weight`, `set_weight_goal` | Peso e peso-meta (a meta recusa IMC < 18,5). |

A conta é criada no navegador (`/connect` leva ao cadastro e volta ao fluxo do conector);
pagamento, recuperação de senha e revogação de conexões também ficam na SPA.
O cálculo vive em `utils/targetPlan.js` (espelho de `web/src/utils/tdee.js`).

### Gordura corporal por foto (opcional)

A foto **nunca chega ao servidor**: o modelo do cliente (Claude/ChatGPT) olha a imagem na conversa e
envia só o número. `log_body_fat` guarda percentual, faixa, origem e confiança em `BodyFatEntry`
(histórico por data) e atualiza `profile.bodyFatPct`, que `plan_target` usa (Katch-McArdle).
Regras: só maiores de 18 anos (`adult_confirmed`), foto exige faixa `low/high` de até 12 pontos e
confiança máxima `medium`, grava só com `confirm: true`, não recalcula a meta existente. O protocolo
para o modelo (consentimento, fotos, referências, limites) fica em `assistant/bodyFatProtocol.js` e no
tema `body_fat_photo` do `get_guide`. `get_body_fat_history` e `delete_body_fat` completam o conjunto.

### Repetir, recentes e produtos

| Ferramenta | Faz |
|---|---|
| `copy_days` | Copia um dia, refeições (`meals`) ou itens (`indices`) para outros dias (`target_dates` ou intervalo, até 14). Adiciona por padrão; `replace=true` inclui no mesmo rascunho a remoção do que o destino já tinha. Só grava com `confirm_draft`. Os itens vão como estavam (`source` original preservado). |
| `recent_foods` | Mais recentes e mais frequentes dos últimos 60 dias, com a última quantidade e os valores. Mesma consulta da SPA (`utils/recentFoods.js`). |
| `lookup_barcode` | Catálogo e depois Open Food Facts (`utils/barcode.js`, compartilhado com `/api/foods/barcode`). Sem dado confiável, o fluxo é ler o rótulo e usar `propose_food` com `barcode`. |

Rótulo por foto: o modelo do cliente lê a imagem e envia só os números (`propose_food`, por 100 g/ml,
`basis=rotulo`); o servidor não recebe a foto nem chama modelo de visão. Os presets antigos (`FoodPreset`, uma porção só) existem
na API mas a SPA não os usa; o MCP não os expõe (ver refeições salvas abaixo).

### Rascunhos: lote, concorrência e desfazer

- `create_draft` e `create_days_draft` aceitam no mesmo rascunho itens novos (`items`/`days`), `remove_items` e `update_items`
  (nova `quantity` na mesma unidade, com calorias/macros escalados no servidor, e/ou nova `meal`), em várias datas, com o efeito por dia.
- Os itens do diário têm id persistente (`iid`, exposto como `item_id` em `get_day`; itens antigos ganham um na primeira leitura).
  Remoções e alterações seguem o id, não a posição; `index` ainda é aceito e convertido.
- Estados: `pending → confirming → confirmed → undone`; `failed` (revertido), `discarded`, `superseded`. Pendentes expiram em 24 h;
  confirmados ficam 7 dias (auditoria e desfazer).
- `confirm_draft` é idempotente (repetir devolve o resultado original com `already_confirmed`; chamadas simultâneas gravam uma vez),
  guarda um snapshot e, se a gravação falhar no meio, reverte os dias já gravados (sem transações do Mongo: cada dia é uma escrita
  atômica com guarda de `updatedAt`, e o conjunto é compensado). Um `confirming` parado há mais de 60 s é revertido na próxima chamada.
- Conflito: se um dia com remoção/alteração mudou desde a proposta, nada é gravado e a resposta traz `code: "conflict"`,
  `conflicts[{date, reason, items[{item_id, label, status}]}]` e `next`.
- `undo_draft` (último confirmado ou `draft_id`) restaura os dias e o peso do snapshot; recusa com `code: "conflict"` se o dia mudou depois.
- Testes: `npm --prefix server test` (precisa de um mongod local descartável em `127.0.0.1:27018`; recusa outros hosts).

### Refeições salvas

Modelo `SavedMeal` (vários itens com valores já calculados; nome único por usuário, até 50 refeições de 30 itens),
separado de `FoodPreset`. Só no MCP por enquanto (a SPA não tem tela para elas).

| Ferramenta | Faz |
|---|---|
| `list_meals` | Lista (total e prévia dos itens); com `name`/`meal_id` traz os itens. |
| `save_meal` | Salva a partir de um dia já registrado (`source_date` + `meals`/`indices`) ou de `items` (food_id/estimativa, validados no servidor). Nome repetido exige `replace=true`. |
| `update_meal` | Renomeia, acrescenta (`add_items`) ou remove (`remove_indices`) itens. |
| `delete_meal` | Exclui só a refeição salva; o diário não muda. |
| `log_meal` | Gera um RASCUNHO em `date`/`dates` (até 14); `meal` troca a refeição do dia, `portions` (0,25–10) escala. Grava só com `confirm_draft`. |

O nome é achado sem acento/caixa; parte do nome vale se for única, senão o erro lista as candidatas.

### Segurança do consentimento (OAuth)

- O registro de clientes é aberto, então o **nome do cliente não prova nada**. `mcp/clients.js` classifica o cliente pelo host
  do `redirect_uri`: `claude.ai`/`claude.com` e `chatgpt.com`/`platform.openai.com` (https) são **verificados** e mostram o
  nome da marca; `localhost` é **local**; o resto é **não verificado**. Para os dois últimos, o servidor exige
  `acknowledgeUnverified: true` no `decision` e a tela mostra aviso com o host de retorno.
- O pedido (`OAuthRequest`) tem `rid` aleatório de 128 bits e fica **ligado ao navegador** que abriu `/oauth/authorize`: um cookie
  `mw_ob_<rid>` (HttpOnly, SameSite=Lax, restrito a `/api/oauth/requests/<rid>`, 10 min) carrega um nonce cujo hash fica no
  pedido. Sem o cookie, `GET` e `decision` respondem 403: quem só recebe o link `/connect?request=...` não consegue aprovar.
  O cookie é do domínio da API; a SPA chama com `withCredentials` (mesmo site, então SameSite=Lax vale).
- Para incluir outro cliente conhecido, adicione o host em `KNOWN_HOSTS` (`mcp/clients.js`).

### Autenticação (limites)

`middlewares/authLimits.js`: login 8 falhas/15 min por e-mail e 40 falhas/15 min por IP; recuperação de senha 3/h por e-mail e
10/h por IP. O login de e-mail inexistente executa um bcrypt com hash falso (tempo uniforme); a recuperação responde igual
antes de consultar a conta; e-mails de `ADMIN_EMAILS` não se cadastram pela API (a conta de admin precisa já existir:
`npm --prefix server run check-admins`, cuidado: usa o `MONGODB_URI` do ambiente).

### Proteções de dados e de confirmação (P1 da auditoria)

- **Confirmação em dois passos com `confirm_token`** (`assistant/confirmToken.js`): HMAC (chave derivada de `JWT_SECRET`) sobre
  usuário + ação + argumentos canônicos, válido por 15 min. A prévia devolve o token; a gravação exige os MESMOS dados e o token.
  Vale para `set_target`, `log_body_fat`, `log_weight` (só ao substituir valor diferente), `delete_weight`, `delete_body_fat`,
  `delete_meal` (nome exato ou `meal_id`) e `save_meal replace:true`.
- `confirm_draft` pelo MCP é recusado nos primeiros `MCP_MIN_REVIEW_MS` (padrão 4000 ms) depois de `create_draft`: é uma trava
  contra encadeamento no mesmo passo, não prova de aprovação humana.
- **Catálogo**: alimentos de usuários (`manual`, `label`) e propostos por IA (`ai_mcp`) só aparecem para os demais depois de
  aprovados no `/admin`; o autor os vê sempre (`createdBy`/`proposedBy`; `visibleFoodFilter` em `utils/foodSearch.js`). Nome/marca
  passam por `validUserFoodText` (80/60 caracteres, sem e-mail, link, telefone ou texto de instrução). Item de usuário não
  "reserva" código de barras: o Open Food Facts o substitui, e outro usuário que envie o rótulo o troca (rejeitado continua rejeitado).
- **Limite do `/mcp`**: 60 mensagens JSON-RPC por minuto por usuário (um lote de N mensagens consome N; lote processado em sequência).
- Contas: JWT com `iss`/`aud`/`tv` (versão em `User.tokenVersion`; redefinir senha invalida JWTs e tokens OAuth); tokens antigos
  sem esses campos valem até expirar. Redefinição guarda só o hash do token. Exportar/excluir conta: `GET /api/account/export`,
  `DELETE /api/account`.
- Validação: datas só de 2000-01-01 até um ano à frente (`ensureISODate`); item/meta REST com limites de domínio
  (`utils/validators.js`; meta mínima 1.200/1.500 kcal por dia, máx. 6.000; idade ≥ 18); corpo JSON 100 kb (8 MB só em `/api/foods/label`).


### Álcool (`alcohol_g`)

Campo opcional nos itens estimados (`create_draft`, `create_days_draft`, `fill_empty_days`, refeições salvas), em `propose_food` (`per_100.alcohol_g`) e no catálogo (`FoodItem.alcohol`, g por 100 g/ml). A validação das kcal passa a ser `4·P + 4·C + 9·G + 7·álcool` (mesma tolerância de antes); o álcool não é carboidrato e as kcal informadas já o incluem. Aparece em `get_day`, nos totais do dia e na SPA (item, refeição, totais), só como exibição: não há meta de álcool. Itens sem o campo continuam válidos.

### Semana, eventos e compensação

- **Saldo semanal nos rascunhos**: `create_draft`, `create_days_draft`, `fill_empty_days`, `copy_days`, `log_meal` e `confirm_draft` devolvem `week_balance_before`, `week_balance_after` (meta − consumido; negativo = acima da meta), `week_over_target` e `week_warnings`; rascunho que atravessa semanas traz `weeks[]`. `get_day` e `get_week_balance` avisam (`week_warning`) quando a semana já estourou (`assistant/weekBalance.js`).
- **`target_explanation`** (`get_day.target`, `get_week_balance`): meta do dia = (meta semanal − consumido antes) ÷ dias restantes, limitada a 75%–125% da base; dia anterior sem registro conta como base. A meta do dia é condicional ao consumo até ali, então a soma de metas lidas em momentos diferentes não fecha a semanal. Identidade: `consumido_antes + meta_aplicada × dias_restantes = meta_semanal + difference_if_followed_kcal`.
- **Semanas futuras**: `plan_treat` e `plan_event_meal` aceitam semana atual ou futura (semana encerrada: erro, nada a planejar); em semana futura `plan_event_meal` exige `event_date`.
- **`plan_compensation`** (`assistant/compensation.js`): evento (`kcal`, `items` ou `drinks`) + `allowed_days`/`blocked_days` + `cut_preference` (proportional, carbs, fat). Cortes por item calculados no servidor (quantidade arredondada para cima: o corte nunca passa do planejado), no máximo 50% por item, nunca abaixo do piso diário, sem itens ricos em proteína (≥ 40% das kcal) quando há meta de proteína. Devolve cortes, efeito por dia, saldo antes/depois e `uncovered_kcal`; cria um rascunho único (`createMultiDayDraft`) com os cortes e, se o evento veio em `items`/`drinks`, o próprio evento.
- **`scale_items`** (`create_draft`, `create_days_draft`): redução em % de um grupo de itens (datas, `macro_focus`, `meals`, `label_contains`), expandida em `update_items`.
- **Bebidas** (`utils/drinks.js`): `drinks` = bebida + quantidade + volume + teor; álcool 0,789 g/ml × 7 kcal/g + carboidrato (padrão 3 g/100 ml; informe o do rótulo). `get_week_balance`/`get_week_stats`/`get_day` expõem `alcohol_g` e as kcal do álcool (já incluídas nas kcal). `propose_food` aceita 2 casas decimais.
- **Busca** (`search_food`): `match_quality`, filtro `source`, `reviewed` (proposta de IA aprovada), medidas padrão de bebida (`utils/defaultMeasures.js`, `default: true`) e, sem resultado, `propose_food_fields`.

### Perfil físico (`set_profile`)

A meta e o perfil são coisas separadas: a calculadora/onboarding salvam os dois (`UserSettings.profile`), uma meta manual (tela da semana, `set_target` com `weekly_kcal`/`daily_macros`) não tem perfil. `set_profile` (MCP, dois passos com `confirm_token`) e `POST /api/targets/profile` (botão "Salvar só meu perfil" na calculadora) gravam só o perfil, sem mudar a meta; campos omitidos mantêm o valor atual, exige meta existente e idade ≥ 18. `get_account` passa a listar `profile` em `missing` e `profile_note` quando a meta existe sem perfil; sem registro de peso mas com peso no perfil, `weight.suggestion_from_profile` só sugere `log_weight` (nada é registrado sozinho).


### Refeição a partir de foto (`create_photo_draft`)

O usuário envia a foto ao modelo do cliente (ChatGPT, Claude); **a imagem nunca chega ao MacroWeek**. O modelo identifica os alimentos e estima gramas (`grams`, faixa `grams_low`/`grams_high`, `confidence`); `assistant/photoDraft.js` resolve cada item no banco (`food_id`; busca com resultado único ou nome exato; `estimate` como fallback padrão; `propose_food` só a pedido do usuário) e cria UM rascunho (`createDraft`) com `photo_estimate`: kcal por item e total com faixa (margem padrão ±40%/±25%/±15% por confiança) e o aviso de erro de 20–40%. Item ambíguo ou ausente devolve `needs_input` (com candidatos) e **nenhum rascunho**. Os itens ganham `photoEstimate: true` no rascunho e no diário (selo "estimado" no app). Confirmação, intervalo e `undo_draft` são os de sempre. Protocolo: `get_guide topic=photo_meal`.

## MCP de publicação do blog (`/mcp/blog`, só administradores)

Separado do MCP do diário. Conectar: no ChatGPT/Claude adicione um segundo conector com a URL
`https://api.macroweek.com.br/mcp/blog` (o OAuth é o mesmo servidor; o cliente envia `resource` =
essa URL e o token só vale nela). A tela `/connect` mostra "publicador do blog" e recusa quem não é
administrador. Conta de admin = e-mail em `ADMIN_EMAILS` já cadastrado no app.

| Ferramenta | O que faz |
|---|---|
| `get_editorial_guide` | Guia editorial (produto, marca, tom, estrutura, SEO, links, saúde, fluxo, pautas) |
| `list_posts`, `get_post` | Lista e lê artigos (com revisões e auditoria) |
| `create_post` | Cria RASCUNHO; devolve auditoria de SEO e link de preview |
| `update_post`, `patch_post` | Edita campos ou troca trechos; guarda a versão anterior; em artigo no ar exige `confirm_token` |
| `seo_audit` | Erros (bloqueiam) e avisos: título, descrição, H1/H2, palavra-chave, links, tamanho, HTML, alegações de saúde, FAQ |
| `preview_post` | Link assinado de 24 h, noindex, para revisar como sairá no site |
| `publish_post` | Publica ou agenda (`publish_at`), dois passos |
| `unpublish_post`, `revert_post` | Tira do ar / volta a uma revisão, dois passos |
| `set_post_image`, `remove_post_image` | Imagem de capa (UMA por artigo, sempre gerada por IA); em artigo no ar, dois passos |
| `lookup_taco`, `calc_tdee` | Números reais da TACO e da calculadora para os textos |

Segurança: `ADMIN_EMAILS` é lido a cada chamada (revogação imediata); `confirm_token` amarra usuário,
ação e dados (15 min); preview assinado por HMAC; corpo é Markdown puro (HTML é texto); trilha em
`Event` (`mcp_blog_call`, sem o texto dos artigos) e no log. Publicar não força o Google a indexar: o
sitemap dinâmico inclui o artigo; o administrador pode pedir a indexação no Search Console.

### Imagem de capa

Uma imagem por artigo (nunca no corpo; o `seo_audit` bloqueia `![...]()`), **sempre gerada por IA**, com pessoas
realistas porém fictícias, sem pessoas reais/atores/celebridades e sem nenhum texto, mensagem, rótulo ou logo.
`set_post_image` recebe `file` (arquivo gerado no ChatGPT, `_meta["openai/fileParams"]`) ou `url` https, `alt`,
o `prompt` usado e as declarações `ai_generated`, `fictional_people_only`, `no_text_or_labels` (todas `true`).
O servidor valida o prompt (rejeita referência a pessoa real e pedido de texto, ignorando negações como "sem
texto"), baixa com proteção anti-SSRF (`blog/media.js`: só https na porta 443, DNS conferido na conexão,
bloqueio de IP privado/loopback/link-local/metadados, até 3 redirecionamentos, 8 MB, 10 s), recorta em 1200x630,
comprime com `sharp` (WebP 480/800/1200 de até 30/65/110 KB e JPEG OG de até 140 KB), remove EXIF e guarda em
`BlogMedia` (MongoDB). Servida por `/api/blog/media/:key/:arquivo` (chave aleatória, `immutable`) e, no site,
por `/media/...`. Em artigo publicado, `set_post_image` tem dois passos e o `confirm_token` é amarrado ao SHA-256 dos bytes (não à URL: o `download_url` do ChatGPT é assinado de novo a cada chamada). Rejeições devolvem `code` (`confirm_missing`, `confirm_malformed`, `confirm_expired`, `confirm_mismatch`) e geram o log `confirm_token_rejected` com impressões digitais por campo (comparáveis com `confirm_token_issued`), sem token, URL nem texto. A página mostra o aviso fixo "Imagem gerada por inteligência artificial..." e os cards têm o selo "IA".
