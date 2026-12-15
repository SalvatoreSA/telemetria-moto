#!/bin/bash
# uso: ./scripts/sql.sh file.sql  oppure  ./scripts/sql.sh -c "select 1"
if [ "$1" = "-c" ]; then Q="$2"; else Q="$(cat "$1")"; fi
jq -n --arg q "$Q" '{query:$q}' | curl -s -w "\nHTTP %{http_code}\n" -X POST \
  -H "Authorization: Bearer proxy-injected" -H "Content-Type: application/json" \
  --data-binary @- https://api.supabase.com/v1/projects/cipomofjapihjneruiqg/database/query
