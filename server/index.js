// Medina – Server der Medienzentrale
// Reiner Node-Server ohne Framework: liefert die Oberfläche aus, verwaltet die
// Bibliothek (Filme, Fotos), Sender (TV, Radio) und leitet Streams weiter.

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.MEDINA_PORT || 7788);
// lauscht im ganzen Heimnetz; Zugriffe von anderen Geräten nur mit eingeschalteter Freigabe + PIN (siehe remoteGate)
const HOST = process.env.MEDINA_HOST || '0.0.0.0';
const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const DATA_DIR = process.env.MEDINA_DATA || path.join(HOME, '.config', 'medina');
const CACHE_DIR = path.join(HOME, '.cache', 'medina');
const THUMB_DIR = path.join(CACHE_DIR, 'thumbs');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36 Medina/1.0';

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(THUMB_DIR, { recursive: true });

const VIDEO_EXT = new Set(['.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi', '.wmv', '.flv', '.ts', '.mpg', '.mpeg', '.3gp', '.ogv']);
const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif']);
const MUSIC_EXT = new Set(['.mp3', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.wav', '.wma', '.aiff', '.aif', '.alac', '.mka']);
const BROWSER_AUDIO = new Set(['mp3', 'flac', 'vorbis', 'opus', 'aac', 'pcm_s16le', 'pcm_s24le', 'pcm_f32le', 'pcm_u8']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.bmp': 'image/bmp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo', '.ts': 'video/mp2t', '.ogv': 'video/ogg', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.aiff': 'audio/aiff', '.aif': 'audio/aiff', '.wma': 'audio/x-ms-wma', '.mka': 'audio/x-matroska', '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg',
  '.wmv': 'video/x-ms-wmv', '.flv': 'video/x-flv', '.3gp': 'video/3gpp', '.webmanifest': 'application/manifest+json',
};

// ---------------------------------------------------------------- Datenbank
const hashId = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const newId = () => crypto.randomBytes(8).toString('hex');

function defaultDb() {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'channels.json'), 'utf8'));
  const pick = (...c) => c.find((p) => fs.existsSync(p)) || c[0];
  return {
    version: 1,
    settings: {
      theme: 'aurora',
      mode: 'dark',
      zoom: 0.9, // tatsächlicher Zoomfaktor für 100 % Ansichtsgröße am PC
      animations: true,
      videoFolders: [pick(path.join(HOME, 'Videos'), path.join(HOME, 'Filme'), path.join(HOME, 'Movies'))].filter((p) => fs.existsSync(p)),
      photoFolders: [pick(path.join(HOME, 'Bilder'), path.join(HOME, 'Pictures'))].filter((p) => fs.existsSync(p)),
      musicFolders: [pick(path.join(HOME, 'Musik'), path.join(HOME, 'Music'))].filter((p) => fs.existsSync(p)),
      radioCountry: 'DE',
      volume: 0.8,
    },
    channels: seed.map((c, i) => ({ id: newId(), ...c, order: i, added: Date.now() })),
    stations: [],
    radioRecent: [],
    videos: {},
    photos: {},
    albums: [],
    tracks: {},
    playlists: [],
    history: [],
  };
}

let db;
try {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const d = defaultDb();
  db.settings = { ...d.settings, ...db.settings };
  for (const k of Object.keys(d)) if (db[k] === undefined) db[k] = d[k];
} catch {
  db = defaultDb();
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  }, 400);
}
save();

// ---------------------------------------------------------------- Hilfen
function sendJson(res, data, status = 200) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
const fail = (res, status, msg) => sendJson(res, { error: msg }, status);

async function readBody(req, limit = 20 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('Anfrage zu groß');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}
async function readJson(req) {
  const t = await readBody(req);
  return t ? JSON.parse(t) : {};
}

function serveFile(req, res, file, extraHeaders = {}) {
  let stat;
  try { stat = fs.statSync(file); } catch { return fail(res, 404, 'Datei nicht gefunden'); }
  if (!stat.isFile()) return fail(res, 404, 'Keine Datei');
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Last-Modified': stat.mtime.toUTCString(), ...extraHeaders };
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? parseInt(m[1], 10) : 0;
    let end = m && m[2] ? parseInt(m[2], 10) : stat.size - 1;
    if (m && !m[1] && m[2]) { start = stat.size - parseInt(m[2], 10); end = stat.size - 1; }
    if (start >= stat.size || end >= stat.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { ...base, 'Content-Length': stat.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  }
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 16 * 1024 * 1024, timeout: opts.timeout || 60000 }, (err, stdout, stderr) => {
      if (err) { err.stderr = stderr; reject(err); } else resolve(stdout);
    });
  });
}

// einfache Warteschlange für rechenintensive Aufgaben (ffmpeg/ffprobe)
function makeQueue(limit) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active >= limit || !waiting.length) return;
    active++;
    const { fn, resolve, reject } = waiting.shift();
    fn().then(resolve, reject).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((resolve, reject) => { waiting.push({ fn, resolve, reject }); next(); });
}
const probeQueue = makeQueue(4);
const thumbQueue = makeQueue(3);

function expandHome(p) {
  if (!p) return p;
  return p.startsWith('~') ? path.join(HOME, p.slice(1)) : p;
}

