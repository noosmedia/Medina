// Medina als Electron-Programm (Windows-Setup und Linux-AppImage).
// Startet den Medina-Server mit dem in Electron eingebauten Node und öffnet das Programmfenster.
// Gegenstück zu bin/medina-app.py (GTK/WebKit), gleiches Verhalten: Größe/Position merken,
// Ansichtsgröße über window.webkit.messageHandlers.medina, fremde Links im normalen Browser.
const { app, BrowserWindow, ipcMain, shell, screen } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const PORT = Number(process.env.MEDINA_PORT || 7788);
const URL = `http://127.0.0.1:${PORT}/`;
const HOME = os.homedir();
const STATE_FILE = path.join(HOME, '.config', 'medina', 'window.json');
const LOG = path.join(HOME, '.cache', 'medina', 'server.log');
const BASE_ZOOM = 0.9;
const MIN_W = 900, MIN_H = 620;

// Programmdateien: im fertigen Paket unter resources/, beim Entwickeln direkt aus dem Projekt
const SRC = app.isPackaged ? path.join(process.resourcesPath, 'app-src') : path.resolve(__dirname, '..', '..');
const FFMPEG_DIR = app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg') : path.join(__dirname, 'ffmpeg');
const ICON = path.join(SRC, 'assets', 'medina-icon.png');

app.setName('Medina');
if (process.platform === 'win32') app.setAppUserModelId('de.noosmedia.medina');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let win = null;
let serverProc = null;

function get(url, timeout = 2000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve(res.statusCode === 200 ? body : null));
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
const serverOk = async () => (await get(URL + 'api/state')) !== null;

async function ensureServer() {
  if (await serverOk()) return true; // läuft schon (z. B. zweites Fenster oder Linux-Dienst)
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  const out = fs.openSync(LOG, 'a');
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', MEDINA_PORT: String(PORT) };
  // mitgeliefertes ffmpeg/ffprobe vorne in den Suchpfad (unter Windows heißt der Schlüssel „Path“)
  if (fs.existsSync(FFMPEG_DIR)) {
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
    env[key] = FFMPEG_DIR + path.delimiter + (env[key] || '');
  }
  serverProc = spawn(process.execPath, [path.join(SRC, 'server', 'index.js')], {
    cwd: SRC, env, stdio: ['ignore', out, out], windowsHide: true,
  });
  serverProc.on('exit', () => { serverProc = null; });
  for (let i = 0; i < 75; i++) {
    if (await serverOk()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}
function saveState(st) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(st));
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch { /* ignorieren */ }
}
function onScreen(x, y, w) {
  const cx = x + Math.round(w / 2), cy = y + 40;
  return screen.getAllDisplays().some(({ bounds: b }) => cx >= b.x && cx < b.x + b.width && cy >= b.y && cy < b.y + b.height);
}
function minSize(zoom) {
  let w = Math.round(MIN_W * zoom), h = Math.round(MIN_H * zoom);
  for (const d of screen.getAllDisplays()) { w = Math.min(w, d.workArea.width - 40); h = Math.min(h, d.workArea.height - 40); }
  return [Math.max(w, 640), Math.max(h, 440)];
}
async function savedZoom() {
  try {
    const z = Number(JSON.parse(await get(URL + 'api/state')).settings?.zoom ?? BASE_ZOOM);
    return z >= 0.5 && z <= 2 ? z : BASE_ZOOM;
  } catch { return BASE_ZOOM; }
}
const isOwn = (u) => u.startsWith(`http://127.0.0.1:${PORT}`);

async function createWindow() {
  const st = loadState();
  const w = Math.max(MIN_W, st.width || 1440), h = Math.max(MIN_H, st.height || 920);
  const pos = Number.isFinite(st.x) && Number.isFinite(st.y) && onScreen(st.x, st.y, w) ? { x: st.x, y: st.y } : {};
  win = new BrowserWindow({
    width: w, height: h, ...pos, minWidth: MIN_W, minHeight: MIN_H,
    title: 'Medina', backgroundColor: '#07061a', show: false, autoHideMenuBar: true,
    icon: fs.existsSync(ICON) ? ICON : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  win.removeMenu();
  // Titel bleibt „Medina“ (die Fernseh-Übertragung unter Windows findet das Fenster über den Titel)
  win.on('page-title-updated', (e) => e.preventDefault());
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  // Größe/Position merken (nur im normalen Zustand)
  let geo = { width: w, height: h, x: st.x, y: st.y, maximized: !!st.maximized };
  const track = () => {
    if (!win || win.isMaximized() || win.isFullScreen() || win.isMinimized()) return;
    const b = win.getBounds();
    geo = { ...geo, width: b.width, height: b.height, x: b.x, y: b.y };
  };
  win.on('resize', track);
  win.on('move', track);
  win.on('maximize', () => { geo.maximized = true; });
  win.on('unmaximize', () => { geo.maximized = false; track(); });
  win.on('close', () => saveState(geo));
  win.on('closed', () => { win = null; });

  // fremde Seiten und window.open() (z. B. Plex-Anmeldung) im normalen Browser öffnen
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url && !url.startsWith('about:')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isOwn(url)) { e.preventDefault(); shell.openExternal(url); }
  });
  // F5 lädt neu, F12 öffnet die Entwicklerwerkzeuge (nur mit --dev)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F5') { win.webContents.reloadIgnoringCache(); e.preventDefault(); }
    if (input.key === 'F12' && process.argv.includes('--dev')) win.webContents.toggleDevTools();
  });

  if (await ensureServer()) {
    const z = await savedZoom();
    win.webContents.setZoomFactor(z);
    win.setMinimumSize(...minSize(z));
    win.webContents.on('did-finish-load', () => win && win.webContents.setZoomFactor(currentZoom));
    currentZoom = z;
    win.loadURL(URL);
  } else {
    const html = `<body style="background:#07061a;color:#f4f2ff;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0">
      <div style="text-align:center"><h2>Der Medina-Server konnte nicht gestartet werden.</h2><p>Protokoll: ${LOG}</p></div></body>`;
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  }
}

let currentZoom = BASE_ZOOM;
// Ansichtsgröße aus der Oberfläche (Einstellungen → Darstellung, Strg+/-)
ipcMain.on('medina:message', (e, raw) => {
  try {
    const z = Number(JSON.parse(raw).zoom ?? BASE_ZOOM);
    if (z >= 0.5 && z <= 2 && win) {
      currentZoom = z;
      win.webContents.setZoomFactor(z);
      win.setMinimumSize(...minSize(z));
    }
  } catch { /* ignorieren */ }
});

if (!app.requestSingleInstanceLock()) {
  app.quit(); // Medina läuft schon → das vorhandene Fenster kommt nach vorne
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
  // Server beenden, den dieses Fenster selbst gestartet hat
  app.on('quit', () => { if (serverProc) serverProc.kill(); });
}
