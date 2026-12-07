// Einheitliche Ansichts-Steuerung für alle Bereiche (Vorbild: Fotos)
// Umschalter Kacheln | Liste und Regler für die Kachelgröße. Jede Seite merkt sich ihre Wahl.
import { icon, el, rangeFill } from './ui.js';
import { local, setLocal } from './store.js';

export function viewControl(key, { size = 190, min = 120, max = 340, step = 10, view = 'grid', lists = true, onView } = {}) {
  const st = { view: lists ? local(key + '.view', view) : 'grid', size: local(key + '.size', size) };
  const node = el(`<div class="view-ctl">
    ${lists ? `<div class="tabs vc-seg" role="group" aria-label="Ansicht">
      <button type="button" data-v="grid" title="Kachelansicht">${icon('grid', 'icon-sm')}</button>
      <button type="button" data-v="list" title="Listenansicht">${icon('list', 'icon-sm')}</button></div>` : ''}
    <label class="vc-size" title="Kachelgröße">${icon('grid', 'icon-sm')}<input type="range" min="${min}" max="${max}" step="${step}" value="${st.size}" aria-label="Kachelgröße"></label>
  </div>`);
  const range = node.querySelector('input');
  let target = null;
  const apply = () => {
    node.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('active', b.dataset.v === st.view));
    node.querySelector('.vc-size').hidden = st.view === 'list';
    if (target) { target.style.setProperty('--tile', st.size + 'px'); target.classList.toggle('as-list', st.view === 'list'); }
  };
  node.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b || b.dataset.v === st.view) return;
    st.view = b.dataset.v; setLocal(key + '.view', st.view); apply();
    onView && onView(st.view);
  });
  range.addEventListener('input', () => { st.size = +range.value; setLocal(key + '.size', st.size); rangeFill(range); apply(); });
  rangeFill(range);
  apply();
  return {
    node, state: st,
    // Bereich, auf den Größe und Listenansicht wirken (null = abkoppeln, z. B. auf Detailseiten)
    attach(t) {
      if (target && target !== t) { target.classList.remove('as-list'); target.style.removeProperty('--tile'); }
      target = t; apply();
    },
  };
}
