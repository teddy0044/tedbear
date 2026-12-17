#!/bin/bash
# Double-cliquer pour ouvrir l'admin du site Ted Bear (et le site) en local.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then echo "Node.js est nécessaire pour l'admin (https://nodejs.org)."; read -r; exit 1; fi
PORT=8090
while lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT + 1)); done
node tools/build.mjs || { read -r; exit 1; }
exec node admin/server.mjs "$PORT" --open
