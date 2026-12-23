#!/bin/bash
# Diagnosi completa di un giro vero: scarica la registrazione, la ripassa nel registratore di oggi, la confronta col
# giro salvato e con la fisica (raggio delle curve da OpenStreetMap).
#   ./scripts/diagnosi.sh               l'ultima mandata da una persona vera
#   ./scripts/diagnosi.sh <id>          quella (elenco: ./scripts/diag.sh)
# Tutto finisce in una cartella temporanea FUORI dal repository, che è pubblico: posizioni e orari sono privati.
cd "$(dirname "$0")/.." || exit 1
ID="$1"; [ -n "$ID" ] || ID=$(./scripts/diag.sh | grep -v ' @zz_' | head -1 | cut -d' ' -f1)
[[ "$ID" =~ ^[0-9a-f-]{36}$ ]] || { echo "Nessuna registrazione (elenco: ./scripts/diag.sh)"; exit 1; }
DIR="${TMPDIR:-/tmp}/piega-diagnosi/$ID"; mkdir -p "$DIR"; FILE="$DIR/diag-$ID.json.gz"
[ -s "$FILE" ] || ./scripts/diag.sh "$ID" "$DIR" > /dev/null || exit 1
[ -s "$FILE" ] || FILE="$DIR/diag-$ID.json"          # le registrazioni non compresse
export NODE_USE_ENV_PROXY=1 NODE_NO_WARNINGS=1
echo "=== RIPASSO (node test/replay.mjs)"; node test/replay.mjs "$FILE" --csv "$DIR/campioni.csv" | tee "$DIR/ripasso.txt"
echo; echo "=== GIRO SALVATO CONTRO CODICE DI OGGI (node scripts/ricalcola.mjs, senza scrivere niente)"; node scripts/ricalcola.mjs "$FILE" 2>&1 | tee "$DIR/salvato.txt"
echo; echo "=== CONTRO LA FISICA (node test/valida-osm.mjs)"; node test/valida-osm.mjs "$FILE" 2>&1 | tee "$DIR/fisica.txt" | tail -25
echo; echo "File in $DIR (campioni.csv: uno ogni decimo di secondo, per i grafici)"
