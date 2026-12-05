#!/usr/bin/env bash
# Confere os cabeçalhos de segurança dos três hosts de produção (somente leitura).
set -uo pipefail
fail=0
check() { # url, header, trecho esperado
  local value
  value="$(curl -sI --max-time 15 "$1" | tr -d '\r' | grep -i "^$2:" | head -1)"
  if [[ "$value" == *"$3"* ]]; then echo "OK    $1  $2: $3"; else echo "FALTA $1  $2 (esperado: $3)"; fail=1; fi
}
for url in https://app.macroweek.com.br/connect https://macroweek.com.br/ https://api.macroweek.com.br/health; do
  check "$url" strict-transport-security "max-age="
  check "$url" x-content-type-options "nosniff"
  check "$url" content-security-policy "frame-ancestors"
done
check https://app.macroweek.com.br/connect x-frame-options "DENY"
check https://macroweek.com.br/ x-frame-options "DENY"
exit $fail
