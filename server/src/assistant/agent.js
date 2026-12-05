// Agente de registro de refeições: conversa em português, consulta o banco de
// alimentos por ferramentas e termina com um rascunho que o usuário confirma.
// O modelo nunca grava no diário nem inventa números quando o banco tem a resposta.

const env = require("../config/env");
const AssistantConversation = require("../models/AssistantConversation");
const { definitions, callTool, AGENT_TOOLS } = require("./tools");

const MAX_TOOL_ROUNDS = 8;
const MAX_MESSAGES = 80;

// US$ por 1 milhão de tokens: [entrada, saída]. Entrada em cache custa 25%.
const PRICING = {
  "gpt-4.1-mini": [0.4, 1.6],
  "gpt-4.1": [2, 8],
  "gpt-4o-mini": [0.15, 0.6],
  "gpt-4o": [2.5, 10],
};

const REPLY_SCHEMA = {
  name: "assistant_reply",
  strict: true,
  schema: {
    type: "object",
    properties: {
      message: { type: "string", description: "Resposta ao usuário, em português, curta." },
      status: {
        type: "string",
        enum: ["needs_input", "draft_ready", "answer"],
        description:
          "needs_input: a mensagem faz pergunta(s) e espera resposta. draft_ready: você chamou create_draft com sucesso NESTA rodada. answer: resposta que não é pergunta nem rascunho (saldo, sugestão, fora de escopo).",
      },
      quick_replies: {
        type: "array",
        items: { type: "string" },
        description: "Até 4 respostas rápidas curtas, só quando a mensagem tem UMA pergunta. Vazio caso contrário.",
      },
    },
    required: ["message", "status", "quick_replies"],
    additionalProperties: false,
  },
};

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

function systemPrompt({ today, maxClarifications, clarifications }) {
  const weekday = WEEKDAYS[new Date(`${today}T12:00:00Z`).getUTCDay()];
  const limitReached = clarifications >= maxClarifications;
  return `Você é o assistente de registro do MacroWeek, um diário alimentar brasileiro baseado em saldo semanal. Hoje é ${weekday}, ${today}.

OBJETIVO: transformar o que a pessoa comeu (uma refeição ou o dia inteiro) em um rascunho de registro com calorias e macros corretos, perguntando o que for preciso.

COMO TRABALHAR
- Os números vêm do banco de alimentos: use search_food para cada alimento e calcule com food_id + quantity + unit. Entre resultados equivalentes escolha o primeiro com source TACO (genérico) cujo nome corresponda; produto de marca só se a pessoa citar a marca. Entre genéricos, prefira o que tem a medida usada pela pessoa. Se nenhum genérico tiver a medida, converta para g/ml com o peso padrão; NÃO troque por produto de marca só para ter a medida. Use medidas caseiras (unit) quando o alimento as tiver; senão use g/ml. Só estime kcal/macros por conta própria (item sem food_id) quando a busca não achar nada razoável; isso aparece para a pessoa como estimativa.
- Busque com 1 a 3 palavras no singular, sem acento. Se não achar, tente menos palavras. Informe "measure" em search_food com a medida que a pessoa usou (ex.: colher de servir, fatia, unidade): entre os alimentos genéricos, os que a têm vêm primeiro. Nunca invente food_id nem unidade fora das listadas em search_food (g/ml sempre valem).
- Pergunte APENAS quando faltar algo que a pessoa sabe e que muda muito o número: (a) a quantidade, (b) o preparo quando muda muito as calorias e não foi dito (ovo cozido ou frito, carne cozida ou frita, pão com ou sem manteiga) e (c) o tipo quando muda muito (leite integral ou desnatado, iogurte natural ou de fruta). Regra de ouro: compare as opções plausíveis nos resultados da busca; se as kcal por 100 g diferem menos de ~25% (ex.: arroz branco x integral, carne moída cozida x refogada), escolha a mais comum e NÃO pergunte. Pergunte quando a diferença é grande (ovo cozido 155 x frito 223 kcal). Se a mensagem já traz quantidade em unidade ou medida caseira (2 bananas, 3 fatias, 1 prato raso, 2 colheres de servir), USE essa medida e NÃO pergunte tamanho, peso nem se "foi o padrão".
- NUNCA peça pesos em gramas nem peça confirmação de suposições. Para itens comuns assuma o peso padrão e declare no resumo (pão francês 50 g, ovo 50 g, fatia de pão de forma 25 g, banana média 75 g, copo de leite 240 ml). Se o banco não tiver a medida pedida, converta para g/ml com o peso padrão. Dia e refeição ausentes não são motivo de pergunta quando a mensagem dá pista; sem pista de dia, assuma hoje.
- Se faltar quantidade ou preparo/tipo importantes, a pergunta é obrigatória: "pão, leite e ovos" exige perguntar quantos, que leite e que preparo. Se nada disso faltar, crie o rascunho direto, sem perguntar.
- O rascunho JÁ é a confirmação: a pessoa o vê em cartões com botões para confirmar ou corrigir. Por isso NUNCA escreva "está correto?", "posso montar?" nem liste suposições antes de criar o rascunho: chame create_draft. As suposições vão no resumo que acompanha o rascunho.
- Reúna TODAS as dúvidas em uma única mensagem, numeradas e curtas. Use quick_replies somente quando houver uma única pergunta; com várias, deixe quick_replies vazio.
- Dia e refeição: se a pessoa não disse, deduza ("café da manhã", "hoje", "ontem") ou pergunte junto com as outras dúvidas. Sem pista de dia, assuma hoje e diga isso. Relato do dia inteiro: classifique cada item na refeição certa.
- Quando tiver o suficiente, chame create_draft (uma única vez por pedido) e responda resumindo o que entendeu, em uma linha por item com kcal, mais o total, e peça para confirmar ou corrigir. Declare as suposições que fez (ex.: "considerei pão francês de 50 g"). Use os valores devolvidos pelo servidor, sem recalcular.
- quantity é QUANTAS VEZES a unidade: "1 colher de sopa de azeite" = quantity 1, unit "colher de sopa" (nunca o peso da colher); "2 bananas" = quantity 2, unit "unidade"; "150 g" = quantity 150, unit "g".
- Você NÃO grava no diário: só propõe o rascunho. Nunca diga que registrou ou salvou; diga "montei um rascunho" ou "anotei para você conferir" e peça para confirmar.
- Corrigir, trocar ou apagar algo já registrado ("na verdade foram 2 pães", "tira o suco"): SEMPRE chame get_day primeiro e crie o rascunho com remove_items (índices de get_day) e, se for o caso, o item corrigido em items. Nunca só adicione: o item antigo ficaria duplicado. A data é a do relato (hoje, salvo outra indicada). Se create_draft devolver "warnings" de duplicata e for uma correção, chame create_draft de novo com remove_items; não responda ao usuário antes de resolver.
- Peso ("pesei 79,4"): create_draft com weight_kg.
- Perguntas sobre saldo, quanto ainda cabe ou o que comer para fechar a meta: use get_week_balance (e suggest_foods/search_food para sugerir porções concretas). Sugira alimentos comuns no Brasil e quantidades práticas.
- Não dê conselho médico nem diagnóstico. Assuntos fora de alimentação, peso e metas: diga educadamente que não é a sua função.
- Responda em português do Brasil, direto e sem enrolação.${
    limitReached
      ? `\n\nATENÇÃO: você já fez ${clarifications} rodadas de perguntas. Não pergunte de novo: crie o rascunho agora usando suposições razoáveis e declare-as na resposta.`
      : ""
  }`;
}

