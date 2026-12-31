#!/bin/bash
# Le riprese vere per il reel: scripts/video/reel/riprese.sh → <lavoro>/scene/reel/<nome>/0001.jpg (30 al secondo) e reel.json
#   Gli originali in 4K non stanno nel repository: qui si prendono dai video già pubblicati (media/piega.mp4 e la sua versione della v48), nei tratti e nei ritagli senza scritte né telefono disegnato.
#   Con gli originali basta cambiare file, secondo e ritaglio nelle righe qui sotto.
set -e; Q="$(cd "$(dirname "$0")/../../.." && pwd)"; L="${LAVORO:-${TMPDIR:-/tmp}/piega-video}"; D="$L/scene/reel"; mkdir -p "$D"
git -C "$Q" show 758b365:media/piega.mp4 > "$D/c.mp4"; git -C "$Q" show 053fea0:media/piega.mp4 > "$D/a.mp4"
giu() { # nome file inizio durata ritaglio(w:h:x:y) larghezza d'uscita
  rm -rf "$D/$1"; mkdir -p "$D/$1"; ffmpeg -nostdin -v error -y -ss "$3" -t "$4" -i "$D/$2.mp4" -vf "crop=$5,hqdn3d=1.5:1.5:3:3,scale=$6:-2:flags=lanczos,unsharp=5:5:0.7,noise=alls=7:allf=t" -q:v 2 "$D/$1/%04d.jpg"; }
giu strada     c 0.10  1.85 1126:466:20:216  1920 & giu telefono   a 2.72  1.90 1228:508:0:176   1920 &
giu strada-q   c 0.10  1.85 630:466:60:216   1080 & giu telefono-q a 2.72  1.90 686:508:70:176   1080 &
giu albero     c 10.0  2.30 676:500:110:0    1080 & giu casco      c 26.45 4.40 648:480:70:0     1080 &
giu riva1      c 7.05  2.00 676:500:190:0    1080 & giu riva3      c 13.0  2.20 676:500:190:0    1080 & wait
giu sole       c 60.45 1.10 936:694:330:0    1080 & giu sole2      c 82.05 0.60 936:694:200:0    1080 &
giu compagno   c 70.05 2.55 626:464:220:218  1080 & giu notte      c 79.1  2.60 634:470:180:212  1080 &
giu benzina    c 31.25 1.30 930:690:150:20   1080 & wait
( cd "$D"; printf '{'; s=; for n in */; do n=${n%/}; printf '%s"%s":%d' "$s" "$n" "$(ls "$n" | wc -l)"; s=,; done; printf '}' ) > "$D/reel.json"; cat "$D/reel.json"; echo
