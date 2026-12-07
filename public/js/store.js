// Gemeinsamer Zustand der Oberfläche
import { api } from './ui.js';

export const store = {
  settings: null,
  state: null,
  channels: null,
};

export async function saveSettings(patch) {
  store.settings = await api('/api/settings', { method: 'PUT', body: patch });
  return store.settings;
}

export function local(key, fallback) {
  try {
    const v = localStorage.getItem('medina.' + key);
    return v === null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}
export function setLocal(key, value) {
  try { localStorage.setItem('medina.' + key, JSON.stringify(value)); } catch { /* Speicher nicht verfügbar */ }
}
