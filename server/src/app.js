const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const mongoSanitize = require("express-mongo-sanitize");
const xss = require("xss-clean");
const rateLimit = require("express-rate-limit");
const routes = require("./routes");
const { errorHandler, notFoundHandler } = require("./middlewares/error");
const env = require("./config/env");
const paymentController = require("./controllers/paymentController");
const { oauthRouter } = require("./mcp/oauth");
const { mcpRouter } = require("./mcp/server");

const app = express();

app.set("trust proxy", 1); // Indispensável para pegar o IP real através do Nginx

// Security Headers
app.use(helmet());

// MCP e OAuth: clientes de IA (Claude, ChatGPT) chamam fora do navegador, sem cookies;
// têm CORS e parsers próprios, por isso ficam antes do CORS restrito e do sanitizador de XSS.
app.use(oauthRouter);
app.use(mcpRouter);

// CORS - Restricted to known origins
const allowedOrigins = [
  'https://macroweek.com.br',
  'https://www.macroweek.com.br',
  'https://app.macroweek.com.br',
  'https://api.macroweek.com.br',
  'http://localhost:5173',
  'http://localhost:3000',
];
app.use(cors({
  origin: function (origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
}));

// Stripe Webhook - MUST be before express.json() to get raw body
app.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  paymentController.handleWebhook,
);

// Body parser
app.use(express.json({ limit: "10mb" })); // Increased limit for image uploads

// Data sanitization against NoSQL query injection
app.use(mongoSanitize());

// Data sanitization against XSS
app.use(xss());

// Global Rate Limiting - Basic protection against DDoS / Brute Force
const globalLimiter = rateLimit({
  windowMs: env.rateLimitWindowMs,
  max: env.rateLimitMax,
  message: "Too many requests from this IP, please try again later",
});
// Apply global limiter to all routes starting with /api
app.use("/api", globalLimiter);

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api", routes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
