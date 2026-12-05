// Galería: las miniaturas +18 se ven borrosas con el mismo aviso que dentro del fondo.
// "Ver" abre la página del fondo (/fondo?id=...), donde se ve normal.
const SB_URL = 'https://mimwoqvbssiexkstvqbo.supabase.co/rest/v1/adult_wallpapers?select=wallpaper_id';
const SB_KEY = 'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R';

const estilo = document.createElement('style');
estilo.textContent = `
  .vx-blur-18 { filter: blur(22px) saturate(.85) !important; }
  .vx-18-aviso { position: absolute; inset: 0; z-index: 5; display: grid; place-items: center; text-align: center;
    padding: 14px; background: rgba(8, 10, 20, .30); pointer-events: none; }
  .vx-18-aviso p { margin: 0 0 10px; color: #fff; font-weight: 600; font-size: 14px; text-shadow: 0 2px 8px rgba(0,0,0,.7); }
  .vx-18-aviso button { pointer-events: auto; height: 38px; padding: 0 16px; border-radius: 12px; border: 0;
    background: #5b6cf0; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
`;
document.head.appendChild(estilo);

let urlAId = new Map();
let idsVideo = new Set();
const revelados = new WeakSet();

async function cargar() {
  try {
    const filas = await (await fetch(SB_URL, { headers: { apikey: SB_KEY } })).json();
    const adultos = new Set(filas.map((f) => f.wallpaper_id));
    const cab = { headers: { 'X-Client-Id': localStorage.getItem('sakuga.clientId') || 'web' } };
    const [fotos, videos] = await Promise.all([
      fetch('/api/wallpapers', cab).then((r) => r.json()).catch(() => ({ items: [] })),
      fetch('/api/videos', cab).then((r) => r.json()).catch(() => ({ items: [] })),
    ]);
    (videos.items || []).forEach((v) => idsVideo.add(v.id));
    [...(fotos.items || []), ...(videos.items || [])].forEach((i) => {
      if (!adultos.has(i.id)) return;
      [i.url, i.thumb].filter(Boolean).forEach((u) => urlAId.set(u, i.id));
    });
    aplicar();
  } catch { /* si falla, no se aplica */ }
}

function aplicar() {
  if (!urlAId.size) return;
  document.querySelectorAll('img, video').forEach((el) => {
    if (el.closest('#frame, .stage, #settings, .vx-18-aviso')) return;
    const src = el.getAttribute('src');
    const id = src && urlAId.get(src);
    if (!id || revelados.has(el) || el.classList.contains('vx-blur-18')) return;
    el.classList.add('vx-blur-18');
    const padre = el.parentElement;
    if (!padre || padre.querySelector(':scope > .vx-18-aviso')) return;
    if (getComputedStyle(padre).position === 'static') padre.style.position = 'relative';
    const aviso = document.createElement('div');
    aviso.className = 'vx-18-aviso';
    aviso.innerHTML = '<div><p>Esta imagen contiene 18+. ¿Quieres verlo?</p><button type="button">Ver</button></div>';
    aviso.querySelector('button').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (idsVideo.has(id)) {
        // Videos: se quita el borroso y se reproduce ahí mismo
        revelados.add(el);
        el.classList.remove('vx-blur-18');
        aviso.remove();
        return;
      }
      location.href = `/fondo?id=${encodeURIComponent(id)}`;
    });
    padre.appendChild(aviso);
  });
}

new MutationObserver(() => aplicar()).observe(document.body, { childList: true, subtree: true });
cargar();