// Datei oder Ordner mit dem Standardprogramm des Systems öffnen
function openPath(p) {
  const [cmd, args] = IS_WIN ? ['explorer.exe', [p]] : IS_MAC ? ['open', [p]] : ['xdg-open', [p]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}
// Ordner öffnen und die Datei darin markieren
function revealPath(p) {
  if (IS_WIN) return spawn('explorer.exe', [`/select,"${p}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).on('error', () => {}).unref();
  if (IS_MAC) return spawn('open', ['-R', p], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  openPath(path.dirname(p));
}

function trash(file) {
  if (IS_WIN) {
    // Windows-Papierkorb (Pfad über eine Umgebungsvariable, damit keine Anführungszeichen-Probleme entstehen)
    return new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "Add-Type -AssemblyName Microsoft.VisualBasic; $p=$env:MEDINA_TRASH; if (Test-Path -LiteralPath $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p,'OnlyErrorDialogs','SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p,'OnlyErrorDialogs','SendToRecycleBin') }"],
    { env: { ...process.env, MEDINA_TRASH: file }, windowsHide: true, timeout: 30000 }, (err) => (err ? reject(err) : resolve())));
  }
  if (IS_MAC) {
    // macOS-Papierkorb über den Finder
    return new Promise((resolve, reject) => execFile('osascript', ['-e', 'on run argv', '-e', 'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)', '-e', 'end run', file],
      { timeout: 30000 }, (err) => (err ? reject(err) : resolve())));
  }
  return new Promise((resolve, reject) => {
    execFile('gio', ['trash', file], (err) => {
      if (!err) return resolve();
      // Ersatzweg nach freedesktop.org-Papierkorb
      try {
        const tdir = path.join(HOME, '.local', 'share', 'Trash');
        fs.mkdirSync(path.join(tdir, 'files'), { recursive: true });
        fs.mkdirSync(path.join(tdir, 'info'), { recursive: true });
        let name = path.basename(file), i = 1;
        while (fs.existsSync(path.join(tdir, 'files', name))) name = `${i++}_${path.basename(file)}`;
        fs.writeFileSync(path.join(tdir, 'info', name + '.trashinfo'),
          `[Trash Info]\nPath=${encodeURI(file)}\nDeletionDate=${new Date().toISOString().slice(0, 19)}\n`);
        fs.renameSync(file, path.join(tdir, 'files', name));
        resolve();
      } catch (e) { reject(e); }
    });
  });
}

// ---------------------------------------------------------------- EXIF (Aufnahmedatum, Ausrichtung)
function readExif(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(196608);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (buf[0] !== 0xff || buf[1] !== 0xd8) return {};
    let off = 2;
    while (off < n - 4) {
      if (buf[off] !== 0xff) break;
      const marker = buf[off + 1];
      const len = buf.readUInt16BE(off + 2);
      if (marker === 0xe1 && buf.toString('ascii', off + 4, off + 8) === 'Exif') return parseTiff(buf, off + 10, Math.min(n, off + 2 + len));
      if (marker === 0xda) break;
      off += 2 + len;
    }
  } catch { /* keine EXIF-Daten */ }
  return {};
}
function parseTiff(b, start, end) {
  const le = b.toString('ascii', start, start + 2) === 'II';
  const u16 = (o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
  const u32 = (o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  const out = {};
  const str = (count, vo) => {
    const p = count > 4 ? start + u32(vo) : vo;
    if (p + count > end) return '';
    return b.toString('ascii', p, p + count).replace(/\0+$/, '');
  };
  const ifd = (offset, cb) => {
    const p = start + offset;
    if (p + 2 > end) return;
    const cnt = u16(p);
    for (let i = 0; i < cnt; i++) {
      const e = p + 2 + i * 12;
      if (e + 12 > end) return;
      cb(u16(e), u16(e + 2), u32(e + 4), e + 8);
    }
  };
  let exifPtr = 0;
  ifd(u32(start + 4), (tag, type, count, vo) => {
    if (tag === 0x0112) out.orientation = u16(vo);
    if (tag === 0x0132) out.dateTime = str(count, vo);
    if (tag === 0x010f) out.make = str(count, vo);
    if (tag === 0x0110) out.model = str(count, vo);
    if (tag === 0x8769) exifPtr = u32(vo);
  });
  if (exifPtr) ifd(exifPtr, (tag, type, count, vo) => {
    if (tag === 0x9003) out.dateOriginal = str(count, vo);
    if (tag === 0xa002) out.width = type === 3 ? u16(vo) : u32(vo);
    if (tag === 0xa003) out.height = type === 3 ? u16(vo) : u32(vo);
  });
  const d = out.dateOriginal || out.dateTime;
  if (d && /^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/.test(d)) {
    const [dd, tt] = d.split(' ');
    const t = new Date(`${dd.replace(/:/g, '-')}T${tt}`).getTime();
    if (!isNaN(t)) out.taken = t;
  }
  return out;
}

// ---------------------------------------------------------------- Bibliothek scannen
const scanState = { videos: { running: false, found: 0, done: 0, last: 0 }, photos: { running: false, found: 0, done: 0, last: 0 }, music: { running: false, found: 0, done: 0, last: 0 } };

async function walk(dir, exts, out, depth = 0) {
  if (depth > 12) return;
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, exts, out, depth + 1);
    else if (e.isFile() && exts.has(path.extname(e.name).toLowerCase())) out.push(full);
  }
}

function isSample(file) {
  if (path.dirname(file).split(/[\\/]/).some((d) => /^samples?$/i.test(d))) return true;
  return /(^|[^a-z0-9])sample([^a-z0-9]|$)/i.test(path.basename(file, path.extname(file)));
}

function prettyTitle(file) {
  let t = path.basename(file, path.extname(file));
  t = t.replace(/[._]+/g, ' ').replace(/\s*\b(1080p|720p|2160p|4k|x264|x265|h264|h265|hevc|bluray|web-?dl|webrip|hdtv|dvdrip|aac|ac3|dts)\b.*$/i, '').trim();
  return t || path.basename(file);
}

const BROWSER_VCODECS = new Set(['h264', 'vp8', 'vp9', 'av1', 'theora']);
const BROWSER_ACODECS = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_f32le']);
const BROWSER_CONTAINERS = ['.mp4', '.m4v', '.webm', '.mov', '.mkv', '.ogv'];

async function probeVideo(file) {
  const out = await run('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 30000 });
  const j = JSON.parse(out);
  const v = (j.streams || []).find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  const a = (j.streams || []).find((s) => s.codec_type === 'audio');
  const ext = path.extname(file).toLowerCase();
  const vOk = !v || BROWSER_VCODECS.has(v.codec_name);
  const aOk = !a || BROWSER_ACODECS.has(a.codec_name);
  return {
    duration: parseFloat(j.format?.duration) || 0,
    width: v?.width || 0,
    height: v?.height || 0,
    vcodec: v?.codec_name || '',
    acodec: a?.codec_name || '',
    direct: vOk && aOk && BROWSER_CONTAINERS.includes(ext),
    videoCopy: v?.codec_name === 'h264',
    created: j.format?.tags?.creation_time ? Date.parse(j.format.tags.creation_time) || 0 : 0,
  };
}

function guessCategory(file, meta) {
  const p = file.toLowerCase();
  if (/(s\d{1,2}e\d{1,3}|staffel|season|folge|episode)/.test(p)) return 'Serie';
  if (/(doku|documentary|reportage)/.test(p)) return 'Doku';
  if (meta.duration >= 60 * 60) return 'Film';
  if (meta.duration > 0 && meta.duration < 15 * 60) return 'Clip';
  return 'Sonstiges';
}

async function scanVideos() {
  if (scanState.videos.running) return;
  const st = scanState.videos;
  Object.assign(st, { running: true, found: 0, done: 0 });
  try {
    const files = [];
    for (const f of db.settings.videoFolders) await walk(expandHome(f), VIDEO_EXT, files);
    // wie Plex: Sample-Dateien (Ordner „Sample“ oder „sample“ im Dateinamen) nicht einlesen
    for (let i = files.length - 1; i >= 0; i--) if (isSample(files[i])) files.splice(i, 1);
    st.found = files.length;
    const seen = new Set();
    await Promise.all(files.map((file) => probeQueue(async () => {
      const id = hashId(file);
      seen.add(id);
      try {
        const stat = await fsp.stat(file);
        const prev = db.videos[id];
        if (prev && prev.mtime === stat.mtimeMs && prev.size === stat.size && prev.probed) { st.done++; return; }
        let meta = {};
        try { meta = await probeVideo(file); } catch { meta = { duration: 0, direct: true }; }
        db.videos[id] = {
          id, path: file, folder: path.dirname(file),
          title: prev?.title || prettyTitle(file),
          category: prev?.category || guessCategory(file, meta),
          tags: prev?.tags || [], favorite: prev?.favorite || false, watched: prev?.watched || false,
          position: prev?.position || 0, lastPlayed: prev?.lastPlayed || 0, rating: prev?.rating || 0,
          added: prev?.added || Date.now(), size: stat.size, mtime: stat.mtimeMs, probed: true, ...meta,
          ...(prev?.plex ? { plex: prev.plex } : {}), ...(prev?.titleEdited ? { titleEdited: true } : {}), ...(prev?.description ? { description: prev.description } : {}),
        };
      } catch { /* Datei nicht lesbar */ }
      st.done++;
    })));
    for (const id of Object.keys(db.videos)) if (!seen.has(id)) delete db.videos[id];
    save();
  } finally {
    st.running = false;
    st.last = Date.now();
  }
  if (db.settings.plex?.token) plexSync(); // neue Filme gleich mit Plex-Infos versehen
}

async function scanPhotos() {
  if (scanState.photos.running) return;
  const st = scanState.photos;
  Object.assign(st, { running: true, found: 0, done: 0 });
  try {
    const files = [];
    for (const f of db.settings.photoFolders) await walk(expandHome(f), PHOTO_EXT, files);
    st.found = files.length;
    const seen = new Set();
    for (const file of files) {
      const id = hashId(file);
      seen.add(id);
      try {
        const stat = await fsp.stat(file);
        const prev = db.photos[id];
        if (prev && prev.mtime === stat.mtimeMs && prev.size === stat.size) { st.done++; continue; }
        const ex = /\.jpe?g$/i.test(file) ? readExif(file) : {};
        db.photos[id] = {
          id, path: file, folder: path.dirname(file), name: path.basename(file),
          favorite: prev?.favorite || false, albums: prev?.albums || [], rotation: prev?.rotation || 0,
          caption: prev?.caption || '',
          taken: ex.taken || Math.round(stat.mtimeMs), orientation: ex.orientation || 1,
          camera: [ex.make, ex.model].filter(Boolean).join(' ').trim(),
          width: ex.width || 0, height: ex.height || 0,
          size: stat.size, mtime: stat.mtimeMs, added: prev?.added || Date.now(),
        };
      } catch { /* Datei nicht lesbar */ }
      st.done++;
    }
    for (const id of Object.keys(db.photos)) if (!seen.has(id)) delete db.photos[id];
    save();
  } finally {
    st.running = false;
    st.last = Date.now();
  }
}


// ---------------------------------------------------------------- Musik einlesen
function splitName(file) {
  // „Interpret - Titel“ aus dem Dateinamen, wenn die Datei keine Angaben hat
  const base = path.basename(file, path.extname(file)).replace(/_/g, ' ').replace(/^\d{1,3}[\s.\-_]+/, '').trim();
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(base);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: base };
}

async function probeTrack(file) {
  const out = await run('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 30000 });
  const j = JSON.parse(out);
  const tags = {};
  // nur Angaben der Datei und der Tonspur – nicht die des eingebetteten Coverbilds (heißt oft „Cover“)
  const add = (t) => { for (const [k, v] of Object.entries(t || {})) if (!tags[k.toLowerCase()]) tags[k.toLowerCase()] = String(v).trim(); };
  const a = (j.streams || []).find((x) => x.codec_type === 'audio');
  add(j.format?.tags);
  add(a?.tags);
  const pic = (j.streams || []).some((x) => x.codec_type === 'video' && x.disposition?.attached_pic);
  const fromName = splitName(file);
  const num = (v) => parseInt(String(v || '').split('/')[0], 10) || 0;
  const year = parseInt(String(tags.date || tags.year || tags.originaldate || '').slice(0, 4), 10) || 0;
  return {
    title: tags.title || fromName.title,
    artist: tags.artist || tags.album_artist || tags.albumartist || fromName.artist || 'Unbekannter Interpret',
    albumArtist: tags.album_artist || tags.albumartist || tags.artist || fromName.artist || 'Unbekannter Interpret',
    album: tags.album || '',
    track: num(tags.track || tags.tracknumber),
    disc: num(tags.disc || tags.discnumber),
    year, genre: tags.genre || '',
    duration: parseFloat(j.format?.duration) || 0,
    codec: a?.codec_name || '', bitrate: Math.round((parseInt(j.format?.bit_rate, 10) || 0) / 1000),
    sampleRate: parseInt(a?.sample_rate, 10) || 0,
    direct: !a || BROWSER_AUDIO.has(a.codec_name),
    embeddedCover: pic,
    bpm: Math.round((parseFloat(String(tags.tbpm || tags.bpm || '').replace(',', '.')) || 0) * 10) / 10, // Tempo aus der Datei (z. B. 128)
  };
}

async function scanMusic() {
  if (scanState.music.running) return;
  const st = scanState.music;
  Object.assign(st, { running: true, found: 0, done: 0 });
  try {
    const files = [];
    for (const f of db.settings.musicFolders || []) await walk(expandHome(f), MUSIC_EXT, files);
    st.found = files.length;
    const seen = new Set();
    await Promise.all(files.map((file) => probeQueue(async () => {
      const id = hashId(file);
      seen.add(id);
      try {
        const stat = await fsp.stat(file);
        const prev = db.tracks[id];
        // probeV 2: BPM-Angabe kam dazu → ältere Einträge einmal neu lesen
        if (prev && prev.mtime === stat.mtimeMs && prev.size === stat.size && prev.probed && prev.probeV >= 2) { st.done++; return; }
        let meta;
        try { meta = await probeTrack(file); } catch { meta = { ...splitName(file), artist: splitName(file).artist || 'Unbekannter Interpret', albumArtist: splitName(file).artist || 'Unbekannter Interpret', album: '', duration: 0, direct: true }; }
        const edited = prev?.edited || {};
        db.tracks[id] = {
          id, path: file, folder: path.dirname(file), file: path.basename(file),
          ...meta, ...edited, edited,
          favorite: prev?.favorite || false, rating: prev?.rating || 0, plays: prev?.plays || 0, lastPlayed: prev?.lastPlayed || 0,
          added: prev?.added || Date.now(), size: stat.size, mtime: stat.mtimeMs, probed: true, probeV: 2,
        };
      } catch { /* Datei nicht lesbar */ }
      st.done++;
    })));
    for (const id of Object.keys(db.tracks)) if (!seen.has(id)) delete db.tracks[id];
    for (const pl of db.playlists) pl.tracks = pl.tracks.filter((t) => db.tracks[t]);
    save();
  } finally {
    st.running = false;
    st.last = Date.now();
  }
}

// Cover: eingebettetes Bild oder cover.jpg/folder.jpg im Ordner
const TRANSPARENT_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const COVER_NAMES = ['cover', 'folder', 'front', 'album', 'albumart'];
const noCover = new Set();
async function ensureCover(t) {
  const out = path.join(THUMB_DIR, `cover-${t.id}-${Math.round(t.mtime)}.jpg`);
  if (fs.existsSync(out)) return out;
  if (noCover.has(t.id)) return null;
  const job = thumbQueue(async () => {
    const tmp = out + '.tmp.jpg';
    const vf = 'scale=500:500:force_original_aspect_ratio=increase,crop=500:500';
    if (t.embeddedCover) {
      try {
        await run('ffmpeg', ['-y', '-v', 'error', '-i', t.path, '-map', '0:v:0', '-frames:v', '1', '-vf', vf, '-q:v', '3', tmp], { timeout: 30000 });
        fs.renameSync(tmp, out);
        return out;
      } catch { /* weiter mit Ordnerbild */ }
    }
    let entries = [];
    try { entries = await fsp.readdir(t.folder); } catch { /* ignorieren */ }
    const img = entries.find((n) => COVER_NAMES.includes(path.basename(n, path.extname(n)).toLowerCase()) && /\.(jpe?g|png|webp)$/i.test(n));
    if (!img) return null;
    await run('ffmpeg', ['-y', '-v', 'error', '-i', path.join(t.folder, img), '-frames:v', '1', '-vf', vf, '-q:v', '3', tmp], { timeout: 30000 });
    fs.renameSync(tmp, out);
    return out;
  });
  try {
    const r = await job;
    if (!r) noCover.add(t.id);
    return r;
  } catch { noCover.add(t.id); return null; }
}

function transcodeAudio(req, res, t) {
  const ff = spawn('ffmpeg', ['-v', 'error', '-i', t.path, '-map', '0:a:0', '-c:a', 'libmp3lame', '-b:a', '256k', '-f', 'mp3', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
  res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' });
  ff.stdout.pipe(res);
  const stop = () => { try { ff.kill('SIGKILL'); } catch { /* bereits beendet */ } };
  req.on('close', stop);
  res.on('close', stop);
}

// ---------------------------------------------------------------- Vorschaubilder
const thumbJobs = new Map();
function orientFilter(o) {
  return { 2: 'hflip,', 3: 'hflip,vflip,', 4: 'vflip,', 5: 'transpose=0,', 6: 'transpose=1,', 7: 'transpose=3,', 8: 'transpose=2,' }[o] || '';
}
async function ensureThumb(kind, item) {
  const out = path.join(THUMB_DIR, `${kind}-${item.id}-${Math.round(item.mtime)}.jpg`);
  if (fs.existsSync(out)) return out;
  if (thumbJobs.has(out)) return thumbJobs.get(out);
  const job = thumbQueue(async () => {
    const tmp = out + '.tmp.jpg';
    if (kind === 'video') {
      const at = item.duration ? Math.min(item.duration * 0.15, 300) : 3;
      try {
        await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(at), '-i', item.path, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', tmp], { timeout: 60000 });
      } catch {
        await run('ffmpeg', ['-y', '-v', 'error', '-i', item.path, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', tmp], { timeout: 60000 });
      }
    } else {
      const vf = `${orientFilter(item.orientation)}scale=520:520:force_original_aspect_ratio=increase`;
      await run('ffmpeg', ['-y', '-v', 'error', '-noautorotate', '-i', item.path, '-frames:v', '1', '-vf', vf, '-q:v', '4', tmp], { timeout: 60000 })
        .catch(() => run('ffmpeg', ['-y', '-v', 'error', '-i', item.path, '-frames:v', '1', '-vf', 'scale=520:520:force_original_aspect_ratio=increase', '-q:v', '4', tmp], { timeout: 60000 }));
    }
    fs.renameSync(tmp, out);
    return out;
  });
  thumbJobs.set(out, job);
  try { return await job; } finally { thumbJobs.delete(out); }
}

// ---------------------------------------------------------------- Streams weiterleiten (TV/Radio)
function isPlaylist(ct, firstBytes) {
  return /mpegurl|m3u/i.test(ct || '') || firstBytes.startsWith('#EXTM3U');
}

function rewritePlaylist(text, baseUrl) {
  const abs = (u) => { try { return new URL(u, baseUrl).href; } catch { return u; } };
  const prox = (u) => '/api/hls?url=' + encodeURIComponent(abs(u));
  return text.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return line;
    if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${prox(u)}"`);
    return prox(t);
  }).join('\n');
}

async function proxyHls(req, res, url) {
  if (!/^https?:\/\//i.test(url)) return fail(res, 400, 'Ungültige Adresse');
  const ac = new AbortController();
  req.on('close', () => ac.abort());
  try {
    const headers = { 'User-Agent': UA };
    if (req.headers.range) headers.Range = req.headers.range;
    const r = await fetch(url, { headers, redirect: 'follow', signal: ac.signal });
    const ct = r.headers.get('content-type') || '';
    if (/mpegurl|m3u/i.test(ct) || /\.m3u8?(\?|$)/i.test(new URL(r.url).pathname)) {
      const text = await r.text();
      if (isPlaylist(ct, text.slice(0, 10))) {
        res.writeHead(r.status, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
        return res.end(rewritePlaylist(text, r.url));
      }
      res.writeHead(r.status, { 'Content-Type': ct || 'application/octet-stream' });
      return res.end(text);
    }
    const h = { 'Content-Type': ct || 'application/octet-stream', 'Cache-Control': 'no-store' };
    // fetch entpackt komprimierte Antworten – dann stimmt die ursprüngliche Länge nicht mehr
    const keys = r.headers.get('content-encoding') ? ['content-range', 'accept-ranges'] : ['content-length', 'content-range', 'accept-ranges'];
    for (const k of keys) if (r.headers.get(k)) h[k] = r.headers.get(k);
    res.writeHead(r.status, h);
    if (!r.body) return res.end();
    Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
  } catch (e) {
    if (!res.headersSent) fail(res, 502, 'Stream nicht erreichbar: ' + e.message);
    else res.destroy();
  }
}

// Radiostreams nachsichtig öffnen: viele Sender (z. B. Shoutcast, streamabc) senden leicht
// unsaubere HTTP-Antworten, die fetch() ablehnt. Weiterleitungen werden selbst verfolgt.
function openStream(url, headers, signal, hops = 0) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch { return reject(new Error('Ungültige Adresse')); }
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(u, { headers, insecureHTTPParser: true, signal, timeout: 12000 }, (r) => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && hops < 8) {
        r.resume();
        resolve(openStream(new URL(r.headers.location, u).href, headers, signal, hops + 1));
        return;
      }
      r.finalUrl = u.href;
      resolve(r);
    });
    req.on('timeout', () => req.destroy(new Error('Zeitüberschreitung')));
    req.on('error', reject);
  });
}
const readAll = (r, limit = 2 * 1024 * 1024) => new Promise((resolve, reject) => {
  const chunks = []; let n = 0;
  r.on('data', (c) => { n += c.length; if (n > limit) { r.destroy(); resolve(Buffer.concat(chunks).toString('utf8')); } else chunks.push(c); });
  r.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  r.on('error', reject);
});

