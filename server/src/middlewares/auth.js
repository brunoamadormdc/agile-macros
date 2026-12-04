const jwt = require('jsonwebtoken');
const env = require('../config/env');

const JWT_SECRET = env.jwtSecret;

function readToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

function requireAuth(req, res, next) {
  const token = readToken(req);

  if (!token) {
    return res.status(401).json({ error: { message: 'Unauthorized' } });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = { id: payload.sub, email: payload.email };
    return next();
  } catch (error) {
    return res.status(401).json({ error: { message: 'Invalid token' } });
  }
}

// Para rotas públicas que só querem saber quem é o usuário, se houver login.
function optionalAuth(req, res, next) {
  const token = readToken(req);
  if (token) {
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      req.user = { id: payload.sub, email: payload.email };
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
  JWT_SECRET,
};
