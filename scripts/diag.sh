#!/bin/bash
# Registrazioni diagnostiche inviate dall'app.
#   ./scripts/diag.sh                 elenco
#   ./scripts/diag.sh <id> [cartella] scarica il file (poi: node test/replay.mjs file)
set -e
cd "$(dirname "$0")/.."
q() { ./scripts/sql.sh -c "$1" | sed '$d'; }
if [ -z "$1" ]; then
  q "select u.id, p.username, u.title, u.started_at, u.duration_s, round(u.bytes / 1048576.0, 1) as mb, u.parts,
       (select count(*) from public.diag_parts d where d.upload_id = u.id) as arrivate, u.created_at
     from public.diag_uploads u join public.profiles p on p.id = u.user_id order by u.created_at desc" | jq -r '.[] | "\(.id)  @\(.username)  \(.title // "-")  \(.started_at[0:16])  \(.duration_s/60|floor) min  \(.mb) MB  parti \(.arrivate)/\(.parts)"'
  exit 0
fi
ID="$1"; OUT="${2:-.}"
[[ "$ID" =~ ^[0-9a-f-]{36}$ ]] || { echo "id non valido"; exit 1; }
META=$(q "select parts, gz, started_at from public.diag_uploads where id = '$ID'")
N=$(echo "$META" | jq -r '.[0].parts'); GZ=$(echo "$META" | jq -r '.[0].gz')
[ "$N" != "null" ] || { echo "registrazione non trovata"; exit 1; }
FILE="$OUT/diag-$ID.json$([ "$GZ" = true ] && echo .gz)"
: > "$FILE"
for ((i = 0; i < N; i++)); do
  q "select data from public.diag_parts where upload_id = '$ID' and seq = $i" | jq -r '.[0].data // empty' | base64 -d >> "$FILE"
  echo -n "."
done
echo; ls -l "$FILE"
