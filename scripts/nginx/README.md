# Cabeçalhos de segurança no nginx

Os cabeçalhos do app e do site são aplicados no nginx da VPS (a API já os recebe do helmet).
Este diretório guarda o que deve estar lá; a aplicação é manual porque o nginx é compartilhado
com outros projetos e a configuração não é versionada aqui.

## Aplicar

1. Copie os arquivos para a VPS (por exemplo `/etc/nginx/snippets/`).
2. No `server { listen 443 ... }` de `app.macroweek.com.br`, dentro do bloco, adicione:
   `include snippets/app-security-headers.conf;`
   e, no de `macroweek.com.br`/`www`: `include snippets/site-security-headers.conf;`
3. **Atenção à herança do nginx:** `add_header` declarado em um `location` anula os do `server`.
   No app, `location /assets/` e o `location ~* (sw\.js|workbox-...)` têm `add_header Cache-Control`,
   então não herdam estes cabeçalhos. Isso é aceitável (CSP e `frame-ancestors` importam nas páginas HTML,
   servidas por `location /`, que não tem `add_header`). Se quiser os cabeçalhos também neles, repita o
   `include` dentro desses blocos.
4. `sudo nginx -t && sudo systemctl reload nginx`.
5. Confira: `scripts/check-headers.sh`.

## Antes de aplicar a CSP do app

A CSP foi testada localmente contra o build da SPA (login, telas principais, leitor de código de
barras em WebAssembly e tela de consentimento) sem violações. Teste também no navegador de verdade
depois de aplicar (console aberto) e, se algo for bloqueado, ajuste a diretiva correspondente em vez de
afrouxar a política inteira. O `connect-src` precisa listar a URL da API (`VITE_API_URL`).

## Reverter

Remova os `include` e recarregue o nginx.
