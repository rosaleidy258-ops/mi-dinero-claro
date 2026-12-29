#!/usr/bin/env bash
# PostgreSQL local sin Docker (Linux con PostgreSQL instalado). Uso: scripts/bd-local.sh
set -euo pipefail
BIN=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1); D=${MDC_BD_DIR:-/var/tmp/mdc-bd}; P=${MDC_BD_PUERTO:-5433}
como() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
if [ ! -s "$D/PG_VERSION" ]; then
  mkdir -p "$D"; chmod 700 "$D"; [ "$(id -u)" = 0 ] && chown postgres "$D"
  como "$BIN/initdb" -D "$D" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
fi
como "$BIN/pg_ctl" -D "$D" status >/dev/null || como "$BIN/pg_ctl" -D "$D" -w -o "-p $P -k $D -c listen_addresses=127.0.0.1" -l "$D/registro.log" start >/dev/null
como "$BIN/psql" -h 127.0.0.1 -p "$P" -U postgres -tc "SELECT 1 FROM pg_database WHERE datname='midinero'" | grep -q 1 || como "$BIN/createdb" -h 127.0.0.1 -p "$P" -U postgres midinero
echo "PostgreSQL listo en 127.0.0.1:$P (base: midinero)"