// Radiostream durchreichen (ermöglicht den Klang-Visualisierer ohne CORS-Probleme)
async function proxyStream(req, res, url) {
  if (!/^https?:\/\//i.test(url)) return fail(res, 400, 'Ungültige Adresse');
  const ac = new AbortController();
  req.on('close', () => ac.abort());
  try {
    let target = url;
    // Wiedergabelisten (.pls/.m3u) auflösen
    if (/\.(pls|m3u)(\?|$)/i.test(new URL(url).pathname)) {
      const t = await readAll(await openStream(url, { 'User-Agent': UA }, ac.signal));
      const m = /^File\d+=(.+)$/im.exec(t) || /^(https?:\/\/\S+)$/im.exec(t);
      if (m) target = m[1].trim();
    }
    const r = await openStream(target, { 'User-Agent': UA, 'Icy-MetaData': '0' }, ac.signal);
    const ct = r.headers['content-type'] || 'audio/mpeg';
    if (/mpegurl/i.test(ct)) {
      const text = await readAll(r);
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
      return res.end(rewritePlaylist(text, r.finalUrl));
    }
    if (r.statusCode >= 400) { r.resume(); return fail(res, 502, `Sender antwortet mit Fehler ${r.statusCode}`); }
    res.writeHead(200, { 'Content-Type': /audio|ogg|aac|mpeg|octet/i.test(ct) ? ct : 'audio/mpeg', 'Cache-Control': 'no-store' });
    r.on('error', () => res.destroy());
    res.on('close', () => r.destroy());
    r.pipe(res);
  } catch (e) {
    if (!res.headersSent) fail(res, 502, 'Sender nicht erreichbar: ' + e.message);
    else res.destroy();
  }
}

// Aktuellen Titel eines Radiosenders aus den ICY-Metadaten lesen
async function icyNowPlaying(url) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await openStream(url, { 'User-Agent': UA, 'Icy-MetaData': '1' }, ac.signal);
    const metaint = parseInt(r.headers['icy-metaint'] || '0', 10);
    const info = { name: r.headers['icy-name'] || '', genre: r.headers['icy-genre'] || '', bitrate: r.headers['icy-br'] || '', title: '' };
    if (!metaint) { r.destroy(); return info; }
    info.title = await new Promise((resolve) => {
      let buf = Buffer.alloc(0);
      const done = (t) => { r.destroy(); resolve(t); };
      r.on('data', (c) => {
        buf = Buffer.concat([buf, c]);
        if (buf.length > metaint) {
          const len = buf[metaint] * 16;
          if (buf.length >= metaint + 1 + len) {
            const m = /StreamTitle='(.*?)';/.exec(buf.slice(metaint + 1, metaint + 1 + len).toString('utf8'));
            done(m ? m[1] : '');
          }
        }
        if (buf.length > metaint + 1 + 255 * 16) done('');
      });
      r.on('end', () => done(''));
      r.on('error', () => done(''));
    });
    return info;
  } catch {
    return { title: '' };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- radio-browser.info
let rbServers = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info'];
(async () => {
  try {
    const r = await fetch('https://all.api.radio-browser.info/json/servers', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    const list = (await r.json()).map((s) => s.name).filter(Boolean);
    // Ausweich-Server dazunehmen: die Liste nennt teils nur einen Server (am 2026-12-05 nur de1, doppelt);
    // de2 war am selben Tag ebenfalls erreichbar
    if (list.length) rbServers = [...new Set([...list, 'de1.api.radio-browser.info', 'de2.api.radio-browser.info'])];
  } catch { /* Standardserver behalten */ }
})();

async function radioBrowser(pathAndQuery) {
  let lastErr;
  for (const host of [...rbServers].sort(() => Math.random() - 0.5)) {
    try {
      const r = await fetch(`https://${host}${pathAndQuery}`, { headers: { 'User-Agent': 'Medina/1.0' }, signal: AbortSignal.timeout(10000) });
      if (r.ok) return await r.json();
      lastErr = new Error('HTTP ' + r.status);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Radioverzeichnis nicht erreichbar');
}
function mapStation(s) {
  return {
    uuid: s.stationuuid, name: (s.name || '').trim(), url: s.url_resolved || s.url, homepage: s.homepage,
    favicon: s.favicon, tags: (s.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 6),
    country: s.country, countrycode: s.countrycode, language: s.language, codec: s.codec, bitrate: s.bitrate,
    votes: s.votes, hls: !!s.hls,
  };
}

// ---------------------------------------------------------------- M3U lesen
function parseM3u(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let cur = null;
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith('#EXTINF')) {
      const attr = (k) => (new RegExp(`${k}="([^"]*)"`).exec(l) || [])[1] || '';
      const name = l.includes(',') ? l.slice(l.lastIndexOf(',') + 1).trim() : 'Unbenannt';
      cur = { name: name.replace(/\s*\[(Geo-blocked|Not 24\/7)\]/gi, '').trim(), logo: attr('tvg-logo'), group: attr('group-title') || 'Importiert' };
    } else if (!l.startsWith('#')) {
      if (/^https?:\/\//i.test(l)) out.push({ ...(cur || { name: l.split('/').pop(), logo: '', group: 'Importiert' }), url: l });
      cur = null;
    }
  }
  return out;
}

// ---------------------------------------------------------------- Video-Umwandlung für nicht abspielbare Formate
// Rückfall, falls das Fenster kein HLS kann: ein durchgehender Strom (gebremst, damit WebKit nicht den ganzen Film puffern muss)
function transcode(req, res, v, startAt) {
  const args = ['-v', 'error'];
  if (startAt > 0) args.push('-ss', String(startAt));
  args.push('-readrate', '1.25', '-readrate_initial_burst', '120');
  args.push('-i', v.path, '-map', '0:v:0?', '-map', '0:a:0?');
  if (v.videoCopy) args.push('-c:v', 'copy');
  else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p');
  args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-sn', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1');
  const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'ignore'] });
  res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' });
  ff.stdout.pipe(res);
  const stop = () => { try { ff.kill('SIGKILL'); } catch { /* bereits beendet */ } };
  req.on('close', stop);
  res.on('close', stop);
}

// Umwandlung in kurze HLS-Stücke auf der lokalen Platte: ffmpeg arbeitet in voller Geschwindigkeit,
// der Player (hls.js) holt sich die Stücke selbst und verwaltet seinen Vorrat. Eine Sitzung je Start-/Sprungstelle.
const VOD_DIR = path.join(CACHE_DIR, 'vod');
const vodSessions = new Map(); // sid -> { ff, dir, last, title }
fs.rmSync(VOD_DIR, { recursive: true, force: true }); // Reste vom letzten Lauf
function endVod(sid, why) {
  const s = vodSessions.get(sid);
  if (!s) return;
  vodSessions.delete(sid);
  try { s.ff.kill('SIGKILL'); } catch { /* bereits beendet */ }
  fs.rm(s.dir, { recursive: true, force: true }, () => {});
  console.log(`[medina] ${new Date().toISOString()} [vod ${sid}] beendet (${why})`);
}
setInterval(() => { for (const [sid, s] of vodSessions) if (Date.now() - s.last > 120000) endVod(sid, 'nicht mehr abgerufen'); }, 30000).unref();
async function startVod(v, startAt) {
  for (const sid of [...vodSessions.keys()]) endVod(sid, 'neue Wiedergabe'); // nur eine Umwandlung gleichzeitig
  const sid = crypto.randomBytes(6).toString('hex');
  const dir = path.join(VOD_DIR, sid);
  fs.mkdirSync(dir, { recursive: true });
  const args = ['-v', 'error', '-nostdin'];
  if (startAt > 0) args.push('-ss', String(startAt));
  args.push('-i', v.path, '-map', '0:v:0?', '-map', '0:a:0?');
  if (v.videoCopy) args.push('-c:v', 'copy');
  else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-force_key_frames', 'expr:gte(t,n_forced*4)');
  args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-sn',
    '-f', 'hls', '-hls_time', '4', '-hls_list_size', '0', '-hls_playlist_type', 'event', '-hls_flags', 'independent_segments',
    '-hls_segment_filename', path.join(dir, 'seg%05d.ts'), path.join(dir, 'index.m3u8'));
  const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  ff.stderr.on('data', (c) => { if (err.length < 1000) err += c; });
  ff.on('exit', (code) => { if (code) console.log(`[medina] ${new Date().toISOString()} [vod ${sid}] ffmpeg Fehler ${code}: ${err.trim().replace(/\s+/g, ' ').slice(0, 300)}`); });
  vodSessions.set(sid, { ff, dir, last: Date.now(), title: v.title });
  console.log(`[medina] ${new Date().toISOString()} [vod ${sid}] Start "${v.title}" ab ${startAt}s`);
  // warten, bis die Liste mit dem ersten Stück da ist
  const list = path.join(dir, 'index.m3u8');
  for (let i = 0; i < 120 && ff.exitCode === null && !(fs.existsSync(list) && /\.ts/.test(fs.readFileSync(list, 'utf8'))); i++) await new Promise((r) => setTimeout(r, 100));
  if (!fs.existsSync(list)) { endVod(sid, 'kein Start'); throw new Error(err.trim() || 'Umwandlung startet nicht'); }
  return sid;
}

// ---------------------------------------------------------------- Routen
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler });
};

// Anzeigetitel: Plex-Titel, solange der Titel nicht selbst geändert wurde
const videoTitle = (v) => (v.plex?.title && !v.titleEdited ? v.plex.title : v.title);
const publicVideo = (v) => {
  const { path: p, ...rest } = v;
  return {
    ...rest, title: videoTitle(v), description: v.description || v.plex?.summary || '', file: path.basename(p), folderName: path.basename(v.folder),
    sortTitle: v.plex?.titleSort && !v.titleEdited ? v.plex.titleSort : videoTitle(v),
    rating: v.rating || (v.plex?.userRating ? Math.round(v.plex.userRating / 2) : 0),
  };
};
const publicTrack = (t) => { const { path: tp, edited, ...rest } = t; return { ...rest, folderName: path.basename(t.folder) }; };
const publicPhoto = (p) => { const { path: fp, ...rest } = p; return { ...rest, folderName: path.basename(p.folder) }; };

function pushHistory(entry) {
  db.history = [{ ...entry, at: Date.now() }, ...db.history.filter((h) => !(h.type === entry.type && h.id === entry.id))].slice(0, 60);
  save();
}

// Übersicht / Einstellungen
route('GET', '/api/state', (req, res) => sendJson(res, {
  settings: publicSettings(),
  counts: { channels: db.channels.length, stations: db.stations.length, videos: groupedVideos().length, photos: Object.keys(db.photos).length, albums: db.albums.length, tracks: Object.keys(db.tracks).length, playlists: db.playlists.length },
  scan: scanState, home: HOME, client: { remote: !isLocal(req) },
}));

route('GET', '/api/home', (req, res) => {
  const videos = groupedVideos();
  const cont = videos.filter((v) => v.position > 30 && !v.watched)
    .sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 12);
  const addedOf = (v) => (v.plex?.addedAt ? v.plex.addedAt * 1000 : v.added);
  const newest = [...videos].sort((a, b) => addedOf(b) - addedOf(a)).slice(0, 12);
  const photos = Object.values(db.photos).sort((a, b) => b.taken - a.taken).slice(0, 14).map(publicPhoto);
  sendJson(res, {
    continueWatching: cont, newVideos: newest, recentPhotos: photos,
    recentTracks: Object.values(db.tracks).filter((t) => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 14).map(publicTrack),
    newTracks: Object.values(db.tracks).sort((a, b) => b.added - a.added).slice(0, 14).map(publicTrack),
    favChannels: db.channels.filter((c) => c.favorite).sort((a, b) => a.order - b.order).slice(0, 16),
    favStations: db.stations.filter((s) => s.favorite).slice(0, 16),
    recentStations: db.radioRecent.slice(0, 10),
    history: db.history.slice(0, 20),
    counts: { channels: db.channels.length, stations: db.stations.length, videos: videos.length, photos: Object.keys(db.photos).length, tracks: Object.keys(db.tracks).length, hours: Math.round(videos.reduce((s, v) => s + (v.duration || 0), 0) / 3600) },
  });
});

