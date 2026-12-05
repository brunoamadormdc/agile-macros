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

function issueConfirmToken(userId, action, payload) {
  const exp = Date.now() + TTL_MS;
  return `${exp}.${mac(userId, action, exp, withoutControl(payload))}`;
}

function requireConfirmToken(userId, action, payload, token) {
  const [expText, given] = String(token || "").split(".");
  const exp = Number(expText);
  const expected = given && Number.isFinite(exp) ? mac(userId, action, exp, withoutControl(payload)) : "";
  const valid =
    exp > Date.now() &&
    given &&
    given.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!valid) {
    throw new ToolError(
      `Falta a prévia desta ação (ou os dados mudaram, ou o token expirou). Chame ${action} sem confirmação para receber o confirm_token, mostre ao usuário, e só depois do "sim" explícito chame de novo com os MESMOS dados e o confirm_token.`,
    );
  }
}

module.exports = { issueConfirmToken, requireConfirmToken };
