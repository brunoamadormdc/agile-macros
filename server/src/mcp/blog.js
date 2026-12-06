// MCP de publicação do blog em POST /mcp/blog, restrito a administradores (ADMIN_EMAILS).
//
// É APARTADO do MCP do diário (/mcp): endpoint, ferramentas e instruções próprios, e o token OAuth
// só vale aqui se foi emitido para este recurso (ver oauth.js e transporte em transport.js).
// O administrador pede ao ChatGPT/Claude que escreva; ele revisa pelo preview e só então manda publicar.

const User = require("../models/User");
const Event = require("../models/Event");
const { isAdminEmail } = require("../middlewares/auth");
const { definitions, callBlogTool } = require("../blog/tools");
const { INSTRUCTIONS } = require("../blog/guide");
const { createMcpRouter } = require("./transport");

const SERVER_INFO = { name: "macroweek-blog", title: "MacroWeek Blog (administradores)", version: "1.0.0" };

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const PUBLIC_CHANGE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

const ANNOTATIONS = {
  get_editorial_guide: READ,
  list_posts: READ,
  get_post: READ,
  seo_audit: READ,
  set_post_image: PUBLIC_CHANGE,
  remove_post_image: PUBLIC_CHANGE,
  preview_post: READ,
  lookup_taco: READ,
  calc_tdee: READ,
  create_post: WRITE,
  update_post: PUBLIC_CHANGE, // em artigo publicado muda a página pública (exige confirm_token)
  patch_post: PUBLIC_CHANGE,
  revert_post: PUBLIC_CHANGE,
  publish_post: PUBLIC_CHANGE,
  unpublish_post: PUBLIC_CHANGE,
};

const tools = definitions.map((tool) => ({
  name: tool.name,
  description: tool.description,
  inputSchema: tool.parameters,
  annotations: ANNOTATIONS[tool.name] || {},
  ...(tool.meta ? { _meta: tool.meta } : {}),
}));
for (const tool of tools) {
  if (!ANNOTATIONS[tool.name]) throw new Error(`Falta annotation para a ferramenta do blog "${tool.name}".`);
}

// Só administradores, conferido a cada chamada: tirar o e-mail de ADMIN_EMAILS revoga na hora.
async function authorize(grant) {
  const user = await User.findById(grant.userId).select("email").lean();
  return isAdminEmail(user?.email);
}

async function run(name, args, grant, cid) {
  const started = Date.now();
  let result;
  let ok = true;
  try {
    result = await callBlogTool(name, args, { userId: grant.userId, channel: "mcp-blog", cid, tool: name });
    ok = !result?.error;
  } catch (error) {
    console.error(JSON.stringify({ evt: "mcp_blog_error", cid, tool: name, message: error.message }));
    result = { error: "Falha interna ao executar a ferramenta. Tente de novo." };
    ok = false;
  }
  const ms = Date.now() - started;
  // Trilha de auditoria: quem fez o quê (sem o texto dos artigos).
  console.log(JSON.stringify({ evt: "mcp_blog_call", cid, tool: name, client: grant.clientId, ok, ms }));
  void Event.create({
    name: "mcp_blog_call",
    userId: grant.userId,
    props: { tool: name, clientId: grant.clientId, ok, ms, cid, ...(result?.id ? { postId: result.id } : {}), ...(result?.status ? { status: result.status } : {}) },
  }).catch(() => {});
  if (!ok) result = { ...result, request_id: cid };
  return { content: [{ type: "text", text: JSON.stringify(result) }], isError: !ok };
}

const router = createMcpRouter({ path: "/mcp/blog", serverInfo: SERVER_INFO, instructions: INSTRUCTIONS, tools, run, authorize });

module.exports = { blogMcpRouter: router, blogTools: tools };
