#!/usr/bin/env bash
# Muestra la dirección de la app cuando ya responde.
U=http://localhost:3000
[ -n "${CODESPACE_NAME:-}" ] && U="https://$CODESPACE_NAME-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
for _ in $(seq 60); do
  if curl -fs http://127.0.0.1:3000/api/salud >/dev/null; then printf '\n  Mi Dinero Claro está lista. Ábrela aquí:\n\n  %s\n\n' "$U"; exit 0; fi
  sleep 1
done
echo "La app no respondió. Revisa .datos/app.log y vuelve a intentarlo con: bash .devcontainer/iniciar.sh"; exit 1