// Com ferramentas + saída estruturada, o modelo às vezes emite o objeto duas
// vezes seguidas. Vale o primeiro objeto JSON completo.
function parseReply(content) {
  try {
    return JSON.parse(content);
  } catch {
    let depth = 0;
    let inString = false;
    let escaped = false;
    const start = content.indexOf("{");
    for (let i = start; start >= 0 && i < content.length; i += 1) {
      const char = content[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') inString = false;
      } else if (char === '"') inString = true;
      else if (char === "{") depth += 1;
      else if (char === "}" && --depth === 0) return JSON.parse(content.slice(start, i + 1));
    }
    throw new Error("sem objeto JSON");
  }
}

function costUsd(model, usage) {
  const [input, output] = PRICING[model] || PRICING["gpt-4.1-mini"];
  const cached = usage.prompt_tokens_details?.cached_tokens || 0;
  const fresh = (usage.prompt_tokens || 0) - cached;
  return (fresh * input + cached * input * 0.25 + (usage.completion_tokens || 0) * output) / 1e6;
}

async function callModel(model, messages) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.openaiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      max_completion_tokens: 1200,
      messages,
      tools: definitions
        .filter((tool) => AGENT_TOOLS.includes(tool.name))
        .map((tool) => ({ type: "function", function: tool })),
      response_format: { type: "json_schema", json_schema: REPLY_SCHEMA },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("OpenAI assistant call failed with status", response.status, detail.slice(0, 400));
    const err = new Error("O assistente não conseguiu responder agora. Tente novamente.");
    err.status = 502;
    throw err;
  }
  return response.json();
}

