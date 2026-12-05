# MCP e OAuth

Servidor MCP remoto do MacroWeek, para usar o diário no Claude e no ChatGPT.

```
Claude / ChatGPT ──OAuth 2.1 (PKCE)──► /oauth/* ──► tela /connect na SPA (usuário permite)
        │
        └─ Bearer ──► POST /mcp (JSON-RPC) ──► assistant/tools.js ──► banco de alimentos, diário, rascunhos
```

- **Sem custo de IA.** O modelo é do cliente; as ferramentas só consultam e gravam.
- **Mesmas ferramentas do assistente do app** (`assistant/tools.js`) mais `get_today`.
  `confirm_draft` existe aqui porque quem conversa é o modelo do cliente; a descrição
  e as anotações MCP (`destructiveHint`) pedem confirmação explícita do usuário.
- **OAuth:** `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`,
  `POST /oauth/register`, `GET /oauth/authorize`, `POST /oauth/token`, `POST /oauth/revoke`.
  Clientes públicos, PKCE S256 obrigatório, redirect_uri exata (https ou localhost).
  Tokens opacos em hash; refresh rotativo; revogação vale na hora.
- **Limite técnico:** 60 chamadas por minuto por usuário em `/mcp`.
- **Telemetria:** evento `mcp_call` (ferramenta, cliente, sucesso, ms), sem conteúdo do diário.

Configuração: `PUBLIC_API_URL` e `PUBLIC_APP_URL` (ver AGENTS.md). Conector a cadastrar:
`<PUBLIC_API_URL>/mcp`.