route('PUT', '/api/settings', async (req, res) => {
  const b = await readJson(req);
  if (!isLocal(req)) { delete b.videoFolders; delete b.photoFolders; delete b.musicFolders; } // Ordner nur am PC
  const before = { v: JSON.stringify(db.settings.videoFolders), p: JSON.stringify(db.settings.photoFolders), m: JSON.stringify(db.settings.musicFolders) };
  for (const k of ['theme', 'mode', 'animations', 'radioCountry', 'volume']) if (b[k] !== undefined) db.settings[k] = b[k];
  // Ansichtsgröße (wie Sendma) – nur am PC, der Fernseher behält seine Ansicht
  if (isLocal(req) && typeof b.zoom === 'number' && b.zoom >= 0.5 && b.zoom <= 2) db.settings.zoom = b.zoom;
  // Party-Effekte einzeln an/aus
  if (b.party && typeof b.party === 'object') {
    const keys = ['ball', 'laser', 'beams', 'strobe', 'floor', 'fog', 'dj'];
    db.settings.party = { ...(db.settings.party || {}) };
    for (const k of keys) if (typeof b.party[k] === 'boolean') db.settings.party[k] = b.party[k];
    if (Number.isFinite(b.party.bpm)) db.settings.party.bpm = Math.min(200, Math.max(60, Math.round(b.party.bpm)));
    if (['strong', 'b1', 'b2', 'b4', 'free'].includes(b.party.strobeMode)) db.settings.party.strobeMode = b.party.strobeMode;
    if (Number.isFinite(b.party.strobeHz)) db.settings.party.strobeHz = Math.min(10, Math.max(1, Math.round(b.party.strobeHz)));
  }
  // Weihnachts-Countdown: "JJJJ-MM-TTTHH:MM" (Ortszeit) oder "" = aus
  if (typeof b.xmasCountdown === 'string' && (b.xmasCountdown === '' || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.xmasCountdown))) db.settings.xmasCountdown = b.xmasCountdown;
  if (Array.isArray(b.videoFolders)) db.settings.videoFolders = [...new Set(b.videoFolders.map(expandHome).filter(Boolean))];
  if (Array.isArray(b.photoFolders)) db.settings.photoFolders = [...new Set(b.photoFolders.map(expandHome).filter(Boolean))];
  if (Array.isArray(b.musicFolders)) db.settings.musicFolders = [...new Set(b.musicFolders.map(expandHome).filter(Boolean))];
  save();
  if (JSON.stringify(db.settings.videoFolders) !== before.v) scanVideos();
  if (JSON.stringify(db.settings.photoFolders) !== before.p) scanPhotos();
  if (JSON.stringify(db.settings.musicFolders) !== before.m) scanMusic();
  sendJson(res, publicSettings());
});

// Netzlaufwerke, die über die Dateiverwaltung eingebunden sind (z. B. NAS-Freigaben unter /run/user/<id>/gvfs)
async function networkShares() {
  const base = `/run/user/${os.userInfo().uid}/gvfs`;
  try {
    const names = await fsp.readdir(base);
    return names.map((n) => {
      const kv = Object.fromEntries(n.replace(/^[a-z]+-share:/, '').split(',').map((s) => s.split('=')));
      const share = kv.share ? decodeURIComponent(kv.share) : n;
      const server = (kv.server || kv.host || '').replace(/\.local$/, '');
      return { path: path.join(base, n), name: server ? `${share} (${server})` : share };
    }).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  } catch { return []; }
}

// Einstellungen für die Oberfläche – ohne Plex-Zugangsschlüssel
const publicSettings = () => { const { plex, remote, ...rest } = db.settings; return { ...rest, plexConnected: !!plex?.token, remoteEnabled: !!remote?.enabled }; };

// Ordner durchsuchen (für die Auswahl von Bibliotheksordnern)
route('GET', '/api/fs', async (req, res, q) => {
  const dir = path.resolve(expandHome(q.get('path') || HOME));
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort((a, b) => a.localeCompare(b, 'de'));
    // Laufwerke/Datenträger je System: Windows C:\, D:\ …, macOS /Volumes, Linux /media und /mnt
    const drives = IS_WIN ? 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => l + ':\\') : IS_MAC ? ['/Volumes'] : ['/media/' + os.userInfo().username, '/mnt'];
    const places = [...new Set([HOME, ...(IS_WIN ? ['Videos', 'Pictures', 'Music', 'Downloads'] : IS_MAC ? ['Movies', 'Pictures', 'Music', 'Downloads'] : ['Videos', 'Bilder', 'Downloads']).map((d) => path.join(HOME, d)), ...drives])].filter((p) => fs.existsSync(p));
    sendJson(res, { path: dir, parent: path.dirname(dir) !== dir ? path.dirname(dir) : null, dirs, places, network: await networkShares() });
  } catch (e) { fail(res, 400, 'Ordner nicht lesbar: ' + e.message); }
});

