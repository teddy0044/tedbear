#!/bin/bash
# Double-cliquer pour lancer le site Ted Bear en local.
cd "$(dirname "$0")" || exit 1
PORT=8080
while lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT + 1)); done
( sleep 1; open -a "Google Chrome" "http://127.0.0.1:$PORT/" 2>/dev/null || open "http://127.0.0.1:$PORT/" ) &
if command -v node >/dev/null 2>&1; then
  node tools/build.mjs || exit 1
  exec node tools/serve.mjs "$PORT"
else
  echo "Node absent : index.html existant utilisé, serveur Python."
  exec python3 -m http.server "$PORT" --bind 127.0.0.1
fi
