const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const env = {
  port: process.env.PORT ? Number(process.env.PORT) : 4000,
  mongoUri: process.env.MONGODB_URI,
  freeLaunchMode: process.env.FREE_LAUNCH_MODE === "true",
  paymentsEnabled: process.env.PAYMENTS_ENABLED === "true",
  weeklyTargetKcal: process.env.WEEKLY_TARGET_KCAL
    ? Number(process.env.WEEKLY_TARGET_KCAL)
    : 14000,
  jwtSecret: process.env.JWT_SECRET,
  // Leitura de rótulo por foto (visão). Sem chave, o recurso fica indisponível.
  openaiApiKey: process.env.OPENAI_API_KEY,
  labelModel: process.env.OPENAI_LABEL_MODEL || "gpt-4.1-mini",
  labelScansPerDay: process.env.LABEL_SCANS_PER_DAY
    ? Number(process.env.LABEL_SCANS_PER_DAY)
    : 10,
  // Assistente de registro por conversa (agente com ferramentas).
  // Qualquer provedor compatível com a API de chat da OpenAI. Sem chave própria,
  // usa a da OpenAI.
  assistantApiKey: process.env.ASSISTANT_API_KEY || process.env.OPENAI_API_KEY,
  assistantBaseUrl: (process.env.ASSISTANT_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
  assistantTimeoutMs: process.env.ASSISTANT_TIMEOUT_MS ? Number(process.env.ASSISTANT_TIMEOUT_MS) : 120000,
  assistantModel: process.env.OPENAI_ASSISTANT_MODEL || "gpt-4.1-mini",
  assistantMessagesPerDay: process.env.ASSISTANT_MESSAGES_PER_DAY
    ? Number(process.env.ASSISTANT_MESSAGES_PER_DAY)
    : 30,
  assistantMaxClarifications: process.env.ASSISTANT_MAX_CLARIFICATIONS
    ? Number(process.env.ASSISTANT_MAX_CLARIFICATIONS)
    : 3,
  // URLs públicas: o MCP/OAuth precisa declará-las nos metadados e redirecionar para a tela de consentimento.
  publicApiUrl: (process.env.PUBLIC_API_URL || "http://localhost:4000").replace(/\/+$/, ""),
  // Site institucional (landing) e blog: usado nos links de pré-visualização e de artigos do MCP de publicação.
  publicSiteUrl: (process.env.PUBLIC_SITE_URL || "https://macroweek.com.br").replace(/\/+$/, ""),
  publicAppUrl: (process.env.PUBLIC_APP_URL || process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, ""),
  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
  // E-mails (contas já cadastradas) com acesso ao painel /admin.
  adminEmails: (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
  // Email Config
  smtpHost: process.env.SMTP_HOST,
  smtpPort: process.env.SMTP_PORT,
  smtpUser: process.env.SMTP_USER,
  smtpPass: process.env.SMTP_PASS,
  smtpFrom: process.env.SMTP_FROM,
  rateLimitMax: process.env.RATE_LIMIT_MAX
    ? Number(process.env.RATE_LIMIT_MAX)
    : 2000,
  rateLimitWindowMs: process.env.RATE_LIMIT_WINDOW_MS
    ? Number(process.env.RATE_LIMIT_WINDOW_MS)
    : 15 * 60 * 1000,
  // MCP: tempo mínimo entre criar e confirmar um rascunho (o usuário precisa ler e responder).
  mcpMinReviewMs: process.env.MCP_MIN_REVIEW_MS !== undefined ? Number(process.env.MCP_MIN_REVIEW_MS) : 4000,
};

module.exports = env;
