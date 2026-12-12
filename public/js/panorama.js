// Automatik folgt der Farbwelt. Ein manuell gewähltes Bild bleibt auf diesem Gerät.
import { local, setLocal } from './store.js';

const scenes = { auto: 'Automatisch', bergsee: 'Bergsee', kueste: 'Küste', metropole: 'Metropole' };
const themes = { weihnachten: 'weihnachten', silvester: 'silvester', party: 'party', sunset: 'kueste', mitternacht: 'metropole' };

export function mountPanorama(root) {
  const picker = root.querySelector('.panoramas');
  const hero = root.querySelector('.hero');
  const saved = local('panorama', 'auto');
  const auto = themes[document.documentElement.dataset.theme] || 'bergsee';
  const select = (name) => {
    if (hero) {
      hero.style.setProperty('--panorama', `url("/art/${name === 'auto' ? auto : name}.webp")`);
      hero.classList.toggle('automatic', name === 'auto');
    }
    for (const button of picker.children) {
      button.setAttribute('aria-pressed', String(button.value === name));
    }
  };
  picker.replaceChildren();
  for (const [name, label] of Object.entries(scenes)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = name;
    button.title = 'Startbild · ' + label;
    button.setAttribute('aria-label', label);
    if (!hero) {
      button.style.backgroundImage = `url("/art/preview/${name === 'auto' ? auto : name}.webp")`;
      button.textContent = label;
    }
    button.addEventListener('click', () => {
      select(name);
      setLocal('panorama', name);
    });
    picker.append(button);
  }
  select(Object.keys(scenes).includes(saved) ? saved : 'auto');
}
