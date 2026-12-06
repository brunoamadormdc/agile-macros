// API usada pela SPA: tela de consentimento do OAuth e lista de conexões do usuário.
// Montada em /api depois de requireAuth.

const crypto = require("crypto");
const express = require("express");
const OAuthClient = require("../models/OAuthClient");
const OAuthRequest = require("../models/OAuthRequest");
const OAuthToken = require("../models/OAuthToken");
const { track } = require("../utils/analytics");
const User = require("../models/User");
const { LEGAL_VERSION } = require("../config/legal");
const { createAuthorizationCode, redirectUriWith, resourceUrl, blogResourceUrl } = require("./oauth");
const { isAdminEmail } = require("../middlewares/auth");
const { clientTrust, bindingCookieName, readCookie } = require("./clients");

const router = express.Router();
const RID = /^[a-f\d]{32}$/;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

// Carrega o pedido e confere que quem decide é o navegador que abriu o /oauth/authorize.
async function loadRequest(req) {
  const rid = String(req.params.id || "");
  const request = RID.test(rid) ? await OAuthRequest.findOne({ rid }) : null;
  if (!request) throw httpError(404, "Pedido de conexão não encontrado ou expirado. Volte ao assistente e tente de novo.");
  const nonce = readCookie(req, bindingCookieName(rid));
  const given = crypto.createHash("sha256").update(nonce).digest("hex");
  const ok =
    nonce &&
    given.length === request.browserHash.length &&
    crypto.timingSafeEqual(Buffer.from(given), Buffer.from(request.browserHash));
  if (!ok) {
    throw httpError(
      403,
      "Este pedido de conexão não foi iniciado neste navegador. Abra a conexão de novo a partir do seu assistente (Claude, ChatGPT).",
    );
  }
  const client = await OAuthClient.findOne({ clientId: request.clientId });
  if (!client) throw httpError(404, "Aplicativo desconhecido.");
  return { request, client };
}

router.get("/requests/:id", async (req, res, next) => {
  try {
    const { client, request } = await loadRequest(req);
    const { trust, displayName, host } = clientTrust(request.redirectUri, client.name);
    const isBlog = request.resource === blogResourceUrl();
    return res.json({
      clientName: displayName,
      redirectHost: host,
      trust,
      // "blog" = publicação do blog (só administradores); "diary" = diário do usuário.
      kind: isBlog ? "blog" : "diary",
      allowed: !isBlog || isAdminEmail(req.user.email),
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/requests/:id/decision", async (req, res, next) => {
  try {
    const { request, client } = await loadRequest(req);
    const { trust } = clientTrust(request.redirectUri, client.name);
    if (req.body?.approve === true) {
      // O publicador do blog é restrito: quem não é administrador não recebe nem o código.
      if (request.resource === blogResourceUrl() && !isAdminEmail(req.user.email)) {
        throw httpError(403, "Somente administradores podem conectar o publicador do blog.");
      }
      // Conectar um assistente externo é compartilhar dados de saúde: exige o aceite vigente.
      const user = await User.findById(req.user.id).select("consent").lean();
      if (user?.consent?.version !== LEGAL_VERSION) {
        throw httpError(403, "Aceite os Termos de Uso e a Política de Privacidade no app antes de conectar um assistente.");
      }
      if (trust !== "verified" && req.body?.acknowledgeUnverified !== true) {
        throw httpError(400, "Este aplicativo não é verificado: confirme que você iniciou a conexão e conhece o aplicativo.");
      }
    }
    // Uso único: apaga o pedido antes de responder.
    const taken = await OAuthRequest.findOneAndDelete({ _id: request._id });
    if (!taken) throw httpError(404, "Este pedido de conexão já foi respondido.");

    if (req.body?.approve === true) {
      const code = await createAuthorizationCode({ userId: req.user.id, request });
      track(req, "mcp_connected", { userId: req.user.id, props: { clientId: client.clientId, clientName: client.name } });
      return res.json({ redirectTo: redirectUriWith(request.redirectUri, { code, state: request.state }) });
    }
    return res.json({
      redirectTo: redirectUriWith(request.redirectUri, {
        error: "access_denied",
        error_description: "O usuário negou o acesso.",
        state: request.state,
      }),
    });
  } catch (error) {
    return next(error);
  }
});

// Aplicativos com acesso ao diário do usuário.
router.get("/connections", async (req, res, next) => {
  try {
    const grants = await OAuthToken.find({
      userId: req.user.id,
      revokedAt: null,
      refreshExpiresAt: { $gt: new Date() },
    })
      .sort({ createdAt: -1 })
      .lean();
    const clients = await OAuthClient.find({ clientId: { $in: grants.map((g) => g.clientId) } }).lean();
    const names = Object.fromEntries(clients.map((c) => [c.clientId, c.name]));
    return res.json({
      mcpUrl: resourceUrl(),
      connections: grants.map((g) => ({
        id: String(g._id),
        name: names[g.clientId] || "Aplicativo",
        connectedAt: g.createdAt,
        lastUsedAt: g.lastUsedAt,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

router.delete("/connections/:id", async (req, res, next) => {
  try {
    if (!ID.test(req.params.id)) throw httpError(404, "Conexão não encontrada.");
    const result = await OAuthToken.updateOne(
      { _id: req.params.id, userId: req.user.id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    if (!result.matchedCount) throw httpError(404, "Conexão não encontrada.");
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