// ---- Fernsehen
route('GET', '/api/channels', (req, res) => sendJson(res, [...db.channels].sort((a, b) => a.order - b.order)));
route('POST', '/api/channels', async (req, res) => {
  const b = await readJson(req);
  if (!b.name || !/^https?:\/\//.test(b.url || '')) return fail(res, 400, 'Name und gültige Stream-Adresse nötig');
  const c = { id: newId(), name: b.name, url: b.url, logo: b.logo || '', group: b.group || 'Eigene Sender', favorite: !!b.favorite, order: db.channels.length, added: Date.now() };
  db.channels.push(c); save(); sendJson(res, c);
});
route('PUT', '/api/channels/:id', async (req, res, q, p) => {
  const c = db.channels.find((x) => x.id === p.id);
  if (!c) return fail(res, 404, 'Sender nicht gefunden');
  const b = await readJson(req);
  for (const k of ['name', 'url', 'logo', 'group', 'favorite', 'hidden']) if (b[k] !== undefined) c[k] = b[k];
  save(); sendJson(res, c);
});
route('DELETE', '/api/channels/:id', (req, res, q, p) => {
  db.channels = db.channels.filter((x) => x.id !== p.id); save(); sendJson(res, { ok: true });
});
route('POST', '/api/channels/reorder', async (req, res) => {
  const { ids } = await readJson(req);
  const pos = new Map(ids.map((id, i) => [id, i]));
  const rest = db.channels.filter((c) => !pos.has(c.id)).sort((a, b) => a.order - b.order);
  db.channels.forEach((c) => { if (pos.has(c.id)) c.order = pos.get(c.id); });
  rest.forEach((c, i) => { c.order = ids.length + i; });
  save(); sendJson(res, { ok: true });
});
route('POST', '/api/channels/import', async (req, res) => {
  const b = await readJson(req);
  let text = b.text || '';
  if (b.url) {
    const r = await fetch(b.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return fail(res, 502, 'Liste nicht abrufbar (HTTP ' + r.status + ')');
    text = await r.text();
  }
  const list = parseM3u(text);
  if (!list.length) return fail(res, 400, 'Keine Sender in der Liste gefunden');
  if (b.replace) db.channels = [];
  const known = new Set(db.channels.map((c) => c.url));
  let added = 0;
  for (const c of list) {
    if (known.has(c.url)) continue;
    known.add(c.url);
    db.channels.push({ id: newId(), ...c, group: b.group || c.group, favorite: false, order: db.channels.length, added: Date.now() });
    added++;
  }
  save(); sendJson(res, { added, total: list.length });
});
route('POST', '/api/channels/check', async (req, res) => {
  const { ids } = await readJson(req);
  const targets = db.channels.filter((c) => !ids || ids.includes(c.id));
  const q = makeQueue(12);
  const result = {};
  await Promise.all(targets.map((c) => q(async () => {
    try {
      const r = await fetch(c.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
      const t = r.ok ? (await r.text()).slice(0, 300) : '';
      c.online = r.ok && t.includes('#EXTM3U');
    } catch { c.online = false; }
    c.checked = Date.now();
    result[c.id] = c.online;
  })));
  save(); sendJson(res, result);
});
route('POST', '/api/channels/:id/watched', (req, res, q, p) => {
  const c = db.channels.find((x) => x.id === p.id);
  if (c) { c.lastWatched = Date.now(); pushHistory({ type: 'tv', id: c.id, title: c.name }); }
  sendJson(res, { ok: true });
});
route('POST', '/api/channels/reset', (req, res) => {
  db.channels = defaultDb().channels; save(); sendJson(res, { ok: true });
});

route('GET', '/api/hls', (req, res, q) => proxyHls(req, res, q.get('url') || ''));
route('GET', '/api/stream', (req, res, q) => proxyStream(req, res, q.get('url') || ''));

// ---- Radio
route('GET', '/api/radio/browse', async (req, res, q) => {
  const p = new URLSearchParams();
  p.set('hidebroken', 'true');
  p.set('limit', q.get('limit') || '60');
  p.set('offset', q.get('offset') || '0');
  p.set('order', q.get('order') || 'votes');
  p.set('reverse', 'true');
  if (q.get('name')) p.set('name', q.get('name'));
  if (q.get('tag')) { p.set('tag', q.get('tag')); p.set('tagExact', 'false'); }
  if (q.get('country')) p.set('countrycode', q.get('country'));
  if (q.get('language')) p.set('language', q.get('language'));
  try {
    const list = await radioBrowser('/json/stations/search?' + p.toString());
    sendJson(res, list.map(mapStation));
  } catch (e) { fail(res, 502, 'Radioverzeichnis nicht erreichbar: ' + e.message); }
});
route('GET', '/api/radio/stations', (req, res) => sendJson(res, db.stations));
route('POST', '/api/radio/stations', async (req, res) => {
  const b = await readJson(req);
  if (!b.name || !/^https?:\/\//.test(b.url || '')) return fail(res, 400, 'Name und gültige Stream-Adresse nötig');
  let s = db.stations.find((x) => (b.uuid && x.uuid === b.uuid) || x.url === b.url);
  if (s) Object.assign(s, { favorite: b.favorite ?? true });
  else {
    s = { id: newId(), uuid: b.uuid || '', name: b.name, url: b.url, favicon: b.favicon || '', homepage: b.homepage || '', tags: b.tags || [], country: b.country || '', codec: b.codec || '', bitrate: b.bitrate || 0, hls: !!b.hls, favorite: b.favorite ?? true, custom: !b.uuid, added: Date.now() };
    db.stations.push(s);
  }
  save(); sendJson(res, s);
});
route('PUT', '/api/radio/stations/:id', async (req, res, q, p) => {
  const s = db.stations.find((x) => x.id === p.id);
  if (!s) return fail(res, 404, 'Sender nicht gefunden');
  const b = await readJson(req);
  for (const k of ['name', 'url', 'favicon', 'tags', 'favorite']) if (b[k] !== undefined) s[k] = b[k];
  save(); sendJson(res, s);
});
route('DELETE', '/api/radio/stations/:id', (req, res, q, p) => {
  db.stations = db.stations.filter((x) => x.id !== p.id); save(); sendJson(res, { ok: true });
});
route('POST', '/api/radio/played', async (req, res) => {
  const b = await readJson(req);
  if (!b.url) return fail(res, 400, 'Sender fehlt');
  const entry = { uuid: b.uuid || '', name: b.name, url: b.url, favicon: b.favicon || '', tags: b.tags || [], country: b.country || '', hls: !!b.hls, at: Date.now() };
  db.radioRecent = [entry, ...db.radioRecent.filter((r) => r.url !== b.url)].slice(0, 30);
  pushHistory({ type: 'radio', id: b.uuid || b.url, title: b.name });
  if (b.uuid) radioBrowser('/json/url/' + encodeURIComponent(b.uuid)).catch(() => {});
  sendJson(res, { ok: true });
});
route('GET', '/api/radio/nowplaying', async (req, res, q) => sendJson(res, await icyNowPlaying(q.get('url') || '')));

// ---- Plex: Filminfos (Titel, Cover, Beschreibung, Bewertung …) aus dem eigenen Plex-Server übernehmen
const plexState = { running: false, matched: 0, total: 0, last: 0, error: '' };
function plexCfg() {
  if (!db.settings.plex) db.settings.plex = {};
  if (!db.settings.plex.clientId) { db.settings.plex.clientId = 'medina-' + newId(); save(); }
  return db.settings.plex;
}
function plexHeaders(token) {
  const c = plexCfg();
  return { Accept: 'application/json', 'X-Plex-Product': 'Medina', 'X-Plex-Client-Identifier': c.clientId, 'X-Plex-Device-Name': 'Medina', ...(token ? { 'X-Plex-Token': token } : {}) };
}
async function plexFetch(url, opts = {}, timeout = 15000) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`Plex antwortet mit ${r.status}`);
  return opts.raw ? r : r.json();
}
// Plex-Server des Kontos finden und eine erreichbare Adresse wählen (zuerst im Heimnetz)
async function plexFindServer(token) {
  const list = await plexFetch('https://clients.plex.tv/api/v2/resources?includeHttps=1&includeRelay=0', { headers: plexHeaders(token) });
  const servers = list.filter((d) => String(d.provides || '').includes('server'));
  for (const s of servers) {
    const conns = [...(s.connections || [])].sort((a, b) => (b.local - a.local) || ((a.protocol === 'http') ? -1 : 1));
    const uris = [];
    for (const c of conns) { if (c.local && c.address) uris.push(`http://${c.address}:${c.port}`); uris.push(c.uri); }
    for (const uri of [...new Set(uris)]) {
      try { await plexFetch(uri + '/identity', { headers: plexHeaders(s.accessToken || token) }, 4000); return { url: uri, token: s.accessToken || token, name: s.name }; } catch { /* nächste Adresse */ }
    }
  }
  throw new Error('Kein erreichbarer Plex-Server gefunden');
}
const plexPublicCfg = () => { const c = plexCfg(); return { connected: !!c.token, server: c.serverName || '', ...plexState }; };

// Pfade vergleichen: Plex sieht /volume1/video/…, Medina z. B. /run/user/…/share=video…/… → hinterer Pfadteil zählt
const tailKey = (p, n) => p.replace(/\\/g, '/').split('/').filter(Boolean).slice(-n).join('/').toLowerCase();
async function plexSync() {
  const c = plexCfg();
  if (!c.token || plexState.running) return;
  Object.assign(plexState, { running: true, matched: 0, total: 0, error: '' });
  try {
    if (!c.serverUrl) { const s = await plexFindServer(c.token); Object.assign(c, { serverUrl: s.url, serverToken: s.token, serverName: s.name }); save(); }
    let sections;
    try { sections = (await plexFetch(c.serverUrl + '/library/sections', { headers: plexHeaders(c.serverToken || c.token) })).MediaContainer.Directory || []; }
    catch {
      // Adresse hat sich geändert → Server neu suchen und einmal wiederholen
      const s = await plexFindServer(c.token); Object.assign(c, { serverUrl: s.url, serverToken: s.token, serverName: s.name }); save();
      sections = (await plexFetch(c.serverUrl + '/library/sections', { headers: plexHeaders(c.serverToken || c.token) })).MediaContainer.Directory || [];
    }
    const base = c.serverUrl, h = plexHeaders(c.serverToken || c.token);
    // Index aller Plex-Filme nach Dateipfad
    const idx = [new Map(), new Map(), new Map()];
    for (const sec of sections.filter((d) => d.type === 'movie')) {
      const items = (await plexFetch(`${base}/library/sections/${sec.key}/all?type=1`, { headers: h }, 60000)).MediaContainer.Metadata || [];
      for (const m of items) for (const md of m.Media || []) for (const part of md.Part || []) {
        if (!part.file) continue;
        const ref = { key: m.ratingKey, mediaIndex: (m.Media || []).indexOf(md), partIndex: md.Part.indexOf(part) };
        for (let n = 3; n >= 1; n--) { const k = tailKey(part.file, n); const map = idx[3 - n]; map.set(k, map.has(k) ? null : ref); }
      }
    }
    const vids = Object.values(db.videos);
    plexState.total = vids.length;
    const found = [];
    for (const v of vids) {
      let ref = null;
      for (let n = 3; n >= 1 && !ref; n--) ref = idx[3 - n].get(tailKey(v.path, n)) || null;
      if (ref) found.push([v, ref]); else delete v.plex;
    }
    // Details je Film (vollständige Besetzung usw.)
    const q = makeQueue(4);
    await Promise.all(found.map(([v, ref]) => q(async () => {
      const key = ref.key;
      try {
        const m = (await plexFetch(`${base}/library/metadata/${key}`, { headers: h })).MediaContainer.Metadata[0];
        const names = (a) => (a || []).map((x) => x.tag).filter(Boolean);
        const src = (img) => /imdb/.test(img || '') ? 'IMDb' : /rottentomatoes/.test(img || '') ? 'Rotten Tomatoes' : /themoviedb/.test(img || '') ? 'TMDB' : '';
        v.plex = {
          key, title: m.title, originalTitle: m.originalTitle || '', year: m.year || 0, summary: m.summary || '', tagline: m.tagline || '',
          contentRating: m.contentRating || '', studio: m.studio || '', duration: m.duration ? Math.round(m.duration / 1000) : 0,
          rating: m.rating || 0, ratingSource: src(m.ratingImage), audienceRating: m.audienceRating || 0, audienceSource: src(m.audienceRatingImage),
          genres: names(m.Genre), directors: names(m.Director), writers: names(m.Writer), countries: names(m.Country),
          roles: (m.Role || []).slice(0, 20).map((r) => ({ name: r.tag, role: r.role || '' })),
          thumb: m.thumb || '', art: m.art || '', originallyAvailableAt: m.originallyAvailableAt || '',
          // eigene Einstellungen aus Plex: Sortiertitel, Hinzufügedatum, eigene Bewertung, Sammlungen, Bibliothek
          titleSort: m.titleSort || '', addedAt: m.addedAt || 0, userRating: m.userRating || 0,
          collections: names(m.Collection), labels: names(m.Label), library: m.librarySectionTitle || '',
          mediaIndex: ref.mediaIndex, partIndex: ref.partIndex, // Fassung und Teil innerhalb des Plex-Films
        };
        plexState.matched++;
      } catch { /* einzelner Film nicht lesbar */ }
    })));
    save();
  } catch (e) { plexState.error = e.message; }
  finally { plexState.running = false; plexState.last = Date.now(); }
}
// Plex-Bild über Medina laden und zwischenspeichern
async function plexImage(imgPath, w, h) {
  const c = plexCfg();
  const out = path.join(THUMB_DIR, `plex_${hashId(c.serverUrl + imgPath + w + 'x' + h)}.jpg`);
  if (fs.existsSync(out)) return out;
  const url = `${c.serverUrl}/photo/:/transcode?width=${w}&height=${h}&minSize=1&upscale=1&url=${encodeURIComponent(imgPath)}`;
  const r = await plexFetch(url, { headers: plexHeaders(c.serverToken || c.token), raw: true }, 20000);
  const buf = Buffer.from(await r.arrayBuffer());
  await fsp.writeFile(out + '.tmp', buf); await fsp.rename(out + '.tmp', out);
  return out;
}

route('GET', '/api/plex', (req, res) => sendJson(res, plexPublicCfg()));
route('POST', '/api/plex/pin', async (req, res) => {
  try {
    const c = plexCfg();
    const pin = await plexFetch('https://plex.tv/api/v2/pins?strong=true', { method: 'POST', headers: plexHeaders() });
    const authUrl = `https://app.plex.tv/auth#?clientID=${encodeURIComponent(c.clientId)}&code=${encodeURIComponent(pin.code)}&context%5Bdevice%5D%5Bproduct%5D=Medina`;
    sendJson(res, { id: pin.id, authUrl });
  } catch (e) { fail(res, 502, 'Plex ist nicht erreichbar: ' + e.message); }
});
route('GET', '/api/plex/pin/:id', async (req, res, q, p) => {
  try {
    const pin = await plexFetch(`https://plex.tv/api/v2/pins/${encodeURIComponent(p.id)}`, { headers: plexHeaders() });
    if (!pin.authToken) return sendJson(res, { done: false });
    const c = plexCfg();
    c.token = pin.authToken;
    const s = await plexFindServer(c.token);
    Object.assign(c, { serverUrl: s.url, serverToken: s.token, serverName: s.name });
    save();
    plexSync();
    sendJson(res, { done: true, ...plexPublicCfg() });
  } catch (e) { fail(res, 502, 'Verbindung mit Plex fehlgeschlagen: ' + e.message); }
});
route('POST', '/api/plex/sync', (req, res) => { if (!plexCfg().token) return fail(res, 400, 'Nicht mit Plex verbunden'); plexSync(); sendJson(res, plexPublicCfg()); });
route('DELETE', '/api/plex', (req, res) => {
  const c = plexCfg();
  db.settings.plex = { clientId: c.clientId };
  for (const v of Object.values(db.videos)) delete v.plex;
  save(); sendJson(res, plexPublicCfg());
});
route('GET', '/api/videos/:id/poster', async (req, res, q, p) => {
  const v = db.videos[p.id];
  if (!v?.plex?.thumb) return fail(res, 404, 'Kein Cover');
  try { serveFile(req, res, await plexImage(v.plex.thumb, 400, 600), { 'Cache-Control': 'max-age=604800' }); } catch { fail(res, 502, 'Cover nicht ladbar'); }
});

// ---- Filme & Videos
// Wie Plex: Dateien desselben Plex-Films (Teile CD1/CD2 oder Fassungen) als EIN Eintrag
const siblings = (v) => (v.plex?.key ? Object.values(db.videos).filter((x) => x.plex?.key === v.plex.key) : [v]);
function groupEntry(vs) {
  if (vs.length === 1) return publicVideo(vs[0]);
  const mi = (v) => v.plex.mediaIndex ?? 0, pi = (v) => v.plex.partIndex ?? 0;
  const medias = [...new Set(vs.map(mi))].sort((a, b) => a - b);
  const partsOf = (m) => vs.filter((v) => mi(v) === m).sort((a, b) => pi(a) - pi(b));
  const main = partsOf(medias[0]);
  const e = publicVideo(main[0]);
  const dur = main.reduce((t, v) => t + (v.duration || 0), 0);
  // aktueller Teil = zuletzt gespielter; Fortschritt über alle Teile gerechnet
  let ci = 0;
  main.forEach((v, i) => { if ((v.lastPlayed || 0) > (main[ci].lastPlayed || 0)) ci = i; });
  const before = (i) => main.slice(0, i).reduce((t, v) => t + (v.duration || 0), 0);
  const c = main[ci];
  let position = 0;
  if (c.position > 30 && !c.watched) position = before(ci) + c.position;
  else if (c.watched && ci < main.length - 1) position = before(ci + 1);
  Object.assign(e, {
    duration: dur, position, size: vs.reduce((t, v) => t + (v.size || 0), 0),
    watched: !!main[main.length - 1].watched && position === 0,
    lastPlayed: Math.max(...vs.map((v) => v.lastPlayed || 0)),
    favorite: vs.some((v) => v.favorite),
    parts: main.length > 1 ? main.map((v) => ({ id: v.id, duration: v.duration || 0, direct: v.direct, file: path.basename(v.path) })) : undefined,
    versions: medias.length > 1 ? medias.map((m) => {
      const ps = partsOf(m), f = ps[0];
      return { id: f.id, label: [f.height ? f.height + 'p' : '', f.vcodec || '', path.extname(f.path).slice(1).toUpperCase()].filter(Boolean).join(' · '), file: path.basename(f.path), duration: ps.reduce((t, v) => t + (v.duration || 0), 0), direct: f.direct };
    }) : undefined,
  });
  return e;
}
function groupedVideos() {
  const out = [], groups = new Map();
  for (const v of Object.values(db.videos)) {
    if (!v.plex?.key) { out.push(publicVideo(v)); continue; }
    if (!groups.has(v.plex.key)) groups.set(v.plex.key, []);
    groups.get(v.plex.key).push(v);
  }
  for (const vs of groups.values()) out.push(groupEntry(vs));
  return out;
}
route('GET', '/api/videos', (req, res) => sendJson(res, groupedVideos()));
route('POST', '/api/videos/scan', (req, res) => { scanVideos(); sendJson(res, { ok: true }); });
route('PUT', '/api/videos/:id', async (req, res, q, p) => {
  const v = db.videos[p.id];
  if (!v) return fail(res, 404, 'Video nicht gefunden');
  const b = await readJson(req);
  const all = siblings(v);
  for (const x of all) {
    if (b.title !== undefined && b.title !== videoTitle(x)) { x.title = b.title; x.titleEdited = true; }
    if (b.description !== undefined && b.description !== (x.description || x.plex?.summary || '')) x.description = b.description;
    for (const k of ['category', 'tags', 'favorite', 'rating']) if (b[k] !== undefined) x[k] = b[k];
    // gesehen/ungesehen aus dem Menü gilt für den ganzen Film; Fortschritt nur für den gespielten Teil
    if (b.watched !== undefined) { x.watched = b.watched; x.position = 0; }
  }
  if (b.position !== undefined) {
    v.position = b.position; v.lastPlayed = Date.now();
    const end = v.duration > 600 ? v.duration - 60 : v.duration * 0.95;
    if (v.duration && b.position > 0 && b.position >= end) { v.watched = true; v.position = 0; }
  }
  if (b.played) pushHistory({ type: 'video', id: v.id, title: videoTitle(v) });
  save(); sendJson(res, groupEntry(siblings(v)));
});
route('DELETE', '/api/videos/:id', async (req, res, q, p) => {
  const v = db.videos[p.id];
  if (!v) return fail(res, 404, 'Video nicht gefunden');
  for (const x of siblings(v)) {
    try { await trash(x.path); } catch (e) { save(); return fail(res, 500, 'Konnte nicht in den Papierkorb verschieben: ' + e.message); }
    delete db.videos[x.id];
  }
  save(); sendJson(res, { ok: true });
});
route('GET', '/api/videos/:id/thumb', async (req, res, q, p) => {
  const v = db.videos[p.id];
  if (!v) return fail(res, 404, 'Video nicht gefunden');
  // mit Plex-Daten: Hintergrundbild aus Plex (Querformat), sonst ein Bild aus dem Film
  if (v.plex?.art || v.plex?.thumb) {
    try { return serveFile(req, res, await plexImage(v.plex.art || v.plex.thumb, 960, 540), { 'Cache-Control': 'max-age=604800' }); } catch { /* weiter mit eigenem Vorschaubild */ }
  }
  // Ersatzbild nicht zwischenspeichern, wenn eigentlich ein Plex-Bild kommen sollte (Plex kurz nicht erreichbar)
  try { serveFile(req, res, await ensureThumb('video', v), { 'Cache-Control': v.plex ? 'no-cache' : 'max-age=604800' }); } catch { fail(res, 500, 'Kein Vorschaubild'); }
});
route('GET', '/api/videos/:id/file', (req, res, q, p) => {
  const v = db.videos[p.id];
  if (!v) return fail(res, 404, 'Video nicht gefunden');
  serveFile(req, res, v.path);
});
route('GET', '/api/videos/:id/transcode', (req, res, q, p) => {
  const v = db.videos[p.id];
  if (!v) return fail(res, 404, 'Video nicht gefunden');
  transcode(req, res, v, parseFloat(q.get('t') || '0') || 0);
});
route('POST', '/api/videos/:id/vod', async (req, res, q, p) => {
  const v = db.videos[p.id];
  if (!v) return fail(res, 404, 'Video nicht gefunden');
  try { sendJson(res, { url: `/api/vod/${await startVod(v, parseFloat(q.get('t') || '0') || 0)}/index.m3u8` }); } catch (e) { fail(res, 500, e.message); }
});
route('GET', '/api/vod/:sid/:file', (req, res, q, p) => {
  const s = vodSessions.get(p.sid);
  if (!s || !/^(index\.m3u8|seg\d{5}\.ts)$/.test(p.file)) return fail(res, 404, 'Nicht gefunden');
  s.last = Date.now();
  const f = path.join(s.dir, p.file);
  if (!fs.existsSync(f)) return fail(res, 404, 'Noch nicht da');
  if (p.file.endsWith('.m3u8')) { res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(f)); }
  serveFile(req, res, f, { 'Cache-Control': 'no-store' });
});
route('DELETE', '/api/vod/:sid', (req, res, q, p) => { endVod(p.sid, 'vom Player beendet'); sendJson(res, { ok: true }); });
route('POST', '/api/videos/:id/external', (req, res, q, p) => {
  const v = db.videos[p.id];
  if (!v) return fail(res, 404, 'Video nicht gefunden');
  // VLC bevorzugt, sonst das Standardprogramm des Systems
  const vlc = (IS_WIN ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'VideoLAN', 'VLC', 'vlc.exe'), path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'VideoLAN', 'VLC', 'vlc.exe')]
    : IS_MAC ? ['/Applications/VLC.app/Contents/MacOS/VLC'] : ['/usr/bin/vlc', '/usr/bin/mpv']).find((c) => fs.existsSync(c));
  if (vlc) spawn(vlc, [v.path], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  else openPath(v.path);
  sendJson(res, { ok: true, player: vlc ? path.basename(vlc) : 'system' });
});
route('POST', '/api/videos/:id/reveal', (req, res, q, p) => {
  const v = db.videos[p.id] || db.photos[p.id] || db.tracks[p.id];
  if (!v) return fail(res, 404, 'Datei nicht gefunden');
  revealPath(v.path);
  sendJson(res, { ok: true });
});

