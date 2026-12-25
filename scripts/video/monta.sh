#!/bin/bash
# Tutto il montaggio: scripts/video/monta.sh h|v nome → <lavoro>/fuori/<nome>.mp4 (le scene le gira prima gira.mjs)
#   tempi delle scene (dalle durate della voce, se c'è) → musica → missaggio → volume da social (-14 LUFS) → video
set -e; f=$1; n=$2; Q="$(cd "$(dirname "$0")" && pwd)"; export LAVORO="${LAVORO:-${TMPDIR:-/tmp}/piega-video}"; mkdir -p "$LAVORO/fuori"; cd "$LAVORO"
node -e "import('$Q/copione.js').then(m=>{const fs=require('fs'),d=fs.existsSync('durate.json')?JSON.parse(fs.readFileSync('durate.json')):{};fs.writeFileSync('tempi.json',JSON.stringify(m.tempi(d)));fs.writeFileSync('parti/$f/lista.txt',m.SCENE.map(s=>\"file '\"+s.id+\".mp4'\").join('\n'))})"
if [ ! -f audio.wav ] || [ tempi.json -nt audio.wav ] && [ -z "$TIENI_AUDIO" ]; then python3 "$Q/musica.py"; python3 "$Q/audio.py"; I=$(ffmpeg -hide_banner -nostats -i audio-grezzo.wav -af ebur128=framelog=quiet -f null - 2>&1 | awk '/I:/{v=$2} END{print v}'); ffmpeg -v error -y -i audio-grezzo.wav -af "volume=$(node -p "(-15-($I)).toFixed(2)")dB,alimiter=limit=0.84:attack=4:release=60:level=0" -ar 48000 audio.wav; fi   # un guadagno solo e un freno sui picchi: niente volume che va su e giù
while read -r _ q; do q="${q//\'/}"; [ -z "$q" ] || [ -s "parti/$f/$q" ] || { echo "manca la scena $q: node scripts/video/gira.mjs $f ${q%.mp4}"; exit 1; }; done < <(cat "parti/$f/lista.txt"; echo)
D=$(node -e "console.log(JSON.parse(require('fs').readFileSync('tempi.json')).fine)")
ffmpeg -v error -y -f concat -safe 0 -i "parti/$f/lista.txt" -i audio.wav -map 0:v -map 1:a -t "$D" -af "afade=t=out:st=$(node -p "$D-1.7"):d=1.7:curve=qsin" -c:v libx264 -preset "${PRESET:-slow}" -crf "${CRF:-16}" -profile:v high -pix_fmt yuv420p -color_primaries bt709 -color_trc bt709 -colorspace bt709 -g 60 -c:a aac -b:a 256k -movflags +faststart "fuori/$n.mp4"
ffprobe -v error -show_entries stream=codec_type,width,height:format=duration,size -of compact "fuori/$n.mp4"
