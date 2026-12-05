const Event = require("../models/Event");

const ANON_ID_PATTERN = /^[\w-]{8,64}$/;

// Lê o identificador anônimo enviado pelo cliente (header X-Anon-Id).
function getAnonId(req) {
  const value = req?.headers?.["x-anon-id"];
  return typeof value === "string" && ANON_ID_PATTERN.test(value)
    ? value
    : null;
}

// Registra um evento sem nunca bloquear nem derrubar a requisição.
function track(req, name, { userId, props } = {}) {
  void Event.create({
    name,
    userId: userId ? String(userId) : null,
    anonId: getAnonId(req),
    props: props || {},
  }).catch((error) => {
    console.error("Unable to track event", name, error.message);
  });
}

module.exports = { track, getAnonId, ANON_ID_PATTERN };
