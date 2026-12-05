// Confiança em clientes OAuth. O registro é aberto (qualquer um cria um cliente com qualquer
// nome), então o NOME não prova nada: só o endereço de retorno (redirect_uri) diz para onde o
// código de acesso vai. Clientes conhecidos são reconhecidos pelo host do retorno.

const KNOWN_HOSTS = {
  "claude.ai": "Claude",
  "claude.com": "Claude",
  "chatgpt.com": "ChatGPT",
  "platform.openai.com": "ChatGPT",
};

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

// verified: host conhecido (https). local: app no próprio computador. unverified: o resto.
function clientTrust(redirectUri, clientName) {
  let url;
  try {
    url = new URL(redirectUri);
  } catch {
    return { trust: "unverified", displayName: clientName || "Aplicativo", host: "" };
  }
  const known = url.protocol === "https:" ? KNOWN_HOSTS[url.hostname] : undefined;
  if (known) return { trust: "verified", displayName: known, host: url.host };
  if (url.protocol === "http:" && LOCAL_HOSTS.includes(url.hostname)) {
    return { trust: "local", displayName: clientName || "Aplicativo local", host: url.host };
  }
  return { trust: "unverified", displayName: clientName || "Aplicativo", host: url.host };
}

// Vínculo do pedido de autorização ao navegador (cookie por pedido, só enviado às rotas dele).
const bindingCookieName = (rid) => `mw_ob_${rid}`;

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

module.exports = { clientTrust, bindingCookieName, readCookie };
