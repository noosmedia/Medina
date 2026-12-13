#!/usr/bin/env bash
# Legt alles bereit, was in das Electron-Paket kommt:
#   app-src/  Server, Oberfläche, Symbole und die benötigten Node-Module aus dem Projekt
#   ffmpeg/   ffmpeg und ffprobe für das Zielsystem (fertige Builds von BtbN/FFmpeg-Builds)
# Aufruf: stage.sh win|linux
set -euo pipefail
TARGET="${1:?win oder linux angeben}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
cd "$HERE"
# Versionsnummer aus dem Projekt übernehmen
npm pkg set version="$(node -p "require('$ROOT/package.json').version")"
rm -rf app-src ffmpeg ffmpeg-dl
mkdir -p app-src/assets app-src/node_modules ffmpeg ffmpeg-dl

# Programmdateien
cp -r "$ROOT/server" "$ROOT/public" app-src/
cp "$ROOT/package.json" app-src/
cp "$ROOT/assets/medina-icon.svg" app-src/assets/
cp build/icon.png app-src/assets/medina-icon.png
# nur die Module, die der Server ausliefert (Schriften, hls.js)
# (eigener Ordner, damit das node_modules des Projekts unberührt bleibt)
mkdir -p ffmpeg-dl/npm
cp "$ROOT/package.json" "$ROOT/package-lock.json" ffmpeg-dl/npm/
( cd ffmpeg-dl/npm && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null )
cp -r ffmpeg-dl/npm/node_modules/hls.js ffmpeg-dl/npm/node_modules/@fontsource-variable app-src/node_modules/

# ffmpeg
BASE="https://github.com/BtbN/FFmpeg-Builds/releases/download/latest"
if [ "$TARGET" = win ]; then
  curl -fsSL -o ffmpeg-dl/ff.zip "$BASE/ffmpeg-master-latest-win64-gpl.zip"
  unzip -q ffmpeg-dl/ff.zip -d ffmpeg-dl
  cp ffmpeg-dl/*/bin/ffmpeg.exe ffmpeg-dl/*/bin/ffprobe.exe ffmpeg/
else
  curl -fsSL -o ffmpeg-dl/ff.tar.xz "$BASE/ffmpeg-master-latest-linux64-gpl.tar.xz"
  tar -xJf ffmpeg-dl/ff.tar.xz -C ffmpeg-dl
  cp ffmpeg-dl/*/bin/ffmpeg ffmpeg-dl/*/bin/ffprobe ffmpeg/
  chmod +x ffmpeg/ffmpeg ffmpeg/ffprobe
fi
rm -rf ffmpeg-dl
echo "bereit: $(du -sh app-src | cut -f1) Programm, $(du -sh ffmpeg | cut -f1) ffmpeg"
