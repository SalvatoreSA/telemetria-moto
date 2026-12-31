#!/bin/bash
# Il montaggio del reel: scripts/video/reel/monta.sh v|h → <lavoro>/fuori/piega-reel-<v|h>.mp4 e la copia senza musica (per mettere un brano da Instagram)
#   le scene le gira prima gira.mjs; la musica è reel/musica.wav, da un brano vero (brano.py): senza, esce solo la copia muta
set -e; f=$1; Q="$(cd "$(dirname "$0")" && pwd)"; export LAVORO="${LAVORO:-${TMPDIR:-/tmp}/piega-video}"; mkdir -p "$LAVORO/fuori"; cd "$LAVORO"
node --input-type=module -e "import { SCENE } from '$Q/copione.js'; console.log(SCENE.map(s => \"file '\" + s.id + \".mp4'\").join('\n'))" > "reel/$f/lista.txt"
while read -r _ q; do [ -s "reel/$f/${q//\'/}" ] || { echo "manca la scena $q: node $Q/gira.mjs $f"; exit 1; }; done < "reel/$f/lista.txt"
# ogni scena deve avere i fotogrammi del suo posto nel copione: spostandola possono cambiare di uno, e il ritmo slitterebbe
node --input-type=module -e "import { tempi } from '$Q/copione.js'; for (const [k, [a, b]] of Object.entries(tempi().scene)) console.log(k, Math.round(b * 24) - Math.round(a * 24))" | while read -r id n; do
  c=$(ffprobe -v error -count_packets -show_entries stream=nb_read_packets -of csv=p=0 "reel/$f/$id.mp4"); [ "$c" = "$n" ] && continue; [ $((c - n)) -le 2 ] && [ $((n - c)) -le 2 ] || { echo "$id: $c fotogrammi invece di $n, va rigirata"; exit 1; }
  echo "$id: $c → $n fotogrammi"; ffmpeg -nostdin -v error -y -i "reel/$f/$id.mp4" -vf "tpad=stop_mode=clone:stop=2" -frames:v "$n" -c:v libx264 -preset veryfast -crf 12 -pix_fmt yuv420p "reel/$f/_.mp4" && mv "reel/$f/_.mp4" "reel/$f/$id.mp4"
done
ffmpeg -v error -y -f concat -safe 0 -i "reel/$f/lista.txt" -an -c:v libx264 -preset "${PRESET:-medium}" -crf "${CRF:-22}" -maxrate 9M -bufsize 18M -profile:v high -pix_fmt yuv420p -color_primaries bt709 -color_trc bt709 -colorspace bt709 -g 48 -movflags +faststart "fuori/piega-reel-$f-senza-musica.mp4"
if [ -f reel/musica.wav ]; then
  I=$(ffmpeg -hide_banner -nostats -i reel/musica.wav -af ebur128=framelog=quiet -f null - 2>&1 | awk '/I:/{v=$2} END{print v}')      # volume da social: −14 LUFS
  ffmpeg -v error -y -i reel/musica.wav -af "volume=$(node -p "(-14-($I)).toFixed(2)")dB,alimiter=limit=0.84:attack=4:release=60:level=0" -ar 48000 reel/audio-$f.wav
  ffmpeg -v error -y -i "fuori/piega-reel-$f-senza-musica.mp4" -i reel/audio-$f.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart "fuori/piega-reel-$f.mp4"
else echo "nessuna musica: solo la copia muta (vedi brano.py)"; fi
for n in "piega-reel-$f" "piega-reel-$f-senza-musica"; do [ ! -f "fuori/$n.mp4" ] || ffprobe -v error -show_entries stream=codec_type,width,height,r_frame_rate:format=filename,duration,size -of compact "fuori/$n.mp4"; done
