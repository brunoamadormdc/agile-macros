// API usada pela SPA: tela de consentimento do OAuth e lista de conexões do usuário.
// Montada em /api depois de requireAuth.

const express = require("express");
const OAuthClient = require("../models/OAuthClient");
const OAuthRequest = require("../models/OAuthRequest");
const OAuthToken = require("../models/OAuthToken");
const { track } = require("../utils/analytics");
const User = require("../models/User");
const { LEGAL_VERSION } = require("../config/legal");
const { createAuthorizationCode, redirectUriWith, resourceUrl } = require("./oauth");

const router = express.Router();
const ID = /^[a-f\d]{24}$/i;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function loadRequest(id) {
  const request = ID.test(id) ? await OAuthRequest.findById(id) : null;
  if (!request) throw httpError(404, "Pedido de conexão não encontrado ou expirado. Volte ao app e tente de novo.");
  const client = await OAuthClient.findOne({ clientId: request.clientId });
  if (!client) throw httpError(404, "Aplicativo desconhecido.");
  return { request, client };
}

router.get("/requests/:id", async (req, res, next) => {
  try {
    const { client, request } = await loadRequest(req.params.id);
    return res.json({ clientName: client.name, redirectHost: new URL(request.redirectUri).host });
  } catch (error) {
    return next(error);
  }
});

router.post("/requests/:id/decision", async (req, res, next) => {
  try {
    const { request, client } = await loadRequest(req.params.id);
    if (req.body?.approve === true) {
      // Conectar um assistente externo é compartilhar dados de saúde: exige o aceite vigente.
      const user = await User.findById(req.user.id).select("consent").lean();
      if (user?.consent?.version !== LEGAL_VERSION) {
        throw httpError(403, "Aceite os Termos de Uso e a Política de Privacidade no app antes de conectar um assistente.");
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
