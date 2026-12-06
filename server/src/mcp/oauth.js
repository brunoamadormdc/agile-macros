// Servidor de autorização OAuth 2.1 do MacroWeek, usado pelo conector MCP.
//
// Fluxo (cliente público + PKCE S256):
//   1. o cliente descobre os endpoints em /.well-known/oauth-authorization-server
//   2. registra-se em POST /oauth/register
//   3. abre GET /oauth/authorize; o usuário decide na SPA (/connect)
//   4. troca o código por tokens em POST /oauth/token (e renova com refresh_token)
// Tokens são opacos e guardados como hash, então a revogação vale na hora.

const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const env = require("../config/env");
const OAuthClient = require("../models/OAuthClient");
const OAuthRequest = require("../models/OAuthRequest");
const OAuthCode = require("../models/OAuthCode");
const OAuthToken = require("../models/OAuthToken");
const { bindingCookieName } = require("./clients");

const ACCESS_TTL_S = 60 * 60;
const REFRESH_TTL_S = 30 * 24 * 60 * 60;
const SCOPE = "mcp";

const resourceUrl = () => `${env.publicApiUrl}/mcp`;
// MCP de publicação do blog: restrito a administradores (ver mcp/blog.js).
const blogResourceUrl = () => `${env.publicApiUrl}/mcp/blog`;
const knownResources = () => [resourceUrl(), blogResourceUrl()];
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const random = () => crypto.randomBytes(32).toString("base64url");
const isString = (value) => typeof value === "string" && value.length > 0;

function oauthError(res, status, error, description) {
  return res.status(status).set("Cache-Control", "no-store").json({ error, error_description: description });
}

// Só https, ou http em localhost (clientes de desenvolvimento).
function validRedirectUri(value) {
  if (!isString(value) || value.length > 500) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

function redirectWith(res, redirectUri, params) {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, value);
  }
  return res.redirect(302, url.toString());
}

// Emite um par de tokens novo para a concessão (usuário + cliente).
async function issueTokens({ userId, clientId, resource, existing }) {
  const access = random();
  const refresh = random();
  const now = Date.now();
  const fields = {
    accessHash: hash(access),
    refreshHash: hash(refresh),
    accessExpiresAt: new Date(now + ACCESS_TTL_S * 1000),
    refreshExpiresAt: new Date(now + REFRESH_TTL_S * 1000),
  };
  if (existing) await OAuthToken.updateOne({ _id: existing._id }, { $set: fields });
  else await OAuthToken.create({ userId, clientId, resource, ...fields });
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_S,
    refresh_token: refresh,
    scope: SCOPE,
  };
}

// Valida um access token e devolve a concessão (ou null).
async function authenticateAccessToken(raw) {
  if (!isString(raw)) return null;
  const token = await OAuthToken.findOne({
    accessHash: hash(raw),
    revokedAt: null,
    accessExpiresAt: { $gt: new Date() },
  });
  if (!token) return null;
  if (!token.lastUsedAt || Date.now() - token.lastUsedAt.getTime() > 60_000) {
    void OAuthToken.updateOne({ _id: token._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
  }
  return token;
}

// Código de autorização de uso único, criado quando o usuário aprova.
async function createAuthorizationCode({ userId, request }) {
  const code = random();
  await OAuthCode.create({
    codeHash: hash(code),
    userId,
    clientId: request.clientId,
    redirectUri: request.redirectUri,
    codeChallenge: request.codeChallenge,
    resource: request.resource,
  });
  return code;
}

const router = express.Router();
const open = cors({ origin: "*", credentials: false });
const jsonBody = express.json({ limit: "50kb" });
const formBody = express.urlencoded({ extended: false, limit: "50kb" });

const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
const tokenLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });

// --- Descoberta ---------------------------------------------------------

const protectedResourceMetadata = (resource, name) => (req, res) => {
  res.json({
    resource: resource(),
    authorization_servers: [env.publicApiUrl],
    bearer_methods_supported: ["header"],
    scopes_supported: [SCOPE],
    resource_name: name,
  });
};

