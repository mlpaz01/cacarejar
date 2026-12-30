#!/usr/bin/env bash
# Publica uma versão do Cacarejar rodando no próprio servidor (terminal do navegador da Hostinger).
# Uso: bash publicar-no-servidor.sh <commit>
# Gera a versão numa pasta temporária, guarda uma cópia do que está no ar e volta sozinho se falhar.
# Não altera .env, uploads nem o banco, e não apaga arquivos extras do servidor.
main() {
  set -Eeuo pipefail
  local versao="${1:?informe o commit}"
  local app="${APP_DIR:-/var/www/cacarejar}" porta="${PORTA:-3020}" repo="${REPO:-https://github.com/mlpaz01/cacarejar.git}"
  local extras=(--exclude=.git --exclude=.env --exclude='.env.*' --exclude=node_modules --exclude=uploads)
  export CI=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0

  for c in git rsync pnpm pm2 curl; do command -v "$c" >/dev/null || { echo "PAROU: falta o programa $c. Nada mudou."; exit 1; }; done
  [ -f "$app/package.json" ] && [ -f "$app/.env" ] || { echo "PAROU: não achei o Cacarejar em $app. Nada mudou."; exit 1; }
  pm2 describe cacarejar >/dev/null 2>&1 || { echo "PAROU: o processo cacarejar não existe no PM2 deste usuário. Nada mudou."; exit 1; }

  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  trap 'echo "PAROU antes de mexer no site. Nada mudou."; exit 1' ERR

  echo "1/4 Baixando a versão ${versao:0:7}..."
  git clone -q "$repo" "$TMP/novo"
  git -C "$TMP/novo" checkout -q "$versao"

  echo "2/4 Preparando e testando fora do ar (alguns minutos)..."
  cp "$app/.env" "$TMP/novo/.env"
  (cd "$TMP/novo" && pnpm install --frozen-lockfile --prod=false >"$TMP/log" 2>&1 && pnpm run build >>"$TMP/log" 2>&1) || { tail -25 "$TMP/log"; false; }
  [ -s "$TMP/novo/dist/index.js" ] && [ -s "$TMP/novo/dist/public/landing.html" ]

  local copia="$app.backup-$(date +%Y%m%d-%H%M%S)"
  echo "3/4 Guardando cópia em $copia..."
  mkdir "$copia"
  rsync -a --exclude=node_modules --exclude=uploads "$app/" "$copia/"

  voltar() {
    trap - ERR; set +e
    echo "FALHOU. Voltando para a versão anterior..."
    rsync -a --delete "$copia/dist/" "$app/dist/"
    rsync -a --exclude=dist "$copia/" "$app/"
    (cd "$app" && pnpm install --frozen-lockfile --prod=false >/dev/null 2>&1)
    pm2 reload cacarejar --update-env >/dev/null
    no_ar "" && echo "A versão anterior voltou ao ar." || echo "ATENÇÃO: o site não respondeu. Cópia em $copia"
    exit 1
  }
  no_ar() {
    for _ in $(seq 1 20); do
      curl -fsS -m 5 "http://127.0.0.1:$porta/app" >/dev/null 2>&1 &&
        curl -fsS -m 5 "http://127.0.0.1:$porta/" 2>/dev/null | grep -qF -- "${1:-Cacarejar}" && return 0
      sleep 1
    done
    return 1
  }
  trap voltar ERR

  echo "4/4 Colocando no ar..."
  rsync -a "${extras[@]}" --exclude=dist "$TMP/novo/" "$app/"
  (cd "$app" && pnpm install --frozen-lockfile --prod=false >"$TMP/log" 2>&1) || { tail -25 "$TMP/log"; false; }
  rsync -a --delete "$TMP/novo/dist/" "$app/dist/"
  pm2 reload cacarejar --update-env >/dev/null
  sleep 3
  no_ar "Primeiro o argumento"
  trap - ERR
  echo "PRONTO: versão ${versao:0:7} no ar. Cópia da anterior em $copia"
}
main "$@"
