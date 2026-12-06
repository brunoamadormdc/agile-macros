// Token de confirmação das ações sensíveis do MCP (gravar meta/gordura, apagar, sobrescrever).
//
// A prévia devolve um `confirm_token` assinado (HMAC) que amarra usuário, ação e os dados exatos
// mostrados. Gravar exige esse token: não basta um `confirm: true` solto, então uma chamada direta
// (por exemplo, induzida por texto injetado) não escreve sem antes passar pela prévia. O token vale
// 15 minutos e só serve para os mesmos dados. É uma barreira técnica contra pulo de etapa, não prova
// de que um humano aprovou: quem mostra a prévia e pergunta é o assistente do usuário.

const crypto = require("crypto");
const env = require("../config/env");
const { ToolError } = require("./drafts");

const TTL_MS = 15 * 60 * 1000;
const secret = () => crypto.createHmac("sha256", env.jwtSecret || "macroweek-dev").update("macroweek-confirm-v1").digest();

// JSON estável (chaves ordenadas, sem undefined) para o mesmo dado gerar sempre a mesma assinatura.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

const mac = (userId, action, exp, payload) =>
  crypto.createHmac("sha256", secret()).update(`${userId}|${action}|${exp}|${canonical(payload)}`).digest("base64url");

// Argumentos de uma chamada sem os campos de controle.
const withoutControl = ({ confirm, confirm_token: token, ...rest }) => rest;

// Impressão digital curta (não reversível na prática) de um valor: serve para comparar nos logs o que foi
// assinado na prévia com o que chegou na confirmação, sem registrar o conteúdo (URLs assinadas, textos).
const fp = (value) => crypto.createHash("sha256").update(canonical(value)).digest("hex").slice(0, 10);

function fingerprints(payload) {
  const clean = withoutControl(payload);
  return { payload_fp: fp(clean), fields: Object.fromEntries(Object.keys(clean).sort().filter((k) => clean[k] !== undefined).map((k) => [k, fp(clean[k])])) };
}

// meta (opcional): { cid, tool } para ligar o log à requisição MCP. Nunca registra o token nem os dados.
function issueConfirmToken(userId, action, payload, meta = {}) {
  const exp = Date.now() + TTL_MS;
  console.log(JSON.stringify({ evt: "confirm_token_issued", cid: meta.cid, tool: meta.tool, action, ttl_s: TTL_MS / 1000, ...fingerprints(payload) }));
  return `${exp}.${mac(userId, action, exp, withoutControl(payload))}`;
}

const REJECTIONS = {
  confirm_missing: "Falta o confirm_token. Chame a ferramenta sem confirmação para receber a prévia e o token, mostre ao usuário e só depois do \"sim\" explícito chame de novo com os MESMOS dados e o token.",
  confirm_malformed: "O confirm_token está malformado (copie-o inteiro, sem alterar). Refaça a prévia: chame a ferramenta de novo sem confirmação para receber outro token.",
  confirm_expired: "O confirm_token expirou (vale 15 minutos). Refaça a prévia: chame a ferramenta de novo sem confirmação para receber outro token e confirme com o usuário.",
  confirm_mismatch: "O confirm_token não corresponde a esta ação e a estes dados: algum dado mudou entre a prévia e a confirmação (ou o token é de outra ação ou de outro usuário). Repita a prévia (sem confirm_token) com os dados finais e use o novo token com EXATAMENTE os mesmos dados.",
};

// Diagnostica o token sem expor segredos: malformado, expirado ou assinatura que não confere.
function diagnose(userId, action, payload, token) {
  if (!token) return { ok: false, reason: "confirm_missing" };
  const [expText, given, ...rest] = String(token).split(".");
  const exp = Number(expText);
  if (!given || rest.length || !Number.isFinite(exp)) return { ok: false, reason: "confirm_malformed" };
  if (exp <= Date.now()) return { ok: false, reason: "confirm_expired", exp };
  const expected = mac(userId, action, exp, withoutControl(payload));
  const same = given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  return same ? { ok: true, exp } : { ok: false, reason: "confirm_mismatch", exp };
}

function requireConfirmToken(userId, action, payload, token, meta = {}) {
  const result = diagnose(userId, action, payload, token);
  if (result.ok) return;
  // Log estruturado da causa: o motivo, a ação, o tempo de vida restante e as impressões digitais por
  // campo (comparáveis com o log "confirm_token_issued" da prévia para achar qual campo mudou).
  console.log(
    JSON.stringify({
      evt: "confirm_token_rejected",
      cid: meta.cid,
      tool: meta.tool,
      reason: result.reason,
      action,
      token_ttl_left_s: result.exp ? Math.round((result.exp - Date.now()) / 1000) : null,
      ...fingerprints(payload),
    }),
  );
  const error = new ToolError(REJECTIONS[result.reason]);
  error.payload = { code: result.reason };
  throw error;
}

module.exports = { issueConfirmToken, requireConfirmToken };
