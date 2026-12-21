#!/bin/sh
# Lance un parcours dans l'image Playwright officielle (aucune bibliothèque système à installer).
# Usage : scripts/e2e/ui/run.sh auth.ui.mjs   (frontend sur UI_URL, par défaut http://127.0.0.2:5173)
DIR=$(cd "$(dirname "$0")" && pwd)
docker run --rm --network host --ipc=host -e UI_URL -v "$DIR":/ui:ro mcr.microsoft.com/playwright:v1.66.1-noble \
  sh -c "cp -r /ui /tmp/ui && cd /tmp/ui && npm i --silent --no-save --no-package-lock playwright@1.66.1 axe-core@4 >/dev/null && node $1"
