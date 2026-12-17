#!/bin/bash
# Extraits vidéo du site (boucles sans couture), à partir des vidéos de shows du Dropbox.
# Usage : bash tools/clips.sh   (depuis site/ ; nécessite ffmpeg et cwebp)
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="../_sources/dropbox/Videos/shows"
OUT="assets/video"
mkdir -p "$OUT"

# nom | fichier source | début (s) | durée de boucle L (s) | fondu D (s)
CLIPS=(
  "show-decks|Vidéo 11-11-2025 20 07 36.mov|3.2|6|0.8"
  "show-crowd|Vidéo 24-11-2025 22 33 04.mov|6.1|4.3|0.6"
  "show-hands|Vidéo 25-11-2025 00 22 55.mov|23|7|0.8"
  "show-booth|Vidéo 11-11-2025 23 07 42.mov|3|7.2|0.8"
)

for c in "${CLIPS[@]}"; do
  IFS="|" read -r name file start L D <<<"$c"
  T=$(echo "$L + $D" | bc)
  # Boucle : S[D..L] puis fondu de S[L..L+D] vers S[0..D] -> la dernière image rejoint la première.
  ffmpeg -v error -y -ss "$start" -t "$T" -i "$SRC/$file" -an -filter_complex "
    [0:v]fps=25,scale=540:960:flags=lanczos,setsar=1,split=3[a][b][c];
    [a]trim=start=$D:end=$L,setpts=PTS-STARTPTS[mid];
    [b]trim=start=$L:end=$T,setpts=PTS-STARTPTS[tail];
    [c]trim=start=0:end=$D,setpts=PTS-STARTPTS[head];
    [tail][head]xfade=transition=fade:duration=$D:offset=0[blend];
    [mid][blend]concat=n=2:v=1:a=0,format=yuv420p[v]" \
    -map "[v]" -c:v libx264 -profile:v high -preset slow -crf 30 -g 50 -movflags +faststart "$OUT/$name.mp4"
  ffmpeg -v error -y -ss 0.5 -i "$OUT/$name.mp4" -frames:v 1 "$OUT/$name-poster.png"
  cwebp -quiet -q 72 "$OUT/$name-poster.png" -o "$OUT/$name-poster.webp"
  rm "$OUT/$name-poster.png"
  echo "$name : $(du -h "$OUT/$name.mp4" | cut -f1)"
done
