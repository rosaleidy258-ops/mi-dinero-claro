#!/usr/bin/env bash
# Arranca la base y la app en GitHub Codespaces. Es para pruebas, no para uso público.
# La base y las claves quedan en .datos/ y .env: sobreviven al apagar el codespace, no al borrarlo.
set -euo pipefail
cd "$(dirname "$0")/.."
export MDC_BD_DIR="$PWD/.datos/bd"; mkdir -p .datos
# Tras un apagado brusco queda un archivo de proceso viejo que impediría arrancar PostgreSQL.
"$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)/pg_isready" -q -h 127.0.0.1 -p 5433 || rm -f "$MDC_BD_DIR/postmaster.pid"
bash scripts/bd-local.sh
if [ ! -f .env ]; then
  sed "s/CAMBIA_ESTA_CLAVE_1/$(openssl rand -hex 24)/; s/CAMBIA_ESTA_CLAVE_2/$(openssl rand -hex 24)/" .env.example > .env; chmod 600 .env
fi
npm run -s migrar
npm run -s build
# La dirección cambia con cada codespace; por eso va aquí y no en .env.
export APP_URL=http://localhost:3000
[ -n "${CODESPACE_NAME:-}" ] && APP_URL="https://$CODESPACE_NAME-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
pkill -f '^node --env-file=.env server/index.ts' && sleep 1
setsid nohup node --env-file=.env server/index.ts > .datos/app.log 2>&1 < /dev/null &
bash .devcontainer/direccion.sh
