// Limites contra força bruta e abuso nas rotas de autenticação. Somem na reinicialização do
// processo (memória), o que basta para frear tentativas em sequência; o nginx também limita.

const rateLimit = require("express-rate-limit");
const { ipKeyGenerator } = rateLimit;

const MINUTE = 60 * 1000;

const emailOf = (req) => {
  const email = req.body?.email;
  return typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : "";
};

const tooMany = (message) => (req, res) =>
  res.status(429).json({ error: { message, code: "rate_limited" } });

const base = { standardHeaders: true, legacyHeaders: false };

// Por IP: só falhas contam (login errado, e-mail repetido no cadastro), então quem acerta
// não é freado. Vários usuários atrás do mesmo IP (escritório, rede móvel) têm folga.
const authIpLimiter = rateLimit({
  ...base,
  windowMs: 15 * MINUTE,
  limit: 40,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `auth-ip:${ipKeyGenerator(req.ip)}`,
  handler: tooMany("Muitas tentativas. Aguarde alguns minutos e tente de novo."),
});

// Por conta: protege uma senha específica mesmo vindo de muitos IPs.
const loginEmailLimiter = rateLimit({
  ...base,
  windowMs: 15 * MINUTE,
  limit: 8,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `login-email:${emailOf(req) || ipKeyGenerator(req.ip)}`,
  handler: tooMany("Muitas tentativas para esta conta. Aguarde alguns minutos ou redefina a senha."),
});

// Esqueci a senha: cada pedido pode mandar um e-mail, então conta sempre (inclusive sucesso).
const forgotEmailLimiter = rateLimit({
  ...base,
  windowMs: 60 * MINUTE,
  limit: 3,
  keyGenerator: (req) => `forgot-email:${emailOf(req) || ipKeyGenerator(req.ip)}`,
  handler: tooMany("Muitos pedidos de recuperação. Tente de novo mais tarde."),
});

const forgotIpLimiter = rateLimit({
  ...base,
  windowMs: 60 * MINUTE,
  limit: 10,
  keyGenerator: (req) => `forgot-ip:${ipKeyGenerator(req.ip)}`,
  handler: tooMany("Muitos pedidos de recuperação. Tente de novo mais tarde."),
});

module.exports = { authIpLimiter, loginEmailLimiter, forgotEmailLimiter, forgotIpLimiter };
