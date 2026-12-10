#!/bin/sh
# Compila l'app e la pubblica sul ramo gh-pages (GitHub Pages).
set -e
cd "$(dirname "$0")/.."
npm run build
touch dist/.nojekyll
TMP=$(mktemp -d)
cp -R dist/. "$TMP"
cd "$TMP"
git init -q -b gh-pages
git add -A
git -c user.name="Dalloooooooooo" -c user.email="73586046+Dalloooooooooo@users.noreply.github.com" commit -q -m "Pubblicazione $(date '+%Y-%m-%d %H:%M')"
git -c credential.helper= -c credential.helper='!gh auth git-credential' push -q -f https://github.com/Dalloooooooooo/palestra-scacchi.git gh-pages
cd - >/dev/null
rm -rf "$TMP"
echo "Pubblicato: https://dalloooooooooo.github.io/palestra-scacchi/"