function authorizationServerMetadata(req, res) {
  res.json({
    issuer: env.publicApiUrl,
    authorization_endpoint: `${env.publicApiUrl}/oauth/authorize`,
    token_endpoint: `${env.publicApiUrl}/oauth/token`,
    registration_endpoint: `${env.publicApiUrl}/oauth/register`,
    revocation_endpoint: `${env.publicApiUrl}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [SCOPE],
  });
}

router.options(/^\/(\.well-known|oauth)\//, open);
router.get(
  ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"],
  open,
  protectedResourceMetadata(resourceUrl, "MacroWeek"),
);
router.get("/.well-known/oauth-protected-resource/mcp/blog", open, protectedResourceMetadata(blogResourceUrl, "MacroWeek Blog (administradores)"));
router.get(
  [
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-authorization-server/mcp",
    "/.well-known/oauth-authorization-server/mcp/blog",
    "/.well-known/openid-configuration",
  ],
  open,
  authorizationServerMetadata,
);

// --- Registro dinâmico de clientes (RFC 7591) ---------------------------

router.post("/oauth/register", open, registerLimiter, jsonBody, async (req, res, next) => {
  try {
    const { client_name: name, redirect_uris: uris } = req.body || {};
    if (!Array.isArray(uris) || uris.length < 1 || uris.length > 10 || !uris.every(validRedirectUri)) {
      return res.status(400).json({
        error: "invalid_redirect_uri",
        error_description: "redirect_uris deve ter de 1 a 10 URLs https (ou http em localhost), sem fragmento.",
      });
    }
    const client = await OAuthClient.create({
      clientId: crypto.randomUUID(),
      name: isString(name) ? name.trim().slice(0, 100) : "Aplicativo",
      redirectUris: [...new Set(uris)],
    });
    return res.status(201).json({
      client_id: client.clientId,
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    });
  } catch (error) {
    return next(error);
  }
});

// --- Autorização --------------------------------------------------------

router.get("/oauth/authorize", async (req, res, next) => {
  try {
    const q = req.query;
    const client = isString(q.client_id) ? await OAuthClient.findOne({ clientId: q.client_id }) : null;
    // Sem cliente ou redirect_uri conhecido não há para onde devolver o erro: mostra aqui.
    if (!client || !isString(q.redirect_uri) || !client.redirectUris.includes(q.redirect_uri)) {
      return res.status(400).type("text/plain").send("Pedido de autorização inválido: cliente ou redirect_uri desconhecido.");
    }
    const state = isString(q.state) ? q.state : undefined;
    const fail = (error, description) =>
      redirectWith(res, q.redirect_uri, { error, error_description: description, state });

    if (q.response_type !== "code") return fail("unsupported_response_type", "Use response_type=code.");
    if (!isString(q.code_challenge) || q.code_challenge_method !== "S256") {
      return fail("invalid_request", "PKCE com code_challenge_method=S256 é obrigatório.");
    }
    // RFC 8707: o cliente diz para qual MCP quer o token (diário ou blog). Sem o parâmetro, diário.
    const resource = isString(q.resource) ? q.resource.replace(/\/+$/, "") : resourceUrl();
    if (!knownResources().includes(resource)) return fail("invalid_target", "resource desconhecido.");

    // O pedido fica ligado ao navegador que abriu esta URL (cookie HttpOnly): quem recebe só o
    // link da tela de consentimento, em outro navegador, não consegue decidir.
    const rid = crypto.randomBytes(16).toString("hex");
    const nonce = crypto.randomBytes(16).toString("base64url");
    await OAuthRequest.create({
      rid,
      browserHash: hash(nonce),
      clientId: client.clientId,
      redirectUri: q.redirect_uri,
      state,
      codeChallenge: q.code_challenge,
      resource,
    });
    res.append(
      "Set-Cookie",
      `${bindingCookieName(rid)}=${nonce}; Path=/api/oauth/requests/${rid}; Max-Age=600; HttpOnly; SameSite=Lax${
        env.publicApiUrl.startsWith("https:") ? "; Secure" : ""
      }`,
    );
    return res.redirect(302, `${env.publicAppUrl}/connect?request=${rid}`);
  } catch (error) {
    return next(error);
  }
});

// --- Token --------------------------------------------------------------

router.post("/oauth/token", open, tokenLimiter, formBody, jsonBody, async (req, res, next) => {
  try {
    const body = req.body || {};
    const client = isString(body.client_id) ? await OAuthClient.findOne({ clientId: body.client_id }) : null;
    if (!client) return oauthError(res, 401, "invalid_client", "client_id desconhecido.");

    if (body.grant_type === "authorization_code") {
      if (!isString(body.code) || !isString(body.code_verifier) || !isString(body.redirect_uri)) {
        return oauthError(res, 400, "invalid_request", "code, code_verifier e redirect_uri são obrigatórios.");
      }
      // Uso único: marca como usado antes de validar o resto.
      const code = await OAuthCode.findOneAndUpdate(
        { codeHash: hash(body.code), used: false },
        { $set: { used: true } },
      );
      const challenge = crypto.createHash("sha256").update(body.code_verifier).digest("base64url");
      if (
        !code ||
        code.clientId !== client.clientId ||
        code.redirectUri !== body.redirect_uri ||
        code.codeChallenge !== challenge
      ) {
        return oauthError(res, 400, "invalid_grant", "Código inválido, expirado ou já usado.");
      }
      const tokens = await issueTokens({ userId: code.userId, clientId: client.clientId, resource: code.resource });
      return res.set("Cache-Control", "no-store").json(tokens);
    }

    if (body.grant_type === "refresh_token") {
      if (!isString(body.refresh_token)) return oauthError(res, 400, "invalid_request", "refresh_token é obrigatório.");
      const existing = await OAuthToken.findOne({
        refreshHash: hash(body.refresh_token),
        clientId: client.clientId,
        revokedAt: null,
        refreshExpiresAt: { $gt: new Date() },
      });
      if (!existing) return oauthError(res, 400, "invalid_grant", "refresh_token inválido, expirado ou revogado.");
      const tokens = await issueTokens({ existing });
      return res.set("Cache-Control", "no-store").json(tokens);
    }

    return oauthError(res, 400, "unsupported_grant_type", "Use authorization_code ou refresh_token.");
  } catch (error) {
    return next(error);
  }
});

// --- Revogação (RFC 7009) -----------------------------------------------

router.post("/oauth/revoke", open, tokenLimiter, formBody, jsonBody, async (req, res, next) => {
  try {
    const raw = req.body?.token;
    if (isString(raw)) {
      const digest = hash(raw);
      await OAuthToken.updateOne({ $or: [{ accessHash: digest }, { refreshHash: digest }] }, { $set: { revokedAt: new Date() } });
    }
    return res.status(200).end();
  } catch (error) {
    return next(error);
  }
});

module.exports = {
  oauthRouter: router,
  authenticateAccessToken,
  createAuthorizationCode,
  redirectUriWith: (redirectUri, params) => {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, value);
    }
    return url.toString();
  },
  resourceUrl,
  blogResourceUrl,
};
