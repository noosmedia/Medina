// Kleine Vektorszene je Farbwelt. Erst beim Themenwechsel neu aufbauen.
// Die Lichtbänder bewegen sich unabhängig vom Inhalt im Compositor.
const contours = {
  aurora: t => `M-50 ${320+t*230} C360 ${60+t*550} 690 ${1140-t*680} 1660 ${100+t*300}`,
  ozean: t => `M-50 ${380+t*130} C460 ${40+t*220} 690 ${850-t*300} 1120 ${410+t*140} S1540 ${110+t*190} 1670 ${250+t*250}`,
  sunset: t => `M-50 ${500+t*180} Q500 ${160+t*500} 1000 ${370+t*90} T1650 ${220+t*500}`,
  mitternacht: t => `M-50 ${510+t*280} C690 ${290+t*520} 1060 ${990-t*150} 1670 ${30+t*475}`,
  graphit: t => `M-50 ${440+t*410} L700 ${190+t*420} Q795 ${160+t*420} 880 ${212+t*360} L1670 ${680-t*390}`
};

export function setAmbient(theme) {
  const bg = document.getElementById('bg');
  if (bg.dataset.scene === theme) return;
  bg.dataset.scene = theme;
  const contour = contours[theme];
  if (!contour) { bg.replaceChildren(); return; }
  const lines = Array.from({ length: 34 }, (_, i) => {
    const t = i / 33;
    return `<path d="${contour(t)}" opacity="${.1 + .68 * (1 - t) ** 2}"/>`;
  });
  bg.innerHTML = `<svg viewBox="0 0 1600 720" preserveAspectRatio="none" fill="none" aria-hidden="true">
    <defs><linearGradient id="ribbon-light">
      <stop stop-color="var(--accent-1)"/><stop offset=".35" stop-color="var(--accent-2)"/>
      <stop offset=".62" stop-color="var(--accent-1)"/><stop offset="1" stop-color="var(--accent-2)"/>
    </linearGradient></defs>
    <g stroke="url(#ribbon-light)" stroke-width="1.25">${lines.join('')}</g>
  </svg>`;
}
