#!/bin/bash
# Aspetta che il sito serva la versione di questa cartella (CACHE in sw.js), al massimo 8 minuti: ./scripts/online.sh
cd "$(dirname "$0")/.." || exit 1
v() { grep -oE "piega-v[0-9]+" | head -1; }
WANT=$(v < sw.js); SITE=https://salvatoresa.github.io/telemetria-moto
for ((i = 0; i < 96; i++)); do
  GOT=$(curl -s -m 20 "$SITE/sw.js?x=$RANDOM$i" | v)
  [ "$GOT" = "$WANT" ] && { echo "online: $GOT dopo $((i * 5)) s"; exit 0; }
  sleep 5
done
echo "Il sito serve ancora ${GOT:-niente}, qui c'è $WANT. Se il push su main è andato, guarda la scheda Actions del repository su GitHub."; exit 1
