#!/usr/bin/env bash
# Acesso à VPS de produção do MacroWeek (verificações e deploy).
#
# A conexão usa o alias SSH "propostacerta-vps" definido em ~/.ssh/config
# (HostName 161.97.82.106, User pcadmin, chave ~/.ssh/propostacerta_admin).
# Nenhuma chave ou segredo é guardado neste repositório. A VPS é compartilhada
# com Propostacerta e LicitaFoco: NÃO mexa em nginx, mongod ou processos que
# não sejam do MacroWeek.
#
# Uso: scripts/vps.sh <comando>
#   check     alias, conectividade e respostas HTTP dos três domínios
#   status    commit/branch remoto, árvore suja, processos pm2 e idade do web/dist
#   logs [n]  últimas n linhas (padrão 50) dos logs da API (pm2)
#   diff      commits locais ainda ausentes na VPS (origin/<branch> vs. HEAD remoto)
#   deploy [--landing] [--yes]
#             git pull --ff-only, npm ci se o lock mudou, build da SPA, restart da API;
#             --landing também faz nuxt build e reload do mw-landing; --yes pula a confirmação
#   ssh       shell interativo na VPS

set -euo pipefail

HOST="${MW_VPS_HOST:-propostacerta-vps}"
REMOTE_DIR="${MW_VPS_DIR:-/home/projetos/agile-macros}"
PM2_BIN="/root/.nvm/versions/node/v20.20.0/bin/pm2"
NODE_BIN_DIR="/root/.nvm/versions/node/v20.20.0/bin"
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=15 "$HOST")

# O app roda como root, então os comandos remotos passam por sudo -n.
remote() { "${SSH[@]}" "$@"; }
remote_root() {
  # $1 = script bash executado como root dentro de REMOTE_DIR
  "${SSH[@]}" "sudo -n env PATH=$NODE_BIN_DIR:\$PATH bash -c $(printf '%q' "cd $REMOTE_DIR && $1")"
}

cmd="${1:-}"
case "$cmd" in
  check)
    if ! ssh -G "$HOST" | grep -q '^hostname '; then
      echo "Alias '$HOST' não encontrado em ~/.ssh/config" >&2
      exit 1
    fi
    remote 'hostname; uptime'
    for url in https://macroweek.com.br https://app.macroweek.com.br https://api.macroweek.com.br/health; do
      printf '%s -> ' "$url"
      curl -s -o /dev/null -w '%{http_code}\n' --max-time 15 "$url"
    done
    ;;
  status)
    remote_root '
      echo "branch/commit:"; git log -1 --format="%h %s" ; git rev-parse --abbrev-ref HEAD
      echo "alterações não commitadas:"; git status --short | head -20
      echo "web/dist:"; stat -c "%y" web/dist/index.html
      echo "pm2:"; pm2 list
    '
    ;;
  logs)
    n="${2:-50}"
    [[ "$n" =~ ^[0-9]+$ ]] || { echo "n deve ser numérico" >&2; exit 2; }
    remote_root "pm2 logs mw-api --nostream --lines $n"
    ;;
  diff)
    branch="$(git rev-parse --abbrev-ref HEAD)"
    remote_sha="$(remote_root 'git rev-parse HEAD')"
    echo "VPS em $remote_sha; local em $(git rev-parse HEAD) ($branch)"
    git log --oneline "${remote_sha}..HEAD" 2>/dev/null || echo "Commit da VPS não existe localmente (git fetch)."
    ;;
  deploy)
    landing=false
    assume_yes=false
    for flag in "${@:2}"; do
      case "$flag" in
        --landing) landing=true ;;
        --yes) assume_yes=true ;;
        *) echo "Flag desconhecida: $flag" >&2; exit 2 ;;
      esac
    done
    branch="$(git rev-parse --abbrev-ref HEAD)"
    if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
      echo "Aviso: há alterações não commitadas; elas NÃO vão para a VPS (só o que está em origin/$branch)." >&2
    fi
    git fetch -q origin "$branch"
    if [[ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/$branch")" ]]; then
      echo "HEAD local difere de origin/$branch; faça push antes do deploy." >&2
      exit 1
    fi
    echo "Deploy de $(git log -1 --format='%h %s') (branch $branch) em $HOST:$REMOTE_DIR$($landing && echo ' + landing')"
    if ! $assume_yes; then
      read -r -p "Confirmar? [s/N] " ans
      [[ "$ans" == "s" || "$ans" == "S" ]] || { echo "Cancelado."; exit 1; }
    fi
    remote_root "
      set -e
      [ \"\$(git rev-parse --abbrev-ref HEAD)\" = '$branch' ] || { echo 'Branch remoto difere de $branch' >&2; exit 1; }
      old=\$(git rev-parse HEAD)
      git pull --ff-only origin '$branch'
      if ! git diff --quiet \"\$old\" HEAD -- package-lock.json; then npm ci; fi
      npm --prefix web run build
      pm2 restart mw-api --update-env
      if $landing; then
        cd landing_page
        if ! git diff --quiet \"\$old\" HEAD -- package-lock.json; then npm ci --no-audit --no-fund; fi
        NUXT_PUBLIC_APP_URL=https://app.macroweek.com.br NUXT_PUBLIC_API_URL=https://api.macroweek.com.br npx nuxt build
        cd ..
        pm2 reload ecosystem.config.js --only mw-landing --update-env
      fi
      pm2 list
    "
    echo "Verificando..."
    "$0" check
    ;;
  ssh)
    exec ssh "$HOST"
    ;;
  *)
    sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