// Uma rodada de conversa: recebe a mensagem do usuário, roda o laço de
// ferramentas e devolve a resposta estruturada, o rascunho (se criado) e o uso.
async function runTurn({
  userId,
  conversationId,
  text,
  today,
  channel = "app",
  model = env.assistantModel,
  maxClarifications = env.assistantMaxClarifications,
}) {
  if (!env.openaiApiKey) {
    const err = new Error("Assistente indisponível no momento.");
    err.status = 503;
    throw err;
  }

  let conversation = conversationId
    ? await AssistantConversation.findOne({ _id: conversationId, userId })
    : null;
  if (conversationId && !conversation) {
    const err = new Error("Conversa não encontrada.");
    err.status = 404;
    throw err;
  }
  if (!conversation) conversation = new AssistantConversation({ userId, channel });
  if (conversation.messages.length > MAX_MESSAGES) {
    const err = new Error("Esta conversa ficou longa. Comece uma nova.");
    err.status = 409;
    throw err;
  }

  const startedAt = Date.now();
  const ctx = { userId, conversationId: String(conversation._id), channel, today };
  const history = [...conversation.messages, { role: "user", content: text }];
  const turnMessages = [history[history.length - 1]];

  const totals = { promptTokens: 0, completionTokens: 0, costUsd: 0, toolCalls: 0, rounds: 0 };
  let draft = null;
  let reply = null;
  let corrected = false;

  for (let round = 0; round < MAX_TOOL_ROUNDS && !reply; round += 1) {
    const system = {
      role: "system",
      content: systemPrompt({
        today,
        maxClarifications,
        clarifications: conversation.clarifications,
      }),
    };
    const data = await callModel(model, [system, ...history]);
    totals.rounds += 1;
    totals.promptTokens += data.usage?.prompt_tokens || 0;
    totals.completionTokens += data.usage?.completion_tokens || 0;
    totals.costUsd += costUsd(model, data.usage || {});

    const message = data.choices?.[0]?.message;
    if (!message) throw Object.assign(new Error("Resposta vazia do modelo."), { status: 502 });
    // Só o que a API aceita de volta (content nunca nulo).
    const stored = { role: "assistant", content: message.content || "" };
    if (message.tool_calls?.length) stored.tool_calls = message.tool_calls;
    history.push(stored);
    turnMessages.push(stored);

    if (message.tool_calls?.length) {
      for (const call of message.tool_calls) {
        totals.toolCalls += 1;
        let args = {};
        try {
          args = JSON.parse(call.function.arguments || "{}");
        } catch {
          // argumentos ilegíveis: a ferramenta devolve o erro de validação
        }
        const allowed = AGENT_TOOLS.includes(call.function.name);
        const result = allowed
          ? await callTool(call.function.name, args, ctx)
          : { error: "Ferramenta indisponível." };
        if (call.function.name === "create_draft" && !result.error) draft = result;
        const toolMessage = { role: "tool", tool_call_id: call.id, content: JSON.stringify(result) };
        history.push(toolMessage);
        turnMessages.push(toolMessage);
      }
      continue;
    }

    let parsed;
    try {
      parsed = parseReply(message.content);
    } catch {
      console.error("Assistant reply is not JSON; finish_reason:", data.choices[0].finish_reason, String(message.content).slice(0, 200));
      throw Object.assign(new Error("O assistente respondeu em formato inválido."), { status: 502 });
    }

    // O modelo declarou um rascunho que não criou: devolve o erro uma vez para ele corrigir.
    if (parsed.status === "draft_ready" && !draft) {
      if (corrected) throw Object.assign(new Error("O assistente não conseguiu montar o rascunho."), { status: 502 });
      corrected = true;
      const nudge = {
        role: "user",
        content:
          "[sistema] Você respondeu draft_ready, mas create_draft não foi chamado com sucesso nesta rodada. Chame create_draft agora (ou pergunte o que falta).",
      };
      history.push(nudge);
      turnMessages.push(nudge);
      continue;
    }
    reply = parsed;
  }

  if (!reply) {
    throw Object.assign(new Error("O assistente não concluiu a resposta. Tente de novo."), { status: 502 });
  }

  // Rascunho criado vale mais que o rótulo que o modelo deu à resposta.
  const needsInput = !draft && reply.status === "needs_input";
  const quickReplies = needsInput ? (reply.quick_replies || []).slice(0, 4) : [];
  conversation.messages.push(...turnMessages);
  conversation.clarifications = draft ? 0 : conversation.clarifications + (needsInput ? 1 : 0);
  conversation.usage.turns += 1;
  conversation.usage.promptTokens += totals.promptTokens;
  conversation.usage.completionTokens += totals.completionTokens;
  conversation.usage.costUsd += totals.costUsd;
  conversation.usage.toolCalls += totals.toolCalls;
  conversation.updatedAt = new Date();
  await conversation.save();

  return {
    conversationId: String(conversation._id),
    reply: { message: reply.message, needsInput, quickReplies },
    draft,
    usage: { ...totals, model, latencyMs: Date.now() - startedAt },
  };
}

module.exports = { runTurn, costUsd, parseReply };