// ---- Fotos
route('GET', '/api/photos', (req, res) => sendJson(res, Object.values(db.photos).map(publicPhoto)));
route('POST', '/api/photos/scan', (req, res) => { scanPhotos(); sendJson(res, { ok: true }); });
route('PUT', '/api/photos/:id', async (req, res, q, p) => {
  const ph = db.photos[p.id];
  if (!ph) return fail(res, 404, 'Foto nicht gefunden');
  const b = await readJson(req);
  for (const k of ['favorite', 'albums', 'rotation', 'caption']) if (b[k] !== undefined) ph[k] = b[k];
  save(); sendJson(res, publicPhoto(ph));
});
route('POST', '/api/photos/bulk', async (req, res) => {
  const { ids, action, album } = await readJson(req);
  let n = 0;
  for (const id of ids || []) {
    const ph = db.photos[id];
    if (!ph) continue;
    if (action === 'favorite') ph.favorite = true;
    if (action === 'unfavorite') ph.favorite = false;
    if (action === 'addAlbum' && album && !ph.albums.includes(album)) ph.albums.push(album);
    if (action === 'removeAlbum') ph.albums = ph.albums.filter((a) => a !== album);
    if (action === 'trash') { try { await trash(ph.path); delete db.photos[id]; } catch { continue; } }
    n++;
  }
  save(); sendJson(res, { ok: true, changed: n });
});
route('DELETE', '/api/photos/:id', async (req, res, q, p) => {
  const ph = db.photos[p.id];
  if (!ph) return fail(res, 404, 'Foto nicht gefunden');
  try { await trash(ph.path); } catch (e) { return fail(res, 500, 'Konnte nicht in den Papierkorb verschieben: ' + e.message); }
  delete db.photos[p.id]; save(); sendJson(res, { ok: true });
});
route('GET', '/api/photos/:id/thumb', async (req, res, q, p) => {
  const ph = db.photos[p.id];
  if (!ph) return fail(res, 404, 'Foto nicht gefunden');
  try { serveFile(req, res, await ensureThumb('photo', ph), { 'Cache-Control': 'max-age=604800' }); } catch { serveFile(req, res, ph.path); }
});
route('GET', '/api/photos/:id/file', (req, res, q, p) => {
  const ph = db.photos[p.id];
  if (!ph) return fail(res, 404, 'Foto nicht gefunden');
  serveFile(req, res, ph.path, { 'Cache-Control': 'max-age=3600' });
});

route('GET', '/api/albums', (req, res) => sendJson(res, db.albums));
route('POST', '/api/albums', async (req, res) => {
  const b = await readJson(req);
  if (!b.name) return fail(res, 400, 'Name fehlt');
  const a = { id: newId(), name: b.name, color: b.color || 'violet', created: Date.now() };
  db.albums.push(a); save(); sendJson(res, a);
});
route('PUT', '/api/albums/:id', async (req, res, q, p) => {
  const a = db.albums.find((x) => x.id === p.id);
  if (!a) return fail(res, 404, 'Album nicht gefunden');
  const b = await readJson(req);
  for (const k of ['name', 'color', 'cover']) if (b[k] !== undefined) a[k] = b[k];
  save(); sendJson(res, a);
});
route('DELETE', '/api/albums/:id', (req, res, q, p) => {
  db.albums = db.albums.filter((x) => x.id !== p.id);
  for (const ph of Object.values(db.photos)) ph.albums = ph.albums.filter((x) => x !== p.id);
  save(); sendJson(res, { ok: true });
});


// ---- Musik
route('GET', '/api/music', (req, res) => sendJson(res, Object.values(db.tracks).map(publicTrack)));
route('POST', '/api/music/scan', (req, res) => { scanMusic(); sendJson(res, { ok: true }); });
route('PUT', '/api/music/:id', async (req, res, q, p) => {
  const t = db.tracks[p.id];
  if (!t) return fail(res, 404, 'Titel nicht gefunden');
  const b = await readJson(req);
  for (const k of ['favorite', 'rating']) if (b[k] !== undefined) t[k] = b[k];
  // bearbeitete Angaben merken, damit sie ein erneutes Einlesen überstehen
  for (const k of ['title', 'artist', 'album', 'albumArtist', 'genre', 'year', 'track']) {
    if (b[k] !== undefined) { t[k] = b[k]; t.edited = { ...(t.edited || {}), [k]: b[k] }; }
  }
  save(); sendJson(res, publicTrack(t));
});
route('POST', '/api/music/:id/played', (req, res, q, p) => {
  const t = db.tracks[p.id];
  if (!t) return fail(res, 404, 'Titel nicht gefunden');
  t.plays = (t.plays || 0) + 1; t.lastPlayed = Date.now();
  pushHistory({ type: 'music', id: t.id, title: `${t.title} – ${t.artist}` });
  save(); sendJson(res, publicTrack(t));
});
route('DELETE', '/api/music/:id', async (req, res, q, p) => {
  const t = db.tracks[p.id];
  if (!t) return fail(res, 404, 'Titel nicht gefunden');
  try { await trash(t.path); } catch (e) { return fail(res, 500, 'Konnte nicht in den Papierkorb verschieben: ' + e.message); }
  delete db.tracks[p.id];
  for (const pl of db.playlists) pl.tracks = pl.tracks.filter((x) => x !== p.id);
  save(); sendJson(res, { ok: true });
});
route('GET', '/api/music/:id/file', (req, res, q, p) => {
  const t = db.tracks[p.id];
  if (!t) return fail(res, 404, 'Titel nicht gefunden');
  serveFile(req, res, t.path);
});
route('GET', '/api/music/:id/transcode', (req, res, q, p) => {
  const t = db.tracks[p.id];
  if (!t) return fail(res, 404, 'Titel nicht gefunden');
  transcodeAudio(req, res, t);
});
route('GET', '/api/music/:id/cover', async (req, res, q, p) => {
  const t = db.tracks[p.id];
  if (!t) return fail(res, 404, 'Titel nicht gefunden');
  const c = await ensureCover(t);
  if (!c) {
    // kein Cover: durchsichtiges Bild liefern – die App zeigt dann ihr farbiges Ersatzbild
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Cache-Control': 'max-age=3600', 'X-Medina-Cover': 'none' });
    return res.end(TRANSPARENT_GIF);
  }
  serveFile(req, res, c, { 'Cache-Control': 'max-age=604800' });
});

route('GET', '/api/playlists', (req, res) => sendJson(res, db.playlists));
route('POST', '/api/playlists', async (req, res) => {
  const b = await readJson(req);
  if (!b.name) return fail(res, 400, 'Name fehlt');
  const pl = { id: newId(), name: b.name, tracks: (b.tracks || []).filter((t) => db.tracks[t]), created: Date.now() };
  db.playlists.push(pl); save(); sendJson(res, pl);
});
route('PUT', '/api/playlists/:id', async (req, res, q, p) => {
  const pl = db.playlists.find((x) => x.id === p.id);
  if (!pl) return fail(res, 404, 'Playlist nicht gefunden');
  const b = await readJson(req);
  if (b.name !== undefined) pl.name = b.name;
  if (Array.isArray(b.tracks)) pl.tracks = b.tracks.filter((t) => db.tracks[t]);
  if (Array.isArray(b.add)) for (const t of b.add) if (db.tracks[t] && !pl.tracks.includes(t)) pl.tracks.push(t);
  if (Array.isArray(b.remove)) pl.tracks = pl.tracks.filter((t) => !b.remove.includes(t));
  save(); sendJson(res, pl);
});
route('DELETE', '/api/playlists/:id', (req, res, q, p) => {
  db.playlists = db.playlists.filter((x) => x.id !== p.id); save(); sendJson(res, { ok: true });
});

// ---- Dateien importieren (Ziehen & Ablegen)
route('POST', '/api/upload', async (req, res, q) => {
  const kind = ['videos', 'music'].includes(q.get('kind')) ? q.get('kind') : 'photos';
  const folders = { videos: db.settings.videoFolders, music: db.settings.musicFolders || [], photos: db.settings.photoFolders }[kind];
  if (!folders.length) return fail(res, 400, 'Bitte zuerst in den Einstellungen einen Ordner festlegen');
  const name = path.basename(q.get('name') || 'datei').replace(/[/\\\0]/g, '_');
  const ext = path.extname(name).toLowerCase();
  if (!({ videos: VIDEO_EXT, music: MUSIC_EXT, photos: PHOTO_EXT }[kind]).has(ext)) return fail(res, 400, 'Dateityp wird nicht unterstützt: ' + ext);
  const dir = path.join(expandHome(folders[0]), 'Medina-Import');
  await fsp.mkdir(dir, { recursive: true });
  let target = path.join(dir, name), i = 1;
  while (fs.existsSync(target)) target = path.join(dir, `${path.basename(name, ext)} (${i++})${ext}`);
  await new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(target);
    req.pipe(ws);
    ws.on('finish', resolve);
    ws.on('error', reject);
    req.on('error', reject);
  });
  sendJson(res, { ok: true, path: target });
});

// ---------------------------------------------------------------- Server
const STATIC_MAP = [
  ['/vendor/hls.min.js', path.join(ROOT, 'node_modules', 'hls.js', 'dist', 'hls.min.js')],
];
const FONT_DIRS = {
  outfit: path.join(ROOT, 'node_modules', '@fontsource-variable', 'outfit', 'files'),
  inter: path.join(ROOT, 'node_modules', '@fontsource-variable', 'inter', 'files'),
};


