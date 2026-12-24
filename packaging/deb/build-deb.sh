#!/usr/bin/env bash
# Baut das .deb-Paket von Medina (natives GTK/WebKit-Fenster wie bin/medina-app.py).
#   /opt/medina                    Programm, mit eigenem Node.js (Ubuntu 24.04 hat nur Node 18)
#   /usr/bin/medina                Startbefehl
#   /usr/lib/systemd/user/medina.service   Server als Benutzerdienst
#   Startmenü-Eintrag und Symbole
# Aufruf: packaging/deb/build-deb.sh   → Ergebnis in packaging/deb/dist/
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
VERSION="$(node -p "require('$ROOT/package.json').version")"
NODE_MAJOR=24
WORK="$HERE/work"
PKG="$WORK/medina_${VERSION}_amd64"
OPT="$PKG/opt/medina"
rm -rf "$WORK"
mkdir -p "$OPT/bin" "$OPT/assets" "$OPT/node_modules" "$PKG/DEBIAN" "$PKG/usr/bin" \
  "$PKG/usr/lib/systemd/user" "$PKG/usr/share/applications" "$PKG/usr/share/icons/hicolor/scalable/apps" \
  "$PKG/usr/share/icons/hicolor/512x512/apps" "$HERE/dist"

# Programmdateien
cp -r "$ROOT/server" "$ROOT/public" "$OPT/"
cp "$ROOT/package.json" "$OPT/"
cp "$ROOT/bin/medina" "$ROOT/bin/medina-app.py" "$OPT/bin/"
cp "$ROOT/assets/medina-icon.svg" "$OPT/assets/"
ln -s medina-icon.svg "$OPT/assets/icon.svg"

# Node-Module, die der Server ausliefert (eigener Ordner, das node_modules des Projekts bleibt unberührt)
mkdir -p "$WORK/npm"
cp "$ROOT/package.json" "$ROOT/package-lock.json" "$WORK/npm/"
( cd "$WORK/npm" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null )
cp -r "$WORK/npm/node_modules/hls.js" "$WORK/npm/node_modules/@fontsource-variable" "$OPT/node_modules/"

# Node.js (offizieller Build, nur das Programm selbst)
NODE_TAR="$(curl -fsSL "https://nodejs.org/dist/latest-v${NODE_MAJOR}.x/SHASUMS256.txt" | grep -oE "node-v[0-9.]+-linux-x64\.tar\.xz" | head -1)"
curl -fsSL -o "$WORK/node.tar.xz" "https://nodejs.org/dist/latest-v${NODE_MAJOR}.x/$NODE_TAR"
( cd "$WORK" && curl -fsSL "https://nodejs.org/dist/latest-v${NODE_MAJOR}.x/SHASUMS256.txt" | grep " $NODE_TAR\$" | sed "s#$NODE_TAR#node.tar.xz#" | sha256sum -c - >/dev/null )
mkdir -p "$OPT/node/bin"
tar -xJf "$WORK/node.tar.xz" -C "$WORK"
cp "$WORK/${NODE_TAR%.tar.xz}/bin/node" "$OPT/node/bin/node"
cp "$WORK/${NODE_TAR%.tar.xz}/LICENSE" "$OPT/node/LICENSE"

# Startbefehl, Dienst, Startmenü, Symbole
ln -s /opt/medina/bin/medina "$PKG/usr/bin/medina"
cat > "$PKG/usr/lib/systemd/user/medina.service" <<'UNIT'
[Unit]
Description=Medina – Medienzentrale (Server)
After=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/medina
ExecStart=/opt/medina/node/bin/node /opt/medina/server/index.js
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
UNIT
cat > "$PKG/usr/share/applications/medina.desktop" <<'DESK'
[Desktop Entry]
Type=Application
Name=Medina
GenericName=Medienzentrale
Comment=Fernsehen, Radio, Musik, Filme und Fotos
Exec=/usr/bin/medina
Icon=medina
Terminal=false
Categories=AudioVideo;Video;Audio;Player;TV;
Keywords=TV;Fernsehen;Radio;Musik;Filme;Videos;Fotos;Medien;
StartupWMClass=Medina
DESK
cp "$ROOT/assets/medina-icon.svg" "$PKG/usr/share/icons/hicolor/scalable/apps/medina.svg"
cp "$ROOT/packaging/electron/build/icon.png" "$PKG/usr/share/icons/hicolor/512x512/apps/medina.png"

# Rechte
find "$PKG" -type d -exec chmod 755 {} +
find "$PKG" -type f -exec chmod 644 {} +
chmod 755 "$OPT/bin/medina" "$OPT/bin/medina-app.py" "$OPT/node/bin/node"

# Paketbeschreibung
SIZE="$(du -sk "$PKG" | cut -f1)"
cat > "$PKG/DEBIAN/control" <<CTRL
Package: medina
Version: ${VERSION}
Section: video
Priority: optional
Architecture: amd64
Maintainer: noosmedia
Installed-Size: ${SIZE}
Depends: ffmpeg, python3, python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1, libglib2.0-bin, curl
Recommends: pulseaudio-utils | pipewire-pulse, gstreamer1.0-tools, gstreamer1.0-x, gstreamer1.0-plugins-good, gstreamer1.0-plugins-bad, gstreamer1.0-plugins-ugly, gstreamer1.0-libav, xdotool, x11-utils
Homepage: https://github.com/noosmedia/medina
Description: Medienzentrale für Fernsehen, Radio, Musik, Filme und Fotos
 Medina zeigt Live-Fernsehen, Internetradio, die eigene Musik-, Film- und
 Fotosammlung in einem Programmfenster. Der Server läuft als Benutzerdienst
 (systemctl --user) und wird vom Fenster bei Bedarf gestartet.
CTRL
cat > "$PKG/DEBIAN/postinst" <<'POST'
#!/bin/sh
set -e
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -f -t /usr/share/icons/hicolor || true
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q /usr/share/applications || true
exit 0
POST
cp "$PKG/DEBIAN/postinst" "$PKG/DEBIAN/postrm"
chmod 755 "$PKG/DEBIAN/postinst" "$PKG/DEBIAN/postrm"

fakeroot dpkg-deb --build -Zxz "$PKG" "$HERE/dist/medina_${VERSION}_amd64.deb" >/dev/null
rm -rf "$WORK"
ls -la "$HERE/dist/medina_${VERSION}_amd64.deb"
