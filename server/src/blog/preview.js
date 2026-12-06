// Link de pré-visualização de rascunho: assinado (HMAC) com slug e validade, sem guardar nada.
// Quem tem o link vê aquele rascunho até expirar; a página é sempre noindex.

const crypto = require("crypto");
const env = require("../config/env");

const TTL_MS = 24 * 60 * 60 * 1000;
const secret = () => crypto.createHmac("sha256", env.jwtSecret || "macroweek-dev").update("macroweek-blog-preview-v1").digest();
const mac = (slug, exp) => crypto.createHmac("sha256", secret()).update(`${slug}|${exp}`).digest("base64url");

function signPreview(slug) {
  const exp = Date.now() + TTL_MS;
  return `${exp}.${mac(slug, exp)}`;
}

function verifyPreview(slug, token) {
  const [expText, given] = String(token || "").split(".");
  const exp = Number(expText);
  if (!given || !Number.isFinite(exp) || exp < Date.now()) return false;
  const expected = mac(slug, exp);
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

module.exports = { signPreview, verifyPreview };
