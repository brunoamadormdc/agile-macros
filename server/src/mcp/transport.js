// Transporte MCP remoto (Streamable HTTP, sem sessão), compartilhado pelo MCP do diário (/mcp,
// server.js) e pelo MCP de publicação do blog (/mcp/blog, blog.js). Cada instância tem o seu
// caminho, as suas ferramentas e o seu `resource` OAuth: um token emitido para um não vale no outro.

const express = require("express");
const crypto = require("crypto");
const cors = require("cors");
const env = require("../config/env");
const { authenticateAccessToken } = require("./oauth");

const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const rpcResult = (id, result) => ({ jsonrpc: "2.0", id, result });

const mcpCors = cors({
  origin: "*",
  credentials: false,
  allowedHeaders: ["Authorization", "Content-Type", "Accept", "MCP-Protocol-Version", "Mcp-Session-Id"],
  exposedHeaders: ["WWW-Authenticate"],
});

// Limite técnico por usuário (proteção contra clientes em laço, não cobrança). Conta MENSAGENS
// JSON-RPC, não requisições HTTP: um lote de 20 mensagens consome 20 do orçamento.
const CALLS_PER_MINUTE = 60;
const callLog = new Map(); // "caminho:usuário" -> timestamps (ms) dentro da janela
setInterval(() => {
  const cutoff = Date.now() - 60 * 1000;
  for (const [key, hits] of callLog) if (!hits.some((t) => t > cutoff)) callLog.delete(key);
}, 60 * 1000).unref();

// Reserva `count` chamadas; devolve os segundos até liberar, ou 0 se coube.
function takeCalls(key, count) {
  const now = Date.now();
  const hits = (callLog.get(key) || []).filter((t) => now - t < 60 * 1000);
  if (hits.length + count > CALLS_PER_MINUTE) {
    callLog.set(key, hits);
    return Math.max(1, Math.ceil((hits[0] + 60 * 1000 - now) / 1000));
  }
  for (let i = 0; i < count; i += 1) hits.push(now);
  callLog.set(key, hits);
  return 0;
}

// path: "/mcp" ou "/mcp/blog". run(name, args, grant, cid) devolve { content, isError }.
// authorize(grant) (opcional) decide se o dono do token pode usar este MCP (ex.: só administradores).
function createMcpRouter({ path, serverInfo, instructions, tools, run, authorize }) {
  const resource = `${env.publicApiUrl}${path}`;
  const toolNames = new Set(tools.map((tool) => tool.name));

  async function handleMessage(message, grant, cid) {
    if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      return rpcError(message?.id, -32600, "Requisição JSON-RPC inválida.");
    }
    const { id, method, params } = message;
    const isNotification = id === undefined || id === null;
    if (isNotification) return null; // notifications/initialized etc.: nada a responder

    switch (method) {
      case "initialize": {
        const asked = params?.protocolVersion;
        return rpcResult(id, {
          protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo,
          instructions,
        });
      }
      case "ping":
        return rpcResult(id, {});
      case "tools/list":
        return rpcResult(id, { tools });
      case "tools/call": {
        const name = params?.name;
        if (typeof name !== "string" || !toolNames.has(name)) {
          return rpcError(id, -32602, `Ferramenta desconhecida: ${name}`);
        }
        return rpcResult(id, await run(name, params.arguments || {}, grant, cid));
      }
      default:
        return rpcError(id, -32601, `Método não suportado: ${method}`);
    }
  }

  function unauthorized(res) {
    return res
      .status(401)
      .set("WWW-Authenticate", `Bearer resource_metadata="${env.publicApiUrl}/.well-known/oauth-protected-resource${path}"`)
      .json({ error: "unauthorized", error_description: "Token de acesso ausente, inválido, revogado ou emitido para outro recurso." });
  }

  async function requireGrant(req, res, next) {
    try {
      const header = req.headers.authorization || "";
      const grant = header.startsWith("Bearer ") ? await authenticateAccessToken(header.slice(7)) : null;
      // Tokens antigos não guardam o recurso: sempre foram do MCP do diário.
      const grantResource = (grant?.resource || `${env.publicApiUrl}/mcp`).replace(/\/+$/, "");
      if (!grant || grantResource !== resource) return unauthorized(res);
      if (authorize && !(await authorize(grant))) {
        return res.status(403).json({ error: "forbidden", error_description: "Esta conexão é restrita a administradores." });
      }
      req.grant = grant;
      return next();
    } catch (error) {
      return next(error);
    }
  }

  const router = express.Router();
  router.options(path, mcpCors);
  router.get(path, mcpCors, (req, res) => res.status(405).set("Allow", "POST").json({ error: "method_not_allowed" }));
  router.delete(path, mcpCors, (req, res) => res.status(405).set("Allow", "POST").json({ error: "method_not_allowed" }));

  router.post(path, mcpCors, requireGrant, express.json({ limit: "200kb" }), async (req, res, next) => {
    try {
      const body = req.body;
      // Correlation id: o do cliente (se vier e for sensato) ou um novo; volta no cabeçalho.
      const sent = String(req.headers["x-request-id"] || "");
      const cid = /^[\w.-]{6,64}$/.test(sent) ? sent : crypto.randomBytes(6).toString("hex");
      res.set("X-Request-Id", cid);
      const messageCount = Array.isArray(body) ? body.length : 1;
      if (Array.isArray(body) && (!body.length || body.length > 20)) return res.status(400).json(rpcError(null, -32600, "Lote inválido."));
      const retryAfter = takeCalls(`${path}:${req.grant.userId}`, messageCount);
      if (retryAfter) {
        res.set("Retry-After", String(retryAfter));
        return res.status(429).json({ error: "rate_limited", error_description: "Muitas chamadas por minuto. Aguarde um pouco." });
      }
      if (Array.isArray(body)) {
        // Em sequência: um lote não vira 20 chamadas simultâneas no banco.
        const responses = [];
        for (const message of body) {
          const result = await handleMessage(message, req.grant, cid);
          if (result) responses.push(result);
        }
        return responses.length ? res.json(responses) : res.status(202).end();
      }
      const response = await handleMessage(body, req.grant, cid);
      return response ? res.json(response) : res.status(202).end();
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createMcpRouter };
