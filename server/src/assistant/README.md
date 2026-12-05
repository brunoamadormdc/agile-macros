# Assistente de registro

Agente que transforma "comi 3 pães, leite e ovos" em um rascunho de diário com
calorias e macros, perguntando só o que muda o número.

```
mensagem ─► agente (OpenAI, tool calling, saída estruturada)
              ├─ search_food / suggest_foods   ─► banco (TACO, medidas IBGE, Open Food Facts)
              ├─ get_day / get_week_balance    ─► diário e saldo semanal do usuário
              └─ create_draft                  ─► AssistantDraft (pendente, expira em 24 h)
                                                   │ confirmação do usuário (fora do agente)
                                                   ▼
                                              DiaryEntry (totais recalculados no servidor)
```

## Decisões

- **O banco decide os números.** O modelo escolhe alimento e medida; a conversão
  (3 fatias → g → kcal) é feita pelo servidor. Item sem `food_id` é estimativa e
  fica marcado (`estimated`).
- **Nada grava sem confirmação.** `confirm_draft` não está na lista de
  ferramentas do agente (`AGENT_TOOLS`); a confirmação é uma ação do usuário.
- **Ferramentas são o contrato.** `tools.js` define as ferramentas e suas regras
  (escopo do usuário, validação, rascunho); o chat do app e o futuro servidor MCP
  usam as mesmas.
- **Em segundo plano.** `POST /api/assistant/chat` responde 202 com uma tarefa
  (`AssistantJob`); o app acompanha `GET /jobs/:id` (passo atual, resultado) e o
  usuário navega à vontade. Uma rodada por vez por usuário; tarefa sem sinal de
  vida é dada como interrompida.
- **Provedor intercambiável.** `ASSISTANT_BASE_URL`/`ASSISTANT_API_KEY`/`OPENAI_ASSISTANT_MODEL`
  apontam para qualquer API compatível com chat completions e tools. A resposta
  final é a ferramenta `reply` (não `response_format`), porque o MiMo ignora as
  ferramentas quando há `response_format`.
- **Verificar o que o modelo declara.** A resposta traz `status`
  (`needs_input | draft_ready | answer`). Se declara `draft_ready` sem ter
  criado o rascunho, o servidor devolve o erro ao modelo uma vez.
- **Erros de ferramenta são para o modelo.** Argumentos ruins (unidade
  inexistente, "2 g" em vez de 2 unidades, calorias que não batem com os macros,
  duplicata de item já registrado) voltam como `{ error }` ou `warnings`, e o
  modelo corrige.
- **Limites:** até 3 rodadas de perguntas por pedido; depois o prompt manda
  propor com suposições declaradas. Cota diária por usuário no chat do app.

## Avaliação

`evals/cases.json` tem 112 relatos (60 completos, 30 vagos, 10 de dia inteiro,
12 correções) cuja referência vem do próprio banco (`buildCases.js`). O runner
simula o usuário (resposta do caso, depois "assuma o mais comum") e mede, entre
outras coisas, erro de kcal (por refeição), perguntas desnecessárias, perguntas
quando o relato é vago, custo e latência. Resultado de referência em
`evals/reports/baseline-gpt-4.1-mini.json` (medido com `response_format`, antes da
ferramenta `reply`; refazer ao recarregar crédito).

Cada mudança de prompt, ferramenta ou modelo deve ser comparada com esse
baseline antes de publicada.
