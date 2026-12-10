#!/bin/zsh
# Doppio clic: avvia THEROOOOOK e la apre nel browser.
# Per chiuderla chiudi questa finestra del Terminale.
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ ! -d node_modules ]; then
  echo "Prima volta: installo i pacchetti…"
  npm install
fi
echo "THEROOOOOK su http://127.0.0.1:5180"
exec npx vite --open
