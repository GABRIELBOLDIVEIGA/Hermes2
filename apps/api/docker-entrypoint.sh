#!/bin/sh
set -e

echo "[entrypoint] aplicando migracoes..."
npx prisma migrate deploy

# idempotente: o seed sai sozinho se os roteiros ja existirem
if [ -f "$SCRIPT_SOURCE" ]; then
  echo "[entrypoint] carregando roteiros de $SCRIPT_SOURCE..."
  node dist-seed/seed.js
else
  echo "[entrypoint] SCRIPT_SOURCE ausente ($SCRIPT_SOURCE); pulando seed"
fi

echo "[entrypoint] iniciando API..."
exec "$@"
