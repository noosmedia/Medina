// Dateien importieren: Ziehen & Ablegen sowie Dateiauswahl, mit Fortschrittsanzeige
import { el, esc, toast, fmtSize } from '../ui.js';

const VIDEO_RE = /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|mpg|mpeg|3gp|ogv)$/i;
const PHOTO_RE = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;
const MUSIC_RE = /\.(mp3|flac|ogg|oga|opus|m4a|aac|wav|wma|aiff?|alac|mka)$/i;

function uploadOne(file, kind, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload?kind=${kind}&name=${encodeURIComponent(file.name)}`);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status < 300) resolve();
      else { let m = 'Fehler ' + xhr.status; try { m = JSON.parse(xhr.responseText).error; } catch { /* ignorieren */ } reject(new Error(m)); }
    };
    xhr.onerror = () => reject(new Error('Verbindung unterbrochen'));
    xhr.send(file);
  });
}

export async function uploadFiles(files, kind) {
  const re = { videos: VIDEO_RE, music: MUSIC_RE, photos: PHOTO_RE }[kind];
  const ok = files.filter((f) => re.test(f.name));
  const skipped = files.length - ok.length;
  if (!ok.length) { toast('Keine passenden Dateien gefunden', 'error'); return 0; }
  const total = ok.reduce((s, f) => s + f.size, 0);
  const box = el(`<div class="upload-progress"><div data-l></div><div class="bar"><div style="width:0"></div></div></div>`);
  document.body.append(box);
  let done = 0, count = 0;
  for (const f of ok) {
    box.querySelector('[data-l]').innerHTML = `Importiere <b>${esc(f.name)}</b> (${count + 1}/${ok.length}) · ${fmtSize(total)}`;
    try {
      await uploadOne(f, kind, (loaded) => { box.querySelector('.bar div').style.width = ((done + loaded) / total) * 100 + '%'; });
      count++;
    } catch (e) { toast(`${f.name}: ${e.message}`, 'error'); }
    done += f.size;
  }
  box.remove();
  toast(`${count} Datei${count === 1 ? '' : 'en'} importiert${skipped ? ` (${skipped} übersprungen)` : ''} – zu finden im Ordner „Medina-Import“`);
  return count;
}

export function enableDropUpload(kind, label, onDone) {
  let overlay = null, depth = 0;
  const show = () => { if (!overlay) { overlay = el(`<div class="dropzone"><div>${esc(label)}</div></div>`); document.body.append(overlay); } };
  const hide = () => { overlay?.remove(); overlay = null; depth = 0; };
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const enter = (e) => { if (!hasFiles(e)) return; depth++; show(); };
  const leave = () => { depth--; if (depth <= 0) hide(); };
  const over = (e) => { if (hasFiles(e)) e.preventDefault(); };
  const drop = async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    hide();
    const n = await uploadFiles([...e.dataTransfer.files], kind);
    if (n) onDone();
  };
  document.addEventListener('dragenter', enter);
  document.addEventListener('dragleave', leave);
  document.addEventListener('dragover', over);
  document.addEventListener('drop', drop);
  return () => {
    hide();
    document.removeEventListener('dragenter', enter);
    document.removeEventListener('dragleave', leave);
    document.removeEventListener('dragover', over);
    document.removeEventListener('drop', drop);
  };
}
