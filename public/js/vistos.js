// Oculta en la galería los fondos que ya se abrieron.
const CLAVE = 'vx-vistos';
function vistos() {
  try { return new Set(JSON.parse(localStorage.getItem(CLAVE) || '[]')); } catch { return new Set(); }
}
function ocultarVistos() {
  const v = vistos();
  document.querySelectorAll('.wall-grid .wall-card').forEach((card) => {
    const src = card.querySelector('img')?.getAttribute('src');
    card.style.display = src && v.has(src) ? 'none' : '';
  });
}
let t = null;
const observer = new MutationObserver(() => { clearTimeout(t); t = setTimeout(ocultarVistos, 120); });
observer.observe(document.body, { childList: true, subtree: true });
ocultarVistos();