// ---------------------------------------------------------------- Fernseher / Heimnetz-Freigabe
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const lanAddresses = () => Object.entries(os.networkInterfaces())
  .filter(([n]) => !/^(lo|docker|br-|veth|virbr|tun|tap)/.test(n))
  .flatMap(([, a]) => a || []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
const remoteCfg = () => (db.settings.remote ||= { enabled: false, pin: String(crypto.randomInt(1000, 10000)), tokens: [] });
const cookieOf = (req, name) => (req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === name)?.[1] || '';
const loginFails = new Map(); // IP → { n, until }
// Was übers Netz nicht erlaubt ist (nur am PC sinnvoll oder riskant)
const REMOTE_BLOCK = [
  ['GET', /^\/api\/fs$/], ['POST', /\/external$/], ['DELETE', /^\/api\/(videos|photos|music)\/[^/]+$/],
  ['POST', /^\/api\/plex/], ['DELETE', /^\/api\/plex$/], ['GET', /^\/api\/remote$/], ['PUT', /^\/api\/remote$/],
  ['POST', /^\/api\/(channels|tv)\/reset$/], ['POST', /^\/api\/cast\//],
];
function tvLoginPage(msg = '', next = '') {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Medina – Anmelden</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:'Inter',system-ui,sans-serif;color:#f4f2ff;
background:radial-gradient(circle at 20% 20%,#6d28d955,transparent 45%),radial-gradient(circle at 80% 70%,#0891b255,transparent 45%),#07061a}
.box{width:min(520px,90vw);padding:44px 48px;border-radius:28px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);text-align:center;box-shadow:0 30px 80px -30px #000}
img{width:88px;height:88px;border-radius:24px}h1{font-family:'Outfit',sans-serif;font-size:34px;margin:18px 0 6px}p{color:rgba(236,232,255,.72);margin:0 0 24px;font-size:18px}
input{width:100%;font-size:44px;letter-spacing:.5em;text-align:center;padding:14px 10px;border-radius:18px;border:2px solid rgba(255,255,255,.2);background:rgba(0,0,0,.3);color:#fff;outline:none}
input:focus{border-color:#22d3ee;box-shadow:0 0 0 6px rgba(34,211,238,.25)}
button{margin-top:22px;width:100%;font-size:22px;font-weight:600;padding:16px;border:0;border-radius:18px;color:#fff;background:linear-gradient(100deg,#8b5cf6,#22d3ee);cursor:pointer}
button:focus{outline:4px solid #fff;outline-offset:4px}.err{color:#fb7185;margin-top:16px;font-size:17px;min-height:22px}
</style></head><body><form class="box" method="post" action="/tv-login${next ? '?next=' + encodeURIComponent(next) : ''}">
<img src="/icon.svg?v=3" alt=""><h1>Medina auf dem Fernseher</h1><p>Gib die PIN ein, die am PC unter Einstellungen → Fernseher steht.</p>
<input name="pin" type="tel" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" autofocus aria-label="PIN">
<button type="submit">Verbinden</button><div class="err">${msg}</div></form></body></html>`;
}
// liefert true, wenn die Anfrage bearbeitet werden darf; sonst ist die Antwort schon gesendet
async function remoteGate(req, res, pathname, url) {
  if (isLocal(req)) return true;
  const cfg = remoteCfg();
  const html = (code, body) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body); };
  if (!cfg.enabled) {
    if (pathname.startsWith('/api/')) { fail(res, 403, 'Medina ist im Heimnetz nicht freigegeben'); return false; }
    html(403, tvLoginPage('Medina ist im Heimnetz gerade nicht freigegeben. Schalte es am PC unter Einstellungen → Fernseher ein.').replace(/<input[^>]*>|<button[^>]*>.*?<\/button>/g, ''));
    return false;
  }
  if (pathname === '/icon.svg' || pathname.startsWith('/fonts/')) return true;
  const ip = req.socket.remoteAddress;
  if (pathname === '/tv-login') {
    const next = /^\/(?!\/)/.test(url.searchParams.get('next') || '') ? url.searchParams.get('next') : '';
    const tk = cookieOf(req, 'medina_tv');
    if (req.method !== 'POST' && tk && (cfg.tokens || []).some((x) => x.t === tk)) { res.writeHead(302, { Location: next || '/' }); res.end(); return false; } // schon angemeldet
    if (req.method !== 'POST') { html(200, tvLoginPage('', next)); return false; }
    const f = loginFails.get(ip);
    if (f && f.until > Date.now()) { html(429, tvLoginPage('Zu viele falsche Versuche – bitte eine Minute warten.')); return false; }
    let body = ''; for await (const c of req) { body += c; if (body.length > 1000) break; }
    const pin = new URLSearchParams(body).get('pin') || '';
    if (pin !== cfg.pin) {
      const n = (f?.n || 0) + 1;
      loginFails.set(ip, { n: n >= 5 ? 0 : n, until: n >= 5 ? Date.now() + 60000 : 0 });
      html(401, tvLoginPage('Falsche PIN – bitte noch einmal.', next));
      return false;
    }
    loginFails.delete(ip);
    const t = crypto.randomBytes(24).toString('hex');
    cfg.tokens = [...(cfg.tokens || []).slice(-19), { t, created: Date.now(), ua: String(req.headers['user-agent'] || '').slice(0, 160) }];
    save();
    res.writeHead(302, { Location: next || '/', 'Set-Cookie': `medina_tv=${t}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax` });
    res.end();
    return false;
  }
  const tok = cookieOf(req, 'medina_tv');
  if (!tok || !(cfg.tokens || []).some((x) => x.t === tok)) {
    if (pathname.startsWith('/api/')) { fail(res, 401, 'Bitte am Fernseher mit PIN anmelden'); return false; }
    res.writeHead(302, { Location: '/tv-login?next=' + encodeURIComponent(url.pathname + url.search), 'Cache-Control': 'no-store' }); res.end();
    return false;
  }
  if (REMOTE_BLOCK.some(([m, re]) => m === req.method && re.test(pathname))) { fail(res, 403, 'Das geht nur direkt am PC'); return false; }
  return true;
}
// Einstellungen der Freigabe (nur am PC)
route('GET', '/api/remote', (req, res) => {
  const c = remoteCfg();
  sendJson(res, { enabled: !!c.enabled, pin: c.pin, devices: (c.tokens || []).length, urls: lanAddresses().map((a) => `http://${a}:${PORT}`) });
});
route('PUT', '/api/remote', async (req, res) => {
  const b = await readJson(req), c = remoteCfg();
  if (typeof b.enabled === 'boolean') c.enabled = b.enabled;
  if (b.newPin) { c.pin = String(crypto.randomInt(1000, 10000)); c.tokens = []; }
  if (b.logoutAll) c.tokens = [];
  save();
  sendJson(res, { enabled: !!c.enabled, pin: c.pin, devices: (c.tokens || []).length, urls: lanAddresses().map((a) => `http://${a}:${PORT}`) });
});


// ---------------------------------------------------------------- Fenster auf den Fernseher übertragen
// Nur das Medina-Fenster (nicht der Bildschirm) wird mit der Grafikkarte zu einem Live-Stream (HLS) mit Ton gemacht.
// eigener Ordner je Server (Port) – sonst löscht ein zweiter Server (z. B. zum Testen) die Dateien der laufenden Übertragung
const STREAM_DIR = path.join(HOME, '.cache', 'medina', PORT === 7788 ? 'stream' : `stream-${PORT}`);
const streamState = { proc: null, started: 0, error: '', encoder: '' };
const runText = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { timeout: 5000 }, (e, out) => resolve(e ? '' : String(out))));
async function medinaWindowId() {
  const ids = (await runText('xdotool', ['search', '--onlyvisible', '--class', process.env.MEDINA_WINDOW_CLASS || '^Medina$'])).split(/\s+/).filter(Boolean);
  let best = '', area = 0;
  for (const id of ids) {
    const info = await runText('xwininfo', ['-id', id]);
    const w = +(/Width:\s+(\d+)/.exec(info)?.[1] || 0), h = +(/Height:\s+(\d+)/.exec(info)?.[1] || 0);
    if (w * h > area) { area = w * h; best = id; }
  }
  return best;
}
// Aufnahme mit GStreamer (greift das Fenster auch ab, wenn andere Fenster darüber liegen – ffmpeg x11grab blieb dann stehen),
// Bild + Ton gemeinsam getaktet als MPEG-TS → ffmpeg verpackt es nur noch (ohne neu zu kodieren) als HLS für den Fernseher.
function startStreamProc(win, sink, encoder, resume = false) {
  if (!resume) fs.rmSync(STREAM_DIR, { recursive: true, force: true });
  fs.mkdirSync(STREAM_DIR, { recursive: true });
  // Farbformat fest vorgeben (4:2:0): sonst wählt GStreamer ab 1.28 selbst 4:4:4 – das können Fernseher nicht abspielen
  // Grafikkarte: „nvcuda“ = GStreamer bis 1.26, „nvenc“ = ab 1.28 (dort heißt der Baustein nvh264enc)
  // 60 Bilder/s über die Grafikkarte: Fernsehsender haben 25/50 Bilder, bei 30 ruckeln Bewegungen; der Prozessor-Ersatzweg bleibt bei 30
  const fps = encoder === 'x264' ? 30 : 60;
  const venc = encoder === 'nvcuda'
    ? ['video/x-raw,format=NV12', '!', 'nvcudah264enc', 'preset=p4', 'tune=low-latency', 'bitrate=12000', `gop-size=${fps}`, 'b-frames=0', 'zero-reorder-delay=true']
    : encoder === 'nvenc'
    ? ['video/x-raw,format=NV12', '!', 'nvh264enc', 'preset=p4', 'tune=low-latency', 'bitrate=12000', `gop-size=${fps}`, 'bframes=0', 'zerolatency=true']
    : ['video/x-raw,format=I420', '!', 'x264enc', 'tune=zerolatency', 'speed-preset=veryfast', 'bitrate=6000', 'key-int-max=30'];
  const gstArgs = ['-q', '-e',
    'ximagesrc', `xid=${win}`, 'use-damage=false', 'show-pointer=false', '!', `video/x-raw,framerate=${fps}/1`, '!',
    'queue', 'max-size-buffers=4', 'leaky=downstream', '!', 'videoconvert', 'n-threads=4', '!', 'videoscale', 'add-borders=true', 'n-threads=4', '!',
    'video/x-raw,width=1920,height=1080,pixel-aspect-ratio=1/1', '!', 'videoconvert', 'n-threads=4', '!', ...venc, '!',
    'video/x-h264,profile=high', '!', 'h264parse', 'config-interval=-1', '!', 'mpegtsmux', 'name=mux', '!', 'fdsink', 'fd=1', 'sync=false',
    ...(sink ? ['pulsesrc', `device=${sink}.monitor`, 'do-timestamp=true', '!', 'audioconvert', '!', 'audioresample', '!', 'audio/x-raw,rate=48000,channels=2', '!',
      'queue', '!', 'avenc_aac', 'bitrate=160000', '!', 'aacparse', '!', 'mux.'] : [])];
  const gst = spawn('gst-launch-1.0', gstArgs, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, DISPLAY: process.env.DISPLAY || ':0' } });
  const args = ['-hide_banner', '-loglevel', 'error', '-fflags', '+genpts', '-analyzeduration', '1000000', '-probesize', '2000000', '-f', 'mpegts', '-i', 'pipe:0', '-c', 'copy',
    '-f', 'hls', '-hls_time', '1', '-hls_list_size', '12', '-hls_flags', 'delete_segments+omit_endlist+independent_segments' + (resume ? '+append_list+discont_start' : ''),
    '-hls_segment_filename', path.join(STREAM_DIR, 'seg%05d.ts'), path.join(STREAM_DIR, 'live.m3u8')];
  const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  gst.stdout.pipe(proc.stdin);
  proc.stdin.on('error', () => {});
  proc.gst = gst;
  let err = '';
  const grab = (d) => { err = (err + d).slice(-600); };
  gst.stderr.on('data', grab); proc.stderr.on('data', grab);
  gst.on('exit', () => { try { proc.stdin.end(); } catch { /* egal */ } });
  proc.on('exit', (code) => {
    try { gst.kill('SIGKILL'); } catch { /* schon beendet */ }
    if (streamState.proc === proc) { streamState.proc = null; if (!streamState.stopping) streamState.error = err.trim().split('\n').pop() || `Übertragung beendet (${code})`; }
  });
  return proc;
}
// Windows und macOS: Aufnahme direkt mit ffmpeg (kein X11/GStreamer)
//   Windows: gdigrab nimmt das Fenster „Medina“ auf, Ton über eine Aufnahmequelle wie „Stereomix“ (falls vorhanden)
//   macOS:   avfoundation nimmt den Bildschirm auf, Ton nur mit einem Ton-Umleiter wie BlackHole (macOS gibt den Systemton sonst nicht heraus)
async function ffCaptureSource() {
  const list = async (args) => new Promise((resolve) => execFile('ffmpeg', args, { timeout: 8000, windowsHide: true }, (e, out, err) => resolve(String(err || '') + String(out || ''))));
  if (IS_WIN) {
    const txt = await list(['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy']);
    const audio = [...txt.matchAll(/"([^"]+)"\s*\(audio\)/g)].map((m) => m[1]).find((n) => /stereo ?mix|what u hear|wave out|loopback|virtual-audio-capturer|cable output/i.test(n)) || '';
    return { video: ['-f', 'gdigrab', '-framerate', '30', '-draw_mouse', '0', '-i', 'title=' + (process.env.MEDINA_WINDOW_TITLE || 'Medina')],
      audio: audio ? ['-f', 'dshow', '-i', `audio=${audio}`] : [] };
  }
  const txt = await list(['-hide_banner', '-f', 'avfoundation', '-list_devices', 'true', '-i', '']);
  const screenIdx = /\[(\d+)\] Capture screen 0/.exec(txt)?.[1];
  if (screenIdx === undefined) throw new Error('Bildschirmaufnahme nicht möglich – bitte Medina unter Systemeinstellungen → Datenschutz → Bildschirmaufnahme erlauben');
  const audioPart = txt.split(/audio devices/i)[1] || '';
  const audioIdx = /\[(\d+)\] (BlackHole|Loopback|Soundflower)[^\n]*/i.exec(audioPart)?.[1];
  return { video: ['-f', 'avfoundation', '-framerate', '30', '-capture_cursor', '0', '-i', `${screenIdx}:${audioIdx ?? 'none'}`], audio: [] };
}
function startStreamProcFf(src, encoder, resume = false) {
  if (!resume) fs.rmSync(STREAM_DIR, { recursive: true, force: true });
  fs.mkdirSync(STREAM_DIR, { recursive: true });
  const venc = encoder === 'nvenc' ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'll', '-b:v', '8000k', '-g', '30', '-bf', '0']
    : encoder === 'videotoolbox' ? ['-c:v', 'h264_videotoolbox', '-realtime', '1', '-b:v', '8000k', '-g', '30']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-b:v', '6000k', '-g', '30'];
  const args = ['-hide_banner', '-loglevel', 'error', ...src.video, ...src.audio,
    '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,format=yuv420p', ...venc,
    '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '48000',
    '-f', 'hls', '-hls_time', '1', '-hls_list_size', '12', '-hls_flags', 'delete_segments+omit_endlist+independent_segments' + (resume ? '+append_list+discont_start' : ''),
    '-hls_segment_filename', path.join(STREAM_DIR, 'seg%05d.ts'), path.join(STREAM_DIR, 'live.m3u8')];
  const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let err = '';
  proc.stderr.on('data', (d) => { err = (err + d).slice(-600); });
  proc.on('exit', (code) => {
    if (streamState.proc === proc) { streamState.proc = null; if (!streamState.stopping) streamState.error = err.trim().split('\n').pop() || `Übertragung beendet (${code})`; }
  });
  return proc;
}
const killStream = (p) => { if (!p) return; try { p.gst?.kill('SIGKILL'); } catch { /* egal */ } try { p.kill('SIGKILL'); } catch { /* egal */ } };
async function startStream() {
  if (streamState.proc) return;
  // spawn(resume) startet die Aufnahme; Linux: GStreamer am X11-Fenster, Windows/macOS: ffmpeg
  let spawnFor, encoders;
  if (IS_WIN || IS_MAC) {
    const src = await ffCaptureSource();
    spawnFor = (enc, resume) => startStreamProcFf(src, enc, resume);
    encoders = IS_MAC ? ['videotoolbox', 'x264'] : ['nvenc', 'x264'];
  } else {
    const win = await medinaWindowId();
    if (!win) throw new Error('Medina-Fenster nicht gefunden – ist Medina am PC geöffnet?');
    const sink = (await runText('pactl', ['get-default-sink'])).trim();
    spawnFor = async (enc, resume) => { const w = resume ? await medinaWindowId() : win; return w ? startStreamProc(w, sink, enc, resume) : null; };
    encoders = ['nvcuda', 'nvenc', 'x264'];
  }
  Object.assign(streamState, { error: '', stopping: false, started: Date.now(), restarts: 0 });
  for (const enc of encoders) {
    const proc = await spawnFor(enc, false);
    streamState.proc = proc; streamState.encoder = enc;
    // bis zu 10 s warten, bis die erste Wiedergabeliste geschrieben ist (Grafikkarte starten + erster Abschnitt)
    for (let i = 0; i < 40 && proc.exitCode === null && !fs.existsSync(path.join(STREAM_DIR, 'live.m3u8')); i++) await new Promise((r) => setTimeout(r, 250));
    if (streamState.proc === proc && proc.exitCode === null && fs.existsSync(path.join(STREAM_DIR, 'live.m3u8'))) { streamState.error = ''; break; } // läuft
    killStream(proc); streamState.proc = null;
    if (enc === 'x264') throw new Error(streamState.error || 'Übertragung konnte nicht gestartet werden');
  }
  streamState.lastStart = Date.now();
  remoteCfg().enabled = true; save(); // Fernseher muss Medina erreichen dürfen
  // Wächter: ändert sich die Fenstergröße (Vollbild, Party-Bühne …), bleibt ffmpeg stehen → mit neuer Größe weiter aufnehmen
  clearInterval(streamState.watch);
  streamState.watch = setInterval(async () => {
    if (!streamState.proc || streamState.restarting || Date.now() - (streamState.lastStart || 0) < 8000) return; // Anlaufzeit
    let age = 0;
    try { age = Date.now() - fs.statSync(path.join(STREAM_DIR, 'live.m3u8')).mtimeMs; } catch { age = 9999; }
    if (age < 3500) return;
    streamState.restarting = true;
    try {
      const old = streamState.proc; streamState.proc = null;
      killStream(old);
      const p2 = streamState.stopping ? null : await spawnFor(streamState.encoder, true);
      if (p2) { streamState.proc = p2; streamState.lastStart = Date.now(); streamState.restarts = (streamState.restarts || 0) + 1; }
    } finally { streamState.restarting = false; }
  }, 1000);
}
function stopStream() {
  streamState.stopping = true;
  clearInterval(streamState.watch);
  killStream(streamState.proc);
  streamState.proc = null;
  setTimeout(() => fs.rmSync(STREAM_DIR, { recursive: true, force: true }), 1500);
}
const streamInfo = () => ({ running: !!streamState.proc || !!streamState.restarting, restarts: streamState.restarts || 0, started: streamState.started, error: streamState.error, encoder: streamState.encoder, tv: streamState.tv || null,
  pin: remoteCfg().pin, urls: lanAddresses().map((a) => `http://${a}:${PORT}/tv`) });
// Der Fernseher schickt beim Nachfragen mit, wie flüssig er abspielt (verlorene Bilder, Hänger, Vorrat in Sekunden)
route('GET', '/api/cast', (req, res) => {
  const q = new URL(req.url, 'http://x').searchParams;
  if (q.has('total')) streamState.tv = { at: Date.now(), ...Object.fromEntries(['total', 'dropped', 'stalls', 'buffer', 'delay', 'time'].map((k) => [k, Number(q.get(k)) || 0])) };
  sendJson(res, streamInfo());
});
route('POST', '/api/cast/start', async (req, res) => { try { await startStream(); sendJson(res, streamInfo()); } catch (e) { fail(res, 500, e.message); } });
route('POST', '/api/cast/stop', (req, res) => { stopStream(); sendJson(res, streamInfo()); });
function tvStreamPage() {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Medina – Übertragung</title>
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden;font-family:system-ui,sans-serif;color:#f4f2ff}
video{position:fixed;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
#msg{position:fixed;inset:0;display:grid;place-items:center;text-align:center;background:radial-gradient(circle at 30% 30%,#6d28d955,transparent 50%),radial-gradient(circle at 70% 70%,#0891b255,transparent 50%),#07061a}
#msg img{width:96px;height:96px;border-radius:26px}#msg h1{font-size:34px;margin:18px 0 8px}#msg p{font-size:19px;color:rgba(236,232,255,.75);margin:0 0 22px}
#msg button{font-size:22px;font-weight:600;padding:14px 34px;border:0;border-radius:16px;color:#fff;background:linear-gradient(100deg,#8b5cf6,#22d3ee)}
#msg button:focus{outline:4px solid #fff;outline-offset:4px}.hide{display:none!important}</style></head><body>
<video id="v" playsinline></video>
<div id="msg"><div><img src="/icon.svg?v=3" alt=""><h1 id="t">Warte auf Medina …</h1><p id="s">Am PC in Medina oben rechts auf „Auf Fernseher übertragen“ klicken.</p><p style="font-size:15px;opacity:.6;margin-top:-10px">Tipp: Während das Bild läuft, schaltet OK zwischen Vollbild und normaler Ansicht um.</p><button id="b" class="hide">Abspielen</button></div></div>
<script src="/vendor/hls.min.js"></script><script>
var v=document.getElementById('v'),msg=document.getElementById('msg'),b=document.getElementById('b'),hls=null,src='/stream/live.m3u8';
function show(t,s,btn){document.getElementById('t').textContent=t;document.getElementById('s').textContent=s;b.classList.toggle('hide',!btn);msg.classList.remove('hide');if(btn)b.focus();}
function play(){var p=v.play();if(p&&p.catch)p.catch(function(){show('Bereit','Mit OK auf der Fernbedienung starten – das Bild geht dabei ins Vollbild.',true);});}
v.addEventListener('playing',function(){msg.classList.add('hide');});
function full(){var el=document.documentElement,f=el.requestFullscreen||el.webkitRequestFullscreen||v.webkitEnterFullscreen;try{var r=f&&f.call(f===v.webkitEnterFullscreen?v:el);if(r&&r.catch)r.catch(function(){});}catch(e){}}
function isFull(){return !!(document.fullscreenElement||document.webkitFullscreenElement);}
function toggleFull(){if(isFull()){(document.exitFullscreen||document.webkitExitFullscreen).call(document);}else full();}
b.addEventListener('click',function(){full();play();});
v.addEventListener('click',toggleFull);
function start(){
  if(hls){hls.destroy();hls=null;}
  if(window.Hls&&Hls.isSupported()){
    hls=new Hls({liveSyncDurationCount:4,liveMaxLatencyDurationCount:10,maxBufferLength:15,manifestLoadingMaxRetry:99999,manifestLoadingRetryDelay:1500,levelLoadingMaxRetry:99999});
    hls.on(Hls.Events.MANIFEST_PARSED,play);
    hls.on(Hls.Events.ERROR,function(e,d){if(d.fatal){show('Warte auf Medina …','Die Übertragung ist gerade aus oder startet noch.',false);setTimeout(start,2000);}});
    hls.loadSource(src);hls.attachMedia(v);
  } else { v.src=src; v.addEventListener('loadedmetadata',play,{once:true}); v.onerror=function(){show('Warte auf Medina …','Die Übertragung ist gerade aus oder startet noch.',false);setTimeout(function(){v.src=src+'?t='+Date.now();},2000);}; }
}
// regelmäßig prüfen, ob die Übertragung (neu) läuft
var was=0,stalls=0;v.addEventListener('waiting',function(){stalls++;});
function stat(){try{var q=v.getVideoPlaybackQuality(),n=v.buffered.length;return '?total='+q.totalVideoFrames+'&dropped='+q.droppedVideoFrames+'&stalls='+stalls+'&buffer='+(n?(v.buffered.end(n-1)-v.currentTime).toFixed(1):0)+'&delay='+(hls&&hls.latency||0).toFixed(1)+'&time='+v.currentTime.toFixed(1);}catch(e){return '';}}
setInterval(function(){fetch('/api/cast'+stat(),{cache:'no-store'}).then(function(r){return r.json();}).then(function(j){if(j.running&&was!==j.started)setTimeout(start,was?0:2500);if(!j.running)show('Warte auf Medina …','Am PC in Medina oben rechts auf „Auf Fernseher übertragen“ klicken.',false);was=j.running?j.started:0;}).catch(function(){});},3000);
document.addEventListener('keydown',function(e){if(e.keyCode!==13)return;e.preventDefault();if(!b.classList.contains('hide')){full();play();}else if(msg.classList.contains('hide'))toggleFull();});
</script></body></html>`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (!(await remoteGate(req, res, pathname, url))) return;
    if (pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method && !(r.method === 'GET' && req.method === 'HEAD')) continue;
        const m = r.re.exec(pathname);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
        return await r.handler(req, res, url.searchParams, params);
      }
      return fail(res, 404, 'Unbekannte Schnittstelle');
    }
    if (pathname === '/tv') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(tvStreamPage()); }
    const sm = /^\/stream\/(live\.m3u8|seg\d+\.ts)$/.exec(pathname);
    if (sm) {
      const f = path.join(STREAM_DIR, sm[1]);
      if (!fs.existsSync(f)) return fail(res, 404, 'Übertragung läuft nicht');
      res.writeHead(200, { 'Content-Type': sm[1].endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t', 'Cache-Control': 'no-store' });
      return fs.createReadStream(f).pipe(res);
    }
    for (const [p, file] of STATIC_MAP) if (pathname === p) return serveFile(req, res, file, { 'Cache-Control': 'max-age=86400' });
    const fm = /^\/fonts\/(\w+)\/([\w.-]+\.woff2)$/.exec(pathname);
    if (fm && FONT_DIRS[fm[1]]) return serveFile(req, res, path.join(FONT_DIRS[fm[1]], fm[2]), { 'Cache-Control': 'max-age=31536000' });
    if (pathname === '/icon.svg') return serveFile(req, res, path.join(ROOT, 'assets', 'medina-icon.svg'), { 'Cache-Control': 'no-cache' });
    const file = path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname);
    if (!file.startsWith(PUBLIC)) return fail(res, 403, 'Verboten');
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return serveFile(req, res, file, { 'Cache-Control': 'no-cache' });
    return serveFile(req, res, path.join(PUBLIC, 'index.html'), { 'Cache-Control': 'no-cache' });
  } catch (e) {
    console.error('[medina]', req.method, pathname, e);
    if (!res.headersSent) fail(res, 500, e.message || 'Interner Fehler');
    else res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[medina] ${new Date().toISOString()} läuft auf http://${HOST}:${PORT}`);
  scanVideos().catch((e) => console.error('Videoscan:', e));
  scanPhotos().catch((e) => console.error('Fotoscan:', e));
  scanMusic().catch((e) => console.error('Musikscan:', e));
});

function shutdown(signal) {
  stopStream();
  console.log(`[medina] ${new Date().toISOString()} beendet durch Signal ${signal}`);
  clearTimeout(saveTimer);
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch { /* ignorieren */ }
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGHUP', () => shutdown('SIGHUP'));
// ein einzelner fehlerhafter Stream darf nicht den ganzen Server beenden
process.on('uncaughtException', (e) => console.error(`[medina] ${new Date().toISOString()} Fehler abgefangen:`, e));
process.on('unhandledRejection', (e) => console.error(`[medina] ${new Date().toISOString()} Fehler abgefangen:`, e));
