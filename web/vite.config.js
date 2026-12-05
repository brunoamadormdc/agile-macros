import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  if (mode === "production" && !env.VITE_API_URL) {
    throw new Error("VITE_API_URL must be defined for a production build.");
  }

  return {
    plugins: [
      vue(),
      VitePWA({
      registerType: "autoUpdate",
      // O nginx da VPS não mapeia .webmanifest (serve octet-stream); .json sai como application/json.
      manifestFilename: "manifest.json",
      devOptions: {
        enabled: true,
      },
      includeAssets: [
        "favicon.ico",
        "apple-touch-icon.png",
        "pwa-192x192.png",
        "pwa-512x512.png",
        "pwa-maskable-512x512.png",
      ],
      manifest: {
        id: "/",
        name: "MacroWeek - Saldo Semanal",
        short_name: "MacroWeek",
        description: "Controle sua alimentação com saldo semanal.",
        lang: "pt-BR",
        categories: ["health", "fitness", "lifestyle"],
        // O app abre no tema escuro por padrão; as cores evitam o flash branco.
        theme_color: "#0f172a",
        background_color: "#0f172a",
        display: "standalone",
        scope: "/",
        start_url: "/",
        orientation: "portrait",
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          {
            src: "pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg}"],
        cleanupOutdatedCaches: true,
        // Rotas da SPA caem no index.html mesmo offline.
        navigateFallback: "index.html",
      },
      }),
    ],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      port: 5173,
      host: true,
      // Acesso pelo celular via túnel (Cloudflare): a API vai pelo mesmo endereço
      // do app (VITE_API_URL=/), evitando CORS e uma segunda URL pública.
      allowedHosts: [".trycloudflare.com"],
      proxy: Object.fromEntries(
        // /mcp, /oauth e /.well-known: o conector MCP (Claude/ChatGPT) usa o mesmo endereço do túnel.
        ["/api", "/mcp", "/oauth", "/.well-known"].map((path) => [
          path,
          {
            target: "http://localhost:4000",
            // O navegador envia Origin do túnel; a API só aceita as origens do app.
            // Pelo proxy a chamada é de servidor para servidor, então o Origin sai.
            configure: (proxy) => proxy.on("proxyReq", (req) => req.removeHeader("origin")),
          },
        ]),
      ),
    },
  };
});
