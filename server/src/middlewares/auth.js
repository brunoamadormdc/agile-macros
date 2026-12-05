const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');

const JWT_SECRET = env.jwtSecret;
const ISSUER = 'macroweek';
const AUDIENCE = 'macroweek-app';

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  // Não derruba o servidor (poderia tirar a produção do ar), mas fica visível no log.
  console.error('AVISO DE SEGURANÇA: JWT_SECRET ausente ou com menos de 32 caracteres. Troque por um segredo aleatório longo.');
}

// Sessão: HS256, emissor e público fixos, e `tv` (versão de tokens do usuário): trocar a senha
// ou excluir a conta invalida todas as sessões anteriores.
function signAuthToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), email: user.email, tv: user.tokenVersion || 0 },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '7d', issuer: ISSUER, audience: AUDIENCE },
  );
}

// Tokens emitidos antes de `iss`/`aud` existirem (validade de 7 dias) continuam valendo até expirar.
function verifyAuthToken(token) {
  const payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  if (payload.iss !== undefined && payload.iss !== ISSUER) throw new Error('issuer');
  if (payload.aud !== undefined && payload.aud !== AUDIENCE) throw new Error('audience');
  return payload;
}

function readToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

// Confere o token e o usuário no banco (existe? a versão de tokens ainda é a mesma?).
// O e-mail vem do banco, não do token.
async function authenticate(token) {
  const payload = verifyAuthToken(token);
  const user = await User.findById(payload.sub).select('email tokenVersion').lean();
  if (!user || (user.tokenVersion || 0) !== (payload.tv || 0)) throw new Error('revoked');
  return { id: String(user._id), email: user.email };
}

async function requireAuth(req, res, next) {
  const token = readToken(req);

  if (!token) {
    return res.status(401).json({ error: { message: 'Unauthorized' } });
  }

  try {
    req.user = await authenticate(token);
    return next();
  } catch (error) {
    return res.status(401).json({ error: { message: 'Invalid token' } });
  }
}

// Para rotas públicas que só querem saber quem é o usuário, se houver login.
async function optionalAuth(req, res, next) {
  const token = readToken(req);
  if (token) {
    try {
      req.user = await authenticate(token);
    } catch (error) {
      // token inválido é tratado como visitante anônimo
    }
  }
  return next();
}

function isAdminEmail(email) {
  return Boolean(email) && env.adminEmails.includes(String(email).toLowerCase());
}

// Deve vir depois de requireAuth.
function requireAdmin(req, res, next) {
  if (!isAdminEmail(req.user?.email)) {
    return res.status(403).json({ error: { message: 'Forbidden' } });
  }
  return next();
}

module.exports = {
  requireAuth,
  optionalAuth,
  requireAdmin,
  isAdminEmail,
  signAuthToken,
  JWT_SECRET,
};
